import test from 'node:test';
import assert from 'node:assert/strict';
import {data,features,weights,rank,compare,median,toMinutes,checkTask} from '../domain.mjs';
import {safeSemantic,parseLocal,validateParse,validatePicks} from '../understand.mjs';
import {applyOrder,sampleOrder,stats} from '../orders.mjs';
process.env.T02_MODEL_MODE='off';
const baseline=data.requests[0];
const t=sampleOrder(baseline).task;
const sorted=v=>v.slice().sort(compare).map(c=>c.agentId);
const r=(o,b)=>applyOrder(o,b);
const action=(o,type,slot,points)=>({op:'answer',round:o.rounds.length,revision:o.revision,type,agentId:slot?.agentId,messageId:slot?.messageId,points});

test('权重向量、提高时间分后逆转、稳定同分顺序',()=>{
 const a=weights(80,60,90,80),b=weights(90,80,60,80),a2=weights(80,80,90,80);
 assert.deepEqual([a,b,a2],[76.5,78,82.5]);
 assert.ok(a<b&&b<a2);
 const tied=[{agentId:'R',score:90,eta:15},{agentId:'B',score:90,eta:15},{agentId:'T',score:90,eta:12}];
 assert.deepEqual(sorted(tied),['T','B','R']);
 assert.deepEqual(sorted([{agentId:'B',score:90.01,eta:7},{agentId:'Z',score:90.011,eta:8}]),['Z','B']);
});
test('距离与时间分界限、意愿缺省、信用中位数',()=>{
 assert.deepEqual(features(4,9,90,80),{D:80,T:60,W:90,C:80,score:76.5});
 assert.equal(features(21,28).D,0);assert.equal(features(0,28).T,100);
 assert.equal(features(4,5).W,50);assert.equal(median([10,50,80,95,null]),65);assert.equal(median([]),50);
 const people=[{agentId:'B',mockCredit:10},{agentId:'C',mockCredit:80},{agentId:'D',mockCredit:null}];
 const rows=rank(t,{people}).ranked;
 assert.equal(rows.find(x=>x.agentId==='D').C,45);assert.ok(rows.every(x=>x.W===50));
});
test('模拟距离矩阵产生首轮 B/C/D，权限、本人、已邀、离线、拒收和时间冲突均排除',()=>{
 const x=rank(t);
 assert.deepEqual(x.ranked.slice(0,3).map(c=>c.agentId),['B','C','D']);
 const people=structuredClone(data.candidates);
 people[0].online=false;people[1].blocked=true;people[2].acceptsInvites=false;people[3].publicFreeMinutes=3;
 const out=rank(t,{people,allowed:[...'BCDEFGH'],requester:'H',contacted:['F']});
 assert.deepEqual(out.ranked.map(c=>c.agentId),['G']);
 assert.equal(out.excluded.find(c=>c.agentId==='E').why,'公开空闲不足');
 assert.equal(rank({...t,deadline:'11:55'}).ranked.length,0);
 assert.equal(rank(t,{overrides:Object.fromEntries(people.map(c=>[c.agentId,0]))}).ranked.length,0);
 assert.equal(rank({...t,deadline:'12:00'}).ranked.length,2);
});
test('HH:mm、带时区和跨日截止时间，拒绝非法日期与超预算',()=>{
 assert.equal(toMinutes('12:20'),30);assert.equal(toMinutes('2026-12-19T04:20:00Z'),30);
 assert.equal(toMinutes('2026-12-20T00:05:00+08:00'),735);
 for(const x of ['24:00','2026-12-19T12:20:00','2026-02-30T11:55:00+08:00','12:60'])assert.ok(Number.isNaN(toMinutes(x)));
 for(const points of [51,'5',-1,4.8])assert.throws(()=>checkTask({...t,points}),/积分/);
});
test('十条配套求助可逐一提取，距离随场景变化',()=>{
 const first=new Set();
 for(const q of data.requests){
   const o=sampleOrder(q),p=parseLocal(o.sources[0]);
   assert.equal(p.patch.item,q.item);assert.equal(p.patch.deadline,q.deadline.slice(11,16));assert.equal(p.patch.points,q.points);
   assert.equal(p.patch.pickup,q.pickup);assert.equal(p.patch.dropoff,q.publicPoint);assert.equal(p.missing.length,0);
   const rows=rank(o.task).ranked;
   for(const row of rows)assert.equal(row.distance,q.distanceMeters[row.agentId]);
   first.add(rows[0].agentId);
 }
 assert.ok(first.size>1);
});
test('本地处理要求贯穿改口与解释，模型调用保持未尝试',async()=>{
 const o=sampleOrder(baseline);
 await r(o,{op:'parse',text:'仅本地处理，预算改成 6 积分'});
 await r(o,{op:'parse',text:'下午一点前送达'});
 await r(o,{op:'rank'});
 assert.ok(o.traces.every(t=>!t.attempted&&t.reason==='LOCAL_ONLY'&&t.callId===null));
 assert.equal(o.task.deadline,'13:00');
});
test('保留回归用例，图书馆不会把热干面变成书，改口只更新指定字段',()=>{
 const p=parseLocal('在一食堂取热干面，送去图书馆南门，十二点二十前，五积分');
 assert.deepEqual(p.patch,{pickup:'一食堂',dropoff:'图书馆南门',deadline:'12:20',points:5,item:'热干面',kind:'餐饮'});
 assert.deepEqual(parseLocal('改成八积分',p.patch).patch,{points:8});
 assert.deepEqual(parseLocal('取件点改到二食堂',p.patch).patch,{pickup:'二食堂'});
 assert.deepEqual(parseLocal('只把时间改为12:10',p.patch).patch,{deadline:'12:10'});
 assert.equal(parseLocal('20分钟内').patch.deadline,'12:10');
 assert.equal(parseLocal('下午一点半前').patch.deadline,'13:30');
 assert.ok(parseLocal('送到流星桥',p.patch).missing.some(m=>m.key==='dropoff'));
 assert.throws(()=>parseLocal('给51积分'),/积分/);
});
test('输入白名单与字段校验，拒绝任意候选、私密数据、伪造金额和虚构地点',()=>{
 assert.throws(()=>parseLocal('电话12345678'),/仅限/);
 const semantic=safeSemantic('虚构甲同学从一食堂取热干面，预算5积分。');
 assert.ok(!semantic.includes('虚构甲'));const patch={pickup:'一食堂',item:'热干面',points:5};
 assert.ok(validateParse({pickup:'一食堂',points:5},semantic,patch));
 for(const value of [{points:51},{points:8},{pickup:'模拟新门'},{secret:'x'},{offer:true},{kind:'外卖'},{item:'书'},{}]){
   assert.equal(validateParse(value,semantic,patch),false);
 }
 const row=[{agentId:'C'}];
 const pick={agentId:'C',lead:'D',support:'T'};
 assert.ok(validatePicks({picks:[pick]},row));
 for(const x of [{agentId:'B'},{lead:'T'},{support:'未知'},{amount:9}]){
   assert.equal(validatePicks({picks:[{...pick,...x}]},row),false);
 }
});
test('单人拒绝不补位、不能提前改约或扩圈，旧消息不覆盖新轮',async()=>{
 const o=sampleOrder(baseline);await r(o,{op:'rank'});await r(o,{op:'invite'});
 const prior=o.rounds[0],late=action(o,'willing',prior.slots[1]);
 await r(o,action(o,'declined',prior.slots[0]));
 assert.equal(o.status,'waiting'); assert.equal(prior.sent.length,3);
 for(const op of ['rank','invite','edit','parse'])await assert.rejects(()=>r(o,{op}),/当前进度/);
 await r(o,action(o,'timeoutAll'));assert.equal(o.status,'expand');
 await r(o,{op:'rank'});await r(o,{op:'invite'});
 assert.deepEqual(o.rounds[1].received,['E','F','G']);assert.equal(o.offset,3);
 await assert.rejects(()=>r(o,late),/旧轮次/);
});
test('两人同时愿接须二次确认，保留还价和唯一结果',async()=>{
 const o=sampleOrder(baseline);await r(o,{op:'rank'});await r(o,{op:'invite'});
 const [a,b]=o.rounds[0].slots;
 await r(o,action(o,'willing',a));await assert.rejects(()=>r(o,action(o,'counter',b,51)),/积分/);
 await r(o,action(o,'counter',b,6));assert.equal(stats([o]).wins,0);
 await assert.rejects(()=>r(o,action(o,'confirm',b,5)),/积分/);
 await r(o,action(o,'confirm',b,6));await assert.rejects(()=>r(o,action(o,'confirm',a,5)));
 assert.equal(o.winner,b.agentId);assert.equal(o.finalPoints,6);assert.equal(a.status,'closed');
});
test('时间冲突可视对照、发送与实际收件分开、失联不允许接单',async()=>{
 const o=sampleOrder(baseline);await r(o,{op:'rank'});await r(o,{op:'rank',override:{agentId:'B',free:0}});
 assert.deepEqual(o.diff.map(d=>d.agentId),['B','C','D','E']);await r(o,{op:'invite',drop:'C'});
 const round=o.rounds[0];
 assert.deepEqual(round.sent,['C','D','E']);assert.deepEqual(round.received,['D','E']);
 await assert.rejects(()=>r(o,action(o,'willing',round.slots[0])));
 await r(o,action(o,'timeoutAll'));await r(o,{op:'stop'});assert.equal(stats([o]).failed,1);
 await r(o,{op:'retry'});await r(o,{op:'rank'});assert.equal(o.failures.length,1);
 assert.ok(o.preview.ranked.every(x=>!round.sent.includes(x.agentId)));
});
test('持续全拒能耗尽候选，第三轮不强制成功，全程不重问、不超额',async()=>{
 const o=sampleOrder(baseline);
 const asked=[];
 do{
   await r(o,{op:'rank'});if(o.status==='failed')break;
   await r(o,{op:'invite'});asked.push(...o.rounds.at(-1).sent);await r(o,action(o,'declineAll'));
 }while(o.status==='expand'&&asked.length<=20);
 assert.equal(o.status,'failed');assert.equal(new Set(asked).size,asked.length);
 assert.equal(o.rounds.length,7);assert.equal(stats([o]).peak,3);assert.equal(stats([o]).mean,null);
});
test('10 单达标门槛同时检验全接与总轮数，未接和进行中分开',()=>{
 const r={sent:['B'],received:['B']};
 const xs=Array.from({length:10},()=>({status:'confirmed',rounds:[r,r,r]}));
 assert.equal(stats(xs).eligible,true);xs[0].rounds.push(r);assert.equal(stats(xs).eligible,false);
 xs[0].status='failed';xs[1].status='draft';
 const s=stats(xs);
 assert.equal(s.mean,3);assert.equal(s.failed,1);assert.equal(s.pending,1);assert.equal(s.successRate,80);assert.equal(s.eligible,false);
});
