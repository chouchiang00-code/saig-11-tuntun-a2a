import {createServer} from 'node:http';
import {createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ensure,record} from './domain.mjs';
import {match} from './link.mjs';
import {save,read} from './store.mjs';

let port=Number(process.env.PORT??8015);
const files={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/mark.svg':'mark.svg','/campus.svg':'campus.svg'};
const mimes={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'};
const hash=s=>createHash('sha256').update(s).digest();
function authorize(req){
  const key=process.env.T02_SERVICE_KEY;
  ensure(key&&timingSafeEqual(hash('Bearer '+key),hash(req.headers.authorization??'')),'服务凭据无效。','UNAUTHORIZED',401);
}
async function parse(req){
  ensure(/^application\/json\b/i.test(req.headers['content-type']??''),'请发送 JSON 请求。','UNSUPPORTED',415);
  const chunks=[];let size=0;
  for await(const bytes of req){ size+=bytes.length; ensure(size<=49152,'输入过长。','TOO_LARGE',413);chunks.push(bytes) }
  let data; try{ data=JSON.parse(Buffer.concat(chunks).toString('utf8')); }catch{}
  ensure(record(data),'请求格式错误。');
  return data;
}
export const server=createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('Referrer-Policy','no-referrer');
  const send=x=>res.end(JSON.stringify(x));
  try{
    const host=req.headers.host,port=server.address().port;
    ensure(['127.0.0.1:'+port,'localhost:'+port].includes(host)&&(!req.headers.origin||req.headers.origin==='http://'+host)&&(!req.headers['sec-fetch-site']||['none','same-origin'].includes(req.headers['sec-fetch-site'])),'仅限本机同源请求。','ORIGIN',403);
    const path=new URL(req.url,'http://'+host).pathname;
    if(req.method==='GET'&&path==='/health')return send({ok:true,order:15});
    if(req.method==='POST'&&path==='/v1/matches'){
      authorize(req); return send(await match(await parse(req)));
    }
    if(req.method==='GET'&&Object.hasOwn(files,path)){
      const name=files[path], bytes=await readFile(new URL('./public/'+name,import.meta.url));
      res.setHeader('Content-Type',mimes[name.split('.').at(-1)]+'; charset=utf-8');
      return res.end(bytes);
    }
    if(path.startsWith('/api/')&&['GET','POST'].includes(req.method)){
      let token=req.headers.cookie?.match(/(?:^|;\s*)tt15=([\w-]{36})(?:;|$)/)?.[1];
      let sid=token&&hash(token).toString('hex');
      if(!sid||!read('session',sid)){
        ensure(req.method==='GET'&&path==='/api/state','会话已过期，请刷新。','SIGN_IN',401);
        token=randomUUID();sid=hash(token).toString('hex');
        save('session',sid,{createdAt:new Date().toISOString()});
        res.setHeader('Set-Cookie','tt15='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800');
      }
      const abort=new AbortController();
      res.once('close',()=>{if(!res.writableEnded)abort.abort()});
      const {handle}=await import('./application.mjs');
      return send(await handle(req.method,path,req.method==='POST'?await parse(req):{},sid,abort.signal));
    }
    ensure(false,'接口不存在。','NOT_FOUND',404);
  }catch(e){
    res.statusCode=e.status??500;
    if(!e.status)console.error('[15]',e.code??e.name,e.stack?.split('\n')[1]?.trim());
    send({error:e.error??'INTERNAL',message:e.status?e.message:'暂时无法完成操作，请稍后重试。'});
  }
});
server.on('error',e=>{
  if(!process.env.PORT&&['EADDRINUSE','EACCES'].includes(e.code)&&port<65400){
    port=port===8015?8315:port+100;
    server.listen(port,'127.0.0.1');return;
  }
  console.error('启动失败，请检查指定端口。',e.code);process.exitCode=1;
});
server.once('listening',()=>console.log('豚豚互助 · 需求匹配  http://127.0.0.1:'+server.address().port));
server.listen(port,'127.0.0.1');
