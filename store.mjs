import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conflict } from './domain.mjs';

const dir=resolve(process.env.T02_DATA_DIR || fileURLToPath(new URL('./runtime/',import.meta.url)));
mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(resolve(dir,'matching15.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS logs (kind TEXT NOT NULL, ident TEXT NOT NULL, version INTEGER NOT NULL, updatedAt TEXT NOT NULL, content TEXT NOT NULL, PRIMARY KEY(kind,ident));');
export function read(kind,id){
  const row=db.prepare('SELECT content FROM logs WHERE kind=? AND ident=?').get(kind,id);
  return row&&JSON.parse(row.content);
}
export function save(kind,id,doc){
  const version=doc.version??0, stamp=new Date().toISOString();
  const updated={...doc,version:version+1,updatedAt:stamp};
  const {changes}= version===0 ? db.prepare('INSERT OR IGNORE INTO logs VALUES(?,?,?,?,?)').run(kind,id,1,stamp,JSON.stringify(updated))
    : db.prepare('UPDATE logs SET content=?,version=?,updatedAt=? WHERE kind=? AND ident=? AND version=?')
      .run(JSON.stringify(updated),version+1,stamp,kind,id,version);
  conflict(changes===1);
  return updated;
}
export function list(kind){
  return db.prepare('SELECT content FROM logs WHERE kind=? ORDER BY updatedAt DESC').all(kind).map(x=>JSON.parse(x.content));
}
