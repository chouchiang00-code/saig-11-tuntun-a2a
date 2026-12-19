import {test,before,after} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';

let server,base,peer,reply=null,readCount=0;
const secret=randomUUID(),headers={authorization:'Bearer '+secret};
const sample={requester:'A',traceId:randomUUID(),orderId:randomUUID(),revision:1,round:1,allowed:[...'BCDEFGHI'],contacted:[],
 task:{item:'热干面',pickup:'一食堂',dropoff:'图书馆南门',deadline:'2026-12-19T12:20:00+08:00',points:5}};
before(async()=>{
 peer=createServer((req,res)=>{
   assert.equal(req.headers.authorization,'Bearer '+secret);assert.equal(req.method,'GET');readCount++;
   if(!reply)res.statusCode=503;
   res.setHeader('Content-Type','application/json');
   res.end(JSON.stringify(reply));
 });
 peer.listen(0,'127.0.0.1');await once(peer,'listening');
 process.env.T02_SERVICE_KEY=secret;process.env.T02_MODEL_MODE='off';process.env.PORT='0';
 process.env.T02_DATA_DIR=mkdtempSync(join(tmpdir(),'匹配接口-'));
 process.env.T02_A2A_URL='http://127.0.0.1:'+peer.address().port;
 ({server}=await import('../server.mjs'));
 if(!server.listening)await once(server,'listening');
 base='http://127.0.0.1:'+server.address().port;
});
after(()=>{server.close();peer.close()});

