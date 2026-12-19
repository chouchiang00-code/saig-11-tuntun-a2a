import { readFileSync } from 'node:fs';

export const data = JSON.parse(readFileSync(new URL('./fixtures/15_候选特征与十条求助.json', import.meta.url),'utf8'));
export const ids = data.candidates.map(c=>c.agentId);
export const locations = [...new Set(data.requests.flatMap(r=>[r.pickup,r.publicPoint]).concat([
  '图书馆北门','图书馆东门','教学楼','教学楼大厅','教学楼南门','校门口','东门','西门','体育馆','快递站','驿站','综合楼','南门','北门','一号楼','二号楼','自习室','校医院','咖啡店','三食堂','便利店','文印店'
]))];
export function ensure(condition,message,error='BAD_INPUT',status=400) {
  if(!condition) throw Object.assign(new Error(message),{error,status});
}
export function conflict(condition,message='当前进度已更新，请刷新后重试。') {
  ensure(condition,message,'CONFLICT',409);
}
export const validId = x=>typeof x==='string' && /^[a-zA-Z0-9_-][\w.:-]{0,99}$/.test(x);
export const record = x=>x!==null && typeof x==='object' && !Array.isArray(x);
export const fields = ['item','pickup','dropoff','deadline','points'];
export const isClock = x=>typeof x==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
export function toMinutes(x){
  if(isClock(x)) return (+x.slice(0,2))*60 + (+x.slice(3))-710;
  if(typeof x==='string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:\d\d)$/.test(x)
    && Number.isFinite(Date.parse(x)) && new Date(x.slice(0,10)).toISOString().slice(0,10)===x.slice(0,10))
    return (Date.parse(x)-Date.parse(data.clock))/60000;
  return NaN;
}
export function clockAt(minutes){
  const n=(Math.ceil(710+minutes)%1440+1440)%1440;
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
}
export const privateText = s=>/[<>{}@\\]|(?:\d[\s-]*){6}|(?:电话|微信|手机号|私钥|身份证|真实姓名|学号|宿舍号|口令|密码|密钥|银行卡|联系我|住址|[号栋座楼幢]\s*\d{3,4}(?:室|房|寝)?|https?:|sk-|bearer\s)/i.test(s);
export const shortText = (s,max=30)=>typeof s==='string' && !!s.trim() && s.length<=max && !privateText(s) && !/[\u0000-\u001f]/.test(s);
export function checkTask(task,local=false){
  ensure(record(task),'请提供已确认的求助条件。');
  for(const k of fields.slice(0,3)) ensure(shortText(task[k],40),'物品与交接点需为虚构短文本，不能含联系方式。');
  if(local) ensure(locations.includes(task.pickup)&&locations.includes(task.dropoff),'请在模拟地图确认取送点。');
  ensure(Number.isFinite(toMinutes(task.deadline)),'请提供有效的截止时间。');
  ensure(Number.isInteger(task.points)&&task.points>=0&&task.points<=50,'预算仅允许 0–50 虚拟积分。');
}
export const weights=(D,T,W,C)=>.30*D+.30*T+.25*W+.15*C;
export function median(values){
  const v=values.filter(Number.isFinite).sort((a,b)=>a-b),n=v.length;
  return n?(v[Math.floor(n/2)]+v[Math.floor((n-1)/2)])/2:50;
}
export function features(d,t,w=50,c=50){
  const D=100*Math.max(0,1-d/20),T=100*Math.max(0,Math.min(1,t/15)),W=w??50,C=c??50;
  return {D,T,W,C,score:weights(D,T,W,C)};
}
export const compare=(a,b)=>b.score-a.score||a.eta-b.eta||a.agentId.localeCompare(b.agentId,'en');
export const tenths=x=>Math.round(x*10)/10;
export function reason(row){
  return '步行约 '+tenths(row.d)+' 分钟到取件点，预计 '+clockAt(row.eta)+' 送达，余量约 '+tenths(row.t)+' 分钟。公开意愿 '+row.W+'%，模拟信用 '+tenths(row.C)+'。';
}
// 同一组虚拟取送点使用配套仿真场景的距离。无场景时沿用候选人公开基线。
export function rank(task,{requester='A',allowed=ids,contacted=[],people=data.candidates,overrides={},offset=0}={}){
  const profile=data.requests.find(r=>r.pickup===task.pickup&&r.publicPoint===task.dropoff);
  const travel=task.pickup===task.dropoff?0:6;
  const deadline=toMinutes(task.deadline), ranked=[], excluded=[];
  const active=people.filter(p=>allowed.includes(p.agentId)&&p.agentId!==requester&&!contacted.includes(p.agentId)&&p.online!==false&&p.acceptsInvites!==false&&!p.blocked);
  const mid=median(active.map(p=>p.mockCredit));
  for(const p of people){
    const id=p.agentId;
    const distance=profile?.distanceMeters?.[id]??p.distanceMeters;
    const d=distance/75;
    const eta=offset+d+2+travel; // 每分钟 75 m，交接预留 2 min，异地配送 6 min
    const free=Object.hasOwn(overrides,id)?overrides[id]:p.publicFreeMinutes;
    const t=Math.min(deadline,free??Infinity)-eta;
    const why=id===requester?'本人':!allowed.includes(id)||p.blocked||p.acceptsInvites===false?'不在可联系范围':
      contacted.includes(id)?'已经邀请':p.online===false?'已知离线':eta>deadline?'赶不上截止时间':t<0?'公开空闲不足':null;
    if(why){excluded.push({agentId:id,why});continue}
    const row={agentId:id,d,distance,eta,t,free,...features(d,t,p.willingnessPct??50,p.mockCredit??mid)};
    ranked.push({...row,reason:reason(row)});
  }
  ranked.sort(compare);
  return {ranked,excluded,profile:profile?.requestId??'基线',offset,travel};
}
export function matchInput(x){
  ensure(record(x)&&validId(x.orderId)&&validId(x.traceId)&&validId(x.requester),'无效的订单、追踪或发起人编号。');
  ensure(Number.isSafeInteger(x.round)&&x.round>=1&&x.round<=100&&Number.isSafeInteger(x.revision)&&x.revision>0,'邀请轮次或版本不合法。');
  checkTask(x.task);
  for (const a of [x.allowed,x.contacted]) ensure(Array.isArray(a)&&a.length<=200&&a.every(validId),'请提供获准与已接触的代号数组。');
  return {traceId:x.traceId,orderId:x.orderId,round:x.round,revision:x.revision,requester:x.requester,
    task:Object.fromEntries(fields.map(k=>[k,x.task[k]])),allowed:[...new Set(x.allowed)].sort(),contacted:[...new Set(x.contacted)].sort()};
}
