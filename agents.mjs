// The order service enforces the envelope and permissions. Reasoning lives in each separate seat process.
import {senderOf,quote,hm,assert} from './domain.mjs';
import {profile,profiles} from './store.mjs';
import {call,sendPeer} from './network/fleet.mjs';
export {modelInfo} from './model.mjs';
const common=o=>({orderId:o.orderId,traceId:o.traceId,requester:senderOf(o)});
export function extract(o,text){
  return call(senderOf(o),'parse',{order:{...common(o),task:o.task,now:o.now},text});
}
export function suggest(o,signal){
  return call(senderOf(o),'compare',{...common(o),baseTask:o.baseTask,responses:o.responses,consensus:o.round===o.consensus?.round?o.consensus:null},signal);
}
function permitted(actor,o){
  return quote(profile(actor),o.baseTask,o.inviteTime,o.allowedPoints);
}
export const agents=new Map(profiles().map(p=>[p.agentId,{permitted:o=>permitted(p.agentId,o)}]));
export async function proposeAtPeer(o,a,original,signal){
  const data={...common(o),kind:'quote',baseTask:o.baseTask,allowedPoints:o.allowedPoints,
    inviteTime:o.inviteTime,to:a,round:o.round,revision:o.revision};
  const {item,pickup,publicPoint,deadline,points}=o.baseTask;
  const msg={role:'ROLE_USER',contextId:o.traceId,messageId:original.messageId,
    parts:[{text:pickup+'取'+item+'，'+hm(deadline)+' 前送到'+publicPoint+'，预算 '+points+' 积分。'},{data}]};
  const {answer,wire,text}=await sendPeer(senderOf(o),a,msg,signal);
  assert(answer?.agent===a&&wire.agent===a&&original.to===a,'BAD_PEER','报价来源不匹配',409);
  return {...answer,wire,text};
}
