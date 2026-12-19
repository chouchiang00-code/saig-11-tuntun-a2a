// Loopback fault fixtures only. No test doubles are used in production dispatch.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {running,uid} from './harness.mjs';

async function double(t){
  const checks={auth:uid(),policyDown:false,matchDown:false,creditDown:false,denied:false,dropReceipt:false,overbook:false,approvalBodies:[],consumes:[],events:[],receipts:new Map()};
  const service=createServer(async(req,res)=>{
    const chunks=[];for await(const d of req)chunks.push(d);
    const data=JSON.parse(Buffer.concat(chunks));
    function send(code,body){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(body));}
    const ok=body=>send(200,body),down=()=>send(503,{error:'UNAVAILABLE'});
    if(req.headers.authorization!=='Bearer '+checks.auth)return send(401,{error:'BAD_TOKEN'});
    if(req.url==='/v1/events'){
      checks.events.push(data);
      if(checks.creditDown)return down();
      return ok({eventId:data.eventId,ok:true,status:'OK'});
    }
    if(req.url==='/v1/matches'){
      if(checks.matchDown)return down();
      const candidates=data.allowed.slice(0,checks.overbook?4:3).map(agentId=>({agentId,reason:'模拟匹配'}));
      return ok({...data,candidates});
    }
    if(checks.policyDown)return down();
    if(req.url==='/v1/contactable')return ok({allowed:data.candidates.filter(a=>a!==checks.blocked)});
    if(req.url==='/v1/approvals'){
      checks.approvalBodies.push(data);
      return ok({approvalId:data.eventId,status:'PENDING',expiresAt:new Date(Date.now()+900000).toISOString()});
    }
    if(req.url.endsWith('/decision'))return ok({approvalId:req.url.split('/')[3],status:{APPROVE:'APPROVED',REVOKE:'REVOKED',REJECT:'REJECTED'}[data.decision]});
    if(req.url==='/v1/approvals/consume'){
      checks.consumes.push(data);
      if(checks.denied&&data.purpose==='COMMIT')return send(409,{error:'NOT_APPROVED',status:'EXPIRED'});
      if(!checks.receipts.has(data.actionId))checks.receipts.set(data.actionId,uid());
      if(checks.dropReceipt&&data.purpose==='COMMIT'){res.destroy();return;}
      return ok({allowed:true,receiptId:checks.receipts.get(data.actionId),actionId:data.actionId});
    }
    send(404,{error:'NO_ROUTE'});
  });
  service.listen(0,'127.0.0.1');await once(service,'listening');
  t.after(()=>{service.closeAllConnections();service.close();});
  const url='http://127.0.0.1:'+service.address().port;
  const h=await running(t,{T02_SERVICE_KEY:checks.auth,T02_POLICY_URL:url,T02_MATCH_URL:url,T02_CREDIT_URL:url,T02_SERVICE_TIMEOUT_MS:'1800'});
  return {...h,checks};
}
test('loopback fixtures: #12 outage, #15 outage, overbooking rejected, no silent local send',async t=>{
  const {create,doIt,get,checks}=await double(t);
  let o=await create();
  checks.policyDown=true;
  const auth={budget:true,location:true};
  await doIt(o,'A','authorize',auth,503);
  assert.equal((await get(o)).stage,'AUTHORIZATION');
  checks.policyDown=false;checks.matchDown=true;
  await doIt(o,'A','authorize',auth,503);o=await get(o);
  assert.equal(o.stage,'MATCHING');assert.equal(o.messages.length,0);
  checks.matchDown=false;checks.overbook=true;
  await doIt(o,'A','retry',{},502);
  assert.equal((await get(o)).messages.length,0);
  checks.overbook=false;
  o=await doIt(o,'A','retry');assert.equal(o.stage,'INVITATION');
  checks.policyDown=true;
  await doIt(o,'A','invite',{location:true,audience:['B','C','D']},503);
  assert.equal((await get(o)).messages.length,0);
});
test('loopback fixtures: ambiguous consume blocks changes, original actionId survives restart, ordered credit replay',async t=>{
  const {doIt,get,until,negotiate,restart,checks}=await double(t);
  let o=await until(await negotiate(),v=>v.suggestion);
  o=await doIt(o,'A','select',{agentId:'D',index:0});
  await doIt(o,'A','accept',{meet:true});
  checks.dropReceipt=true;
  await doIt(o,'D','accept',{meet:true},503);
  o=await get(o);assert.equal(o.stage,'COMMITTING');assert.equal(o.locked,null);
  await doIt(o,'A','edit',{},409);
  await doIt(o,'A','cancel',{},409);
  await doIt(o,'C','accept',{meet:true},409);
  const actionId=o.actionId;
  checks.dropReceipt=false;
  await restart();
  o=await doIt(o,'D','retry');assert.equal(o.locked,'D');
  assert.deepEqual(checks.consumes.filter(e=>e.purpose==='COMMIT').map(e=>e.actionId),[actionId,actionId]);
  checks.creditDown=true;
  o=await doIt(o,'D','deliver');
  o=await doIt(o,'A','receive',{received:true,spend:true});
  await doIt(o,'A','review',{stars:4});
  o=await doIt(o,'D','review',{stars:5});
  assert.equal(o.creditPending,3);
  assert.deepEqual(checks.events.map(e=>e.type),['COMPLETED','COMPLETED','COMPLETED']);
  checks.creditDown=false;
  o=await doIt(o,'A','retry');
  assert.deepEqual(checks.events.slice(-3).map(e=>e.eventId),o.credit.map(e=>e.eventId));
  assert.deepEqual(checks.events.slice(-3).map(e=>e.type),['COMPLETED','REVIEW','REVIEW']);
  assert.equal(o.creditPending,0);
  assert.equal(checks.receipts.size,4);
  assert.deepEqual(checks.approvalBodies.map(e=>e.action),['BUDGET','DISCLOSE_LOCATION','DISCLOSE_LOCATION','MEET','MEET','SPEND_POINTS']);
});
test('loopback fixtures: explicit expiration invalidates both owners and requests a new revision',async t=>{
  const {negotiate,until,get,doIt,checks}=await double(t);
  let o=await until(await negotiate(),v=>v.suggestion);
  o=await doIt(o,'A','select',{agentId:'C',index:o.responses.C.options.findIndex(v=>v.points===5)});
  const old=o;
  await doIt(o,'C','accept',{meet:true});
  checks.denied=true;
  await doIt(o,'A','accept',{meet:true},409);
  o=await get(o);assert.equal(o.stage,'CONFIRMING');assert.equal(o.revision,old.revision+1);
  assert.deepEqual(o.accepted,[]);assert.equal(o.locked,null);
  await doIt(old,'A','accept',{meet:true},409);
  checks.denied=false;
  await doIt(o,'C','accept',{meet:true});
  o=await doIt(o,'A','accept',{meet:true});assert.equal(o.locked,'C');
});

