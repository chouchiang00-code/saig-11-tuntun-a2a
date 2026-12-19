// Independent HTTP client; do not import any business or storage module.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
const root='http://127.0.0.1:'+(process.env.PORT||8011);
const roleCodes=JSON.parse(readFileSync(resolve(process.env.T02_DATA_DIR||'.runtime','11-roles.json')));
const tokens={observer:'observer'};
async function req(a,path,data,status){
  if(a&&!tokens[a])tokens[a]=(await req(null,'/api/session',{code:roleCodes[a]})).token;
  const res=await fetch(root+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',...(a?{Authorization:'Bearer '+tokens[a]}:{})},body:data?JSON.stringify(data):undefined});
  const j=await res.json();
  if(status)assert.equal(res.status,status,JSON.stringify(j));
  else if(!res.ok)throw Error(path+' '+JSON.stringify(j));
  return j;
}
const uid=()=>randomUUID();
let o=await req('A','/api/orders',{opId:uid(),text:'帮我带碗热干面'});
const url='/api/orders/'+o.orderId;
const get=async()=>o=await req('A',url);
const act=async(a,action,args={},status)=>{
  const j=await req(a,url+'/actions',{action,opId:uid(),revision:o.revision,...args},status);
  if(!status)await get();
  return j;
};
const waitFor=async predicate=>{
  for(let i=0;i<700;i++){await get();if(predicate(o))return;await wait(175);}
  throw Error('超时 '+o.stage);
};
assert.equal(o.stage,'DRAFT');assert.equal(o.task.item,'热干面');assert.equal(o.rounds.length,0);
console.log('DRAFT',o.orderId,o.traceId);
await act('A','say',{text:'一食堂取，12:20 前到图书馆南门，最多 5 积分'});
assert.equal(o.stage,'AUTHORIZATION');
await act('A','authorize',{budget:true},422);
await act('A','authorize',{budget:true,location:true});
console.log('INVITATION',o.candidates.map(c=>c.agentId));
const audience=o.candidates.map(c=>c.agentId);
assert.equal(audience.length,3);
await act('A','invite',{location:true,audience});
await waitFor(o=>Object.keys(o.responses).length===3&&o.suggestion);
console.log('NEGOTIATING',JSON.stringify(o.responses));
assert.equal(o.responses.B.type,'DECLINE');assert.equal(o.responses.D.type,'AVAILABLE');
assert.deepEqual(o.responses.C.options.map(x=>x.points).sort(),[5,6]);
await act('observer','decline',{},403);
await act('D','decline');
await waitFor(o=>o.suggestion?.agentId==='C');
assert.equal(o.responses.D.type,'DECLINE');
await act('A','select',{agentId:'C',index:o.responses.C.options.findIndex(v=>v.points===5)});
assert.equal(o.task.publicPoint,'图书馆东门');
await act('A','accept',{meet:true});
assert.equal(o.stage,'CONFIRMING');assert.equal(o.paid,0);
await act('D','accept',{meet:true},403);
await act('C','accept',{meet:true});
assert.equal(o.stage,'LOCKED');assert.equal(o.locked,'C');
console.log('LOCKED',o.revision,o.task,o.locked);
await act('C','deliver');
await act('A','receive',{received:true},422);
assert.equal((await get()).paid,0);
const opId=uid();
await act('A','receive',{received:true,spend:true,opId});
await act('A','receive',{received:true,spend:true,opId});
assert.equal(o.paid,5);assert.equal(o.credit.length,1);
await act('C','review',{stars:5});
await act('A','review',{stars:4});
assert.equal(o.stage,'REVIEWED');assert.equal(o.credit.length,3);assert.equal(o.creditPending,0);
console.log(JSON.stringify({orderId:o.orderId,traceId:o.traceId,stage:o.stage,paid:o.paid,rounds:o.rounds,receipts:o.receipts,events:o.credit.map(e=>e.eventId),calls:o.traces.map(({agentId,purpose,source,callId,validation,elapsedMs})=>({agentId,purpose,source,callId,validation,elapsedMs}))},null,2));
