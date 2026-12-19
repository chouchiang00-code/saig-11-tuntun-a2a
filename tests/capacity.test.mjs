import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {running,uid} from './harness.mjs';

async function setup(h,actor='A',item='热干面',approve=false){
  let n=await h.api(actor,'/api/orders',{text:'一食堂取'+item+'，12:20 前到图书馆南门，最多 5 积分',opId:uid()},201);
  n=await h.doIt(n,actor,'authorize',{location:true,budget:true});
  n=await h.doIt(n,actor,'invite',{location:true,audience:n.candidates.map(v=>v.agentId)});
  for(let count=0;count<250&&!n.suggestion;count++){
    n=await h.get(n,actor);
    if(!n.suggestion)await new Promise(r=>setTimeout(r,10));
  }
  assert.ok(n.suggestion);
  n=await h.doIt(n,actor,'select',{agentId:'C',index:n.responses.C.options.findIndex(v=>v.points===5)});
  if(approve)n=await h.doIt(n,actor,'accept',{meet:true});
  return n;
}
const slot=async h=>(await h.api('C','/api/home')).capacity;
const choose=(h,n)=>h.doIt(n,'C','accept',{meet:true});
function editDb(tmp,oid,edit){
  const db=new DatabaseSync(join(tmp,'11-orders.sqlite'));
  try{
    const o=JSON.parse(db.prepare('SELECT body FROM orders WHERE oid=?').get(oid).body);
    edit(o,db);
    db.prepare('UPDATE orders SET body=? WHERE oid=?').run(JSON.stringify(o),oid);
  }finally{db.close();}
}

