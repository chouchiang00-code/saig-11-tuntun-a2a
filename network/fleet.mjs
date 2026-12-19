import {fork} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {assert,fixture,campus,isRequester,twoRequesters} from '../domain.mjs';
import {dir,events,profile,profiles,studyPending,studyDelivered} from '../store.mjs';
import {attachFinalizer} from './finalize.mjs';
import {cardPath} from './a2a.mjs';

const entries=new Map(),pending=new Map();
const token=()=>randomBytes(32).toString('base64url');
const {append,...map}=campus;
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|WINDIR|PATH|PATHEXT|TEMP|TMP|USERPROFILE|LOCALAPPDATA|APPDATA|SAIG_API_KEY|T02_MODEL|T02_MODEL_MODE|T02_PYTHON|T02_SAIG_TOOLS|T02_MODEL_TIMEOUT_MS)$/i.test(k)));
env.T02_PUBLIC_CAMPUS=JSON.stringify({campus:map,fixture:{clock:fixture.clock,requester:fixture.requester}});
env.NODE_NO_WARNINGS='1';
const root=join(dir,twoRequesters?'dual-peers':'peers');
let stopping=false,started=false;
const problem=code=>Object.assign(Error('智能体正在恢复，请稍后重试'),{status:503,code});
export function alive(a){
  const s=entries.get(a);
  return !!s?.ready&&s.child.connected&&Date.now()-s.last<21000;
}
export function call(a,op,body={},signal,ms=75000){
  const seat=entries.get(a);
  if(!alive(a))return Promise.reject(problem('PEER_UNAVAILABLE'));
  if(signal?.aborted)return Promise.reject(problem('CANCELLED'));
  const child=seat.child,id=randomUUID();
  return new Promise((resolve,reject)=>{
    function done(err,data){
      if(!pending.delete(id))return;
      clearTimeout(timer);signal?.removeEventListener('abort',cancel);
      if(err)reject(err);else resolve(data);
    }
    function cancel(){
      if(child.connected)child.send({id,op:'abort'},()=>{});
      done(problem(signal?.aborted?'CANCELLED':'PEER_TIMEOUT'));
    }
    const timer=setTimeout(cancel,ms);
    pending.set(id,{child,done});
    signal?.addEventListener('abort',cancel,{once:true});
    child.send({op,id,body},err=>{if(err)done(problem('PEER_DISCONNECTED'))});
  });
}
function boot(seat){
  if(stopping)return;
  const actor=seat.actor;
  const child=fork(new URL('./worker.mjs',import.meta.url),[],{
    stdio:['ignore','ignore','pipe','ipc'],windowsHide:true,env,execArgv:['--no-warnings','--max-old-space-size=48']
  });
  seat.child=child;seat.ready=false;
  const timer=setTimeout(()=>{if(!seat.ready&&!child.killed)child.kill()},16000);
  child.stderr.on('data',()=>{}); // Never copy an input or a local credential into logs.
  child.on('error',()=>{seat.reason='PROCESS_ERROR'});
  child.on('message',m=>{
    if(seat.child!==child)return;
    if(m.event==='ready'||m.event==='heartbeat'){
      if(m.data.actor!==actor||m.data.pid!==child.pid)return;
      seat.last=Date.now();seat.info=m.data;seat.port=m.data.port;
      if(m.event==='ready'){
        clearTimeout(timer);seat.ready=true;seat.reason=null;
        if(started){
          events.emit('peer-up',actor);events.emit('tick',null);void drain();
          if(profile(actor).version!==seat.initialVersion)void syncProfile(profile(actor)).catch(()=>{});
        }
      }
    }else if(m.event==='received'&&m.actor===actor)events.emit('peer-received',m);
    else if(m.event==='peer-task'&&m.agent===actor)events.emit('peer-task',m);
    else if(m.event==='start-error')seat.reason=m.code;
    else {
      const job=pending.get(m.id);
      if(job?.child===child)job.done(m.error?Object.assign(Error(m.error.message),m.error):null,m.result);
    }
  });
  child.once('exit',()=>{
    clearTimeout(timer);seat.ready=false;seat.restarts++;
    for(const job of pending.values())if(job.child===child)job.done(problem('PEER_DISCONNECTED'));
    if(!stopping){
      if(started)events.emit('tick',null);
      const ms=seat.planned?40:Math.min(9000,220*(2**Math.min(seat.restarts-1,5)));
      seat.planned=false;setTimeout(()=>boot(seat),ms).unref();
    }
  });
  const p=profile(actor);seat.initialVersion=p.version;
  child.send({op:'init',body:{profile:p,dir:join(root,actor),auth:seat.auth,port:seat.port||0}},()=>{});
}
export function snapshot(){
  return [...entries.values()].map(s=>{
    const up=alive(s.actor),x=up?s.info:{};
    const endpoint=up?'http://127.0.0.1:'+s.port:null;
    return {agent:s.actor,pid:x.pid||null,port:endpoint?s.port:null,card:endpoint?endpoint+cardPath:null,ready:up,
      boot:x.boot,restarts:s.restarts,episodes:x.episodes??null,tasks:x.tasks??null,queue:x.pending??0};
  });
}
async function waitFor(seats,timeout=22000){
  const limit=Date.now()+timeout;
  while(!seats.every(s=>alive(s.actor))){
    if(Date.now()>limit)throw problem('WORKER_START_FAILED');
    await delay(55);
  }
}
const runAll=()=>[...entries.values()];
export async function startFleet(){
  attachFinalizer(sendPeer);
  const people=profiles();
  const senders=people.filter(p=>isRequester(p.agentId));
  for(const p of people)entries.set(p.agentId,{actor:p.agentId,restarts:0,auth:Object.fromEntries(senders.map(s=>[s.agentId,token()]))});
  const seats=runAll();
  for(let i=0;i<seats.length;i+=7){
    const batch=seats.slice(i,i+7);for(const s of batch)boot(s);
    await waitFor(batch);
  }
  started=true;
  await drain();
  setInterval(()=>{
    for(const s of runAll())if(s.ready&&!alive(s.actor)&&!s.child.killed)s.child.kill();
    void drain();
  },5000).unref();
}
export function syncProfile(p){return call(p.agentId,'update',p)}
export async function restartSeat(actor){
  const seat=entries.get(actor);
  assert(seat&&alive(actor),'OFFLINE','进程正在恢复，请稍候',409);
  assert(!seat.planned,'RESTARTING','请等待上次重启完成',409);
  const before=seat.child.pid;
  seat.planned=true;seat.ready=false;
  seat.child.kill();
  await waitFor([seat]);
  return {before,after:seat.child.pid,restarts:seat.restarts,episodes:seat.info.episodes};
}
export async function issueToken(a){
  const credential=token(),until=Date.now()+3600000;
  await call(a,'client',{token:credential,clientId:randomUUID(),until});
  const base='http://127.0.0.1:'+entries.get(a).port;
  return {base,card:base+cardPath,token:credential,expiresAt:new Date(until).toISOString()};
}
export function sendPeer(from,to,message,signal){
  const seat=entries.get(to);
  assert(seat?.auth[from]&&alive(to),'PEER_UNAVAILABLE','对方进程正在恢复',503);
  return call(from,'send',{peer:{agent:to,port:seat.port,token:seat.auth[from]},message},signal);
}
let busy,dirty;
export async function drain(){
  dirty=true;
  if(!started||stopping)return;
  if(busy)return busy;
  busy=(async()=>{
    do{
      dirty=false;const rows=studyPending();
      for(const row of rows){
        if(!alive(row.agent))continue;
        try{
          const result=await call(row.agent,'learn',row,null,5000);
          if(['applied','duplicate','paused'].includes(result))studyDelivered(row.key);
        }catch{}
      }
    }while(dirty&&!stopping);
  })().finally(()=>{busy=null});
  return busy;
}
events.on('tick',oid=>{if(oid&&started)void drain()});
export async function stopFleet(){
  stopping=true;
  await Promise.all(runAll().map(async s=>{
    const c=s.child;
    if(c?.connected){
      const done=once(c,'exit').catch(()=>{});c.disconnect();
      await Promise.race([done,delay(1700)]);
      if(c.exitCode==null&&!c.signalCode)c.kill();
    }
  }));
}
process.once('exit',()=>{stopping=true;for(const s of entries.values())if(s.child?.connected)s.child.kill()});
