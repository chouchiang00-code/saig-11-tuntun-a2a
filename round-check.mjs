// Public HTTP regression for explicit whole-round cancellation. Run with a fresh data directory.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
const url='http://127.0.0.1:'+(Number(process.env.PORT)||8011);
const codes=JSON.parse(readFileSync(resolve(process.env.T02_DATA_DIR||'.runtime','11-roles.json')));
const tokens={};
async function call(actor,path,input,status=200){
  if(actor&&!tokens[actor])tokens[actor]=(await call(null,'/api/session',{code:codes[actor]})).token;
  const res=await fetch(url+path,{method:input?'POST':'GET',headers:{'Content-Type':'application/json',...(actor?{Authorization:'Bearer '+tokens[actor]}:{})},body:input&&JSON.stringify(input)});
  const body=await res.json();
  assert.equal(res.status,status,path+' '+(body.error||'unexpected status'));
  return body;
}
let o;
async function act(actor,action,extra={},expected=200){
  const r=await call(actor,'/api/orders/'+o.orderId+'/actions',{action,revision:o.revision,opId:randomUUID(),...extra},expected);
  if(expected===200)o=await call('A','/api/orders/'+r.orderId);
  return r;
}
const authorize=()=>act('A','authorize',{location:true,budget:true});
const send=()=>act('A','invite',{location:true,audience:o.candidates.map(v=>v.agentId)});
const create=()=>call('A','/api/orders',{text:'一食堂取热干面，12:20 前到图书馆南门，最多 5 积分',opId:randomUUID()},201);
try{
  o=await create();
  await authorize();
  const old=o.orderId;
  await act('A','next',{},409);
  await act('A','edit',{replaceOrder:true});
  assert.notEqual(o.orderId,old);assert.equal(o.stage,'DRAFT');
  assert.equal((await call('A','/api/orders/'+old)).stage,'CANCELLED');
  await act('A','say',{text:'热干面'});
  await authorize();
  await send();
  for(let i=0;i<500;i++){
    o=await call('A','/api/orders/'+o.orderId);
    if(o.responses.B&&o.responses.C&&o.responses.D)break;
    await pause(150);
  }
  assert.equal(o.responses.D?.type,'AVAILABLE');
  await act('D','decline');
  assert.deepEqual(o.rounds[0].sent.slice().sort(),['B','C','D']);
  assert.equal(o.rounds.length,1);
  assert.equal((await act('A','next',{},422)).error,'WITHDRAW_REQUIRED');
  await act('A','next',{withdrawRound:true});
  assert.deepEqual(o.rounds[0].cancelled,['C']);
  assert.equal(o.rounds[0].replies.at(-1).type,'CANCELLED');
  const outgoing=o.messages.filter(e=>e.msg.type==='WITHDRAW'&&e.msg.payload.reason==='CLOSED').map(e=>e.msg.to);
  assert.deepEqual(outgoing,['C']);
  await authorize();
  assert.equal(o.round,2);assert.equal(o.stage,'INVITATION');
  assert.equal(o.rounds[1].sent.length,0);
  assert.ok(o.rounds[1].recommended.length>0&&o.rounds[1].recommended.every(a=>!o.rounds[0].sent.includes(a)));
  await send();
  assert.ok(o.rounds[1].sent.length>0);
  await act('A','cancel');
  console.log(JSON.stringify({test:'explicit-withdrawal',oldOrder:old,orderId:o.orderId,traceId:o.traceId,mode:o.connections,rounds:o.rounds,withdrawn:outgoing,stage:o.stage},null,2));
}finally{
  for(const actor of Object.keys(tokens))await call(actor,'/api/logout',{}).catch(()=>{});
}
