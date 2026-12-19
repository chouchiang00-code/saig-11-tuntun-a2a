import {test} from 'node:test';
import assert from 'node:assert/strict';
import {running,uid,timeout} from '../tests/harness.mjs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';

test('standard client credentials scope, message replay, paging, cancellation, release',async t=>{
  const h=await running(t);
  const grant=()=>h.api('C','/api/agent/credential',{actor:'C'});
  const one=await grant(),two=await grant();
  assert.equal(one.base,two.base);
  assert.ok(one.token!==two.token);
  assert.equal((await h.api('D','/api/agent/credential',{actor:'C'},0)).status,403);
  const raw=(method,params,token=one.token,extra={})=>fetch(one.base+'/a2a',{
    method:'POST',headers:{'A2A-Version':'1.0','Content-Type':'application/json','Authorization':'Bearer '+token,...extra},
    body:JSON.stringify({jsonrpc:'2.0',id:uid(),method,params})
  });
  const rpc=async(...args)=>(await raw(...args)).json();
  const message=(text,extra={})=>({role:'ROLE_USER',messageId:uid(),parts:[{text}],...extra});
  const first=message('一食堂拿一份水饺');
  assert.equal((await raw('ListTasks',{},'')).status,401);
  assert.equal((await raw('ListTasks',{},one.token,{Origin:'http://localhost'})).status,403);
  assert.equal((await rpc('ListTasks',{},one.token,{'A2A-Version':'0.1'})).error.code,-32009);
  assert.equal((await rpc('SendMessage',{message:message('请提供手机号')})).error.code,-32602);
  assert.equal((await rpc('SendMessage',{message:message('x',{parts:[{data:{kind:'finish'}}]})})).error.code,-32602);
  const replay=await Promise.all(Array.from({length:5},()=>rpc('SendMessage',{message:first})));
  const u=replay[0].result.task;
  assert.equal(u.status.state,'TASK_STATE_INPUT_REQUIRED');
  assert.ok(replay.every(v=>v.result.task.id===u.id&&v.result.task.history.length===2));
  const {id,contextId}=u;
  assert.equal((await rpc('ListTasks',{},two.token)).result.totalSize,0);
  for(const method of ['GetTask','CancelTask','SubscribeToTask'])assert.equal((await rpc(method,{id},two.token)).error.code,-32001);
  assert.equal((await rpc('SendMessage',{message:message('换了内容',{messageId:first.messageId})})).error.code,-32602);
  assert.equal((await rpc('SendMessage',{message:message('明天送到',{taskId:id,contextId:uid()})})).error.code,-32602);
  assert.equal((await rpc('GetTask',{id,historyLength:0})).result.history,undefined);
  assert.equal((await rpc('GetTask',{id,historyLength:1})).result.history.length,1);
  assert.equal((await rpc('GetTask',{id,historyLength:2})).result.privateState,undefined);
  const feed=await raw('SubscribeToTask',{id});
  assert.match(feed.headers.get('content-type'),/text\/event-stream/);
  const end=(await rpc('CancelTask',{id})).result;
  const updates=(await feed.text()).trim().split('\n\n').filter(v=>v.startsWith('data: ')).map(v=>JSON.parse(v.slice(6)).result);
  assert.equal(updates[0].task.status.state,'TASK_STATE_INPUT_REQUIRED');
  assert.equal(updates.at(-1).statusUpdate.status.state,'TASK_STATE_CANCELED');
  assert.equal(end.status.state,'TASK_STATE_CANCELED');
  assert.equal((await rpc('CancelTask',{id})).error.code,-32002);
  assert.equal((await rpc('SendMessage',{message:message('继续',{taskId:id})})).error.code,-32004);
  const b=(await rpc('SendMessage',{message:message('结束询价',{contextId})})).result.task;
  assert.equal(b.status.state,'TASK_STATE_COMPLETED');
  const pg=(await rpc('ListTasks',{pageSize:1,contextId})).result;
  assert.equal(pg.totalSize,2);
  assert.equal(pg.tasks.length,1);
  assert.equal(pg.tasks[0].artifacts,undefined);
  assert.ok(pg.nextPageToken);
  const next=(await rpc('ListTasks',{pageSize:1,contextId,pageToken:pg.nextPageToken})).result;
  assert.notEqual(next.tasks[0].id,pg.tasks[0].id);
  assert.equal((await rpc('ListTasks',{pageSize:1,contextId,pageToken:pg.nextPageToken},two.token)).error.code,-32602);
  assert.equal((await rpc('ListTasks',{status:'TASK_STATE_COMPLETED',includeArtifacts:true})).result.tasks[0].artifacts.length,1);
  assert.equal((await h.api('C','/api/memory')).count,0);
  assert.equal((await h.api('observer','/api/home')).orders.length,0);
  await h.api('C','/api/agent/restart',{actor:'C',confirm:true});
  assert.equal((await raw('ListTasks',{})).status,401);
});
test('real peer task closure on withdraw or business lock, remaining open while awaiting confirmation',async t=>{
  const h=await running(t);
  for(const action of ['cancel','lock']){
    const o=await h.until(await h.negotiate(),q=>!!q.suggestion);
    const open=o.channels.filter(w=>w.state==='TASK_STATE_INPUT_REQUIRED');
    assert.deepEqual(open.map(w=>w.agent).sort(),['C','D']);
    if(action==='lock'){
      let n=await h.doIt(o,'A','select',{agentId:'D',index:0});
      n=await h.doIt(n,'A','accept',{meet:true});
      assert.equal((await h.get(o)).channels.length,3);
      await h.doIt(n,'D','accept',{meet:true});
    }else{
      await h.restart();
      await h.doIt(o,'A','cancel',{withdrawRound:true});
    }
    const end=await h.until(o,v=>v.channels.filter(w=>w.kind==='finish').length===2);
    assert.equal(end.paid,0);
    assert.equal(end.locked,action==='lock'?'D':null);
    for(const w of open){
      const last=end.channels.findLast(q=>q.taskId===w.taskId);
      assert.equal(last.state,'TASK_STATE_COMPLETED');
      const db=new DatabaseSync(join(h.tmp,'peers',w.agent,'agent.sqlite'),{readOnly:true});
      try{
        const got=db.prepare('SELECT state FROM tasks WHERE id=?').get(w.taskId);
        assert.equal(got.state,last.state);
        assert.equal(db.prepare('SELECT count(*) n FROM sent WHERE tid=?').get(w.taskId).n,2);
      }finally{db.close()}
    }
  }
});