test('loopback fixtures: late contact refusal cannot leak an invitation and permits a fresh snapshot',async t=>{
  const {get,doIt,rank,create,checks,invite}=await double(t);
  const original=await rank(await create());
  checks.blocked='C';
  const denied=await doIt(original,'A','invite',{location:true,audience:['B','C','D']},409);
  assert.equal(denied.error,'AUDIENCE_CHANGED');
  const old=await get(original);
  assert.equal(old.messages.length,0);assert.equal(old.rounds[0].sent.length,0);
  const fresh=await doIt(old,'A','edit',{replaceOrder:true});
  const ready=await doIt(fresh,'A','say',{text:'取热干面'});
  const replacement=await invite(await rank(ready));
  assert.deepEqual(replacement.rounds[0].sent,['B','D','E']);
  assert.equal((await get(original)).stage,'CANCELLED');
});
test('loopback fixtures: after a matching outage the owner can abandon the snapshot and reissue cleanly',async t=>{
  const {get,doIt,rank,create,checks}=await double(t);
  const original=await create();
  checks.matchDown=true;
  await doIt(original,'A','authorize',{budget:true,location:true},503);
  const active=await get(original);
  assert.equal(active.stage,'MATCHING');
  await doIt(active,'A','next',{},409);
  const fresh=await doIt(active,'A','edit',{replaceOrder:true});
  checks.matchDown=false;
  const ready=await doIt(fresh,'A','say',{text:'改为牛肉面'});
  const proposal=await rank(ready);
  assert.equal(proposal.stage,'INVITATION');
  assert.notEqual(original.orderId,proposal.orderId);
  assert.equal(proposal.round,1);
  assert.equal((await get(original)).stage,'CANCELLED');
});
test('loopback fixtures: a selected owner can decline after the other confirmed, without preserving that consent',async t=>{
  const {negotiate,until,doIt,get}=await double(t);
  let o=await until(await negotiate(),v=>v.suggestion);
  o=await doIt(o,'A','select',{agentId:'D',index:0});
  await doIt(o,'A','accept',{meet:true});
  await doIt(o,'D','decline');
  const after=await get(o);
  assert.equal(after.stage,'NEGOTIATING');assert.equal(after.selected,null);assert.deepEqual(after.accepted,[]);
  assert.equal(after.responses.D.type,'DECLINE');assert.equal(after.rounds.length,1);
  await doIt(o,'D','accept',{meet:true},409);
  const other=await doIt(after,'A','select',{agentId:'C',index:after.responses.C.options.findIndex(v=>v.points===5)});
  await doIt(other,'C','accept',{meet:true});
  const one=await get(other);assert.equal(one.locked,null);assert.deepEqual(one.accepted,['C']);
  const locked=await doIt(other,'A','accept',{meet:true});
  assert.equal(locked.locked,'C');
});


test('loopback fixtures: lost consume receipt holds the only candidate slot across restart and conflicts',async t=>{
  const {negotiate,until,get,doIt,checks,api,restart}=await double(t);
  let first=await until(await negotiate(),o=>o.suggestion);
  first=await doIt(first,'A','select',{agentId:'D',index:0});
  await doIt(first,'A','accept',{meet:true});
  checks.dropReceipt=true;
  await doIt(first,'D','accept',{meet:true},503);
  const action=(await get(first)).actionId;
  await restart();
  assert.equal((await api('D','/api/home')).capacity.state,'COMMITTING');
  await doIt(first,'D','terminate',{confirm:true},409);
  await doIt(first,'A','advance',{},409);
  let rival=await until(await negotiate(),o=>o.suggestion);
  const denied=await doIt(rival,'A','select',{agentId:'D',index:0},409);
  assert.equal(denied.error,'CANDIDATE_UNAVAILABLE');
  rival=await get(rival);
  assert.equal(rival.stage,'NEGOTIATING');assert.equal(rival.responses.D.type,'DECLINE');
  assert.ok(!JSON.stringify(rival).includes(first.orderId));
  checks.dropReceipt=false;
  const restored=await doIt(first,'A','retry');
  assert.equal(restored.locked,'D');assert.equal((await api('D','/api/home')).capacity.state,'LOCKED');
  assert.deepEqual(checks.consumes.filter(e=>e.purpose==='COMMIT').map(e=>e.actionId),[action,action]);
  await doIt(first,'D','deliver');await doIt(first,'A','receive',{received:true,spend:true});
  assert.equal((await api('D','/api/home')).capacity.state,'FREE');
});

