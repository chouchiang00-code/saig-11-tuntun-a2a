import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createServer} from 'node:net';
const tcp=createServer();
tcp.listen(0,'127.0.0.1');
await once(tcp,'listening');
process.env.PORT=String(tcp.address().port);
tcp.close();
process.env.T02_DATA_DIR=mkdtempSync(join(tmpdir(),'豚豚独立复测-'));
process.env.T02_MODEL_MODE??='off';
if(process.argv[2]==='capacity-check.mjs')process.env.T02_TWO_REQUESTERS='1';
const child=spawn(process.execPath,['server.mjs'],{stdio:['ignore','pipe','inherit'],windowsHide:true});
try{
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('服务启动失败')})]);
  child.stdout.resume();
  const check=process.argv[2]||'demo.mjs';
  if(!['demo.mjs','round-check.mjs','capacity-check.mjs'].includes(check))throw Error('未知的复验入口');
  await import('./'+check);
}finally{child.kill();}
