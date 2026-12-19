import { readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
const read = url => JSON.parse(readFileSync(url,'utf8').replace(/^\uFEFF/,''));
const isolated=process.env.T02_PUBLIC_CAMPUS?JSON.parse(process.env.T02_PUBLIC_CAMPUS):null;
export const campus = isolated?.campus??read(new URL('./campus.json',import.meta.url));
export const fixture = isolated?.fixture??read(process.env.T02_FIXTURE || new URL('./fixtures/11_虚拟同学与带饭场景.json', import.meta.url));
export const requester = fixture.requester;
export const twoRequesters=process.env.T02_TWO_REQUESTERS==='1'&&![process.env.T02_POLICY_URL,process.env.T02_MATCH_URL,process.env.T02_CREDIT_URL].some(Boolean);
export const isRequester=actor=>actor===requester||twoRequesters&&actor==='AD';
export const senderOf=o=>o.requester??requester;
export const id = prefix => prefix+'_'+randomUUID();
export const fail = (status,code,message) => { throw Object.assign(new Error(message), {status, code}); };
export const assert = (ok,code='INVALID_INPUT',message='输入不符合当前条件',status=422) => { if(!ok) fail(status,code,message); };
export const equal = (a,b)=>canon(a)===canon(b);
export const canon = x=>Array.isArray(x)?'['+x.map(canon)+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k]))+'}':JSON.stringify(x);
export const hash = x=>createHash('sha256').update(canon(x)).digest('hex');
export const iso = ms=> new Date(ms+8*3600000).toISOString().slice(0,19)+'+08:00';
export const at = time=>fixture.clock.slice(0,11)+time+':00+08:00';
export const later = (time,min)=>iso(Date.parse(time)+60000*min);
export const hm = x => x?.slice(11,16);
export const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const validPoints = x=>Number.isInteger(x)&&x>=1&&x<=50;
export const fields = {item:'带什么',pickup:'取餐点',publicPoint:'交接点',deadline:'最晚送达时间',points:'跑腿积分上限'};
export const missing = task=>Object.keys(fields).filter(k=>task[k]==null || task[k]==='');
export const terms = task=>Object.fromEntries(Object.keys(fields).map(k=>[k,task[k]]));
export const items = ('热干面 牛肉面 鸡蛋面 炸酱面 凉面 拌面 汤面 牛肉粉 酸辣粉 螺蛳粉 桂林米粉 肠粉 米粉 牛肉米线 米线 馄饨 水饺 饺子 小笼包 包子 豆皮 煎饼 煎饼果子 三明治 汉堡 面包 鸡肉卷 鸡腿饭 牛肉饭 鱼香肉丝饭 黄焖鸡米饭 黄焖鸡饭 蛋炒饭 炒饭 盖浇饭 咖喱饭 排骨饭 鸡排饭 番茄鸡蛋饭 盒饭 套餐 沙拉 轻食 便当 素面 粥 皮蛋瘦肉粥 奶茶 豆浆 柠檬茶 咖啡 拿铁 绿茶 酸奶 矿泉水 苹果 早餐 午餐 午饭 晚餐 晚饭').split(' ').sort((a,b)=>b.length-a.length);
const cn = s=>{
  if(!s)return 0;
  if(/^\d+$/.test(s))return Number(s);
  const digit=c=>'零一二三四五六七八九'.indexOf(c);
  if(s.includes('十')){const [a,b]=s.split('十');return (a?digit(a):1)*10+(b?digit(b):0);}
  return [...s].reduce((v,c)=>v*10+digit(c),0);
};
const matches=(s,list)=>[...new Set(s.match(new RegExp([...list].sort((a,b)=>b.length-a.length).join('|'),'gu'))??[])];
// Only public campus words and harmless grammatical fragments may leave this machine.
export function parseLocal(raw,previous={},now=fixture.clock){
  assert(typeof raw==='string'&&raw.trim()&&raw.length<=200,'BAD_TEXT','请用 200 字以内的一句话描述需求');
  raw=raw.normalize('NFKC');
  assert(!/[\d]{6,}|@|手机号|电话|微信|身份证|寝室号|住址|真实姓名|人民币|[元块钱]|[¥￥]/.test(raw),'SANDBOX_ONLY','请只使用虚构公共地点和虚拟积分，去掉个人信息与现金金额');
  const s=raw.normalize('NFKC').replace(/\s/g,'').replaceAll('两','二').replace(/([一二三])号食堂/g,'$1食堂').replace(/([123])食堂/g,(_,n)=>'一二三'[n-1]+'食堂');
  const hit = {}, ambiguous=new Set();
  const one=(field,values)=>{
    if(values.length===1)hit[field]=values[0];
    if(values.length>1)ambiguous.add(field);
  };
  const foods=matches(s,items);
  const concrete=foods.filter(v=>!['午饭','午餐','晚饭','晚餐','早餐'].includes(v));
  one('item',concrete.length?concrete:foods);
  one('pickup',matches(s,Object.keys(campus.pickups)));
  const points=matches(s,Object.keys(campus.destinations));
  one('publicPoint',points);
  if(!points.length&&previous.publicPoint?.startsWith('图书馆')&&/^(?:改到|送到|在|到)?[东西南北]门/.test(s))hit.publicPoint='图书馆'+s.match(/[东西南北]门/)[0];
  const directions=s.match(/图书馆.*$/)?.[0].match(/[东西南北]/g)||[];
  if(new Set(directions).size>1||/(不要|别送|不在|不是|不去|待定|不确定).*?(?:门|入口)/.test(s))ambiguous.add('publicPoint');
  if(/[东西南北]门.*(?:或|还是|、).*?[东西南北]门/.test(s))ambiguous.add('publicPoint');
  const time=s.match(/([零一二三四五六七八九十\d]{1,3})(?::|点|时)([零一二三四五六七八九十\d]{1,3}|半)?/);
  if(time){
    const h=cn(time[1]), m=time[2]==='半'?30:cn(time[2]);
    const t=String((h<10&&/下午|晚上/.test(s))?h+12:h).padStart(2,'0')+':'+String(m).padStart(2,'0');
    assert(clock.test(t)&&at(t)>now,'INVALID_TIME','请填写模拟当天 11:50 以后的有效时间');
    hit.deadline=at(t);
  }
  const amount=s.match(/(-?[零一二三四五六七八九十\d.]+)(?:个)?积分/);
  if(amount){
    assert(!/[.\-]/.test(amount[1])&&validPoints(cn(amount[1])),'POINTS_LIMIT','每笔仅可使用 1 至 50 个整数虚拟积分');
    hit.points=cn(amount[1]);
  }
  if((s.match(/[零一二三四五六七八九十\d]{1,3}(?::|点|时)/g)||[]).length>1)ambiguous.add('deadline');
  if((s.match(/积分/g)||[]).length>1||/[一二三四五六七八九十\d](?:或|还是|~|-|至|到)[一二三四五六七八九十\d]+(?:个)?积分/.test(s))ambiguous.add('points');
  if((s.match(/分钟(?:内|后)/g)||[]).length>1||time&&/分钟(?:内|后)/.test(s))ambiguous.add('deadline');
  if(/不确定|再说|不要|改天|待定/.test(s))for(const key of Object.keys(hit))ambiguous.add(key);
  const task={...previous,...hit};
  for(const k of ambiguous){delete task[k];delete hit[k];}
  const phrases=['图书馆','(?:面向|朝|靠|向)[东西南北]','[东西南北]侧','的门','那个门','的入口','入口','从现在起','分钟内','分钟后','[一二三]号餐厅','积分给','积分上限','跑腿费','不要','待定','不确定'];
  const safeText=s.replace(new RegExp([...items,...Object.keys(campus.pickups),...Object.keys(campus.destinations),...phrases,'最多','跑腿','帮我','取餐','一份','还是','或者','带','份','碗','给','积分','取','前','到','送','从','至','改','[0-9:，。,零一二三四五六七八九十点半]'].join('|')+'|.', 'gu'),m=>m.length>1||/[或带份碗给取前到送从至改0-9:，。,零一二三四五六七八九十点半]/.test(m)?m:'');
  // Evidence is verified against an intact, contiguous public phrase in the original.
  // It is never reconstructed by joining separate sanitized fragments.
  const support={};
  for(const [k,re] of Object.entries({
    publicPoint:/图书馆(?:(?:面向|朝|靠|向)[东西南北]|[东西南北]侧)(?:的门|那个门|的入口|入口)/g,
    pickup:/[一二三]号餐厅/g,deadline:/[零一二三四五六七八九十\d]{1,3}分钟(?:内|后)/g,
    points:/积分(?:给|上限)[零一二三四五六七八九十\d]{1,3}(?![\d.])/g
  })){
    const phrases=s.match(re)||[];
    if(phrases.length>1||phrases.length&&hit[k])ambiguous.add(k);
    if(phrases.length===1&&!ambiguous.has(k)&&!/(不要|待定|不确定|不是|别送)/.test(s)){
      support[k]=phrases[0];
      delete task[k];
    }
  }
  for(const k of ambiguous){delete task[k];delete hit[k];delete support[k];}
  return {task,hit,safeText,support,ambiguous:[...ambiguous]};
}
export function verifyExtraction(x,parsed,now=fixture.clock){
  const {hit,support,ambiguous}=parsed, keys=Object.keys(fields);
  if(!x||typeof x!=='object'||Array.isArray(x)||!equal(Object.keys(x).sort(),keys.sort()))return false;
  return keys.every(k=>{
    const v=x[k],source=support[k];
    if(v===null)return !Object.hasOwn(hit,k);
    if(ambiguous.includes(k))return false;
    if(Object.hasOwn(hit,k))return v===(k==='deadline'?hm(hit[k]):hit[k]);
    if(!source)return false;
    if(k==='publicPoint')return typeof v==='string'&&Object.hasOwn(campus.destinations,v)&&/^图书馆[东西南北]门$/.test(v)&&source.includes(v.at(-2));
    if(k==='pickup')return Object.hasOwn(campus.pickups,v)&&v===source[0]+'食堂';
    if(k==='points')return validPoints(v)&&cn(source.replace(/^积分(?:给|上限)/,''))===v;
    if(k==='deadline'){
      const minutes=cn(source.slice(0,-3));
      return Number.isInteger(minutes)&&minutes>0&&minutes<=240&&typeof v==='string'&&clock.test(v)&&at(v)===later(now,minutes);
    }
    return false;
  });
}
export function validateTask(task,now=fixture.clock){
  assert(!missing(task).length,'INCOMPLETE','请先补齐任务卡');
  assert(items.includes(task.item)&&Object.hasOwn(campus.pickups,task.pickup)&&Object.hasOwn(campus.destinations,task.publicPoint),'UNKNOWN_PLACE','请从模拟菜单和公共交接点中选择');
  assert(clock.test(hm(task.deadline))&&task.deadline===at(hm(task.deadline))&&task.deadline>now,'INVALID_TIME','约定时间已过或无效');
  assert(validPoints(task.points),'POINTS_LIMIT','每单上限为 50 个整数虚拟积分');
  return terms(task);
}
export function profilePatch(p,b){
  const start=b.start??hm(p.privateFreeWindow[0]),end=b.end??hm(p.privateFreeWindow[1]);
  assert(clock.test(start)&&clock.test(end)&&start<end,'INVALID_WINDOW','请检查模拟空闲时段');
  const next={...p,privateFreeWindow:[at(start),at(end)],version:p.version+1};
  for(const k of ['routeMinutes','privateMinPoints','allowCounter','mode'])if(Object.hasOwn(b,k))next[k]=b[k];
  assert((p.agentId===requester&&next.privateMinPoints===0||validPoints(next.privateMinPoints))&&Number.isInteger(next.routeMinutes)&&next.routeMinutes>=1&&next.routeMinutes<=90&&typeof next.allowCounter==='boolean'&&['auto','manual','offline'].includes(next.mode),'BAD_PROFILE','路线、最低积分或接收设置无效');
  return next;
}
export function profileList(){
  const seen=new Set();
  return [...fixture.profiles,...campus.append].map((p,i)=>{
    assert(/^[A-Z]{1,4}\d{0,2}$/.test(p.agentId)&&!seen.has(p.agentId),'BAD_PROFILE','虚拟代号重复或无效');
    seen.add(p.agentId);
    const building=twoRequesters&&p.agentId==='AD'?fixture.profiles.find(x=>x.agentId===requester).fictionalBuilding:p.fictionalBuilding;
    return {...p,fictionalBuilding:building,mode:'auto',rank:i,version:1};
  });
}
export function estimateRoute(p,task,publicPoint){
  const route=campus.destinations[publicPoint];
  const minutes=Math.max(1,p.routeMinutes+campus.pickups[task.pickup]+route.minutes);
  const points=Math.max(1,p.privateMinPoints+route.cost-campus.baselineCost);
  return {minutes,points};
}
export function myWindow(p,now){
  const [start,end]=p.privateFreeWindow;
  return {start:start>now?start:now,end};
}
export function quote(p,task,now,allowed){
  const {start,end}=myWindow(p,now);
  const options=[];
  for(const publicPoint of [...new Set(allowed)]){
    if(!Object.hasOwn(campus.destinations,publicPoint))continue;
    const route=estimateRoute(p,task,publicPoint);
    const eta=later(start,route.minutes);
    if(eta>task.deadline || eta>end || route.points>50)continue;
    const same=publicPoint===task.publicPoint;
    const can=same&&route.points<=task.points;
    if(!can&&!p.allowCounter)continue;
    const points=can?task.points:route.points;
    options.push({publicPoint,eta,points,binding:false});
    if(can)return {type:'AVAILABLE',options:[options.at(-1)]};
  }
  return {type:options.length?'COUNTER':'DECLINE',options};
}
export function rankOptions(responses,task){
  return Object.values(responses).flatMap(r=>r.options.map((v,index)=>({...v,agentId:r.agentId,index})))
   .sort((a,b)=>(a.points>task.points)-(b.points>task.points)||(a.publicPoint!==task.publicPoint)-(b.publicPoint!==task.publicPoint)||a.eta.localeCompare(b.eta)||a.points-b.points);
}
export function envelope(o,from,to,type,payload,replyTo=null){
  return {protocol:'tuntun/1',traceId:o.traceId,orderId:o.orderId,revision:o.revision,round:o.round,messageId:id('msg'),replyTo,from,to,type,at:o.now,expiresAt: type==='REQUEST'?o.expiresAt:later(o.now,5),payload};
}
export function validateReply(o,m,actor,reference,allowed){
  assert(m&&typeof m==='object'&&!Array.isArray(m),'BAD_MESSAGE','需要 JSON 消息对象');
  const required=['protocol','traceId','orderId','revision','round','messageId','replyTo','from','to','type','at','expiresAt','payload'];
  const lost=required.filter(k=>!Object.hasOwn(m,k));
  assert(!lost.length,'MISSING_FIELD','缺少字段 '+lost.join('、'));
  assert(Object.keys(m).length===required.length&&m.protocol==='tuntun/1'&&/^[\w-]{8,96}$/.test(m.messageId),'BAD_ENVELOPE','协议、消息编号或扩展字段错误');
  assert(m.from===actor&&m.to===senderOf(o)&&!isRequester(actor),'SENDER_MISMATCH','当前身份与收发方不符',403);
  assert(['AVAILABLE','DECLINE','COUNTER'].includes(m.type),'PROTECTED_MESSAGE','主人确认与锁单只能由订单服务签发',403);
  assert(o.orderId===m.orderId&&o.traceId===m.traceId&&o.revision===m.revision&&o.round===m.round&&o.stage==='NEGOTIATING','STALE_REPLY','已换轮、改约或关闭，旧回复失效',409);
  assert(reference&&reference.messageId===m.replyTo&&reference.to===actor&&reference.type==='REQUEST'&&reference.round===m.round&&reference.revision===m.revision&&!o.responses[actor],'BAD_REPLY_TO','只可回复本人尚未处理的邀请',409);
  assert([m.at,m.expiresAt].every(x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&iso(Date.parse(x))===x)&&m.at>=reference.at&&m.at<=o.now&&m.expiresAt>o.now&&m.expiresAt<=reference.expiresAt&&o.now<reference.expiresAt,'EXPIRED','邀请超时或时间无效',409);
  const p=m.payload;
  assert(p&&Array.isArray(p.options)&&Object.keys(p).length===1,'BAD_PAYLOAD','payload 只接受 options 数组');
  assert(m.type==='DECLINE'?p.options.length===0:m.type===allowed.type&&p.options.length>0&&new Set(p.options.map(canon)).size===p.options.length&&p.options.every(v=>allowed.options.some(a=>equal(v,a))),'INVALID_OFFER','提案不在已授权可行范围');
}