async function req(path,b,h={}){
 const r=await fetch(base+path,{method:b?'POST':'GET',headers:{...h,'content-type':'application/json'},body:b?JSON.stringify(b):undefined});
 const payload=await r.json();assert.ok(!JSON.stringify(payload).includes(secret));
 return {status:r.status,payload,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const match=x=>req('/v1/matches',x,headers);
const state=cookie=>req('/api/state',null,cookie?{cookie}:{});
const op=(cookie,body)=>req('/api/action',body,{cookie});
const change=(cookie,s,params)=>op(cookie,{actionId:randomUUID(),version:s.version,orderId:s.batch.selected,...params});
const active=s=>s.batch.orders.find(x=>x.orderId===s.batch.selected);
test('本机健康检查、鉴权和最小静态文件范围',async()=>{
 assert.deepEqual((await req('/health')).payload,{ok:true,order:15});
 assert.equal((await req('/v1/matches',sample)).status,401);
 assert.equal((await req('/v1/matches',sample,{authorization:'Bearer bad'})).status,401);
 assert.equal((await req('/api/state',null,{origin:'http://localhost:99'})).status,403);
 assert.equal((await req('/api/action',{role:'admin'})).status,401);
 const {cookie}=await state();
 assert.deepEqual((await req('/api/example',null,{cookie})).payload.map(r=>r.score),[76.5,78,82.5]);
 assert.equal((await req('/model.mjs')).status,404);
 assert.equal((await req('/local-model.json')).status,404);
 assert.equal((await req('/api/state',null,{'sec-fetch-site':'cross-site'})).status,403);
});
test('跨模块条件校验，权限内最多三人，零候选不虚构结果',async()=>{
 for(const bad of [{round:0},{revision:0},{allowed:null},{contacted:[null]},{task:{...sample.task,points:51}},{task:{...sample.task,deadline:'无效'}}]){
   assert.equal((await match({...sample,...bad})).status,400);
 }
 assert.deepEqual((await match({...sample,orderId:randomUUID(),allowed:[]})).payload.candidates,[]);
 const res=await match({...sample,orderId:randomUUID(),allowed:['B','C','B','D'],contacted:['B']});
 assert.deepEqual(res.payload.candidates.map(c=>c.agentId),['C','D']);
 assert.deepEqual(Object.keys(res.payload.candidates[0]).sort(),['agentId','reason','score']);
});
test('同号同参并发返回相同名单，改约、跳轮与遗漏既往名单拒绝',async()=>{
 const first=await Promise.all(Array.from({length:8},()=>match(sample)));
 for(const x of first){assert.equal(x.status,200);assert.deepEqual(x.payload,first[0].payload)}
 assert.deepEqual(first[0].payload.candidates.map(c=>c.agentId),['B','C','D']);assert.equal(readCount,0);
 for(const delta of [{revision:2},{allowed:['D']},{traceId:'zzz'},{round:3},{round:2,contacted:['B']}])assert.equal((await match({...sample,...delta})).status,409);
});
test('联演回执故障、缺失、单拒、全拒与撤回，未核对时从不填充收件',async()=>{
 const {cookie}=await state();const check=()=>req('/api/receipt',{orderId:sample.orderId},{cookie});
 const next={...sample,round:2,contacted:['B','C','D']};
 reply=null;assert.equal((await match(next)).status,503);
 let response=(await check()).payload;assert.equal(response.rounds[0].receipt,null);
 const row={round:1,recommended:[...'BCD'],sent:[...'BCD'],received:[...'BCD'],timedOut:[],confirmed:[],replies:[{agentId:'B',type:'DECLINE'}]};
 reply={orderId:sample.orderId,traceId:sample.traceId,rounds:[row]};
 assert.equal((await match(next)).status,409);
 row.received.push('Z');assert.equal((await match(next)).status,502);row.received.pop();
 row.timedOut.push('C');row.confirmed.push('D');row.cancelled=['D'];
 assert.equal((await match(next)).status,409);row.confirmed=[];
 response=(await check()).payload;assert.deepEqual(response.rounds[0].receipt.received,[...'BCD']);
 const pairs=await Promise.all([match(next),match(next)]);
 assert.equal(pairs[0].status,200);assert.deepEqual(pairs[0].payload,pairs[1].payload);
 assert.deepEqual(pairs[0].payload.candidates.map(c=>c.agentId),[...'EFG']);
 const row2={round:2,recommended:[...'EFG'],sent:[...'EFG'],received:[...'EFG'],timedOut:[],confirmed:[],replies:[...'EFG'].map(agentId=>({agentId,type:'DECLINE'}))};
 reply.rounds.push(row2);assert.equal((await match({...sample,round:3,contacted:[...'BCDEFG']})).status,200);
});
test('浏览器会话隔离、动作去重、不同参数冲突与读回恢复',async()=>{
 const a=await state(),b=await state();
 assert.notEqual(a.cookie,b.cookie);
 const body={op:'parse',actionId:randomUUID(),version:a.payload.version,text:'从打印店取资料，12:20 前送到实验楼大厅，5积分'};
 const pair=await Promise.all([op(a.cookie,body),op(a.cookie,body)]);
 assert.deepEqual(pair[0].payload,pair[1].payload);
 assert.equal((await op(a.cookie,{...body,text:'改成6积分'})).status,409);
 assert.equal((await state(a.cookie)).payload.batch.orders.length,1);
 assert.equal((await state(b.cookie)).payload.batch.orders.length,0);
 assert.equal((await change(b.cookie,b.payload,{op:'choose',orderId:pair[0].payload.batch.selected})).status,400);
});
test('不同动作并发确认仅一个成功，旧版本和迟到答复不能覆盖',async()=>{
 const {cookie,payload}=await state();
 let s=payload;
 async function once(b){const r=await change(cookie,s,b);assert.equal(r.status,200,r.payload.message);s=r.payload}
 await once({op:'parse',text:'从一食堂带热干面，12:20 前送到图书馆南门，给 5 积分'});
 await once({op:'rank'});await once({op:'invite'});
 const slots=active(s).rounds[0].slots;
 const reply=(slot,type)=>({op:'answer',type,points:5,round:1,revision:1,agentId:slot.agentId,messageId:slot.messageId});
 for(const c of slots.slice(0,2))await once(reply(c,'willing'));
 const rr=await Promise.all(slots.slice(0,2).map(c=>change(cookie,s,reply(c,'confirm'))));
 assert.deepEqual(rr.map(x=>x.status).sort(),[200,409]);
 const won=(await state(cookie)).payload;
 assert.equal(won.stats.wins,1);assert.equal(active(won).rounds[0].slots.filter(c=>c.status==='confirmed').length,1);
 assert.equal((await change(cookie,won,reply(slots[2],'willing'))).status,409);
});
test('现场批次禁止载入既定问答、改动空闲或故障注入，十单封顶',async()=>{
 const {cookie,payload}=await state();
 let s=payload;
 const run=async(params,code=200)=>{
   const r=await change(cookie,s,params);assert.equal(r.status,code);
   if(code===200)s=r.payload;
 };
 await run({op:'newBatch',mode:'onsite',seed:true},400);
 await run({op:'newBatch',mode:'onsite'});
 await run({op:'parse',text:'从一食堂带热干面，12:20 前送到图书馆南门，给 5 积分'});
 await run({op:'rank',override:{agentId:'B',free:0}},400);await run({op:'rank'});
 await run({op:'invite',drop:'B'},400);
 await run({op:'newBatch',mode:'practice',seed:true});assert.equal(s.batch.orders.length,10);
 await run({op:'parse',text:'新增求助',orderId:null},409);
});
