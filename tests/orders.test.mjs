import test from 'node:test';
import assert from 'node:assert/strict';
import {running,uid} from './harness.mjs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';

test('unknown actors, unrelated owner, observer, private windows and service identity',async t=>{
  const {api,create,get,doIt,rank,invite}=await running(t);
  await api('invalid','/api/home',undefined,401);
  await api(null,'/api/session',{actor:'A'},401);
  await api('observer','/api/orders',{text:'帮我带饭',opId:uid()},403);
  await api('A','/api/orders',{text:'一食堂热干面，51 积分',opId:uid()},422);
  let o=await create();
  await get(o,'B',403);await doIt(o,'observer','authorize',{actor:'A',budget:true,location:true},403);
  await doIt(o,'A','authorize',{budget:true},422);
  o=await rank(o);
  await doIt(o,'A','invite',{location:true,audience:['B','C','D','E']},422);
  assert.equal(o.messages.length,0);
  o=await invite(o);
  const v=await get(o,'observer');
  assert.deepEqual(v.receipts.map(r=>r.approvalIds.length),[2,1]);
  assert.deepEqual(v.receipts,o.receipts);
  assert.equal((await get(o,'B')).receipts,undefined);
  assert.ok(v.receipts.every(r=>!r.approvals&&r.approvalIds.every(s=>typeof s==='string'&&s.length>8)));
  assert.ok(!/privateFreeWindow|privateMinPoints|allowCounter|routeMinutes|11-roles/.test(JSON.stringify(v)));
  await get(o,'E',403);
  const inbox=await get(o,'B');assert.ok(inbox.messages.every(m=>['B'].includes(m.msg.to)||m.msg.from==='B'));
  const url='/v1/orders/'+o.orderId+'/rounds';
  await api('A',url,undefined,401);
  assert.deepEqual((await api('service',url)).rounds[0].sent,['B','C','D']);
});
test('candidate isolation, timeout, stale offer after personal policy change, rounds and exhaustion',async t=>{
  const {api,negotiate,until,get,doIt,rank,invite}=await running(t);
  await api('D','/api/profile',{mode:'offline'});
  let o=await negotiate();o=await until(o,x=>x.responses.C&&x.responses.B);
  assert.deepEqual(o.rounds[0].received.sort(),['B','C']);
  assert.equal(o.rounds[0].sent.length,3);
  o=await doIt(o,'A','advance');
  assert.deepEqual(o.rounds[0].timedOut,['D']);
  await api('C','/api/profile',{start:'12:19'});
  assert.equal((await get(o)).responses.C.type,'DECLINE');
  await doIt(o,'A','select',{agentId:'C',index:0},409);
  const v=await until(await negotiate(),x=>x.responses.C);
  assert.equal(v.responses.C.type,'DECLINE');
  await doIt(v,'A','cancel');
  for(let i=1;i<=10;i++){
    o=await doIt(o,'A','next',{withdrawRound:true});
    o=await rank(o);if(o.stage==='EXHAUSTED')break;
    o=await invite(o);
  }
  assert.equal(o.stage,'EXHAUSTED');
  const sent=o.rounds.flatMap(r=>r.sent);
  assert.equal(sent.length,29);assert.equal(new Set(sent).size,29);
  assert.ok(o.rounds.every(r=>r.sent.length>0&&r.sent.length<=3));
});
test('manual public protocol client, replyTo validation, duplicate id, tampering, late reply',async t=>{
  const {api,negotiate,until,get,cli,doIt}=await running(t);
  await api('C','/api/profile',{mode:'manual'});
  const o=await until(await negotiate(),v=>v.rounds[0].received.includes('C')&&v.responses.D);
  const {request:r,permitted:p}=(await api('C','/v1/inbox')).inbox[0];
  const v={...r,from:r.to,to:r.from,messageId:uid(),replyTo:r.messageId,type:p.type,payload:{options:p.options}};
  await api('D','/v1/messages',v,403);
  await api('C','/v1/messages',{...v,type:'COMMIT'},403);
  await api('C','/v1/messages',{...v,replyTo:'msg_unknown'},409);
  await api('C','/v1/messages',{...v,revision:9},409);
  await api('C','/v1/messages',{...v,expiresAt:v.at},409);
  await api('C','/v1/messages',{...v,payload:{options:[{...p.options[0],points:51}]}},422);
  await api('C','/v1/messages',{...v,extra:'private'},422);
  const result=await cli('C');
  assert.match(result,/MISSING_FIELD/);assert.match(result,/duplicate: true/);assert.match(result,/IDEMPOTENCY_CONFLICT/);
  const n=await get(o);
  assert.equal(n.responses.C.source,'独立客户端');assert.equal(n.rounds[0].replies.filter(x=>x.agentId==='C').length,1);
  await doIt(o,'A','cancel');
  await api('C','/v1/messages',v,409);
});
test('same-version human confirmation, changed price, revoke, concurrency, restart and exactly one debit',async t=>{
  const {api,negotiate,until,get,doIt,restart,tmp}=await running(t);
  let o=await until(await negotiate(),v=>v.suggestion&&v.responses.C);
  const choose=(x,price)=>doIt(x,'A','select',{agentId:'C',index:x.responses.C.options.findIndex(v=>v.points===price)});
  o=await choose(o,6);await doIt(o,'A','accept',{meet:true},422);
  o=await doIt(o,'A','accept',{meet:true,raise:true});
  assert.equal(o.locked,null);const old=o;
  o=await doIt(o,'A','revoke');
  assert.deepEqual(o.accepted,[]);
  o=await choose(o,5);
  await doIt(old,'C','accept',{meet:true},409);
  const approvals=await Promise.all(['C','A','D','C'].map(a=>doIt(o,a,'accept',{meet:true},0)));
  assert.equal(approvals.filter(v=>v.status===200).length,2);
  o=await get(o);assert.equal(o.locked,'C');assert.equal(o.stage,'LOCKED');
  assert.equal(o.messages.filter(x=>x.msg.type==='COMMIT').length,2);
  await doIt(o,'A','cancel',{},409);
  await doIt(o,'D','deliver',{},403);
  o=await doIt(o,'C','deliver');
  await doIt(o,'A','receive',{spend:true},422);
  await restart();
  assert.equal((await get(o)).paid,0);
  const opId=uid();
  await Promise.all(Array.from({length:4},()=>doIt(o,'A','receive',{opId,spend:true,received:true})));
  await doIt(o,'A','receive',{opId,spend:false,received:true},409);
  o=await get(o);assert.equal(o.paid,5);assert.equal(o.credit.length,1);
  await doIt(o,'C','review',{stars:9},422);
  await doIt(o,'D','review',{stars:3},403);
  await Promise.all(['A','C'].map(a=>doIt(o,a,'review',{stars:5})));
  await doIt(o,'C','review',{stars:1},409);
  o=await get(o);assert.equal(o.stage,'REVIEWED');assert.equal(o.credit.length,3);
  assert.deepEqual(o.receipts.map(r=>r.approvalIds.length),[2,1,2,1]);
  const db=new DatabaseSync(join(tmp,'11-orders.sqlite'),{readOnly:true});
  try{
    assert.equal(db.prepare('SELECT count(*) AS n FROM debits').get().n,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM slots').get().n,3);
    assert.equal(db.prepare('SELECT count(*) AS n FROM receipts').get().n,4);
  }finally{db.close();}
});

for(const [mode,reason] of [['off','DISABLED'],['invalid','INVALID_JSON'],['timeout','TIMEOUT']]){
  test('model '+mode+' records provenance and leaves unsupported speech unconfirmed',async t=>{
    const {create,doIt}=await running(t,{T02_MODEL_MODE:mode});
    const o=await create('从二食堂带份牛肉面，12:28 前送到图书馆朝东的门，给 7 积分');
    assert.equal(o.stage,'DRAFT');
    assert.equal(o.task.publicPoint,undefined);
    assert.equal(o.messages.length,0);
    assert.deepEqual(o.traces[0].outputSummary.localMissing,['publicPoint']);
    assert.deepEqual(o.traces[0].outputSummary.modelAdded,[]);
    assert.equal(o.traces[0].source,'fallback');assert.equal(o.traces[0].reason,reason);
    const next=await doIt(o,'A','say',{text:'图书馆东门'});
    assert.equal(next.stage,'AUTHORIZATION');
    assert.notEqual(next.traces[0].callId,next.traces[1].callId);
  });
}


test('early editing creates a fresh order atomically, closing an open round needs explicit withdrawal',async t=>{
  const {create,rank,doIt,get,invite,until,api}=await running(t);
  const o=await rank(await create());
  await doIt(o,'A','next',{},409);
  await doIt(o,'A','edit',{},422);
  const opId=uid();
  const fresh=await doIt(o,'A','edit',{replaceOrder:true,opId});
  assert.equal(fresh.stage,'DRAFT');assert.notEqual(fresh.orderId,o.orderId);assert.equal(fresh.replaces,o.orderId);
  assert.equal((await doIt(o,'A','edit',{replaceOrder:true,opId})).orderId,fresh.orderId);
  const prior=await get(o);
  assert.equal(prior.stage,'CANCELLED');assert.equal(prior.messages.length,0);assert.equal(prior.replacedBy,fresh.orderId);
  assert.equal(prior.rounds[0].status,'CANCELLED');
  let n=await doIt(fresh,'A','say',{text:'改成牛肉面'});
  assert.equal(n.task.item,'牛肉面');
  n=await until(await invite(await rank(n)),v=>v.suggestion);
  await doIt(n,'D','decline');
  await doIt(n,'A','next',{},422);
  await doIt(n,'A','edit',{},422);
  assert.deepEqual((await get(n)).rounds[0].sent,['B','C','D']);
  n=await doIt(n,'A','next',{withdrawRound:true});
  assert.equal(n.rounds[0].status,'CANCELLED');
  assert.deepEqual(n.rounds[0].cancelled,['C']);
  assert.deepEqual(n.messages.filter(v=>v.msg.type==='WITHDRAW').map(v=>v.msg.to),['C']);
  const receipt=(await api('service','/v1/orders/'+n.orderId+'/rounds')).rounds[0];
  assert.equal(receipt.replies.at(-1).type,'CANCELLED');
  assert.equal((await get(n,'C')).stage,'CLOSED');
  assert.equal(n.stage,'AUTHORIZATION');assert.equal(n.rounds.length,1);
  n=await rank(n);assert.deepEqual(n.rounds[1].recommended,['E','F','G']);assert.equal(n.rounds[1].sent.length,0);
});
test('revocation then withdrawal emits a distinct terminal message, including offline invitees',async t=>{
  const {api,negotiate,until,doIt}=await running(t);
  await api('D','/api/profile',{mode:'offline'});
  let n=await until(await negotiate(),v=>v.responses.B&&v.responses.C);
  n=await doIt(n,'A','select',{agentId:'C',index:0});
  await doIt(n,'A','next',{withdrawRound:true},409);
  await doIt(n,'A','accept',{meet:true,raise:true});
  n=await doIt(n,'A','revoke');
  n=await doIt(n,'A','edit',{withdrawRound:true});
  assert.deepEqual(n.rounds[0].cancelled,['C','D']);
  assert.deepEqual(n.messages.filter(v=>v.msg.type==='WITHDRAW').map(v=>v.msg.payload.reason),['REVOKED','CLOSED','CLOSED']);
  assert.equal(n.messages.at(-1).status,'SENT');
});

