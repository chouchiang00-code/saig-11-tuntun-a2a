import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {readFileSync,mkdtempSync} from 'node:fs';
import {createServer} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
export const uid=()=>randomUUID();
export const timeout=wait;
export async function running(t,config={}){
  const tmp=mkdtempSync(join(tmpdir(),'互助单回归-'));
  const portTest=createServer();
  portTest.listen(0,'127.0.0.1');
  await once(portTest,'listening');
  const port=portTest.address().port;
  portTest.close();await once(portTest,'close');
  const key=uid();
  const env={...process.env,T02_DATA_DIR:tmp,T02_MODEL_MODE:'off',T02_TWO_REQUESTERS:'0',T02_POLICY_URL:'',T02_MATCH_URL:'',T02_CREDIT_URL:'',T02_SERVICE_KEY:key,PORT:String(port),...config};
  const tokens={observer:'observer',service:key};
  let child,roles;
  const root='http://127.0.0.1:'+port;
  async function start(){
    child=spawn(process.execPath,['server.mjs'],{env,windowsHide:true,stdio:['ignore','pipe','inherit']});
    await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('startup failed')})]);child.stdout.resume();
    roles=JSON.parse(readFileSync(join(tmp,'11-roles.json')));
  }
  async function stop(){if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}}
  await start();t.after(stop);
  async function api(actor,path,b=undefined,code=200){
    if(actor&&!tokens[actor]&&roles[actor])tokens[actor]=(await api(null,'/api/session',{code:roles[actor]})).token;
    const res=await fetch(root+path,{method:b?'POST':'GET',headers:{'Content-Type':'application/json',...(actor?{Authorization:'Bearer '+(tokens[actor]||'invalid')}:{})},body:b?JSON.stringify(b):undefined});
    const r=await res.json();
    if(code)assert.equal(res.status,code,path+' '+JSON.stringify(r).slice(0,140));
    return code?r:{status:res.status,data:r};
  }
  const create=async(text='一食堂取热干面，12:20 前到图书馆南门，最多 5 积分',opId=uid())=>api('A','/api/orders',{text,opId},201);
  const get=(o,actor='A',code=200)=>api(actor,'/api/orders/'+o.orderId,undefined,code);
  const doIt=(o,a,action,args={},code=200)=>api(a,'/api/orders/'+o.orderId+'/actions',{action,revision:o.revision,opId:uid(),...args},code);
  async function until(o,predicate){
    for(let i=0;i<160;i++){const v=await get(o);if(predicate(v))return v;await wait(25);}
    throw Error('超时 '+o.orderId);
  }
  const rank=o=>doIt(o,'A','authorize',{budget:true,location:true});
  const invite=o=>doIt(o,'A','invite',{location:true,audience:o.candidates.map(c=>c.agentId)});
  const negotiate=async()=>invite(await rank(await create()));
  const restart=async(edit)=>{await stop();if(edit)await edit(tmp);for(const k of Object.keys(roles))delete tokens[k];await start();};
  const cli=async actor=>{
    const proc=spawn(process.execPath,['client.mjs','verify'],{env:{...env,T02_ROLE_CODE:roles[actor]},windowsHide:true,stdio:['ignore','pipe','inherit']});
    let out='';proc.stdout.on('data',d=>out+=d.toString());
    const [code]=await once(proc,'exit');assert.equal(code,0,out);return out;
  };
  return {api,create,get,doIt,until,rank,invite,negotiate,restart,cli,root,tmp};
}