test('two distinct requesters see only their own order, candidate chooses once, alternative can commit',async t=>{
  const h=await running(t,{T02_TWO_REQUESTERS:'1'});
  const one=await setup(h,'A','热干面',true);
  const two=await setup(h,'AD','牛肉面',true);
  await h.get(one,'AD',403);await h.get(two,'A',403);
  await h.doIt(two,'A','cancel',{},403);
  await h.api('observer','/api/home',undefined,401);
  const home=await h.api('C','/api/home');
  assert.deepEqual(home.orders.filter(v=>v.canChoose).map(v=>v.requester).sort(),['A','AD']);
  assert.deepEqual(home.capacity,{limit:1,state:'FREE',expiresAt:null});
  assert.deepEqual((await h.api('A','/api/home')).orders.map(v=>v.orderId),[one.orderId]);
  assert.deepEqual((await h.api('AD','/api/home')).orders.map(v=>v.orderId),[two.orderId]);
  const locked=await choose(h,two);
  assert.equal(locked.locked,'C');assert.equal(locked.requester,'AD');
  const other=await h.until(one,v=>v.stage==='NEGOTIATING');
  assert.ok(!JSON.stringify(other).includes(two.orderId)&&!JSON.stringify(other).includes('牛肉面'));
  assert.ok(!JSON.stringify(locked).includes(one.orderId)&&!JSON.stringify(locked).includes('热干面'));
  assert.equal(other.responses.C.type,'DECLINE');assert.equal(other.paid,0);assert.equal(other.issue.error,'CANDIDATE_UNAVAILABLE');
  assert.deepEqual(other.accepted,[]);assert.equal(other.round,1);
  assert.equal(other.messages.filter(v=>v.msg.type==='COMMIT').length,0);
  await h.doIt(one,'C','accept',{meet:true},409);
  let otherChoice=await h.doIt(other,'A','select',{agentId:'D',index:0});
  await h.doIt(otherChoice,'A','accept',{meet:true});
  assert.equal((await h.doIt(otherChoice,'D','accept',{meet:true})).locked,'D');
  await h.doIt(locked,'C','deliver');assert.equal((await slot(h)).state,'DELIVERED');
  await h.doIt(locked,'AD','receive',{received:true,spend:true});assert.equal((await slot(h)).state,'FREE');
  const receipts=await h.get(locked,'AD');assert.equal(receipts.credit[0].requester,'AD');
});
test('parallel clicks from two sessions cannot consume two commitments for the same candidate',async t=>{
  const h=await running(t);
  const one=await setup(h,'A','热干面',true),two=await setup(h,'A','牛肉面',true);
  const res=await Promise.all([one,two].map(n=>h.doIt(n,'C','accept',{meet:true},0)));
  assert.deepEqual(res.map(r=>r.status).sort(),[200,409]);
  const orders=await Promise.all([h.get(one),h.get(two)]);
  assert.equal(orders.filter(n=>n.locked==='C').length,1);
  assert.equal(orders.flatMap(v=>v.receipts).filter(v=>v.purpose==='COMMIT').length,1);
  assert.equal(orders.filter(v=>v.stage==='NEGOTIATING').length,1);
  await h.restart();
  assert.equal((await slot(h)).state,'LOCKED');
  const db=new DatabaseSync(join(h.tmp,'11-orders.sqlite'),{readOnly:true});
  try{assert.equal(db.prepare("SELECT COUNT(*) n FROM helper_capacity WHERE agent='C'").get().n,1);}
  finally{db.close();}
});
test('candidate-first reservation is durable and releases after cancellation, revoke or simulated timeout',async t=>{
  const h=await running(t);
  for(const action of ['cancel','revoke','advance']){
    const pending=await setup(h);
    const held=await choose(h,pending);
    assert.equal(held.stage,'CONFIRMING');assert.equal((await slot(h)).state,'HELD');
    await h.restart();
    assert.equal((await slot(h)).state,'HELD');
    const closed=await h.doIt(pending,action==='revoke'?'C':'A',action);
    assert.equal(closed.stage,action==='cancel'?'CANCELLED':'NEGOTIATING');
    assert.equal((await slot(h)).state,'FREE');
    if(action==='advance')assert.equal(closed.issue.error,'HOLD_EXPIRED');
    await h.doIt(pending,'A','accept',{meet:true},409);
    assert.equal((await h.get(pending)).paid,0);
  }
});
test('only two distinct owners can end a locked order before delivery, no charge or credit event',async t=>{
  const h=await running(t);
  let n=await setup(h,'A','热干面',true);n=await choose(h,n);
  await h.doIt(n,'D','terminate',{confirm:true},403);
  await h.doIt(n,'C','terminate',{},422);
  await h.doIt(n,'C','terminate',{confirm:true});assert.equal((await slot(h)).state,'LOCKED');
  await h.doIt(n,'C','terminate',{confirm:true},409);
  n=await h.doIt(n,'A','terminate',{confirm:true});
  assert.equal(n.stage,'CANCELLED');assert.equal(n.paid,0);assert.equal(n.credit.length,0);
  assert.equal((await slot(h)).state,'FREE');
  await h.doIt(n,'C','deliver',{},409);
  const fresh=await setup(h,'A','牛肉面',true);assert.equal((await choose(h,fresh)).locked,'C');
});
test('restart repairs an overdue hold and stale confirmations cannot acquire it again',async t=>{
  const h=await running(t);
  const n=await setup(h);await choose(h,n);
  await h.restart(tmp=>editDb(tmp,n.orderId,(o,db)=>{
    o.hold.expiresMs=Date.now()-1000;
    db.prepare('UPDATE helper_capacity SET expiresMs=? WHERE oid=?').run(o.hold.expiresMs,n.orderId);
  }));
  const result=await h.until(n,o=>o.stage==='NEGOTIATING');
  assert.equal(result.issue.error,'HOLD_EXPIRED');
  assert.equal((await slot(h)).state,'FREE');assert.equal(result.accepted.length,0);
  await h.doIt(n,'A','accept',{meet:true},409);
});
test('persisted 180s inbox timeout expires both unreceived and stalled messages only once, keeps offers',async t=>{
  const h=await running(t);
  await h.api('B','/api/profile',{mode:'offline'});await h.api('D','/api/profile',{mode:'manual'});
  const before=Date.now();
  let n=await h.until(await h.negotiate(),o=>o.responses.C&&o.rounds[0].received.includes('D'));
  const due=Date.parse(n.replyDeadline);
  assert.ok(due>=before+180000&&due<=Date.now()+180000);
  await h.restart();assert.equal(Date.parse((await h.get(n)).replyDeadline),due);
  // Simulate a restart after almost three minutes offline. No production timeout overrides.
  await h.restart(tmp=>editDb(tmp,n.orderId,o=>{o.invitationExpiresMs=Date.now()+550;}));
  n=await h.until(n,o=>o.rounds[0].timedOut.length===2);
  assert.deepEqual(n.rounds[0].timedOut.sort(),['B','D']);
  assert.deepEqual(n.rounds[0].received.sort(),['C','D']);
  assert.equal(n.responses.C.type,'COUNTER');assert.equal(n.replyDeadline,undefined);
  assert.equal(n.messages.filter(m=>m.msg.type==='REQUEST'&&m.status==='REJECTED').length,2);
  await h.doIt(n,'A','advance',{},409);
  await h.restart();n=await h.get(n);
  assert.equal(n.rounds[0].timedOut.length,2);
  assert.equal((await h.doIt(n,'A','select',{agentId:'C',index:0})).stage,'CONFIRMING');
});
