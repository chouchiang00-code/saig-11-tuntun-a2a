import {randomUUID} from 'node:crypto';
import {rank, ids, checkTask, shortText, ensure, conflict, isClock, record, fields} from './domain.mjs';
import {understand, explain, gaps} from './understand.mjs';

const now=()=>new Date().toISOString();
const stages=(order,...allowed)=>conflict(allowed.includes(order.status),'当前进度不支持这个操作，请核对轮次。');
export const newOrder=()=>({
  orderId:'o15_'+randomUUID(),traceId:'t15_'+randomUUID(),revision:1,status:'draft',createdAt:now(),
  task:{preference:''},sources:[],traces:[],rounds:[],failures:[],overrides:{},offset:0
});
export const allContacts=o=>o.rounds.flatMap(r=>r.slots.map(s=>s.agentId));
export function sampleOrder(r){
  const o=newOrder();
  o.task={item:r.item,kind:/饭|面|水|浆/.test(r.item)?'餐饮':/资料|书|海报/.test(r.item)?'资料':'物品',
    pickup:r.pickup,dropoff:r.publicPoint,deadline:r.deadline.slice(11,16),points:r.points,preference:''};
  o.sources.push('从'+r.pickup+'取'+r.item+'，'+o.task.deadline+' 前送到'+r.publicPoint+'，'+r.points+' 积分。');
  o.sample=r.requestId;
  return o;
}
function cleanTask(t){
  checkTask(t,true);
  ensure(isClock(t.deadline),'仅支持 24 小时制 HH:mm。');
  ensure(!t.preference||shortText(t.preference,48),'请填写简短的公开偏好。');
  ensure(['餐饮','资料','物品','其他'].includes(t.kind),'请确认需求类别。');
  return {...Object.fromEntries(fields.map(k=>[k,t[k]])),kind:t.kind,preference:t.preference||''};
}
function fail(o,reason){
  o.status='failed'; o.failure=reason;
  o.failures.push({at:now(),reason,rounds:o.rounds.length,revision:o.revision,task:{...o.task}});
}
export function rankOrder(o){
  return rank(o.task,{contacted:allContacts(o),overrides:o.overrides,offset:o.offset});
}
function difference(before,after){
  if(!before)return [];
  const ids=[...new Set([before,after].flatMap(t=>t.ranked.slice(0,3).map(x=>x.agentId)))];
  return ids.map(id=>{
    const prev=before.ranked.findIndex(x=>x.agentId===id),next=after.ranked.findIndex(x=>x.agentId===id);
    const p=before.ranked[prev],n=after.ranked[next];
    if(prev===next&&p?.score===n?.score&&p?.free===n?.free)return null;
    return {agentId:id,from:prev+1,to:next+1,before:p?.score,after:n?.score,
      why:after.excluded.find(x=>x.agentId===id)?.why??(!p?'重新可履约':p.free!==n?.free?'公开空闲变动':prev!==next?'名次变化':'余量变化')};
  }).filter(Boolean);
}
async function preview(o,b,signal){
  stages(o,'draft','preview','expand');
  const prior=o.preview;
  const previous=o.task;
  const t=cleanTask(b.task??o.task);
  const changed=Object.keys(t).filter(k=>t[k]!==previous[k]);
  if(o.rounds.length&&o.status==='expand')conflict(!changed.length,'扩圈沿用本单约定。');
  if(changed.length){o.revision++;o.changed=changed}
  o.task=t;o.missing=[];o.unknown=false;
  if(b.override){
    const {agentId,free}=b.override;
    ensure(ids.includes(agentId)&&(free===null||Number.isInteger(free)&&free>=0&&free<=180),'公开空闲为 0–180 分钟。');
    if(free===null)delete o.overrides[agentId];else o.overrides[agentId]=free;
  }
  const table=rankOrder(o);
  o.diff=difference(prior??o.previousTable,table); delete o.previousTable;
  o.preview=table;
  if(!table.ranked.length){
    fail(o,table.excluded.some(r=>r.why==='赶不上截止时间')?'剩余候选赶不上截止时间':'没有更多可履约的候选');
    return;
  }
  o.traces.push(await explain(table.ranked.slice(0,3),o,signal));
  o.status='preview';
}
function send(o,b){
  stages(o,'preview');
  const {ranked}=o.preview;
  const seats=ranked.slice(0,3);
  conflict(seats.length>0&&!seats.some(x=>allContacts(o).includes(x.agentId)));
  const nowAt=now();
  const slots=seats.map(({agentId,reason,score})=>({
    agentId,reason,score,messageId:randomUUID(),status:b.drop===agentId?'lost':'pending',
    sentAt:nowAt,receivedAt:b.drop===agentId?null:nowAt
  }));
  o.rounds.push({round:o.rounds.length+1,revision:o.revision,task:{...o.task},openedAt:nowAt,slots,
    offset:o.offset,recommended:seats.map(r=>r.agentId),sent:slots.map(r=>r.agentId),
    received:slots.filter(r=>r.receivedAt).map(r=>r.agentId),trigger:o.nextReason||'首轮按综合分邀请'});
  o.status='waiting';o.nextReason='';
}
function advance(o,r){
  if(!r.slots.every(s=>['declined','expired','passed'].includes(s.status)))return;
  const timeouts=r.slots.filter(s=>s.status==='expired').length;
  o.offset+=timeouts?3:1;
  r.closedAt=now();
  r.endedBy=timeouts?timeouts+' 人超时，其余均未达成约定':r.slots.every(s=>s.status==='declined')?'本轮全部拒绝':'本轮未达成约定';
  o.nextReason=r.endedBy;
  if(!rankOrder(o).ranked.length)fail(o,'本轮未接，已无可履约的新人');
  else o.status='expand';
}
function answer(o,b){
  stages(o,'waiting');
  const r=o.rounds.at(-1);
  conflict(b.round===r.round&&b.revision===r.revision,'这是旧轮次或旧约定的回复。');
  const at=now();
  if(['declineAll','timeoutAll'].includes(b.type)){
    const targets=r.slots.filter(s=>s.status==='pending'||b.type==='timeoutAll'&&s.status==='lost');
    conflict(targets.length>0,'已没有待处理的邀请。');
    for(const s of targets){s.status=b.type==='declineAll'?'declined':'expired';s.repliedAt=at}
  }else{
    const slot=r.slots.find(s=>s.agentId===b.agentId);
    conflict(slot&&slot.messageId===b.messageId,'消息不属于当前邀请。');
    if(b.type==='confirm'||b.type==='pass'){
      conflict(['willing','counter'].includes(slot.status),'需要先收到本人答应或还价。');
      if(b.type==='confirm'){
        const points=slot.offer??o.task.points;
        conflict(points===b.points,'积分已更改，请重新核对。');
        o.status='confirmed'; o.winner=slot.agentId; o.finalPoints=points;o.confirmedAt=at;
        slot.status='confirmed';slot.confirmedAt=at;r.closedAt=at;
        for(const s of r.slots)if(s!==slot&&['pending','lost','counter','willing'].includes(s.status)){
          s.beforeClose=s.status;s.status='closed';
        }
        return;
      }
      slot.status='passed';slot.passedAt=at;
    }else{
      ensure(['willing','declined','expired','counter'].includes(b.type),'未知的回复类型。');
      conflict(slot.status==='pending'||slot.status==='lost'&&b.type==='expired','这条邀请已经结束或没有送达。');
      if(b.type==='counter'){
        ensure(Number.isInteger(b.points)&&b.points>=0&&b.points<=50,'还价仅允许 0–50 虚拟积分。');
        slot.offer=b.points;
      }
      slot.status=b.type;slot.repliedAt=at;
    }
  }
  advance(o,r);
}
export async function applyOrder(o,b,signal){
  switch(b.op){
    case 'parse':{
      stages(o,'draft','preview');
      const x=await understand(b.text,o,signal);
      if(o.sources.length)o.revision++;
      o.task=x.task; o.sources.push(x.source);o.traces.push(x.trace);
      o.unknown=x.unknown; o.changed=x.changed;o.missing=x.missing;o.status='draft';
      if(o.preview)o.previousTable=o.preview;
      delete o.preview;
      break;
    }
    case 'edit':
      stages(o,'preview');
      o.status='draft';o.previousTable=o.preview;
      delete o.preview;
      break;
    case 'rank':await preview(o,b,signal);break;
    case 'invite':send(o,b);break;
    case 'answer':answer(o,b);break;
    case 'retry':
      stages(o,'failed');o.status='draft';o.revision++;o.nextReason='失败后修订再试，既往人员不再邀请';
      if(o.preview)o.previousTable=o.preview;
      delete o.preview; delete o.failure;break;
    case 'stop':
      stages(o,'draft','preview','expand');
      fail(o,o.status==='expand'?'发起人停止扩圈':'发起人结束未完成的求助');break;
    default:ensure(false,'操作不存在。');
  }
}
export function stats(orders){
  const wins=orders.filter(o=>o.status==='confirmed');
  const failed=orders.filter(o=>o.status==='failed').length;
  const rounds=orders.flatMap(o=>o.rounds);
  return {count:orders.length,wins:wins.length,failed,pending:orders.length-wins.length-failed,
    successRate:orders.length?Math.round(1000*wins.length/orders.length)/10:0,
    mean:wins.length?wins.reduce((n,o)=>n+o.rounds.length,0)/wins.length:null,
    total:rounds.length,peak:Math.max(0,...rounds.map(r=>r.sent.length)),
    received:rounds.reduce((n,r)=>n+r.received.length,0),sent:rounds.reduce((n,r)=>n+r.sent.length,0),
    eligible:orders.length===10&&wins.length===10&&rounds.length<=30};
}
