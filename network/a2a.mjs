// Agent2Agent 1.0, JSON-RPC binding. Only built-in modules are required on the server.
import {createServer,request as httpRequest} from 'node:http';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {sha} from './memory.mjs';

const now=()=>new Date().toISOString();
export const cardPath='/.well-known/agent-card.json';
export const rpcPath='/a2a';
const interrupted=s=>['TASK_STATE_INPUT_REQUIRED','TASK_STATE_AUTH_REQUIRED'].includes(s);
const running=s=>['TASK_STATE_SUBMITTED','TASK_STATE_WORKING'].includes(s);
const terminal=s=>!running(s)&&!interrupted(s);
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const idOK=s=>typeof s==='string'&&s.length>0&&s.length<=180&&!/[\x00-\x1f]/.test(s);
const fail=(code,message)=>{throw Object.assign(new Error(message),{rpc:code})};
const valid=(v,msg='Invalid parameters')=>{if(!v)fail(-32602,msg)};
const noTask=()=>fail(-32001,'Task not found');
function historyLength(n){valid(n===undefined||Number.isSafeInteger(n)&&n>=0,'Invalid historyLength');return n}

export const cardFor=(base,id)=>({
  name:'豚豚 '+id,description:'虚构校园互助。可询问公开路线、取送条件和积分建议。提议需双方另行确认。',
  version:'2.0.0',supportedInterfaces:[{url:base+rpcPath,protocolBinding:'JSONRPC',protocolVersion:'1.0'}],
  capabilities:{streaming:true,pushNotifications:false,extendedAgentCard:false},
  securitySchemes:{campus:{httpAuthSecurityScheme:{scheme:'Bearer',description:'Local demonstration client credential for this seat'}}},
  securityRequirements:[{schemes:{campus:{list:[]}}}],
  defaultInputModes:['text/plain','application/json'],defaultOutputModes:['text/plain','application/json'],
  skills:[{id:'campus-quote',name:'校园路线询价',description:'补齐校园任务条件并生成不具约束力的公开提案。',tags:['campus','quote'],examples:['从一食堂带一份热干面，12:20 前到图书馆南门，5 积分']},
  {id:'campus-dialogue',name:'续谈交接方案',description:'在同一 taskId 下继续讨论已有询价。不会代签、扣款或接单。',tags:['negotiation','follow-up']}]
});

function projection(t,h,artifacts=true){
  const {privateState,owner,history,...task}=t;
  if(h!==0&&history?.length)task.history=h===undefined?history:history.slice(-h);
  if(!artifacts)delete task.artifacts;
  return task;
}
function cleanInput(m){
  valid(obj(m)&&m.role==='ROLE_USER'&&idOK(m.messageId)&&Array.isArray(m.parts)&&m.parts.length>0&&m.parts.length<=6);
  valid(['contextId','taskId'].every(k=>m[k]===undefined||idOK(m[k])));
  const parts=m.parts.map(p=>{
    if(!obj(p)||['text','data','raw','url'].filter(k=>k in p).length!==1)fail(-32602,'Invalid part');
    if(typeof p.text==='string'&&(!p.mediaType||p.mediaType==='text/plain'))return {text:p.text};
    if(obj(p.data)&&(!p.mediaType||p.mediaType==='application/json'))return {data:p.data};
    fail(-32005,'Content type not supported');
  });
  return {role:'ROLE_USER',messageId:m.messageId,taskId:m.taskId,contextId:m.contextId,parts};
}
function status(state,message){return {state:'TASK_STATE_'+state,timestamp:now(),...(message?{message}:{})}}

