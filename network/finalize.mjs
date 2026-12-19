// The receiving worker owns the durable task. It reports interrupted tasks again on boot,
// including a late quote whose caller lost the reply while withdrawing an invitation.
import {events,findOrder,saveFinalWire} from '../store.mjs';
import {senderOf} from '../domain.mjs';

const pending=new Map(), sending=new Set();
let deliver;

function inspect(entry){
  if(!deliver||sending.has(entry.taskId))return;
  const o=findOrder(entry.orderId);
  if(!o||senderOf(o)!==entry.sender||o.traceId!==entry.contextId)return;
  const round=o.rounds.find(r=>r.round===entry.round);
  if(!round?.sent.includes(entry.agent))return;
  const outstanding=round.status==='OPEN'&&o.round===entry.round&&!o.locked
    &&['NEGOTIATING','CONFIRMING','COMMITTING'].includes(o.stage)
    &&!round.cancelled?.includes(entry.agent)&&!round.timedOut.includes(entry.agent)
    &&o.responses[entry.agent]?.type!=='DECLINE';
  if(outstanding)return;
  const message={role:'ROLE_USER',taskId:entry.taskId,contextId:o.traceId,
    messageId:'end_'+entry.taskId,parts:[{data:{kind:'finish',orderId:o.orderId}}]};
  sending.add(entry.taskId);
  // No authority-bearing fields. This only closes the inquiry, even for the chosen helper.
  Promise.resolve().then(()=>deliver(entry.sender,entry.agent,message)).then(({wire})=>{
    if(wire.state!=='TASK_STATE_COMPLETED')return;
    saveFinalWire(o.orderId,{...wire,kind:'finish',round:entry.round,revision:o.revision});
    pending.delete(entry.taskId);
  }).catch(()=>{}).finally(()=>sending.delete(entry.taskId));
}
export function attachFinalizer(sendPeer){
  deliver=sendPeer;
  events.on('peer-task',entry=>{
    if(entry.state!=='TASK_STATE_INPUT_REQUIRED'){
      pending.delete(entry.taskId);return;
    }
    pending.set(entry.taskId,entry);
    inspect(entry);
  });
  events.on('tick',oid=>{
    for(const e of pending.values())if(!oid||e.orderId===oid)inspect(e);
  });
  setInterval(()=>{for(const e of pending.values())inspect(e)},4500).unref();
}
