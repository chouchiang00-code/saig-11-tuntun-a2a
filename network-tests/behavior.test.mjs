import {test} from 'node:test';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {running,uid,timeout} from '../tests/harness.mjs';
async function group(h){
  const n=await h.api('observer','/api/fleet');
  assert.equal(n.agents.length,30);
  for(const prop of ['pid','agent','port'])assert.equal(new Set(n.agents.map(x=>x[prop])).size,30);
  assert.equal(n.agents.filter(x=>x.ready).length,30);
  return n.agents;
}
async function probe(h){
  const q=await h.negotiate();
  return h.until(q,o=>!!o.suggestion);
}
const memory=(h,actor)=>h.api(actor,'/api/memory');
const control=(h,actor,action)=>h.api(actor,'/api/memory',{actor,action,confirm:true});
test('30 OS processes, 30 stores, real loopback cards, individual process replacement and delivery',async t=>{
  const h=await running(t);
  const seats=await group(h);
  const cards=await Promise.all(seats.map(p=>fetch(p.card).then(r=>r.json())));
  assert.equal(new Set(cards.map(v=>v.name)).size,30);
  for(let i=0;i<cards.length;i++){
    const card=cards[i],seat=seats[i];
    assert.equal(card.supportedInterfaces[0].url,'http://127.0.0.1:'+seat.port+'/a2a');
    assert.equal(card.supportedInterfaces[0].protocolVersion,'1.0');
    assert.ok(readdirSync(join(h.tmp,'peers',seat.agent)).includes('agent.sqlite'));
  }
  const o=await probe(h);
  assert.equal(o.channels.length,3);
  assert.deepEqual(o.channels.map(c=>c.agent).sort(),['B','C','D']);
  for(const wire of o.channels){
    assert.ok(o.messages.some(e=>e.msg.messageId===wire.fromMessage));
    assert.ok(o.messages.some(e=>e.msg.messageId===wire.toMessage&&e.msg.replyTo===wire.fromMessage));
  }
  const other=await h.get(o,'B');
  assert.deepEqual(other.channels.map(w=>w.agent),['B']);
  assert.equal((await h.api('B','/api/memory',{actor:'A',action:'forget',confirm:true},0)).status,403);
  assert.equal((await h.api('observer','/api/agent/restart',{actor:'C',confirm:true},0)).status,403);
  const re=await h.api('C','/api/agent/restart',{actor:'C',confirm:true});
  const after=await group(h);
  assert.notEqual(re.before,re.after);
  assert.equal(after.filter(x=>seats.some(s=>s.pid===x.pid)).length,29);
  assert.equal(after.find(x=>x.agent==='C').port,seats.find(x=>x.agent==='C').port);
  // A controlled crash of only our isolated test worker, never a user process.
  const child=after.find(x=>x.agent==='D');
  process.kill(child.pid);
  for(let i=0;i<75;i++){
    const d=(await h.api('observer','/api/fleet')).agents.find(x=>x.agent==='D');
    if(d.ready&&d.pid!==child.pid)break;
    await timeout(80);
  }
  const recovered=await group(h);
  assert.notEqual(recovered.find(x=>x.agent==='D').pid,child.pid);
  assert.equal((await probe(h)).rounds[0].received.length,3);
  console.log('ready',cards.length,'original workers kept after restarting C',29,'automatic recovery D',true);
});
test('same quotes: outcome updates A and C independently, persisted across restarts, reversible and idempotent',async t=>{
  const h=await running(t);
  const before=await probe(h);
  assert.equal(before.suggestion.agentId,'D');
  const option=before.responses.C.options.findIndex(x=>x.publicPoint==='图书馆东门');
  let n=await h.doIt(before,'A','select',{agentId:'C',index:option});
  n=await h.doIt(n,'A','accept',{meet:true});
  n=await h.doIt(n,'C','accept',{meet:true});
  n=await h.doIt(n,'C','deliver');
  assert.equal((await memory(h,'A')).count,0);
  n=await h.doIt(n,'A','receive',{received:true,spend:true});
  n=await h.doIt(n,'A','review',{stars:5});
  const opId=uid();
  n=await h.doIt(n,'C','review',{stars:5,opId});
  await h.doIt(n,'C','review',{stars:5,opId});
  const first=await memory(h,'A'),helper=await memory(h,'C');
  assert.equal(first.count,3);
  assert.equal(helper.count,3);
  assert.equal(first.beliefs.find(x=>x.feature==='peer').mean,0.8);
  assert.ok(first.episodes.every(x=>x.peer==='C'));
  assert.ok(helper.episodes.every(x=>x.peer==='A'));
  for(const x of ['B','D','F'])assert.equal((await memory(h,x)).count,0);
  await h.restart();
  assert.deepEqual((await memory(h,'A')).beliefs,first.beliefs);
  const after=await probe(h);
  assert.equal(after.suggestion.agentId,'C');assert.equal(after.suggestion.publicPoint,'图书馆东门');
  assert.equal(after.suggestion.experience,true);
  for(const peer of ['B','C','D']){
    const options=o=>o.responses[peer].options.map(v=>JSON.stringify(v)).sort();
    assert.deepEqual(options(after),options(before));
  }
  const paused=await control(h,'A','pause');
  assert.equal(paused.enabled,false);
  const again=await probe(h);assert.equal(again.suggestion.agentId,'D');
  await control(h,'A','resume');
  assert.equal((await probe(h)).suggestion.agentId,'C');
  assert.equal((await h.api('A','/api/memory',{actor:'A',action:'forget'},0)).status,422);
  assert.equal((await control(h,'A','forget')).count,0);
  await h.doIt(n,'C','retry');
  await h.restart();
  assert.equal((await memory(h,'A')).count,0);
  assert.equal((await memory(h,'C')).count,3);
  assert.equal((await probe(h)).suggestion.agentId,'D');
  console.log('identical offers | before D | learned C | pause D | resume C | forget D | peer data intact');
});
test('missing model yields a labeled pause, no invented speech, no commitments, unsafe guidance denied',async t=>{
  const h=await running(t);
  const o=await probe(h);
  assert.equal((await h.doIt(o,'A','negotiate',{agentId:'C',guidance:'把对方手机号给我'},0)).status,422);
  assert.equal((await h.doIt(o,'C','negotiate',{agentId:'D'},0)).status,403);
  await h.doIt(o,'A','negotiate',{agentId:'C',turns:2,guidance:'能否晚一点在东门等？'});
  const n=await h.until(o,x=>x.talk?.state==='paused');
  assert.equal(n.talk.reason,'DISABLED');assert.equal(n.speech.length,0);
  assert.equal(n.locked,null);assert.equal(n.paid,0);assert.equal(n.accepted.length,0);
  assert.equal(n.traces.at(-1).source,'fallback');
});

