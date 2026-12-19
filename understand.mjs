import {infer} from './model.mjs';
import {ensure,record,fields,locations,isClock,clockAt,privateText,shortText,tenths} from './domain.mjs';

const kinds=['餐饮','资料','物品','其他'];
const nouns='热干面 牛肉面 牛肉粉 鸡蛋面 炒饭 盖饭 米饭 一份米饭 盒饭 午餐 午饭 早饭 晚饭 饭团 豆浆 美式咖啡 拿铁 咖啡 奶茶 面包 饮料 酸奶 水果 三明治 瓶装水 矿泉水 打印资料 复习资料 实验报告 会议材料 活动海报 海报 讲义 报告 资料 文件 试卷 课件 教材 书本 两本书 书籍 课本 书 笔记本 练习册 文具 白板笔 黑笔 蓝笔 中性笔 铅笔 胶带 充电线 雨伞 快递 包裹 羽毛球 球拍 水杯 校园卡'.split(' ');
const preferences=['少辣','免辣','不要辣','不辣','微辣','少油','不放香菜','不要香菜','加辣','去冰','少冰','无糖','热的','少糖','常温','双面打印','单面打印','双面','单面','黑白','彩色','尽快','顺路','轻拿轻放','防水','别折','多带筷子','多带一双筷子','打包'];
const words='请 希望 帮忙 帮我 帮 从 在 去 到 带 取 拿 买 送 取件 送到 送至 带到 带至 交给 交到 交接点 取件点 自 提 代取 代买 代送 截止 最晚 之前 前 后 预算 积分 分 愿出 愿意给 给 改为 改成 换成 更新 还是 改 只 不用 不要 需要 最好 偏好 优先 一杯 一份 一瓶 一盒 一支 两份 一张 一包 中午 下午 今天 点 半'.split(' ');
const dictionary=(values)=>[...new Set(values)].sort((a,b)=>b.length-a.length).join('|');
const tokens=new RegExp(dictionary([...locations,...nouns,...preferences,...words])+'|\\d{1,2}:\\d{2}|\\d{1,2}|[，。！？、；,.\\s]','gu');
const timePat=/(?<!\d)(?:[01]?\d|2[0-3])[:：][0-5]\d(?!\d)/g;
const cutoffPat=/(\d{1,2})\s*[点时]\s*(半|\d{1,2})?/g;
function hanNumber(s){
  const digit=c=>'零一二三四五六七八九'.indexOf(c);
  s=s.replaceAll('两','二').replaceAll('〇','零');
  if(!s.includes('十'))return s.split('').map(digit).join('');
  const [t,u]=s.split('十');
  return String((t?digit(t):1)*10+(u?digit(u):0));
}
const minPat=/(\d{1,3})\s*分钟(?:内|后)/;
const budgetPat=/(?:预算|给|愿出|出价|报酬|加到|积分改成|积分改为|积分)[\s:：最多不超过只给愿意出是为改成到约]*(-?\d+(?:\.\d+)?)\s*(?:个?积分)?|(-?\d+(?:\.\d+)?)\s*(?:个?积分|分(?!钟))/g;
const kindOf=item=>/面|饭|粉|水$|奶|餐|咖啡|饮料|茶|浆|三明治|拿铁|水果/.test(item)?'餐饮':/资料|文件|报告|书|海报|教材|试卷|课件|讲义|材料/.test(item)?'资料':'物品';
const names={item:'需要什么物品',pickup:'从哪里取',dropoff:'在哪里交接',deadline:'最迟几点送达',points:'愿意给多少积分'};
export function gaps(t){
  return fields.filter(k=>k==='deadline'?!isClock(t[k]):k==='points'?!Number.isInteger(t[k]):
    k==='item'?!shortText(t[k],40):!locations.includes(t[k])).map(k=>({key:k,question:names[k]+'？'}));
}
function normalized(source){
  ensure(typeof source==='string'&&source.trim().length>0&&source.length<=240,'请输入 1–240 字的模拟求助。');
  const s=source.normalize('NFKC').replace(/\s+/g,' ').trim();
  ensure(!privateText(s),'仅限虚拟校园任务，请删除联系方式、住址和个人信息。');
  return s.replace(/[零〇一二两三四五六七八九十]{1,3}(?=\s*(?:点|时|个?积分|分))/g,hanNumber)
    .replace(/([点时])([零〇一二两三四五六七八九十]{1,3})(?=前|后|[\s,。]|$)/g,(_,h,n)=>h+hanNumber(n))
    .replace(/(预算|给|愿出)([零〇一二两三四五六七八九十]{1,3})(?=[\s,。]|$)/g,(_,w,n)=>w+hanNumber(n))
    .replace(cutoffPat,(_,h,m)=>h.padStart(2,'0')+':'+(m==='半'?'30':(m||'0').padStart(2,'0')))
    .replace(/(?:下午|中午|傍晚|晚上)\s*(0?[1-9]|1[01]):(\d{2})/g,(_,h,m)=>String(+h+12)+':'+m)
    .replace(/(?<!\d)(\d):(\d\d)/g,'0$1:$2');
}
export function parseLocal(source,previous={}){
  const s=normalized(source), patch={};
  const pts=[...s.matchAll(new RegExp(dictionary(locations),'g'))];
  // 单个交接点也可以是修订。对陌生地点不进行地理编码。
  let unnamed=false;
  for(const [i,m] of pts.entries()){
    const left=s.slice(0,m.index).slice(-12);
    const pickup=/(?:取件|取货|取餐|取物)(?:点|改|为|成|换|是|在|至|到|:|\s)*$/.test(left);
    const to=/(?:送到|送去|送至|交到|带到|交接|送达|送往|目的地|交给|带去|送|到|→)(?:点|改|为|成|换|是|在|至|:|\s)*$/.test(left);
    const from=/(?:从|去|在)(?:改|为|成|换|是|在|:|\s)*$/.test(left);
    if(pickup)patch.pickup=m[0];
    else if(to)patch.dropoff=m[0];
    else if(from||i===0) patch.pickup=m[0];
    else patch.dropoff=m[0];
  }
  for(const [key,re] of [['pickup',/(?:从|取件点(?:改为|改成|是)?)([^，。,\s]{1,12})(?:取|拿|带|买|代取)/],['dropoff',/(?:送到|送去|送至|交到|带到|交接点(?:改为|改成|是)?)([^，。,;；\s]{1,15})/]]){
    const m=s.match(re);
    if(m&&!locations.some(loc=>m[1].includes(loc))){
      patch[key]='';unnamed=true;
    }
  }
  const phrases=s.replace(new RegExp(dictionary(locations),'g'),' ');
  const item=phrases.match(new RegExp(dictionary(nouns),'g'))?.at(-1);
  if(item){patch.item=item;patch.kind=kindOf(item)}
  else {
    const guess=s.match(/(?:带|取|买|拿|换成)(?:来|回|一下|一份|一杯|一只|一件|一个|一把|一包|一支)?([\u4e00-\u9fa5]{2,15}?)(?=送到|送至|带到|，|,|。|\s|$)/)?.[1];
    if(guess&&!locations.some(p=>guess.includes(p))&&!/(?:件点|积分|截止|预算)/.test(guess)){patch.item=guess;patch.kind='其他'}
  }
  const times=s.match(timePat);
  const mins=s.match(minPat);
  if(times)patch.deadline=times.at(-1);
  else if(mins)patch.deadline=clockAt(+mins[1]);
  const point=[...s.replace(/\d{1,2}:\d{2}\s*分?/g,' ').matchAll(budgetPat)].at(-1);
  if(point){
    const n=Number(point[1]??point[2]);
    ensure(Number.isInteger(n)&&n>=0&&n<=50,'预算仅允许 0–50 虚拟积分。');
    patch.points=n;
  }
  const pref=s.match(new RegExp(dictionary(preferences),'g'));
  if(pref)patch.preference=[...new Set(pref)].join('、');
  else if(/(?:取消|没有|去掉|清空)偏好/.test(s))patch.preference='';
  return {patch,s,unnamed,missing:gaps({...previous,...patch})};
}
// 只向模型传递白名单词元。未知地点、姓名或任意未收录的连续文本不会出站。
export function safeSemantic(s){
  return (s.match(tokens)??[]).join('').replace(/\s+/g,' ').trim();
}
export function validateParse(v,semantic,patch){
  const keys=[...fields,'preference','kind'];
  if(!record(v)||Object.keys(v).some(k=>!keys.includes(k)))return false;
  const proposed=Object.entries(v).filter(([,a])=>a!==null&&a!=='');
  if(!proposed.length)return false;
  return proposed.every(([k,a])=>{
    if(k==='points')return Number.isInteger(a)&&a===patch.points&&a>=0&&a<=50;
    if(k==='deadline')return isClock(a)&&a===patch.deadline;
    if(k==='kind')return kinds.includes(a)&&Boolean(v.item);
    if(k==='preference')return typeof a==='string'&&a.length<=40&&a.split(/[、，,]/).every(p=>preferences.includes(p)&&semantic.includes(p));
    if(typeof a!=='string'||!semantic.includes(a))return false;
    if(k==='item')return shortText(a,30)&&nouns.some(n=>a.includes(n))&&semantic.replace(new RegExp(dictionary(locations),'g'),' ').includes(a);
    return locations.includes(a)&&patch[k]!==''&&(!patch[k]||patch[k]===a);
  });
}
function context(order,signal){
  return {order:15,traceId:order.traceId,orderId:order.orderId,agentId:'A',signal};
}
const localOnly=/(?:不|别|禁止|拒绝|请勿|不准|不要).{0,8}(?:联网|上传|上云|外发|外传|出网|调用模型|使用模型)|(?:仅在?|只在?|完全)?(?:本地处理|离线)|local[-_ ]?only|no[-_ ]?cloud|offline[-_ ]?only/i;
async function requestModel(order,args){
  if(!order.localOnly)return infer(args);
  const {traceId,orderId,agentId,purpose}=args;
  return {data:null,trace:{traceId,orderId,agentId,purpose,callId:null,model:'未调用',source:'fallback',
    validation:'skipped',reason:'LOCAL_ONLY',attempted:false,elapsedMs:0,requestId:'未返回',usage:'未返回'}};
}
export async function understand(source,order,signal){
  const {s,patch,unnamed}=parseLocal(source,order.task);
  if(localOnly.test(s))order.localOnly=true;
  const safe=safeSemantic(s);
  const {data,trace}=await requestModel(order,{...context(order,signal),purpose:'parse',usedBy:'draft.merge',
    instruction:'从虚构校园求助中仅提取本次明确提到的条件，改口时不要补全缺项。返回 {"kind":餐饮或资料或物品或其他,"item":原文中的物品名,"pickup":原文取件点,"dropoff":原文交接点,"deadline":"HH:mm","points":整数,"preference":原文偏好短词}。缺失字段填 null，类型必须为字符串或指定的整数，未给物品时 kind 为 null。优先短词，如“热干面”“打印资料”。积分不超过50。',
    safeInput:{text:safe||'未提及可识别的公开条件'},validate:v=>validateParse(v,safe,patch)});
  const accepted=data?Object.fromEntries(Object.entries(data).filter(([,v])=>v!==null&&v!=='')):{};
  const delta={...patch,...accepted};
  const task={...order.task,...delta};
  if(!task.kind&&task.item)task.kind=kindOf(task.item);
  const missing=gaps(task);
  trace.inputSummary={length:s.length,recognized:Object.keys(patch)};
  trace.outputSummary=data?accepted:{localFields:Object.keys(delta)};
  trace.decision=(data?'采用模型字段':'由本地规则提取')+'，待补 '+missing.length+' 项';
  if(!data)trace.usedBy='draft.local';
  return {task,missing,unknown:unnamed,changed:Object.keys(delta).filter(k=>order.task[k]!==task[k]),trace,source:s};
}
const factors=['D','T','W','C'];
export function validatePicks(x,rows){
  return record(x)&&Object.keys(x).length===1&&Array.isArray(x.picks)&&x.picks.length===rows.length&&
    x.picks.every((p,i)=>record(p)&&Object.keys(p).length===3&&p.agentId===rows[i].agentId&&
      factors.includes(p.lead)&&factors.includes(p.support)&&p.lead!==p.support);
}
export async function explain(rows,order,signal){
  const facts=rows.map(({agentId,D,T,W,C})=>({agentId,D:tenths(D),T:tenths(T),W,C:tenths(C)}));
  const {data,trace}=await requestModel(order,{...context(order,signal),purpose:'explain',usedBy:'ranking.evidence',
    instruction:'根据公开分数选择每人的两个解释侧重点，优先得分高的优势。D距离、T时间余量、W意愿、C模拟信用。按原序原代号逐行，返回 {"picks":[{"agentId":"原代号","lead":"T","support":"D"}]}。lead 和 support 必须是 D、T、W、C 中不同的两个字母。禁止其他字段、说明文字或数值。',
    safeInput:{facts},validate:v=>validatePicks(v,rows)});
  if(data){
    rows.forEach((r,i)=>{
      const f={D:'距取件点 '+r.distance+' 米',T:'预计可余 '+tenths(r.t)+' 分钟',W:'公开意愿 '+r.W+'%',C:'模拟信用 '+tenths(r.C)+' 分'};
      const {lead,support}=data.picks[i];
      r.reason=f[lead]+'，'+f[support]+'。预计 '+clockAt(r.eta)+' 送达。';
    });
  }
  trace.inputSummary=facts; trace.outputSummary=data?.picks??{localFacts:rows.map(r=>r.agentId)};
  trace.decision=data?'按模型选定的公开因素生成理由，数值取自本地计算。':'按本地事实生成理由。';
  if(!data)trace.usedBy='ranking.template';
  return trace;
}