export class TaskHost {
  constructor(db,execute,precheck,onStatus=()=>{}){
    this.onStatus=onStatus;
    this.db=db;this.execute=execute;this.precheck=precheck;
    this.events=new EventEmitter(); this.events.setMaxListeners(64);
    this.active=new Map();
    db.exec([
      'CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,owner TEXT NOT NULL, stamp TEXT NOT NULL, ctx TEXT NOT NULL, state TEXT NOT NULL, body TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS task_owner ON tasks(owner,stamp DESC,id DESC)',
      'CREATE TABLE IF NOT EXISTS sent(owner TEXT,mid TEXT,digest TEXT,tid TEXT,reply TEXT,PRIMARY KEY(owner,mid))'
    ].join(';'));
    // A crash cannot leave a task in WORKING forever. A completed reply is never regenerated.
    for(const row of db.prepare("SELECT body FROM tasks WHERE state IN ('TASK_STATE_WORKING','TASK_STATE_SUBMITTED')").all()){
      const t=JSON.parse(row.body);
      t.status=status('FAILED'); this.save(t);
    }
  }
  resumePending(){
    for(const row of this.db.prepare("SELECT body FROM tasks WHERE state='TASK_STATE_INPUT_REQUIRED' AND owner LIKE 'peer/%'").all()){
      this.onStatus(JSON.parse(row.body));
    }
  }
  get(owner,id){
    valid(idOK(id),'Invalid task ID');
    const r=this.db.prepare('SELECT body FROM tasks WHERE id=? AND owner=?').get(id,owner);
    if(!r)noTask();
    return JSON.parse(r.body);
  }
  save(t){
    this.db.prepare('INSERT OR REPLACE INTO tasks VALUES(?,?,?,?,?,?)').run(t.id,t.owner,t.status.timestamp,t.contextId,t.status.state,JSON.stringify(t));
  }
  count(){return this.db.prepare('SELECT count(*) n FROM tasks').get().n}
  list(owner,p){
    const h=historyLength(p.historyLength)??0;
    const n=p.pageSize??50;
    valid(Number.isInteger(n)&&n>=1&&n<=100,'Invalid pageSize');
    let filter='owner=?',args=[owner];
    if(p.contextId){valid(idOK(p.contextId));filter+=' AND ctx=?';args.push(p.contextId)}
    if(p.status){valid(/^TASK_STATE_(SUBMITTED|WORKING|COMPLETED|FAILED|CANCELED|INPUT_REQUIRED|REJECTED|AUTH_REQUIRED)$/.test(p.status));filter+=' AND state=?';args.push(p.status)}
    if(p.statusTimestampAfter){
      valid(typeof p.statusTimestampAfter==='string'&&Number.isFinite(Date.parse(p.statusTimestampAfter)));
      filter+=' AND stamp>?';args.push(new Date(p.statusTimestampAfter).toISOString());
    }
    valid(p.includeArtifacts===undefined||typeof p.includeArtifacts==='boolean');
    const totalSize=this.db.prepare('SELECT count(*) n FROM tasks WHERE '+filter).get(...args).n;
    const scope=sha(JSON.stringify([filter,args]));
    if(p.pageToken){
      let c;
      try{c=JSON.parse(Buffer.from(p.pageToken,'base64url').toString())}catch{}
      valid(c?.scope===scope&&idOK(c.stamp)&&idOK(c.id),'Invalid pageToken');
      filter+=' AND (stamp,id)<(?,?)';args.push(c.stamp,c.id);
    }
    const rows=this.db.prepare('SELECT stamp,id,body FROM tasks WHERE '+filter+' ORDER BY stamp DESC,id DESC LIMIT ?').all(...args,n+1);
    const next=rows.length>n?rows[n-1]:null;
    const nextPageToken=next?Buffer.from(JSON.stringify({scope,stamp:next.stamp,id:next.id})).toString('base64url'):'';
    return {tasks:rows.slice(0,n).map(r=>projection(JSON.parse(r.body),h,!!p.includeArtifacts)),totalSize,pageSize:n,nextPageToken};
  }
  cancel(owner,p){
    const t=this.get(owner,p.id);
    if(terminal(t.status.state))fail(-32002,'Task is not cancelable');
    const pending=this.active.get(t.id);
    pending?.controller.abort();
    t.status=status('CANCELED');this.save(t);
    this.events.emit(t.id,{statusUpdate:{taskId:t.id,contextId:t.contextId,status:t.status}});
    return projection(t);
  }
  async begin(principal,p,stream){
    const owner=principal.key;
    const cfg=p.configuration??{};
    valid(obj(cfg)&&(!('returnImmediately' in cfg)||typeof cfg.returnImmediately==='boolean'));
    if(cfg.taskPushNotificationConfig)fail(-32003,'Push notifications are not supported');
    if(cfg.acceptedOutputModes?.length&&(!Array.isArray(cfg.acceptedOutputModes)||!cfg.acceptedOutputModes.some(x=>['text/plain','application/json','*/*'].includes(x))))fail(-32005,'Unsupported response type');
    const h=historyLength(cfg.historyLength), m=cleanInput(p.message);
    const digest=sha(JSON.stringify(m));
    const old=this.db.prepare('SELECT * FROM sent WHERE owner=? AND mid=?').get(owner,m.messageId);
    if(old){
      valid(digest===old.digest,'Different content for this messageId');
      const pending=this.active.get(old.tid);
      if(!cfg.returnImmediately&&!stream&&pending)await pending.done;
      return {task:projection(old.reply?JSON.parse(old.reply):this.get(owner,old.tid),h)};
    }
    const t=m.taskId?this.get(owner,m.taskId):{id:randomUUID(),owner,contextId:m.contextId||randomUUID(),history:[]};
    if(m.taskId){
      valid(!m.contextId||m.contextId===t.contextId,'Task and context differ');
      if(terminal(t.status.state)||running(t.status.state))fail(-32004,'Task cannot receive another message in this state');
    }
    valid(t.history.length<64||principal.source&&m.parts.some(p=>p.data?.kind==='finish'),'Task turn limit reached');
    const clean=this.precheck(principal,m,t);
    if(!clean)fail(-32602,'Only fictional campus data is accepted');
    t.history.push({...clean,contextId:t.contextId,taskId:t.id});
    t.status=status('SUBMITTED');
    const initial=projection(t,h);
    this.db.exec('BEGIN IMMEDIATE');
    try{
      this.save(t);
      this.db.prepare('INSERT INTO sent VALUES(?,?,?,?,NULL)').run(owner,m.messageId,digest,t.id);
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e}
    const controller=new AbortController();
    const done=new Promise(resolve=>setImmediate(resolve)).then(async()=>{
      if(controller.signal.aborted)return;
      t.status=status('WORKING');this.save(t);
      this.events.emit(t.id,{statusUpdate:{taskId:t.id,contextId:t.contextId,status:t.status}});
      try{
        const r=await this.execute(principal,t,controller.signal);
        if(controller.signal.aborted)return;
        const message={role:'ROLE_AGENT',messageId:r.messageId||randomUUID(),contextId:t.contextId,taskId:t.id,parts:[{text:r.text},...(r.data?[{data:r.data}]:[])]};
        t.history.push(message);
        t.status=status(r.state,message);t.privateState=r.privateState||{};
        if(r.state==='COMPLETED'&&r.data){
          const artifact={artifactId:randomUUID(),name:'campus-proposal',parts:message.parts};
          t.artifacts=[artifact];
          this.events.emit(t.id,{artifactUpdate:{taskId:t.id,contextId:t.contextId,artifact,lastChunk:true}});
        }
      }catch(e){
        if(controller.signal.aborted)return;
        t.status=status('FAILED');
      }
      if(controller.signal.aborted)return;
      this.db.exec('BEGIN IMMEDIATE');
      try{
        this.save(t);
        this.db.prepare('UPDATE sent SET reply=? WHERE owner=? AND mid=?').run(JSON.stringify(projection(t)),owner,m.messageId);
        this.db.exec('COMMIT');
      }catch(e){this.db.exec('ROLLBACK');throw e}
      this.onStatus(t);
      this.events.emit(t.id,{statusUpdate:{taskId:t.id,contextId:t.contextId,status:t.status}});
    }).finally(()=>this.active.delete(t.id));
    this.active.set(t.id,{done,controller});
    if(stream||cfg.returnImmediately){done.catch(()=>{});return {task:initial}}
    await done;
    return {task:projection(this.get(owner,t.id),h)};
  }
  async run(principal,method,p){
    valid(obj(p));
    if(p.tenant)fail(-32004,'Tenancy is not supported');
    const owner=principal.key;
    switch(method){
      case 'SendMessage':case 'SendStreamingMessage':return this.begin(principal,p,method==='SendStreamingMessage');
      case 'GetTask':return projection(this.get(owner,p.id),historyLength(p.historyLength));
      case 'ListTasks':return this.list(owner,p);
      case 'CancelTask':return this.cancel(owner,p);
      case 'SubscribeToTask':{
        const t=this.get(owner,p.id);
        if(terminal(t.status.state))fail(-32004,'Cannot subscribe to a terminal task');
        return {task:projection(t)};
      }
      case 'GetExtendedAgentCard':fail(-32007,'No extended agent card configured');break;
      default:if(method.includes('PushNotification'))fail(-32003,'No push notifications');fail(-32601,'Method not found');
    }
  }
  stream(res,id,first){
    const tid=first.task.id;
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive'});
    const write=result=>!res.writableEnded&&res.write('data: '+JSON.stringify({jsonrpc:'2.0',id,result})+'\n\n');
    write(first);
    if(terminal(first.task.status.state))return res.end();
    const listener=v=>{
      write(v);
      if(v.statusUpdate&&terminal(v.statusUpdate.status.state))res.end();
    };
    this.events.on(tid,listener);
    const heartbeat=setInterval(()=>{if(!res.writableEnded)res.write(': alive\n\n')},12000);
    res.once('close',()=>{clearInterval(heartbeat);this.events.off(tid,listener)});
  }
}

