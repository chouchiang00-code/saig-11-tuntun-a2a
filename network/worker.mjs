// Exactly one seat lives in this process. Only its own profile, datastore and scoped credentials arrive over IPC.
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {Notebook,sha} from './memory.mjs';
import {serve,TaskHost,toAgent,sameToken} from './a2a.mjs';
import {extract,propose,suggest,ask,bargain} from './reason.mjs';
import {publicText,checkWords,checkGuidance} from './terms.mjs';
import {fixture,quote,missing,parseLocal,validateTask,campus,id,hm} from '../domain.mjs';

let profile,db,host,server,auth,actor,port,tail=Promise.resolve(),pending=0,boot;
const controllers=new Map(),guests=new Map();
const send=m=>{if(process.connected)process.send(m,()=>{})};
process.on('disconnect',()=>process.exit(0));
const stats=()=>({pid:process.pid,actor,port,boot,pending,episodes:db.count,tasks:host.count(),enabled:db.enabled});
function queue(fn){
  pending++;
  const job=tail.then(fn).finally(()=>{pending--});
  tail=job.catch(()=>{});
  return job;
}
function authorize(token){
  if(!token)return;
  for(const [source,key] of Object.entries(auth))if(sameToken(token,key))return {key:'peer/'+source,source};
  const user=guests.get(sha(token));
  if(user?.until>Date.now())return {key:user.subject};
}
function precheck(principal,m,t){
  if(principal.source){
    const data=m.parts.find(p=>p.data)?.data;
    if(!data||!['quote','talk','finish'].includes(data.kind))return;
    if(data.kind==='quote'){
      if(m.taskId||data.requester!==principal.source||data.traceId!==m.contextId||data.to!==actor||profile.mode!=='auto')return;
      try{
        validateTask(data.baseTask,data.inviteTime);
        if(!data.allowedPoints.includes(data.baseTask.publicPoint)||!data.allowedPoints.every(x=>Object.hasOwn(campus.destinations,x)))return;
      }catch{return}
    }else if(!m.taskId||t.privateState?.orderId!==data.orderId||t.privateState?.requester!==principal.source)return;
    return m;
  }
  // Outside clients may negotiate proposals in their own task but have no path to the order ledger.
  if(m.parts.length!==1)return;
  const part=m.parts[0];
  let text=part.text;
  if(part.data){
    const x=part.data;
    if(!Object.keys(x).every(k=>['item','pickup','publicPoint','deadline','points'].includes(k)))return;
    if(Object.values(x).some(v=>typeof v!=='string'&&!Number.isInteger(v)))return;
    text=[x.pickup,x.item,x.deadline,x.publicPoint,x.points?x.points+'积分':''].filter(Boolean).join(' ');
  }
  if(!publicText(text))return;
  try{checkGuidance(text)}catch{return}
  return {...m,parts:[{text}]};
}

async function external(t,signal){
  const prev=t.privateState||{};
  const content=t.history.at(-1).parts[0].text;
  if(/^(结束|结束询价|完成|结束协商|close)$/i.test(content.trim())){
    return {state:'COMPLETED',text:'询价已结束，未产生接单或支出。',data:{binding:false,options:prev.options??[]}};
  }
  const local=parseLocal(content,prev.task??{},fixture.clock);
  const task=local.task,need=missing(task);
  if(need.length)return {state:'INPUT_REQUIRED',text:'请补充'+need.map(k=>({item:'品名',pickup:'取餐点',publicPoint:'公共交接点',deadline:'送达时间',points:'积分'})[k]).join('、')+'。',data:{missing:need,binding:false},privateState:{task}};
  validateTask(task,fixture.clock);
  if(profile.mode!=='auto')return {state:'REJECTED',text:'当前未开放自动报价。',data:{binding:false}};
  const o={orderId:t.id,traceId:t.contextId,requester:'peer',baseTask:task,inviteTime:fixture.clock,
    allowedPoints:[...new Set([task.publicPoint,...(task.publicPoint.startsWith('图书馆')?campus.defaultAlternatives:[])])]};
  const p=quote(profile,task,o.inviteTime,o.allowedPoints);
  if(!p.options.length)return {state:'COMPLETED',text:'本次没有可行路线。',data:{type:'DECLINE',options:[],binding:false}};
  let words,source='rules',options=p.options;
  if(prev.options?.length){
    const lines=[...(prev.lines||[]),{actor:'peer',text:content}];
    const r=await bargain(profile,{...o,other:'peer',lines},db,signal);
    if(r.data){
      words=r.data.text;source=r.trace.source;
      if(!r.data.offer)return {state:'COMPLETED',text:words,data:{type:'DECLINE',options:[],binding:false,source}};
      options=[r.data.offer];
    }
  }else{
    const r=await propose(profile,o,db,signal);
    words=r.words;source=r.trace?.source??'rules';options=r.options;
  }
  const v=options[0];
  if(!words)words='按路线计算，可提议'+v.publicPoint+'、'+hm(v.eta)+'、'+v.points+' 积分。需主人另行确认。';
  const lines=[...(prev.lines||[]),{actor:'peer',text:content},{actor,text:words,offer:v}].slice(-10);
  return {state:'INPUT_REQUIRED',text:words,data:{source,binding:false,type:p.type,options},privateState:{task,options,lines}};
}

