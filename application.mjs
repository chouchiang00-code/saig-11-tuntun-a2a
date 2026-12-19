import {createHash,randomUUID} from 'node:crypto';
import {data, locations, ensure, conflict, validId, weights} from './domain.mjs';
import {read,save} from './store.mjs';
import {newOrder,sampleOrder,applyOrder,stats} from './orders.mjs';
import {connected,receipts} from './link.mjs';
import {modelInfo} from './model.mjs';

const labels={practice:'预演',onsite:'导师现场',fault:'故障注入'};
function start(mode='practice',seed=false){
  ensure(Object.hasOwn(labels,mode),'请选择正确的实验类别。');
  ensure(!seed||mode==='practice','配套样例只能导入预演批次。');
  return {batchId:randomUUID(),mode,name:labels[mode],seed,createdAt:new Date().toISOString(),
    selected:null,orders:seed?data.requests.map(sampleOrder):[]};
}
const blank=()=>{
  const first=start();
  return {active:first.batchId,batches:[first],actions:{}};
};
const work=state=>state.batches.find(b=>b.batchId===state.active);
function view(state){
  const batch=work(state);
  const info=modelInfo();
  return {batch,version:state.version,stats:stats(batch.orders),
    batches:state.batches.map(({batchId,name,mode,createdAt,orders,seed})=>({batchId,name,mode,createdAt,count:orders.length,seed})),
    config:{locations,clock:data.clock,connected,model:info,pool:data.candidates,
      samples:[
        '帮我从一食堂带一份热干面，12:20 前送到图书馆南门，预算 5 积分，少辣。',
        '从打印店取打印资料，12:25 前送到实验楼大厅，预算 5 积分，双面打印。',
        '在校园超市买瓶装水，12:30 前送到操场入口，4 积分，常温。'
      ]}};
}
function getWork(sid){
  return read('work',sid)??save('work',sid,blank());
}
async function apply(state,b,signal){
  let current=work(state);
  if(b.op==='newBatch'){
    current=start(b.mode,b.seed===true);
    state.batches.unshift(current);state.active=current.batchId;
    return;
  }
  if(b.op==='switchBatch'){
    ensure(state.batches.some(c=>c.batchId===b.batchId),'批次不存在。');
    state.active=b.batchId;return;
  }
  if(b.op==='choose'){
    ensure(b.orderId===null||current.orders.some(o=>o.orderId===b.orderId),'本批没有该求助。');
    current.selected=b.orderId;
    return;
  }
  if(b.op==='parse'&&!b.orderId){
    conflict(current.orders.length<10,'本批已有十条求助，请新建批次。');
    const order=newOrder();
    await applyOrder(order,b,signal);
    current.orders.push(order); current.selected=order.orderId;return;
  }
  const o=current.orders.find(x=>x.orderId===b.orderId);
  ensure(o,'请先选择本批的一条求助。','NOT_FOUND',404);
  conflict(b.orderId===current.selected,'已切换求助，请刷新。');
  if(b.op==='invite'&&b.drop)ensure(current.mode==='fault'&&o.preview?.ranked.slice(0,3).some(c=>c.agentId===b.drop),'仅可在故障注入批次模拟本轮失联。');
  if(b.op==='rank'&&b.override) ensure(current.mode!=='onsite','导师现场批次的候选特征已冻结。');
  await applyOrder(o,b,signal);
}
const pending=new Map();
async function change(sid,b,signal){
  ensure(validId(b.actionId),'缺少有效的动作编号。');
  const state=getWork(sid);
  const digest=createHash('sha256').update(JSON.stringify(b)).digest('hex');
  if(Object.hasOwn(state.actions,b.actionId)){
    conflict(state.actions[b.actionId]===digest,'动作编号已用于其他内容。');return view(state);
  }
  conflict(b.version===state.version);
  const token=sid+'-'+b.actionId;
  const old=pending.get(token);
  if(old){conflict(old.digest===digest);return old.promise}
  const promise=(async()=>{
    await apply(state,b,signal);
    ensure(!signal?.aborted,'已取消。','CANCELLED',409);
    state.actions[b.actionId]=digest;
    return view(save('work',sid,state));
  })();
  pending.set(token,{digest,promise});
  try{return await promise}finally{pending.delete(token)}
}
async function linked(orderId){
  ensure(validId(orderId),'请填写有效的联演订单号。');
  const doc=read('link',orderId);
  ensure(doc,'本机还没有该订单的推荐记录。','NOT_FOUND',404);
  let actual=[],notice='';
  try{actual=await receipts(doc)}catch(e){notice=e.message}
  return {orderId:doc.orderId,traceId:doc.traceId,notice,checkedAt:new Date().toISOString(),
    rounds:doc.rounds.map(({round,candidates,revision})=>({round,candidates,revision,
      receipt:actual.find(r=>r.round===round)??null}))};
}
export async function handle(method,path,b,sid,signal){
  if(method==='GET'&&path==='/api/state')return view(getWork(sid));
  if(method==='GET'&&path==='/api/example'){
    const vectors=[[80,60,90,80],[90,80,60,80],[80,80,90,80]];
    return vectors.map(values=>({values,score:weights(...values)}));
  }
  if(method==='POST'&&path==='/api/action')return change(sid,b,signal);
  if(method==='POST'&&path==='/api/receipt')return linked(b.orderId);
  ensure(false,'接口不存在。','NOT_FOUND',404);
}
