import {startFleet,stopFleet,snapshot,call,drain,restartSeat,issueToken} from './network/fleet.mjs';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {timingSafeEqual} from 'node:crypto';
import {assert,isRequester,twoRequesters} from './domain.mjs';
import {events,order,findOrder,codes,dir,login,logout,authenticate} from './store.mjs';
import {externalReply} from './messaging.mjs';
import {create,command,view,home,changeProfile,canSee,restart} from './orders.mjs';
import {modelInfo} from './agents.mjs';
let port=Number(process.env.PORT||8011);
const assets={'/':'index.html','/index.html':'index.html','/observer':'index.html','/app.js':'app.js','/style.css':'style.css','/dolphin.svg':'dolphin.svg','/schema.json':'schema.json'};
for(const resource of ['index.html','studio.js','studio.css'])assets[resource==='index.html'?'/studio':'/'+resource]='../studio/'+resource;
const destinations={12:process.env.T02_POLICY_URL,14:process.env.T02_CREDIT_URL,15:process.env.T02_MATCH_URL,desk:process.env.T02_DESK_ORIGIN};
const links=Object.fromEntries(Object.entries(destinations).filter(([,v])=>/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(v||'')));
const mimes={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',json:'application/json'};
function checkKey(value){
  const key=process.env.T02_SERVICE_KEY||'';
  return key&&Buffer.byteLength(key)===Buffer.byteLength(value)&&timingSafeEqual(Buffer.from(key),Buffer.from(value));
}
async function read(req){
  assert(req.headers['content-type']?.split(';')[0]==='application/json','BAD_TYPE','请发送 application/json',415);
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;assert(size<=16384,'TOO_LARGE','请求过长',413);chunks.push(chunk);}
  let b;
  try{b=JSON.parse(Buffer.concat(chunks).toString());}catch{}
  assert(b&&typeof b==='object'&&!Array.isArray(b),'BAD_JSON','需要 JSON 对象',400);
  return b;
}
const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; connect-src 'self'");
  const reply=(v,code=200)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(v));};
  try{
    assert(['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)&&(!req.headers.origin||req.headers.origin==='http://'+req.headers.host),'BAD_ORIGIN','仅开放本机同源访问',403);
    const path=new URL(req.url,'http://127.0.0.1').pathname,get=req.method==='GET',post=req.method==='POST';
    const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]??'';
    if(path==='/health'&&get)return reply({ok:true,order:11,model:modelInfo().mode,twoRequesters,network:true,links});
    if(get&&Object.hasOwn(assets,path)){
      const data=readFileSync(new URL('./public/'+assets[path],import.meta.url));
      res.writeHead(200,{'Content-Type':mimes[assets[path].split('.').at(-1)]+'; charset=utf-8'});return res.end(data);
    }
    if(path==='/api/session'&&post)return reply(login((await read(req)).code));
    const rounds=path.match(/^\/v1\/orders\/([\w-]+)\/rounds$/);
    if(rounds&&get){
      assert(checkKey(token),'SERVICE_REQUIRED','请使用有效的服务身份',401);
      const o=order(rounds[1]);return reply({orderId:o.orderId,traceId:o.traceId,rounds:o.rounds});
    }
    const actor=authenticate(token);
    if(get&&path==='/api/fleet')return reply({protocol:'1.0',binding:'JSONRPC',agents:snapshot()});
    if(['/api/memory','/api/agent/restart','/api/agent/credential'].includes(path)){
      assert(actor!=='observer','OWNER_ONLY','仅限本人的智能体',403);
      if(get&&path==='/api/memory'){await drain();return reply(await call(actor,'memory'))}
      assert(post,'BAD_METHOD','需显式操作',405);
      const b=await read(req);
      assert(b.actor===actor&&!Object.keys(b).some(k=>!['actor','action','confirm'].includes(k)),'OWNER_ONLY','仅可操作自己的智能体',403);
      if(path==='/api/memory'){
        assert(['pause','resume','forget'].includes(b.action)&&(b.action!=='forget'||b.confirm===true),'REQUIRED','请确认是否清除本人的学习记录');
        await drain();return reply(await call(actor,'control',{action:b.action}));
      }
      if(path==='/api/agent/restart'){
        assert(b.confirm===true,'REQUIRED','需确认重启自己的智能体');
        return reply(await restartSeat(actor));
      }
      return reply(await issueToken(actor));
    }
    if(path==='/api/logout'&&post){logout(token);return reply({ok:true});}
    if(path==='/api/home'&&get)return reply(home(actor));
    if(path==='/api/events'&&get){
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Connection':'keep-alive'});
      res.write(': connected\n\n');
      const tick=oid=>{if(!oid||canSee(order(oid),actor))res.write('data: '+JSON.stringify({orderId:oid})+'\n\n');};
      const timer=setInterval(()=>{try{authenticate(token);res.write(': ping\n\n');}catch{res.end();}},25000);
      events.on('tick',tick);res.on('close',()=>{clearInterval(timer);events.off('tick',tick);});
      return;
    }
    if(path==='/api/profile'&&post)return reply(await changeProfile(actor,await read(req)));
    if(path==='/api/orders'&&post)return reply(await create(actor,await read(req)),201);
    if(path==='/v1/messages'&&post)return reply(await externalReply(actor,await read(req)));
    const route=path.match(/^\/api\/orders\/([\w-]+)(\/actions)?$/);
    if(route&&get&&!route[2])return reply(view(order(route[1]),actor));
    if(route&&post&&route[2])return reply(await command(actor,route[1],await read(req)));
    if(path==='/v1/inbox'&&get){
      assert(actor!=='observer'&&!isRequester(actor),'CANDIDATE_REQUIRED','仅候选方可读取本人收件箱',403);
      return reply({actor,inbox:home(actor).orders.map(x=>view(order(x.orderId),actor)).filter(v=>v.permitted).map(v=>({request:v.messages.findLast(e=>e.msg.type==='REQUEST').msg,permitted:v.permitted}))});
    }
    reply({error:'NOT_FOUND',message:'没有此接口'},404);
  }catch(err){
    if(!err.status)console.error('[error]',err.name,err.code,err.stack?.split('\n').slice(1,4));
    if(!res.headersSent)reply({error:err.status?err.code:'SERVER_ERROR',message:err.status?err.message:'内部处理失败，未确认的动作不会自动执行'},err.status||500);
  }
});
await startFleet();
const shutdown=async()=>{server.close();await stopFleet();process.exit(0)};
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
server.on('error',e=>{
  if(!process.env.PORT&&['EADDRINUSE','EACCES'].includes(e.code)&&port<65400){
    port=port===8011?8311:port+100; // 跳过联演及双发起人端口。
    server.listen(port,'127.0.0.1');return;
  }
  void stopFleet();console.error(e.code==='EADDRINUSE'?'指定端口已占用，请修改 PORT 后重试。':e.code);process.exitCode=1;
});
server.once('listening',()=>{
  port=server.address().port;
  console.log('豚豚互助 · 带饭协商  http://127.0.0.1:'+port+'/');
  console.log('本次虚构主人登录码（仅供本机操作，切勿放入截图）');
  for(const k of Object.keys(codes).slice(0,4))console.log(k+'  '+codes[k]);
  if(twoRequesters)console.log('双发起人模式 · AD  '+codes.AD+'  导师  '+codes.observer);
  console.log('全部角色码见 '+dir+'\\11-roles.json');
  restart();
});
server.listen(port,'127.0.0.1');
