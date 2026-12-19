import {assert,senderOf,isRequester,id,hash,envelope,validateReply,equal,rankOptions,later} from './domain.mjs';
import {alive} from './network/fleet.mjs';
import {capture,prepare,drive,openTalk,stopTalk} from './network/dialogue.mjs';
import {agents,suggest,proposeAtPeer} from './agents.mjs';
import {order,serial,packet,save,profile,events} from './store.mjs';

export const current=o=>o.rounds.at(-1);
export function note(o,label,actor='服务',detail=''){
  o.timeline.push({id:id('evt'),label,actor,detail,at:o.now,revision:o.revision,round:o.round,elapsedMs:Date.now()-o.started});
}
export function publish(o,msg,status='PROCESSED',source='规则',callId=null){
  const elapsedMs=Date.now()-o.started;
  const entry={msg,status,source,callId,elapsedMs,steps:[{status:'SENT',elapsedMs}]};
  o.messages.push(entry);
  if(status!=='SENT')update(o,entry,status);
  return entry;
}
function update(o,entry,status){
  const elapsedMs=Date.now()-o.started;
  if(!entry.steps.some(x=>x.status==='RECEIVED')&&status!=='REJECTED')entry.steps.push({status:'RECEIVED',elapsedMs});
  if(status!=='RECEIVED')entry.steps.push({status,elapsedMs});
  entry.status=status;
}
export const requests=o=>o.messages.filter(e=>e.msg.type==='REQUEST'&&e.msg.round===o.round);
export const inviteOf=(o,actor)=>requests(o).find(e=>e.msg.to===actor);
export const sourceLabel=trace=>({live:'实时模型',test:'测试替身',fallback:'规则降级',cached:'缓存命中',replay:'历史回放'})[trace?.source]??'本地规则';
export function reserve(o){
  const r=current(o);
  r.status='OPEN';
  o.stage='NEGOTIATING';o.inviteTime=o.now;o.expiresAt=later(o.now,3);
  o.invitationExpiresMs=Date.now()+180000;
  o.baseTask={...o.task};
  for(const a of r.recommended){
    r.sent.push(a);
    publish(o,envelope(o,senderOf(o),a,'REQUEST',{...o.task,binding:false,allowedPoints:o.allowedPoints}),'SENT');
  }
  note(o,'同时邀请 '+r.sent.join('、'),senderOf(o),'已按本轮名单发送，报价不会自动成交');
}
const workers=new Map();
events.on('peer-received',({oid,actor,mid})=>{
  serial(oid,()=>{
    const fresh=order(oid);
    if(inviteOf(fresh,actor)?.msg.messageId===mid)receive(fresh,actor);
  }).catch(()=>{});
});
export function resumePeer(o,a){
  if(o.stage==='NEGOTIATING'&&(o.requester===a||requests(o).some(e=>e.msg.to===a)))dispatch(o.orderId);
}
export function invitationDeadline(o){
  return o.invitationExpiresMs??(o.started+(requests(o)[0]?.elapsedMs||0)+180000);
}
export function waiting(o){
  return o.stage==='NEGOTIATING'&&requests(o).some(entry=>['SENT','RECEIVED'].includes(entry.status));
}
const timers=new Map();
export function scheduleExpiry(o){
  const oid=o.orderId;
  clearTimeout(timers.get(oid));timers.delete(oid);
  if(!waiting(o))return;
  const delay=Math.max(0,invitationDeadline(o)-Date.now());
  const timer=setTimeout(()=>{
    timers.delete(oid);
    serial(oid,()=>{
      const fresh=order(oid);
      if(!waiting(fresh))return;
      if(invitationDeadline(fresh)>Date.now())return scheduleExpiry(fresh);
      if(fresh.now<fresh.expiresAt)fresh.now=fresh.expiresAt;
      expire(fresh);
      note(fresh,'本轮实际等待满 180 秒','服务','仅结束未回复的邀请，已有报价仍可选择');
      save(fresh);dispatch(oid);
    }).catch(err=>console.warn('[邀请到期]',err.code||err.name));
  },delay);
  timer.unref();timers.set(oid,timer);
}
events.on('tick',oid=>{if(oid)scheduleExpiry(order(oid));});
function active(o,entry){return o.stage==='NEGOTIATING'&&entry&&['SENT','RECEIVED'].includes(entry.status)&&entry.msg.revision===o.revision&&entry.msg.expiresAt>o.now&&Date.now()<invitationDeadline(o);}
export function receive(o,a){
  const entry=inviteOf(o,a);
  if(!active(o,entry)||profile(a).mode==='offline')return null;
  if(entry.status==='SENT'){
    current(o).received.push(a);
    update(o,entry,'RECEIVED');
    save(o);
  }
  return entry;
}
export function recordReply(o,a,msg,source,trace=null){
  const entry=inviteOf(o,a);
  assert(entry?.status==='RECEIVED','NOT_RECEIVED','收件箱尚未收到本次邀请',409);
  assert(Date.now()<invitationDeadline(o),'EXPIRED','本轮等待已到期',409);
  validateReply(o,msg,a,entry.msg,agents.get(a).permitted(o));
  if(trace)o.traces.push(trace);
  const {type,payload:{options}}=msg;
  update(o,entry,'PROCESSED');
  publish(o,msg,'PROCESSED',source,trace?.callId);
  o.responses[a]={agentId:a,type,options,source,profileVersion:profile(a).version,messageId:msg.messageId};
  current(o).replies.push({agentId:a,type});
  note(o,({DECLINE:'本次不方便',COUNTER:'提出了可选调整',AVAILABLE:'原条件可行，待主人确认'})[type],a);
  o.suggestion=null;
}
export async function externalReply(actor,m){
  assert(m&&typeof m==='object'&&typeof m.orderId==='string','MISSING_FIELD','缺少字段 orderId');
  return serial(m.orderId,()=>{
    assert(!isRequester(actor)&&actor!=='observer'&&m.from===actor,'SENDER_MISMATCH','不可代替他人回复',403);
    const prior=typeof m.messageId==='string'&&packet(m.messageId);
    if(prior){
      assert(prior.digest===hash(m),'IDEMPOTENCY_CONFLICT','重复编号的内容不一致',409);
      return {messageId:m.messageId,accepted:true,duplicate:true};
    }
    const o=order(m.orderId);
    try{recordReply(o,actor,m,'独立客户端');}catch(err){
      if(inviteOf(o,actor)) {note(o,'拒绝无效回复',actor,err.code); save(o);}
      throw err;
    }
    save(o);
    dispatch(o.orderId);
    return {messageId:m.messageId,accepted:true,duplicate:false};
  });
}
function worker(key,fn){
  if(workers.has(key))return;
  const c=new AbortController();
  workers.set(key,c);
  Promise.resolve().then(()=>fn(c.signal)).catch(e=>console.warn('[收件箱]',e.code||e.name)).finally(()=>workers.delete(key));
}
export function outstanding(o){
  const r=current(o);
  if(!r||r.round!==o.round||r.status==='CANCELLED')return [];
  return r.sent.filter(a=>!r.timedOut.includes(a)&&o.responses[a]?.type!=='DECLINE'&&!r.cancelled?.includes(a));
}
export function withdraw(o,except=null){
  const r=current(o),remaining=outstanding(o);
  if(!r||r.round!==o.round||r.status==='CANCELLED')return;
  r.cancelled??=[];
  for(const entry of requests(o)){
    const {to,messageId}=entry.msg;
    if(['SENT','RECEIVED'].includes(entry.status))update(o,entry,'REJECTED');
    if(to===except||(!except&&!remaining.includes(to)))continue;
    if(!o.messages.some(e=>e.msg.type==='WITHDRAW'&&e.msg.replyTo===messageId&&e.msg.payload.reason!=='REVOKED')){
      publish(o,envelope(o,senderOf(o),to,'WITHDRAW',{reason:except?'ASSIGNED':'CLOSED'},messageId),profile(to).mode==='offline'?'SENT':'PROCESSED');
    }
    if(!except){
      r.replies.push({agentId:to,type:'CANCELLED'});
      r.cancelled.push(to);
    }
  }
  r.status=except?'COMMITTED':'CANCELLED';
  if(!except&&r.sent.length)note(o,'已结束第 '+r.round+' 轮',senderOf(o),r.cancelled.length?'撤回 '+r.cancelled.join('、')+' 的邀请，原提案失效':'本轮所有邀请已拒绝或超时');
  abort(o);
}
export function abort(o){
  stopTalk(o,'约定状态已变更');
  for(const [key,c] of workers)if(key.startsWith(o.orderId+'|'))c.abort();
}
export function expire(o){
  if(o.stage!=='NEGOTIATING'||o.now<o.expiresAt)return;
  for(const entry of requests(o)){
    if(!['SENT','RECEIVED'].includes(entry.status))continue;
    current(o).timedOut.push(entry.msg.to);
    update(o,entry,'REJECTED');
    note(o,'等待超时',entry.msg.to,'未计为有效报价');
  }
  abort(o);
}
export function dispatch(oid){
  setImmediate(()=>{
    const o=order(oid);
    if(o.stage!=='NEGOTIATING')return;
    const pending=requests(o).filter(e=>active(o,e));
    for(const entry of pending){
      const a=entry.msg.to;
      const p=profile(a);
      if(!alive(a)||!alive(senderOf(o))||p.mode==='offline'||(p.mode==='manual'&&entry.status==='RECEIVED'))continue;
      worker(oid+'|'+entry.msg.messageId,async signal=>{
        const snapshot=await serial(oid,()=>{
          const fresh=order(oid);
          const m=inviteOf(fresh,a);
          if(m?.msg.messageId!==entry.msg.messageId||!active(fresh,m))return;
          if(profile(a).mode==='manual'){receive(fresh,a);return}
          if(profile(a).mode==='auto')return fresh;
        });
        if(!snapshot)return;
        let r;
        try{r=await proposeAtPeer(snapshot,a,entry.msg,signal)}
        catch(e){
          if(!signal.aborted&&['PEER_DISCONNECTED','PEER_UNAVAILABLE','ECONNRESET','ECONNREFUSED','EPIPE'].includes(e.code)){
            setTimeout(()=>dispatch(oid),450).unref();
          }
          throw e;
        }
        await serial(oid,()=>{
          const n=order(oid),req=inviteOf(n,a);
          if(!active(n,req)||req.msg.messageId!==entry.msg.messageId||profile(a).version!==r.profileVersion||signal.aborted){
            if(r.trace){r.trace.decision='过期或已撤回，未采用';r.trace.usedBy='discard';n.traces.push(r.trace);}
            note(n,'旧回复已丢弃',a,'版本、策略或状态变化');save(n);return;
          }
          const m=envelope(n,a,senderOf(n),r.type,{options:r.options},req.msg.messageId);
          if(req.status==='SENT')receive(n,a);
          m.messageId=r.wire.toMessage;
          m.expiresAt=req.msg.expiresAt;
          recordReply(n,a,m,sourceLabel(r.trace),r.trace);
          capture(n,a,r);
          save(n);
        });
        dispatch(oid);
      });
    }
    if(openTalk(o)){drive(oid,dispatch);return}
    if(pending.length||o.suggestion||!rankOptions(o.responses,o.baseTask).length)return;
    const signature=q=>hash([q.revision,q.round,q.responses,q.talk?.id,q.talk?.state,q.consensus]);
    const snap=signature(o);
    worker(oid+'|compare|'+snap,async signal=>{
      const r=await suggest(o,signal);
      await serial(oid,()=>{
        const n=order(oid);
        if(signal.aborted||n.stage!=='NEGOTIATING'||openTalk(n)||signature(n)!==snap){
          if(r.trace){r.trace.decision='新版本或新回复，未采用';r.trace.usedBy='discard';n.traces.push(r.trace);save(n);}
          return;
        }
        n.suggestion={...r.choice,source:sourceLabel(r.trace)};
        if(r.trace)n.traces.push(r.trace);
        if(n.autoTalk)prepare(n);
        note(n,'已比较公开提案',senderOf(n),'建议选择 '+r.choice.agentId+' 的'+r.choice.publicPoint+'方案');save(n);
        if(openTalk(n))drive(oid,dispatch);
      });
    });
  });
}
