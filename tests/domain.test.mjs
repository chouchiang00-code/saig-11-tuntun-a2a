import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,requester,campus,parseLocal,profileList,quote,rankOptions,profilePatch,missing,at,validateTask,estimateRoute} from '../domain.mjs';
const profiles=profileList();
const proposal=(p,task)=>quote(p,task,fixture.clock,[task.publicPoint,...campus.defaultAlternatives]);
const task=parseLocal(fixture.utterance).task;
test('30 independent profiles, partial request and simulated campus time',()=>{
  assert.equal(profiles.length,30);assert.equal(new Set(profiles.map(p=>p.agentId)).size,30);
  assert.equal(requester,'A');
  const first=parseLocal('帮我带碗热干面').task;
  assert.deepEqual(missing(first),['pickup','publicPoint','deadline','points']);
  const last=parseLocal('一食堂取，12:20 前到图书馆南门，最多 5 积分',first).task;
  assert.deepEqual(validateTask(last),task);
  assert.equal(task.deadline,at('12:20'));
});
test('fresh Chinese input, disallowed amount, real information and malformed time',()=>{
  const next=parseLocal('请从二食堂带份牛肉面，十二点二十八前送到图书馆东门，七积分');
  assert.deepEqual(next.task,{item:'牛肉面',pickup:'二食堂',deadline:at('12:28'),publicPoint:'图书馆东门',points:7});
  for(const bad of ['0积分','51积分','-1积分','1.5积分','5元','电话','12:65前','10:15前','微信号','虚构编号0000000'])assert.throws(()=>parseLocal(bad));
  assert.equal(parseLocal('最多 50 个积分').task.points,50);
  assert.ok(!parseLocal('保密秘密标签，帮我带份热干面').safeText.includes('标签'));
});
test('route formula follows private strategy when aliases and order change',()=>{
  const shuffled=[profiles[3],profiles[1],profiles[2]].map((p,i)=>({...p,agentId:['XA','YB','ZC'][i]}));
  assert.deepEqual(shuffled.map(p=>proposal(p,task).type),['AVAILABLE','DECLINE','COUNTER']);
  const offers=proposal(shuffled[2],task).options;
  assert.deepEqual(offers.map(v=>[v.publicPoint,v.points]),[['图书馆南门',6],['图书馆东门',5]]);
  assert.equal(estimateRoute(shuffled[2],task,'图书馆东门').minutes,13);
  assert.equal(proposal(profilePatch(shuffled[2],{start:'12:19'}),task).type,'DECLINE');
  assert.throws(()=>profilePatch(shuffled[2],{start:'13:50',end:'12:00'}));
  assert.equal(proposal(profilePatch(shuffled[2],{privateMinPoints:5}),task).type,'AVAILABLE');
  const old=campus.destinations['图书馆东门'].cost;
  try{campus.destinations['图书馆东门'].cost=3;assert.equal(proposal(shuffled[2],task).options[1].points,8);}
  finally{campus.destinations['图书馆东门'].cost=old;}
});
test('public allowed points constrain proposals, non-binding comparison',()=>{
  const p=profiles[2],a=quote(p,task,fixture.clock,[task.publicPoint]);
  assert.equal(a.options.length,1);assert.equal(a.options[0].binding,false);
  assert.equal(quote({...p,allowCounter:false},task,fixture.clock,[task.publicPoint]).type,'DECLINE');
  const ranked=rankOptions({x:{agentId:'X',...proposal(p,task)},y:{agentId:'Y',...proposal(profiles[3],task)}},task);
  assert.deepEqual(ranked.map(v=>v.agentId),['Y','X','X']);
});

test('ambiguous choices remain missing, including replacement fields',()=>{
  const v=parseLocal('带热干面还是牛肉面，一食堂或二食堂取，图书馆南门或东门，12:20 或 12:30，5 积分还是 7 积分',task);
  assert.equal(missing(v.task).length,5);
  assert.equal(parseLocal('蛋炒饭').task.item,'蛋炒饭');
  assert.throws(()=>parseLocal('秘密号码０００００００'));
});


test('grounded model proposals may complete fields missed by the local literal parser',async()=>{
  const {verifyExtraction}=await import('../domain.mjs');
  const text='从二食堂带份牛肉面，12:28 前送到图书馆朝东的门，给 7 积分';
  const parsed=parseLocal(text);
  assert.deepEqual(missing(parsed.task),['publicPoint']);
  const proposed={...parsed.task,deadline:'12:28',publicPoint:'图书馆东门'};
  assert.equal(verifyExtraction(proposed,parsed),true);
  for(const override of [{publicPoint:'图书馆南门'},{points:8},{points:51},{deadline:'12:30'},{item:'奶茶'},{policy:true},{pickup:'一食堂'}])assert.equal(verifyExtraction({...proposed,...override},parsed),false);
  const ambiguous=parseLocal('送到图书馆朝东的门或图书馆南门');
  assert.ok(ambiguous.ambiguous.includes('publicPoint'));
  assert.equal(verifyExtraction({item:null,publicPoint:'图书馆东门',points:null,deadline:null,pickup:null},ambiguous),false);
  const relative=parseLocal('从二号餐厅带份牛肉面，三十八分钟内到图书馆朝东的门，积分给7');
  assert.equal(verifyExtraction(proposed,relative),true);
  assert.equal(verifyExtraction({...proposed,deadline:'12:27'},relative),false);
  assert.equal(verifyExtraction({...proposed,points:50},relative),false);
  assert.equal(verifyExtraction({...proposed,publicPoint:'图书馆东门'},parseLocal('图书馆朝东的门不要去了')),false);
  const fake=parseLocal('图书馆秘密分隔朝东的门');
  assert.equal(verifyExtraction({item:null,publicPoint:'图书馆东门',points:null,deadline:null,pickup:null},fake),false);
});

