// Client only. No application imports and no database access.
import {ClientFactory,JsonRpcTransportFactory} from '@a2a-js/sdk/client';
import {ListTasksRequest,SendMessageRequest,TaskState,Task,AgentCard,StreamResponse} from '@a2a-js/sdk';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const endpoint=process.env.A2A_URL||process.argv[2];
const credential=process.env.A2A_BEARER;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint||'')||!credential)throw Error('请设置本次智能体的 A2A_URL 以及独立客户端的 A2A_BEARER。');
const calls=[];
const fetchImpl=async(input,init)=>{
  const u=new URL(input?.url||input);
  assert.equal(u.origin,endpoint);
  const headers=new Headers(input?.headers||init?.headers);
  headers.set('Authorization','Bearer '+credential);
  headers.set('A2A-Version','1.0');
  if(init?.body)calls.push(JSON.parse(init.body).method);
  return fetch(input,{...init,headers,redirect:'error'});
};
const factory=new ClientFactory({transports:[new JsonRpcTransportFactory({fetchImpl})]});
const client=await factory.createFromUrl(endpoint);
const card=AgentCard.toJSON(await client.getAgentCard());
assert.equal(card.supportedInterfaces[0].protocolVersion,'1.0');
assert.equal(card.supportedInterfaces[0].protocolBinding,'JSONRPC');
assert.equal(card.supportedInterfaces[0].url,endpoint+'/a2a');
assert.equal(card.securitySchemes.campus.httpAuthSecurityScheme.scheme,'Bearer');
assert.ok(card.securityRequirements[0].schemes.campus);
const send=(text,extra={},configuration={})=>SendMessageRequest.fromJSON({message:{role:'ROLE_USER',parts:[{text}],messageId:randomUUID(),...extra},configuration});
const first=send('帮我带一份热干面');
const t=await client.sendMessage(first);
assert.equal(t.status.state,TaskState.TASK_STATE_INPUT_REQUIRED);
assert.equal((await client.sendMessage(first)).id,t.id);
const check=await client.getTask({id:t.id,historyLength:0});
assert.equal(check.history.length,0);
const u=await client.sendMessage(send('从一食堂取，12:20前送到图书馆南门，给5积分',{taskId:t.id}));
assert.equal(u.contextId,t.contextId);
assert.equal(u.id,t.id);
assert.equal(u.history.length,4);
const offers=Task.toJSON(u).status.message.parts.find(x=>x.data)?.data;
assert.equal(offers.binding,false);
assert.ok(offers.options.length);
const wanted=u.id;
const list=await client.listTasks(ListTasksRequest.fromJSON({contextId:u.contextId,pageSize:1,historyLength:1}));
assert.equal(list.tasks[0].id,wanted);
assert.equal(list.tasks[0].history.length,1);
const finish=await client.sendMessage(send('结束询价',{taskId:wanted,contextId:u.contextId}));
assert.equal(finish.status.state,TaskState.TASK_STATE_COMPLETED);
assert.equal(finish.artifacts.length,1);
const events=[];
for await(const event of client.sendMessageStream(send('想要一碗鸡蛋面',{contextId:u.contextId}))){
  events.push(StreamResponse.toJSON(event));
  if(events.at(-1).statusUpdate?.status.state==='TASK_STATE_INPUT_REQUIRED')break;
}
assert.ok(events[0].task?.id);
assert.equal(events.at(-1).statusUpdate?.status.state,'TASK_STATE_INPUT_REQUIRED');
const other=events[0].task.id;
const resumed=[];
let canceled;
for await (const event of client.resubscribeTask({id:other})){
  resumed.push(StreamResponse.toJSON(event));
  if(resumed.length===1)canceled=await client.cancelTask({id:other});
}
assert.equal(resumed[0]?.task?.id,other);
assert.equal(resumed.at(-1)?.statusUpdate?.status.state,'TASK_STATE_CANCELED');
assert.equal(canceled.status.state,TaskState.TASK_STATE_CANCELED);
const page1=await client.listTasks(ListTasksRequest.fromJSON({contextId:u.contextId,pageSize:1}));
assert.equal(page1.totalSize,2);assert.ok(page1.nextPageToken);
const page2=await client.listTasks(ListTasksRequest.fromJSON({contextId:u.contextId,pageSize:1,pageToken:page1.nextPageToken}));
assert.notEqual(page1.tasks[0].id,page2.tasks[0].id);
const asyncTask=await client.sendMessage(send('请帮我带一份水饺',{},{returnImmediately:true}));
assert.ok([TaskState.TASK_STATE_SUBMITTED,TaskState.TASK_STATE_WORKING].includes(asyncTask.status.state));
const get=await client.getTask({id:asyncTask.id});
assert.equal(get.id,asyncTask.id);
await client.cancelTask({id:asyncTask.id});
const sdk=JSON.parse(readFileSync(new URL('./node_modules/@a2a-js/sdk/package.json',import.meta.url),'utf8'));
console.log(JSON.stringify({ok:true,at:new Date().toISOString(),sdk:sdk.name,version:sdk.version,name:card.name,protocol:'1.0',binding:'JSONRPC',taskId:wanted,
  steps:['discover','deduplicate','resume','get','list','complete','stream','subscribe','cancel','page','nonblocking'],methods:[...new Set(calls)],stream:events.map(v=>v.task?.status.state||v.statusUpdate?.status.state),
  subscription:resumed.map(v=>v.task?.status.state||v.statusUpdate?.status.state),offerCount:offers.options.length,source:offers.source}));