const reasons={'-32001':'TASK_NOT_FOUND','-32002':'TASK_NOT_CANCELABLE','-32003':'PUSH_NOTIFICATION_NOT_SUPPORTED','-32004':'UNSUPPORTED_OPERATION','-32005':'CONTENT_TYPE_NOT_SUPPORTED','-32007':'EXTENDED_AGENT_CARD_NOT_CONFIGURED','-32009':'VERSION_NOT_SUPPORTED'};
export const sameToken=(x,y)=>typeof x==='string'&&typeof y==='string'&&x.length>=32&&Buffer.byteLength(x)===Buffer.byteLength(y)&&timingSafeEqual(Buffer.from(x),Buffer.from(y));
export function serve(host,actor,authorize){
  const server=createServer(async(req,res)=>{
    const base='http://127.0.0.1:'+req.socket.localPort;
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    const send=(value,code=200)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))};
    let id=null;
    try{
      if(req.headers.host!==base.slice(7)||req.headers.origin&&req.headers.origin!==base)return send({error:'LOCAL_ONLY'},403);
      const url=new URL(req.url,base);
      if(req.method==='GET'&&url.pathname===cardPath)return send(cardFor(base,actor));
      if(req.method!=='POST'||url.pathname!==rpcPath)return send({error:'NOT_FOUND'},404);
      const principal=authorize(req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]);
      if(!principal){res.setHeader('WWW-Authenticate','Bearer');return send({error:'UNAUTHORIZED'},401)}
      if(!(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))return send({error:'CONTENT_TYPE'},415);
      const parts=[];let n=0;
      for await(const buf of req){n+=buf.length;if(n>32768)return send({error:'TOO_LARGE'},413);parts.push(buf)}
      let body;try{body=JSON.parse(Buffer.concat(parts).toString())}catch{fail(-32700,'Invalid JSON payload')}
      if(!obj(body)||body.jsonrpc!=='2.0'||typeof body.method!=='string'||!(typeof body.id==='number'||idOK(body.id)))fail(-32600,'Invalid JSON-RPC request');
      id=body.id;
      const ver=req.headers['a2a-version']||url.searchParams.get('A2A-Version');
      if(ver!=='1.0')fail(-32009,'Use A2A-Version: 1.0');
      const result=await host.run(principal,body.method,body.params??{});
      if(['SendStreamingMessage','SubscribeToTask'].includes(body.method))return host.stream(res,id,result);
      send({jsonrpc:'2.0',id,result});
    }catch(e){
      const code=e.rpc||-32603;
      const error={code,message:e.rpc?e.message:'Internal error'};
      if(reasons[code])error.data=[{'@type':'type.googleapis.com/google.rpc.ErrorInfo',domain:'a2a-protocol.org',reason:reasons[code]}];
      if(!res.headersSent)send({jsonrpc:'2.0',id,error});else res.end();
    }
  });
  server.requestTimeout=12000;server.headersTimeout=10000;server.keepAliveTimeout=1500;
  return server;
}

