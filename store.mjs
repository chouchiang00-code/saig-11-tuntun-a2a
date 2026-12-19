import {lessonsFor} from './network/memory.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { EventEmitter } from 'node:events';
import { profileList, id, assert, hash, equal, twoRequesters } from './domain.mjs';
export const dir=resolve(process.env.T02_DATA_DIR||'.runtime');
mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(join(dir,twoRequesters?'11-dual-orders.sqlite':'11-orders.sqlite'));
db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
db.exec([
 'CREATE TABLE IF NOT EXISTS profiles (agent TEXT PRIMARY KEY, body TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS orders (oid TEXT PRIMARY KEY, updated INTEGER, body TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS slots (oid TEXT, round INTEGER, seat INTEGER CHECK(seat BETWEEN 1 AND 3), agent TEXT, PRIMARY KEY(oid,round,seat), UNIQUE(oid,round,agent))',
 'CREATE TABLE IF NOT EXISTS helper_capacity (agent TEXT PRIMARY KEY, oid TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, actionId TEXT NOT NULL UNIQUE, phase TEXT NOT NULL, expiresMs INTEGER)',
 'CREATE TABLE IF NOT EXISTS packets (mid TEXT PRIMARY KEY, oid TEXT, digest TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS debits (oid TEXT PRIMARY KEY, actionId TEXT UNIQUE, points INTEGER CHECK(points BETWEEN 1 AND 50), helper TEXT)',
 'CREATE TABLE IF NOT EXISTS outbox (eventId TEXT PRIMARY KEY, oid TEXT, body TEXT, sent INTEGER DEFAULT 0)',
 'CREATE TABLE IF NOT EXISTS receipts (actionId TEXT PRIMARY KEY, digest TEXT, oid TEXT, reply TEXT)',
 'CREATE TABLE IF NOT EXISTS operations (op TEXT PRIMARY KEY, digest TEXT, oid TEXT)',
 'CREATE TABLE IF NOT EXISTS quote_end (tid TEXT PRIMARY KEY, oid TEXT, body TEXT)',
 'CREATE INDEX IF NOT EXISTS quote_end_order ON quote_end(oid)',
 'CREATE TABLE IF NOT EXISTS study_queue (digest TEXT PRIMARY KEY, owner TEXT, body TEXT)',
 'CREATE TABLE IF NOT EXISTS snapshots (op TEXT PRIMARY KEY, result BLOB NOT NULL)'
].join(';'));
const get=(sql,...args)=>db.prepare(sql).get(...args);
const run=(sql,...args)=>db.prepare(sql).run(...args);
const body=row=>row?JSON.parse(row.body):null;
for(const p of profileList())run('INSERT OR IGNORE INTO profiles VALUES(?,?)',p.agentId,JSON.stringify(p));
export const profiles=()=>db.prepare('SELECT body FROM profiles ORDER BY rowid').all().map(body);
export const profile=actor=>body(get('SELECT body FROM profiles WHERE agent=?',actor));
export const setProfile=p=>run('UPDATE profiles SET body=? WHERE agent=?',JSON.stringify(p),p.agentId);
export const events=new EventEmitter();
events.setMaxListeners(100);
export const list=()=>db.prepare('SELECT body FROM orders ORDER BY updated DESC,rowid DESC').all().map(body);
export const findOrder=oid=>body(get('SELECT body FROM orders WHERE oid=?',oid));
export const order=oid=>{const o=findOrder(oid);assert(o,'NOT_FOUND','找不到互助单',404);return o;};
export const packet=mid=>get('SELECT * FROM packets WHERE mid=?',mid);
export const receipts=oid=>db.prepare('SELECT * FROM receipts WHERE oid=?').all(oid);
export const debit=oid=>get('SELECT * FROM debits WHERE oid=?',oid)??null;
export const pending=oid=>db.prepare('SELECT body FROM outbox WHERE sent=0 AND oid=? ORDER BY rowid').all(oid).map(body);
export const studyPending=()=>db.prepare('SELECT body FROM study_queue WHERE body IS NOT NULL ORDER BY rowid LIMIT 100').all().map(body);
export const studyDelivered=k=>run('UPDATE study_queue SET body=NULL WHERE digest=?',k);
export const finalWires=oid=>db.prepare('SELECT body FROM quote_end WHERE oid=? ORDER BY rowid').all(oid).map(body);
export function saveFinalWire(oid,wire){
  run('INSERT OR IGNORE INTO quote_end VALUES(?,?,?)',wire.taskId,oid,JSON.stringify(wire));
  events.emit('wire-closed',oid);
}
export const markSent=eventId=>run('UPDATE outbox SET sent=1 WHERE eventId=?',eventId);
// This is a projection of an order, never a free-standing browser-controlled lock.
export const capacityFor=agent=>get('SELECT * FROM helper_capacity WHERE agent=?',agent);
export const dueHolds=()=>db.prepare("SELECT oid FROM helper_capacity WHERE phase IN ('PENDING','HELD') AND expiresMs<=?").all(Date.now());
function desiredCapacity(o){
  const agent=o.locked||o.selected;
  if(!agent)return null;
  if(o.stage==='CONFIRMING'&&(o.hold||o.accepted.includes(agent))){
    const phase=o.accepted.includes(agent)?'HELD':'PENDING';
    const expiresMs=o.hold?.expiresMs??(Date.parse(o.plan.entries.find(e=>e.owner===agent)?.expiresAt||'')||Date.now());
    return {agent,phase,expiresMs,actionId:o.plan.actionId};
  }
  if(['COMMITTING','LOCKED','DELIVERED','PAYING'].includes(o.stage)){
    return {agent,phase:o.stage,expiresMs:null,actionId:o.commit.actionId};
  }
  return null;
}
function syncCapacity(o){
  const next=desiredCapacity(o);
  if(!next){
    run('DELETE FROM helper_capacity WHERE oid=?',o.orderId);
    return null;
  }
  const held=capacityFor(next.agent);
  assert(!held||held.oid===o.orderId&&held.revision===o.revision&&held.actionId===next.actionId,
    'CANDIDATE_UNAVAILABLE','这位同学暂时不便接单，请重新选择',409);
  if(!held)run('INSERT INTO helper_capacity VALUES(?,?,?,?,?,?)',next.agent,o.orderId,o.revision,next.actionId,next.phase,next.expiresMs);
  else run('UPDATE helper_capacity SET phase=?,expiresMs=? WHERE oid=?',next.phase,next.expiresMs,o.orderId);
  return next.phase!=='PENDING'&&(!held||held.phase==='PENDING')?next.agent:null;
}
// Backfill existing unfinished orders on upgrade. The unique constraint fails closed on conflicting legacy data.
db.exec('BEGIN IMMEDIATE');
try{
  for(const o of list())if(desiredCapacity(o))syncCapacity(o);
  db.exec('COMMIT');
}catch(e){db.exec('ROLLBACK');throw e;}
export function cached(key,body){
  const r=get('SELECT * FROM operations WHERE op=?',key);
  assert(!r||r.digest===hash(body),'IDEMPOTENCY_CONFLICT','相同操作编号不能换参重试',409);
  if(!r)return null;
  const replay=get('SELECT result FROM snapshots WHERE op=?',key);
  return replay?JSON.parse(inflateRawSync(replay.result)):order(r.oid);
}
export function save(o,op,replacement=null){
  const oid=o.orderId;
  let claimed=null;
  db.exec('BEGIN IMMEDIATE');
  try{
    const prev=findOrder(oid);
    assert(!prev||prev.seq===o.seq,'ORDER_CHANGED','状态已更新，请刷新后再试',409);
    if(prev?.stage==='COMMITTING'){
      const rejected=o.deniedAction===prev.commit.actionId&&o.stage==='CONFIRMING';
      assert(prev.selected===o.selected&&(rejected||prev.commit.actionId===o.commit?.actionId&&prev.revision===o.revision),'COMMIT_IN_PROGRESS','锁单接收核验中，不能切换约定',409);
    }
    if(prev?.locked)assert(o.locked===prev.locked&&equal(prev.task,o.task),'LOCKED','已有唯一接单人',409);
    for(const r of o.rounds)for(const [i,a] of r.sent.entries()){
      const old=get('SELECT * FROM slots WHERE oid=? AND round=? AND seat=?',oid,r.round,i+1);
      if(!old)run('INSERT INTO slots VALUES(?,?,?,?)',oid,r.round,i+1,a);
      else assert(old.agent===a,'OCCUPIED','本轮席位已占用',409);
    }
    for(const {msg,status} of o.messages){
      const p=packet(msg.messageId);
      if(!p)run('INSERT INTO packets VALUES(?,?,?,?,?)',msg.messageId,oid,hash(msg),JSON.stringify(msg),status);
      else {
        assert(p.digest===hash(msg),'IDEMPOTENCY_CONFLICT','同一消息编号的内容不一致',409);
        if(p.status!==status)run('UPDATE packets SET status=? WHERE mid=?',status,msg.messageId);
      }
    }
    for(const rec of o.receipts){
      const old=get('SELECT digest FROM receipts WHERE actionId=?',rec.result.actionId);
      if(!old)run('INSERT INTO receipts VALUES(?,?,?,?)',rec.result.actionId,rec.digest,oid,JSON.stringify(rec.result));
      else assert(old.digest===rec.digest,'IDEMPOTENCY_CONFLICT','核销内容与原记录不一致',409);
    }
    claimed=syncCapacity(o);
    if(o.paid&&!debit(oid))run('INSERT INTO debits VALUES(?,?,?,?)',oid,o.paid,o.task.points,o.locked);
    for(const e of o.credit)run('INSERT OR IGNORE INTO outbox(eventId,oid,body) VALUES(?,?,?)',e.eventId,oid,JSON.stringify(e));
    for(const l of lessonsFor(o))run('INSERT OR IGNORE INTO study_queue VALUES(?,?,?)',l.key,l.agent,JSON.stringify(l));
    if(op)run('INSERT INTO operations VALUES(?,?,?)',op.key,hash(op.body),oid);
    o.seq++;
    run('INSERT OR REPLACE INTO orders VALUES(?,?,?)',oid,Date.now(),JSON.stringify(o));
    if(replacement){
      assert(o.stage==='CANCELLED'&&replacement.stage==='DRAFT'&&replacement.replaces===oid,'BAD_REPLACEMENT','重建草稿失败',409);
      replacement.seq++;
      run('INSERT INTO orders VALUES(?,?,?)',replacement.orderId,Date.now(),JSON.stringify(replacement));
    }
    if(op)run('INSERT INTO snapshots VALUES(?,?)',op.key,deflateRawSync(JSON.stringify(replacement??o)));
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  events.emit('tick',oid);
  if(claimed)events.emit('claimed',claimed,oid);
  if(replacement)events.emit('tick',replacement.orderId);
}
const queues=new Map();
export function serial(key,fn){
  const current=(queues.get(key)??Promise.resolve()).then(fn);
  const guard=current.catch(()=>{}).finally(()=>{if(queues.get(key)===guard)queues.delete(key);});
  queues.set(key,guard);
  return current;
}
const sessions=new Map(), attempts=new Map();
export const codes=Object.fromEntries(profiles().map(p=>[p.agentId,randomBytes(5).toString('hex').toUpperCase()]));
if(twoRequesters)codes.observer=randomBytes(5).toString('hex').toUpperCase();
writeFileSync(join(dir,'11-roles.json'),JSON.stringify(codes,null,2),{mode:0o600});
export function login(code){
  // The read-only observer is public. An owner must present a startup code.
  const actor=Object.keys(codes).find(k=>codes[k]===String(code).trim().toUpperCase());
  if(!actor){
    const n=Math.floor(Date.now()/60000); attempts.set(n,(attempts.get(n)||0)+1);attempts.delete(n-2);
    assert(attempts.get(n)<25,'RATE_LIMIT','尝试过多，请稍候再试',429);
    assert(false,'BAD_CODE','请核对本次启动生成的虚构角色码',401);
  }
  const token=randomBytes(32).toString('base64url');
  sessions.set(token,{actor,expires:Date.now()+12*3600000});
  return {actor,token};
}
export function authenticate(token){
  if(token==='observer'&&!twoRequesters)return 'observer';
  const s=sessions.get(token);
  assert(s?.expires>Date.now(),'LOGIN_REQUIRED','会话已失效，请重新登录',401);
  return s.actor;
}
export const logout=token=>sessions.delete(token);
