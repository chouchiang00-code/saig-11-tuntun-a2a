import {assert,id,hash,equal,senderOf,isRequester} from './domain.mjs';
import {save,profiles,pending,markSent} from './store.mjs';
const connections={policy:process.env.T02_POLICY_URL,match:process.env.T02_MATCH_URL,credit:process.env.T02_CREDIT_URL};
const key=process.env.T02_SERVICE_KEY;
const titles={policy:'授权服务',match:'匹配服务',credit:'评价服务'};
export const status=Object.fromEntries(Object.entries(connections).map(([k,v])=>[k,v?'联演待验证':'本地']));
export const signature=()=>Object.fromEntries(Object.entries(connections).map(([k,v])=>[k,!!v]));
export function checkMode(o){
  assert(equal(o.connections,signature()),'MODE_CHANGED','请恢复创建本单时使用的服务配置，订单已暂停',409);
}
for(const v of Object.values(connections))if(v){
  const u=new URL(v);
  assert(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&u.origin===v,'BAD_SERVICE','联调服务必须使用本机 HTTP 地址，且不带路径');
}
async function request(k,path,payload,check){
  assert(key,'NO_SERVICE_KEY','联调未配置服务密钥，已暂停',503);
  try {
    const r=await fetch(connections[k]+path,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(Number(process.env.T02_SERVICE_TIMEOUT_MS)||6500)});
    const data=await r.json();
    if(!r.ok){
      status[k]='拒绝';
      const code=/^[A-Z0-9_]{1,50}$/.test(data.error)?data.error:'REMOTE_REJECTED';
      const error=Object.assign(new Error(titles[k]+'拒绝本次请求（'+code+'）'),{status:r.status,code});
      if(k==='policy'&&r.status===409&&['EXPIRED','NOT_APPROVED','STATUS_CONFLICT'].includes(code)&&data.status!=='CONSUMED'){
        error.reconfirm=true;
      }
      throw error;
    }
    assert(check(data),'INVALID_RECEIPT',titles[k]+'回执无效，未执行后续动作',502);
    status[k]='在线';return data;
  }catch(err){
    if(err.status)throw err;
    status[k]='失联';
    assert(false,'REMOTE_UNAVAILABLE',titles[k]+'连接中断，恢复后可重试',503);
  }
}
const context=o=>({traceId:o.traceId,orderId:o.orderId,revision:o.revision});
export const conditions=o=>({pickup:o.task.pickup,dropoff:o.task.publicPoint,deadline:o.task.deadline,points:o.task.points});
export function createPlan(o,purpose,audience){
  const requester=senderOf(o);
  const specs=purpose==='MATCH'?[[requester,'BUDGET',['MATCH']],[requester,'DISCLOSE_LOCATION',['MATCH']]]:
    purpose==='INVITE'?[[requester,'DISCLOSE_LOCATION',audience]]:
    purpose==='COMMIT'?[[requester,'MEET',[o.selected]],[o.selected,'MEET',[requester]]]:
    [[requester,'SPEND_POINTS',[o.locked]]];
  o.plan={actionId:id('act'),purpose,revision:o.revision,conditions:conditions(o),entries:specs.map(([owner,action,audience])=>({owner,action,audience,eventId:id('apr'),status:'REQUESTED'}))};
}
export async function decide(o,actor,decision='APPROVE'){
  checkMode(o);
  const p=o.plan;
  assert(p?.revision===o.revision&&equal(p.conditions,conditions(o)),'STALE_APPROVAL','约定已改，需重新确认',409);
  const mine=p.entries.filter(e=>e.owner===actor);
  assert(mine.length,'WRONG_OWNER','仅限本人处理',403);
  for (const e of mine) {
    const {eventId,owner,action,audience}=e;
    if(!e.approvalId){
      const params={eventId,...context(o),owner,action,purpose:p.purpose,audience,conditions:p.conditions,ttlSeconds:900};
      const r=connections.policy?await request('policy','/v1/approvals',params,d=>typeof d.approvalId==='string'&&['PENDING','APPROVED'].includes(d.status)&&Date.parse(d.expiresAt)>Date.now()):
        {approvalId:id('local'),status:'PENDING',expiresAt:new Date(Date.now()+900000).toISOString()};
      Object.assign(e,{approvalId:r.approvalId,status:r.status,expiresAt:r.expiresAt});
      save(o);
    }
    const target={APPROVE:'APPROVED',REJECT:'REJECTED',REVOKE:'REVOKED'}[decision];
    if(e.status===target)continue;
    if(Date.parse(e.expiresAt)<=Date.now())throw Object.assign(new Error('确认已过期，请重新确认'),{status:409,code:'EXPIRED_APPROVAL',reconfirm:true});
    if(connections.policy)await request('policy','/v1/approvals/'+encodeURIComponent(e.approvalId)+'/decision',{actor,decision,revision:o.revision},d=>d.approvalId===e.approvalId&&d.status===target);
    e.status=target;
    save(o);
  }
}
export async function consume(o){
  checkMode(o);
  const p=o.plan;
  assert(p?.revision===o.revision&&equal(p.conditions,conditions(o))&&p.entries.every(e=>e.status==='APPROVED'),'NOT_APPROVED','尚未取得本次操作所需的全部确认',409);
  const params={actionId:p.actionId,...context(o),purpose:p.purpose,conditions:p.conditions,approvals:p.entries.map(({approvalId,owner,action,audience})=>({approvalId,owner,action,audience}))};
  const digest=hash(params), prev=o.receipts.find(e=>e.result.actionId===p.actionId);
  if(prev){assert(prev.digest===digest,'ACTION_CONFLICT','核销编号冲突',409);return prev.result;}
  if(!connections.policy&&!p.entries.every(e=>Date.parse(e.expiresAt)>Date.now()))throw Object.assign(new Error('确认已过期，请重新确认'),{status:409,code:'EXPIRED_APPROVAL',reconfirm:true});
  const r=connections.policy?await request('policy','/v1/approvals/consume',params,d=>d.allowed===true&&d.actionId===p.actionId&&!!d.receiptId)
    :{actionId:p.actionId,receiptId:id('local'),allowed:true};
  const result={actionId:r.actionId,receiptId:r.receiptId,allowed:true};
  o.receipts.push({result,digest,purpose:p.purpose,revision:o.revision,conditions:p.conditions,approvals:p.entries});
  return result;
}
export async function match(o){
  checkMode(o);
  const requester=senderOf(o);
  const pool=profiles().filter(p=>!isRequester(p.agentId));
  const candidates=pool.map(p=>p.agentId);
  const {traceId,orderId}=o;
  const allowed=connections.policy?(await request('policy','/v1/contactable',{traceId,orderId,requester,purpose:'HELP',candidates},d=>Array.isArray(d.allowed)&&d.allowed.every(a=>candidates.includes(a)))).allowed:candidates;
  const contacted=o.rounds.flatMap(r=>r.sent);
  const eligible=[...new Set(allowed)].filter(x=>!contacted.includes(x));
  if(!eligible.length)return [];
  if(!connections.match){
    const campus=profiles();
    const tower=p=>Number(p.fictionalBuilding.match(/\d+$/)?.[0]??p.rank);
    const origin=tower(campus.find(p=>p.agentId===requester));
    return pool.filter(p=>eligible.includes(p.agentId)).map(p=>({agentId:p.agentId,distance:Math.abs(tower(p)-origin)}))
      .sort((a,b)=>a.distance-b.distance||a.agentId.localeCompare(b.agentId)).slice(0,3)
      .map(({agentId,distance})=>({agentId,reason:'模拟楼相距 '+distance+' 个街区 · 本单尚未联系'}));
  }
  const task={item:o.task.item,...conditions(o)};
  const r=await request('match','/v1/matches',{...context(o),round:o.round,requester,task,allowed,contacted},
    d=>d.orderId===o.orderId&&d.traceId===o.traceId&&d.round===o.round&&Array.isArray(d.candidates)&&d.candidates.length<=3&&new Set(d.candidates.map(c=>c.agentId)).size===d.candidates.length&&d.candidates.every(c=>eligible.includes(c.agentId)&&typeof c.reason==='string'));
  return r.candidates.map(c=>({agentId:c.agentId,reason:c.reason.slice(0,100)}));
}
export async function recheck(o,ids){
  const requester=senderOf(o);
  if(!connections.policy)return;
  const {traceId,orderId}=o;
  const result=await request('policy','/v1/contactable',{traceId,orderId,requester,purpose:'HELP',candidates:ids},d=>Array.isArray(d.allowed));
  assert(ids.every(x=>result.allowed.includes(x)),'AUDIENCE_CHANGED','可联系范围已变化，请重新匹配',409);
}
export async function flush(o){
  checkMode(o);
  for(const event of pending(o.orderId)){
    if(connections.credit)await request('credit','/v1/events',event,d=>d.ok===true&&d.eventId===event.eventId);
    markSent(event.eventId);
  }
}
