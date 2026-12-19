// Public HTTP scenario. --prepare leaves two choices for the candidate in an existing instance.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:'+(Number(process.env.PORT)||8011);
const roles=JSON.parse(readFileSync(resolve(process.env.T02_DATA_DIR||'.runtime','11-roles.json')));
const tokens={};
const dual=(await (await fetch(base+'/health')).json()).twoRequesters;
const second=dual?'AD':'A';
async function api(actor,path,body,status=200){
  if(actor&&!tokens[actor])tokens[actor]=(await api(null,'/api/session',{code:roles[actor]})).token;
  const res=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(actor?{Authorization:'Bearer '+tokens[actor]}:{})},body:body&&JSON.stringify(body)});
  const data=await res.json();assert.equal(res.status,status,data.error||'unexpected response');return data;
}
const get=(o,actor=o.requester,code=200)=>api(actor,'/api/orders/'+o.orderId,null,code);
const act=(o,a,action,args={})=>api(a,'/api/orders/'+o.orderId+'/actions',{revision:o.revision,opId:randomUUID(),action,...args});
const home=a=>api(a,'/api/home');
async function until(o,fn){
  for(let i=0;i<500;i++){const n=await get(o);if(fn(n))return n;await pause(150);}
  throw Error('等待订单进度超时');
}
async function prepare(a,item){
  let o=await api(a,'/api/orders',{text:'一食堂取'+item+'，12:20 前到图书馆南门，最多 5 积分',opId:randomUUID()},201);
  o=await act(o,a,'authorize',{budget:true,location:true});
  o=await act(o,a,'invite',{location:true,audience:o.candidates.map(v=>v.agentId)});
  o=await until(o,v=>v.responses.C&&v.responses.D&&v.suggestion);
  o=await act(o,a,'select',{agentId:'C',index:o.responses.C.options.findIndex(v=>v.points===5)});
  return act(o,a,'accept',{meet:true});
}
try{
  const one=await prepare('A','热干面');
  const two=await prepare(second,'牛肉面');
  const choices=(await home('C')).orders.filter(v=>v.canChoose);
  assert.ok([one,two].every(o=>choices.some(c=>o.orderId===c.orderId)));
  if(dual){
    await get(one,second,403);await get(two,'A',403);
    assert.ok(!(await home('A')).orders.some(v=>v.orderId===two.orderId));
    assert.ok(!(await home(second)).orders.some(v=>v.orderId===one.orderId));
  }
  const report={twoRequesters:dual,orders:[one.orderId,two.orderId],choices:choices.length};
  if(process.argv.includes('--prepare')){
    console.log(JSON.stringify({...report,stage:'等待 C 本人选择'},null,2));
  }else{
    const locked=await act(two,'C','accept',{meet:true});
    const other=await until(one,v=>v.stage==='NEGOTIATING'&&v.responses.C.type==='DECLINE');
    assert.equal(locked.stage,'LOCKED');assert.equal(locked.locked,'C');
    assert.equal(other.locked,null);assert.equal(other.paid,0);assert.deepEqual(other.accepted,[]);
    assert.ok(!JSON.stringify(other).includes(two.orderId)&&!JSON.stringify(other).includes('牛肉面'));
    assert.equal((await home('C')).capacity.state,'LOCKED');
    const alternate=await act(other,'A','select',{agentId:'D',index:0});
    const pending=await act(alternate,'A','accept',{meet:true});
    assert.equal((await act(pending,'D','accept',{meet:true})).locked,'D');
    await act(locked,'C','deliver');
    assert.equal((await home('C')).capacity.state,'DELIVERED');
    await act(locked,second,'receive',{received:true,spend:true});
    assert.equal((await home('C')).capacity.state,'FREE');
    await act(pending,'D','deliver');await act(pending,'A','receive',{received:true,spend:true});
    console.log(JSON.stringify({...report,chosen:two.orderId,chosenBy:'C',otherResult:'NEGOTIATING',alternate:'D',ownersIsolated:dual?'403 in both directions':'one requester',afterReceipt:'FREE'},null,2));
  }
}finally{
  for(const k of Object.keys(tokens))await api(k,'/api/logout',{}).catch(()=>{});
}
