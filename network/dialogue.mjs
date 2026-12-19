import {finalWires,order,profile,save,serial} from '../store.mjs';
import {assert,id,equal,senderOf,isRequester} from '../domain.mjs';
import {alive,call,sendPeer} from './fleet.mjs';
import {allowedOffer,checkGuidance,checkWords} from './terms.mjs';

const controls=new Map();
export const openTalk=o=>o.talk?.state==='running';
const channel=(o,peer)=>o.channels?.findLast(x=>x.agent===peer&&x.round===o.round);
const transcript=(o,peer)=>o.speech?.filter(x=>x.round===o.round&&x.peer===peer)??[];
function line(o,peer,fields){
  o.speech??=[];
  const row={id:id('line'),at:new Date().toISOString(),peer,round:o.round,revision:o.revision,...fields};
  o.speech.push(row);
  return row;
}
export function capture(o,a,r){
  o.channels??=[];
  o.channels.push({...r.wire,round:o.round,revision:o.revision});
  if(r.words&&r.trace?.source==='live')line(o,a,{turn:0,actor:a,to:senderOf(o),move:r.type==='COUNTER'?'还价':'可行',
    text:r.words,offer:r.options[0],callId:r.trace.callId,elapsedMs:r.trace.elapsedMs,taskId:r.wire.taskId,
    messageId:r.wire.toMessage,replyTo:r.wire.fromMessage,source:'live'});
}
export function autoRequest(o,b){
  const count=b.autoTalk??0;
  assert(Number.isInteger(count)&&count>=0&&count<=4,'BAD_TURNS','自动续谈上限为四个来回');
  if(count)o.autoTalk={round:o.round,max:count,guidance:checkGuidance(b.guidance??'')};
}
export function begin(o,b){
  const a=b.agentId,n=b.turns??2,r=o.responses[a];
  assert(!openTalk(o),'BUSY','上次对话尚未结束',409);
  assert(Number.isInteger(n)&&n>=1&&n<=4,'BAD_TURNS','请选择一至四个来回');
  assert(r?.options?.length&&r.profileVersion===profile(a)?.version&&channel(o,a),'NO_TARGET','请选择本轮有报价的在线智能体',409);
  assert(profile(a).mode==='auto'&&alive(a)&&alive(senderOf(o)),'OFFLINE','双方需要处于自动协商状态',409);
  assert(transcript(o,a).length<40,'TALK_LIMIT','本次对话已达上限，请查看现有提案');
  delete o.autoTalk;delete o.consensus;o.suggestion=null;
  o.talk={id:id('conversation'),peer:a,state:'running',round:o.round,revision:o.revision,
    profileVersion:r.profileVersion,turn:0,max:n,guidance:checkGuidance(b.guidance??''),phase:'发起方思考',startedAt:new Date().toISOString()};
}
export function stopTalk(o,reason='主人已暂停'){
  delete o.autoTalk;
  if(!openTalk(o))return;
  o.talk.state='stopped';o.talk.phase=reason;
  controls.get(o.talk.id)?.abort();
}
export function prepare(o){
  if(o.autoTalk?.round===o.round&&o.stage==='NEGOTIATING'){
    const target=Object.values(o.responses).filter(v=>v.type==='COUNTER'&&v.options.length&&channel(o,v.agentId)).sort((a,b)=>a.agentId.localeCompare(b.agentId))[0];
    const b=o.autoTalk;delete o.autoTalk;
    if(target)begin(o,{agentId:target.agentId,turns:b.max,guidance:b.guidance});
  }
}
const still=(o,t)=>o.stage==='NEGOTIATING'&&openTalk(o)&&o.talk.id===t.id&&o.revision===t.revision&&o.round===t.round&&o.responses[t.peer]?.options?.length&&profile(t.peer).version===t.profileVersion;
const desc=(o,t,lines)=>({orderId:o.orderId,traceId:o.traceId,requester:senderOf(o),other:t.peer,inviteTime:o.inviteTime,baseTask:o.baseTask,
  allowedPoints:o.allowedPoints,options:o.responses[t.peer].options,lines,guidance:t.guidance});