// URLs always come from the parent registry. Discovery cannot redirect a token off the loopback origin.
export function localJSON(port,path,{body,token,signal}={}){
  return new Promise((resolve,reject)=>{
    const req=httpRequest({host:'127.0.0.1',port,path,method:body?'POST':'GET',signal,headers:{
      'A2A-Version':'1.0','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})
    }},res=>{
      const data=[];let size=0;
      res.on('data',b=>{if((size+=b.length)>400000)req.destroy(Error('TOO_LARGE'));else data.push(b)});
      res.on('error',reject);
      res.on('end',()=>{try{if(res.statusCode!==200)throw Error('PEER_'+res.statusCode);resolve(JSON.parse(Buffer.concat(data).toString()))}catch(e){reject(e)}});
    });
    req.setTimeout(60000,()=>req.destroy(Error('PEER_TIMEOUT')));
    req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
}
export async function toAgent({port,token,agent},message,signal){
  const card=await localJSON(port,cardPath,{signal});
  const peer=card.supportedInterfaces?.find(x=>x.protocolBinding==='JSONRPC'&&x.protocolVersion==='1.0');
  if(card.name!=='豚豚 '+agent||peer?.url!=='http://127.0.0.1:'+port+rpcPath)throw Error('CARD_MISMATCH');
  const body={jsonrpc:'2.0',method:'SendMessage',id:randomUUID(),params:{message,configuration:{historyLength:0}}};
  const t0=Date.now();
  const response=await localJSON(port,rpcPath,{token,signal,body});
  if(response.id!==body.id||response.error||!response.result?.task)throw Error('TASK_'+(response.error?.code??'UNAVAILABLE'));
  const t=response.result.task;
  if(t.contextId!==message.contextId||message.taskId&&message.taskId!==t.id||!t.status.message)throw Error('BAD_TASK_REPLY');
  const parts=t.status.message.parts;
  return {answer:parts.find(p=>p.data)?.data,text:parts.find(p=>p.text)?.text,wire:{taskId:t.id,contextId:t.contextId,requestId:body.id,fromMessage:message.messageId,toMessage:t.status.message.messageId,state:t.status.state,agent,port,protocol:'1.0',binding:'JSONRPC',elapsedMs:Date.now()-t0}};
}
