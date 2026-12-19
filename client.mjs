// Standalone tuntun/1 candidate. Uses only documented HTTP endpoints.
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
const url='http://127.0.0.1:'+(Number(process.env.PORT)||8011);
const mode=process.argv[2]||'list';
let token;
async function http(path,payload,expected){
  const res=await fetch(url+path,{method:payload?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:payload?JSON.stringify(payload):undefined});
  const r=await res.json();
  if(expected&&res.status!==expected||!expected&&!res.ok)throw Error(res.status+' '+r.error+' '+r.message);
  return r;
}
async function run(){
  let code=process.env.T02_ROLE_CODE;
  if(!code){
    const input=createInterface({input:process.stdin,output:process.stdout});
    try{code=await input.question('虚构候选角色码（终端将回显，请勿录屏） ');}finally{input.close();}
  }
  token=(await http('/api/session',{code})).token;
  const {actor,inbox}=await http('/v1/inbox');
  if(mode==='list')return console.log(JSON.stringify({actor,inbox},null,2));
  if(!['reply','decline','verify'].includes(mode))throw Error('用法 node client.mjs list|reply|decline|verify [orderId]');
  const oid=process.argv[3];
  if(!oid&&inbox.length>1)throw Error('本收件箱有多份邀请，请追加 orderId');
  const packet=inbox.find(x=>!oid||x.request.orderId===oid);
  if(!packet)throw Error('没有待处理邀请。请先在接单偏好中选择独立客户端回复，再由发起人邀请。');
  const {request:r,permitted:p}=packet;
  const m={...r,messageId:'msg_'+randomUUID(),replyTo:r.messageId,from:actor,to:r.from,type:mode==='decline'?'DECLINE':p.type,payload:{options:mode==='decline'?[]:p.options}};
  if(mode==='verify'){
    const broken={...m};delete broken.replyTo;
    console.log('缺字段测试',await http('/v1/messages',broken,422));
  }
  console.log('实际回复',JSON.stringify(m,null,2));
  console.log(await http('/v1/messages',m,200));
  if(mode==='verify'){
    console.log('原包重发',await http('/v1/messages',m,200));
    console.log('同号异参',await http('/v1/messages',{...m,type:'WITHDRAW'},409));
  }
}
try{await run();}catch(err){console.error(err.message);process.exitCode=1;}
finally{if(token)await http('/api/logout',{}).catch(()=>{});}