async function internal(principal,t,signal){
  const m=t.history.at(-1);
  const req=m.parts.find(p=>p.data).data;
  if(req.kind==='finish')return {state:'COMPLETED',text:'本次询价已结束。',data:{binding:false}};
  if(req.kind==='quote'){
    const p=profile;
    const reply=await propose(p,req,db,signal);
    const answer={...reply,agent:actor};
    const line={actor,text:reply.words,offer:reply.options[0],move:reply.type};
    return {state:reply.type==='DECLINE'?'COMPLETED':'INPUT_REQUIRED',text:reply.words||({DECLINE:'本轮无可行方案',AVAILABLE:'原条件可行，待主人确认',COUNTER:'可调整公开交接条件'}[reply.type]),
      data:answer,privateState:{...req,lines:[line],version:p.version}};
  }
  const prior=t.privateState;
  if(profile.version!==prior.version||profile.mode!=='auto'||!checkWords(req.line?.text)||req.line.actor!==principal.source)throw Error('CHANGED');
  const lines=[...prior.lines,req.line].slice(-11);
  const r=await bargain(profile,{...prior,other:principal.source,lines},db,signal);
  const newLine=r.data?{...r.data,actor}:null;
  return {state:newLine?.move==='退出'?'COMPLETED':'INPUT_REQUIRED',text:newLine?.text||'本轮模型未返回可用提案。',
    data:{agent:actor,profileVersion:profile.version,line:newLine,trace:r.trace,reason:r.reason||r.trace?.reason||''},
    privateState:{...prior,lines:newLine?[...lines,newLine]:lines}};
}

function execute(principal,t,signal){
  if(principal.source){
    const d=t.history.at(-1).parts.find(p=>p.data)?.data;
    if(d?.kind==='quote')send({event:'received',actor,oid:d.orderId,mid:t.history.at(-1).messageId});
  }
  return queue(()=>{
    if(signal.aborted)throw Error('CANCELLED');
    return principal.source?internal(principal,t,signal):external(t,signal);
  });
}

async function init(b){
  profile=b.profile; actor=profile.agentId;auth=b.auth;boot=new Date().toISOString();
  db=new Notebook(b.dir,actor);
  db.db.exec('CREATE TABLE IF NOT EXISTS outgoing(id TEXT PRIMARY KEY,peer TEXT,task TEXT,last_at TEXT)');
  host=new TaskHost(db.db,execute,precheck,t=>{
    if(!t.owner.startsWith('peer/'))return;
    const quote=t.history[0]?.parts.find(p=>p.data)?.data;
    if(quote?.kind!=='quote'||t.history.at(-2)?.parts.some(p=>p.data?.kind==='finish'))return;
    send({event:'peer-task',state:t.status.state,agent:actor,sender:quote.requester,round:quote.round,
      orderId:quote.orderId,taskId:t.id,contextId:t.contextId});
  });
  server=serve(host,actor,authorize);
  const listen=async desired=>{server.listen(desired,'127.0.0.1');await once(server,'listening')};
  try{await listen(b.port||0)}catch(e){if(b.port&&e.code==='EADDRINUSE')await listen(0);else throw e}
  port=server.address().port;
  send({event:'ready',data:stats()});
  host.resumePending();
  setInterval(()=>send({event:'heartbeat',data:stats()}),3500).unref();
}
async function handle(op,b,signal){
  switch(op){
    case 'update':profile=b;return {version:b.version};
    case 'client':{
      for(const [k,v] of guests)if(v.until<=Date.now())guests.delete(k);
      if(guests.size>=80)throw Error('CLIENT_LIMIT');
      guests.set(sha(b.token),{subject:'client/'+b.clientId,until:b.until});
      return {until:b.until};
    }
    case 'stats':return stats();
    case 'memory':return db.view();
    case 'learn':{const r=db.observe(b);send({event:'heartbeat',data:stats()});return r}
    case 'control':{const r=db.configure(b.action);send({event:'heartbeat',data:stats()});return r}
    case 'parse':return queue(()=>extract(b.order,b.text));
    case 'compare':return queue(()=>suggest(b,db,signal));
    case 'ask':return queue(()=>ask(profile,b,db,signal));
    case 'send':{
      // Multiple outbound conversations may await different peers simultaneously. Each inbound mailbox is serialized.
      const r=await toAgent(b.peer,b.message,signal);
      db.db.prepare('INSERT OR REPLACE INTO outgoing VALUES(?,?,?,?)').run(b.message.messageId,b.peer.agent,r.wire.taskId,new Date().toISOString());
      return r;
    }
    default:throw Error('BAD_COMMAND');
  }
}
process.on('message',async m=>{
  if(m.op==='init'){
    try{await init(m.body)}catch(e){send({event:'start-error',code:e.code||e.name});process.exit(1)}
    return;
  }
  if(m.op==='abort'){controllers.get(m.id)?.abort();return}
  const ctrl=new AbortController();
  controllers.set(m.id,ctrl);
  try{
    const result=await handle(m.op,m.body,ctrl.signal);
    send({id:m.id,result});
  }catch(e){
    send({id:m.id,error:{code:e.code||(/^(?:TASK_|PEER_|CARD_|BAD_TASK)/.test(e.message)?e.message:'AGENT_ERROR'),message:e.status?e.message:'本次智能体操作未完成',status:e.status||503}});
  }finally{controllers.delete(m.id)}
});
