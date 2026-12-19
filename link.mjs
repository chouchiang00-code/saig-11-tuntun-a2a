import { createHash } from 'node:crypto';
import { ensure, conflict, matchInput, rank, data, record } from './domain.mjs';
import { read, save } from './store.mjs';

const key=process.env.T02_SERVICE_KEY;
const url=process.env.T02_A2A_URL;
export const connected=Boolean(key&&url);
const extra=['V','W','X','Y','Z','AA','AB','AC','AD'].map((agentId,i)=>({
  agentId, acceptsInvites:true, distanceMeters:890+i*40,publicFreeMinutes:45-i,
  willingnessPct:59-i*2,mockCredit:81+(i%6)
}));
const people=data.candidates.concat(extra);
const same=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
export async function receipts(doc){
  ensure(connected,'联演回执未配置，触达统计尚未验证。','NOT_CONNECTED',503);
  let r;
  try {
    const base=new URL(url);
    ensure(['localhost','127.0.0.1','[::1]'].includes(base.hostname)&&base.protocol==='http:','只支持本机联演。');
    const resp=await fetch(new URL('/v1/orders/'+encodeURIComponent(doc.orderId)+'/rounds',base),{redirect:'error',headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(3500)});
    if(resp.ok) r=await resp.json();
  } catch {}
  ensure(r?.orderId===doc.orderId&&r.traceId===doc.traceId&&Array.isArray(r.rounds),'暂时无法核对 #11 回执，请检查订单和本地连接。','UNVERIFIED',503);
  const seen=new Set();
  return r.rounds.map(row=>{
    const ids=doc.rounds.find(x=>x.round===row?.round)?.candidates.map(c=>c.agentId);
    const valid=a=>Array.isArray(a)&&a.length<=3&&new Set(a).size===a.length&&a.every(id=>ids.includes(id));
    ensure(ids&&!seen.has(row.round)&&valid(row.recommended)&&same(row.recommended,ids)&&valid(row.sent)&&valid(row.received)
      &&row.received.every(id=>row.sent.includes(id))&&valid(row.timedOut)&&valid(row.cancelled??[])&&valid(row.confirmed)&&row.confirmed.length<=1
      &&row.confirmed.every(id=>row.received.includes(id))&&Array.isArray(row.replies)&&row.replies.every(x=>ids.includes(x?.agentId)&&/^[A-Z_]{1,25}$/.test(x.type)),
      '回执与本轮名单不一致，触达统计尚未验证。','INVALID_RECEIPT',502);
    seen.add(row.round);
    const {round,recommended,sent,received,timedOut,confirmed,replies}=row;
    return {round,recommended,sent,received,timedOut,confirmed,cancelled:row.cancelled??[],replies:replies.map(({agentId,type})=>({agentId,type}))};
  });
}
export function result(doc,s){
  return {traceId:doc.traceId,orderId:doc.orderId,round:s.round,candidates:s.candidates};
}
export async function match(body){
  const x=matchInput(body), {orderId,traceId,requester,round,revision,task}=x;
  const digest=createHash('sha256').update(JSON.stringify(x)).digest('hex');
  let doc=read('link',orderId)??{orderId,traceId,requester,rounds:[]};
  const old=doc.rounds.find(s=>s.round===round);
  if(old){conflict(old.digest===digest,'本轮名单已固定，不能变更条件或受众。');return result(doc,old)}
  conflict(doc.traceId===traceId&&doc.requester===requester&&doc.rounds.length+1===round,'追踪号、发起人或轮次不匹配。');
  const prior=doc.rounds.at(-1);
  const previous=doc.rounds.flatMap(s=>s.candidates.map(c=>c.agentId));
  if(prior){
    conflict(prior.candidates.length>0&&prior.revision<=revision&&previous.every(id=>x.contacted.includes(id)),'上一轮名单不完整，不能扩圈。');
    if(connected){
      const last=(await receipts(doc)).find(s=>s.round===prior.round);
      conflict(last&&!last.confirmed.length&&prior.candidates.every(({agentId:id})=>last.timedOut.includes(id)||last.cancelled.includes(id)||
        ['DECLINE','REJECT','TIMEOUT','EXPIRED','CANCELLED'].includes(last.replies.findLast(z=>z.agentId===id)?.type)),
        '仍有候选未明确结束，不能扩圈。');
    }
  }
  const table=rank(task,{...x,people});
  const candidates=table.ranked.slice(0,3).map(({agentId,reason,score})=>({agentId,reason,score:+score.toFixed(4)}));
  const s={round,revision,digest,candidates,createdAt:new Date().toISOString()};
  doc.rounds.push(s);
  try{ save('link',orderId,doc); }catch(e){
    const won=read('link',orderId)?.rounds.find(r=>r.round===round);
    if(won?.digest===digest)return result(doc,won);
    throw e;
  }
  return result(doc,s);
}
