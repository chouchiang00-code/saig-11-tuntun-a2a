// One file per seat. Never persist private schedules, prompts or a conversation from another pair.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';

export const sha=s=>createHash('sha256').update(s).digest('hex');
export const round=x=>Math.round(x*1000)/1000;

// The ledger, not an LLM or an outside chat, is the source of learning events.
export function lessonsFor(o){
  const a=o.requester??'A', b=o.locked;
  const result=[];
  function add(agent,peer,role,kind,event,point,reward,stars=null){
    result.push({agent,key:sha([o.orderId,agent,event].join('/')),orderId:o.orderId,peer,role,kind,
      pickup:o.task.pickup,point,item:o.task.item,points:o.task.points,reward,stars});
  }
  if(o.paid&&b){
    for(const e of o.credit){
      if(e.type==='COMPLETED'){
        add(a,b,'requester','delivered',e.eventId,o.task.publicPoint,1);
        add(b,a,'helper','delivered',e.eventId,o.task.publicPoint,1);
      }else if(e.type==='REVIEW'&&e.from===a&&e.to===b){
        const y=(e.stars-1)/4;
        add(a,b,'requester','rated',e.eventId,o.task.publicPoint,y,e.stars);
        add(b,a,'helper','received',e.eventId,o.task.publicPoint,y,e.stars);
      }else if(e.type==='REVIEW'&&e.from===b&&e.to===a){
        const y=(e.stars-1)/4;
        add(b,a,'helper','rated',e.eventId,o.task.publicPoint,y,e.stars);
        add(a,b,'requester','received',e.eventId,o.task.publicPoint,y,e.stars);
      }
    }
  }
  // A personal refusal is a signal for this pair, never a global credit penalty.
  for(const m of o.messages){
    if(m.msg.type!=='DECLINE'||m.source!=='主人决定')continue;
    const peer=m.msg.from;
    add(a,peer,'requester','passed',m.msg.messageId,o.baseTask.publicPoint,0);
    add(peer,a,'helper','declined',m.msg.messageId,o.baseTask.publicPoint,0);
  }
  return result;
}

export class Notebook{
  constructor(folder,actor){
    mkdirSync(folder,{recursive:true});
    this.actor=actor;
    this.db=new DatabaseSync(join(folder,'agent.sqlite'));
    this.db.exec("PRAGMA busy_timeout=3500; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;");
    this.db.exec([
      "CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY,value TEXT)",
      "CREATE TABLE IF NOT EXISTS learned(digest TEXT PRIMARY KEY)",
      "CREATE TABLE IF NOT EXISTS episodes(digest TEXT PRIMARY KEY, at TEXT, body TEXT)",
      "CREATE TABLE IF NOT EXISTS beliefs(role TEXT, feature TEXT, label TEXT, n INTEGER, reward REAL, PRIMARY KEY(role,feature,label))",
      "INSERT OR IGNORE INTO settings VALUES('enabled','yes')"
    ].join(';'));
    this.db.prepare("INSERT OR IGNORE INTO settings VALUES('identity',?)").run(actor);
    if(this.db.prepare("SELECT value FROM settings WHERE name='identity'").get().value!==actor)throw Error('WRONG_LEDGER');
  }
  get enabled(){return this.db.prepare("SELECT value FROM settings WHERE name='enabled'").get().value==='yes';}
  get count(){return this.db.prepare("SELECT count(*) AS n FROM episodes").get().n;}
  transaction(fn){
    this.db.exec('BEGIN IMMEDIATE');
    try{const result=fn();this.db.exec('COMMIT');return result}
    catch(e){this.db.exec('ROLLBACK');throw e}
  }
  observe(lesson){
    const {key,agent,role,peer,point,pickup,reward,kind,...rest}=lesson;
    if(agent!==this.actor||peer===agent||!['requester','helper'].includes(role)||!Number.isFinite(reward)||reward<0||reward>1||!/^[a-f0-9]{64}$/.test(key))throw Error('WRONG_EVENT');
    return this.transaction(()=>{
      if(!this.db.prepare("INSERT OR IGNORE INTO learned VALUES(?)").run(key).changes)return 'duplicate';
      if(!this.enabled)return 'paused';
      const at=new Date().toISOString();
      const body={...rest,kind,role,peer,point,pickup,reward};
      this.db.prepare("INSERT INTO episodes VALUES(?,?,?)").run(key,at,JSON.stringify(body));
      const features=[['peer',peer]];
      if(!['passed','declined'].includes(kind))features.push(['point',point],['route',pickup+' → '+point]);
      for(const [feature,label] of features){
        this.db.prepare("INSERT INTO beliefs VALUES(?,?,?,1,?) ON CONFLICT(role,feature,label) DO UPDATE SET n=n+1,reward=reward+excluded.reward").run(role,feature,label,reward);
      }
      return 'applied';
    });
  }
  configure(action){
    if(action==='forget'){
      // Keep opaque receipts so reconnecting cannot teach the deleted examples again.
      this.transaction(()=>this.db.exec('DELETE FROM episodes; DELETE FROM beliefs'));
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    }else if(['pause','resume'].includes(action)){
      this.db.prepare("UPDATE settings SET value=? WHERE name='enabled'").run(action==='resume'?'yes':'no');
    }else throw Error('BAD_CONTROL');
    return this.view();
  }
  view(){
    const episodes=this.db.prepare('SELECT at,body FROM episodes ORDER BY rowid DESC LIMIT 30').all().map(({at,body})=>({at,...JSON.parse(body)}));
    const beliefs=this.db.prepare('SELECT * FROM beliefs ORDER BY n DESC,feature,label').all().map(v=>({...v,mean:round((v.reward+1)/(v.n+2))}));
    return {actor:this.actor,enabled:this.enabled,count:this.count,episodes,beliefs};
  }
  // Posterior mean with a uniform prior for fractional feedback. Unseen evidence contributes exactly zero.
  value(role,feature,label){
    const v=this.db.prepare('SELECT n,reward FROM beliefs WHERE role=? AND feature=? AND label=?').get(role,feature,label);
    return v?((v.reward+1)/(v.n+2)-.5):0;
  }
  bias(role,peer,point,pickup){
    if(!this.enabled)return 0;
    return round(8*this.value(role,'peer',peer)+4*this.value(role,'point',point)+4*this.value(role,'route',pickup+' → '+point));
  }
  prioritize(options,role,task,peer=null){
    const values=options.map((v,index)=>{
      const bias=this.bias(role,peer||v.agentId,v.publicPoint,task.pickup);
      const within=v.points<=task.points;
      // The budget class cannot be crossed through learning. The human can still inspect every counteroffer.
      const base=(within?20:0)+(v.publicPoint===task.publicPoint?2:0)-Math.max(0,v.points-task.points)*.4;
      return {index,bias,base,score:round(base+bias),v};
    });
    const best=[...values].sort((a,b)=>b.score-a.score||a.index-b.index)[0];
    return {values,best,used:values.some(x=>x.bias!==0)};
  }
  close(){this.db.close()}
}

