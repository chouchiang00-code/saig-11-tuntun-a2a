// Convenience bootstrap only. The actual SDK test uses a scoped token, never an order session.
const origin=process.argv[2]||'http://127.0.0.1:8111';
if(!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin))throw Error('只连接本机 #11 服务。');
const roleCode=process.env.T02_ROLE_CODE;
delete process.env.T02_ROLE_CODE;
if(!roleCode)throw Error('请先在终端设置本次 C 席位的 T02_ROLE_CODE。');
const post=async(path,data,token)=>{
  const res=await fetch(origin+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  if(!res.ok)throw Error('本地凭证申请失败，请核对 #11 地址和本次 C 席位码。HTTP '+res.status);
  return res.json();
};
const session=await post('/api/session',{code:roleCode});
let grant;
try{
  if(session.actor!=='C')throw Error('此用例使用 C 的演示路线，请提供 C 的本轮席位码。');
  grant=await post('/api/agent/credential',{actor:'C'},session.token);
}finally{await post('/api/logout',{},session.token)}
process.env.A2A_URL=grant.base;
process.env.A2A_BEARER=grant.token;
try{await import('./sdk-check.mjs')}
finally{delete process.env.A2A_BEARER}