function setFinal(o,state,phase){o.talk.state=state;o.talk.phase=phase;o.talk.endedAt=new Date().toISOString()}
const failed=(o,trace)=>{
  setFinal(o,'paused','模型未返回有效内容，本轮未代写对话');
  o.talk.reason=trace?.reason||'NO_VALID_REPLY';
};
const publicPhrase=x=>({text:x.text,actor:x.actor,move:x.move,offer:x.offer});
function record(o,trace){if(trace&&!o.traces.some(v=>v.callId===trace.callId))o.traces.push(trace)}
async function loop(oid,t,signal){
  const peer=t.peer;
  while(!signal.aborted){
    let snap=order(oid);
    if(!still(snap,t))return;
    const a=senderOf(snap),task=channel(snap,peer);
    const history=transcript(snap,peer),last=history.at(-1);
    let askLine=last?.actor===a&&last.conversation===t.id&&snap.talk.phase==='等待对方回复'?last:null;
    if(!askLine){
      const r=await call(a,'ask',desc(snap,t,history.map(publicPhrase)),signal);
      askLine=await serial(oid,()=>{
        const o=order(oid);
        if(!still(o,t)||signal.aborted)return;
        record(o,r.trace);
        if(!r.data){failed(o,r.trace);save(o);return}
        const entry=line(o,peer,{...r.data,actor:a,to:peer,conversation:t.id,turn:o.talk.turn+1,taskId:task.taskId,source:r.trace.source,
          elapsedMs:r.trace.elapsedMs,callId:r.trace.callId,messageId:id('utterance'),replyTo:last?.messageId||task.toMessage});
        o.talk.phase='等待对方回复';save(o);return entry;
      });
    }
    if(!askLine||signal.aborted)return;
    const payload={kind:'talk',orderId:oid,line:publicPhrase(askLine)};
    const message={role:'ROLE_USER',messageId:askLine.messageId,contextId:snap.traceId,taskId:task.taskId,parts:[{text:askLine.text},{data:payload}]};
    const r=await sendPeer(a,peer,message,signal);
    const more=await serial(oid,()=>{
      const o=order(oid);
      if(!still(o,t)||signal.aborted)return false;
      const {line:answer,trace,agent,profileVersion}=r.answer||{};
      assert(agent===peer&&profileVersion===t.profileVersion,'STALE_OFFER','本人策略已变更',409);
      record(o,trace);
      o.channels.push({...r.wire,round:o.round,revision:o.revision});
      if(!answer||trace?.source!=='live'||answer.text!==r.text||!checkWords(answer.text)){
        failed(o,trace);save(o);return false;
      }
      const offer=answer.offer,refusing=answer.move==='退出';
      assert(refusing?offer===null:allowedOffer(profile(peer),o,offer),'BAD_OFFER','对方提案未通过路线校验');
      const entry=line(o,peer,{...answer,actor:peer,to:a,conversation:t.id,turn:++o.talk.turn,source:'live',
        callId:trace.callId,elapsedMs:trace.elapsedMs,taskId:task.taskId,messageId:r.wire.toMessage,replyTo:askLine.messageId});
      const response=o.responses[peer];
      if(refusing){
        response.options=[];response.type='DECLINE';response.source='实时谈判';
        o.rounds.at(-1).replies.push({agentId:peer,type:'DECLINE'});
        setFinal(o,'ended','对方决定退出，保留其他同学的方案');
      }else{
        if(!response.options.some(v=>equal(v,offer)))response.options.push(offer);
        response.latest=response.options.findIndex(v=>equal(v,offer));
        response.source='实时谈判';
        entry.optionIndex=response.latest;
        if(answer.move==='送审'&&equal(offer,askLine.offer)){
          o.consensus={peer,index:response.latest,round:o.round,revision:o.revision};
          setFinal(o,'ready','双方提议一致，等待主人决定');
        }
        else if(o.talk.turn>=o.talk.max)setFinal(o,'ready','本轮讨论完成，可以继续追问或选方案');
        else o.talk.phase='发起方思考';
      }
      o.suggestion=null;
      save(o);
      return openTalk(o);
    });
    if(!more)break;
  }
}
export function drive(oid,dispatch){
  const o=order(oid),t=o.talk;
  if(!openTalk(o)||controls.has(t.id))return;
  const controller=new AbortController();
  controls.set(t.id,controller);
  loop(oid,t,controller.signal).catch(e=>serial(oid,()=>{
    const current=order(oid);
    if(current.talk?.id===t.id&&openTalk(current)){
      setFinal(current,'paused','对话中断，可在恢复后重新追问');
      current.talk.reason=e.code||'UNAVAILABLE';save(current);
    }
  })).finally(()=>{controls.delete(t.id);dispatch(oid)});
}
export function visibleTalk(o,actor,full){
  const permit=x=>full||x.peer===actor;
  const speech=(o.speech||[]).filter(permit);
  const channels=[...(o.channels||[]),...finalWires(o.orderId)].filter(x=>full||x.agent===actor);
  const talk=o.talk&&permit(o.talk)?{...o.talk}:null;
  // Owner hints are not made public. Only the actual sent words are public.
  if(talk&&actor!==senderOf(o))delete talk.guidance;
  return {speech,channels,talk};
}
