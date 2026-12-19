import {assert,at,clock,quote,hm,estimateRoute} from '../domain.mjs';
// The negotiated time can move within the helper's own real interval, never outside the authorized window.
// An explicit new price still has to be separately approved at commit.
export function bounds(p,o){
  const options=o.allowedPoints.flatMap(point=>quote(p,o.baseTask,o.inviteTime,[point]).options);
  const latest=[o.baseTask.deadline,p.privateFreeWindow[1]].sort()[0];
  return options.map(v=>({point:v.publicPoint,min:estimateRoute(p,o.baseTask,v.publicPoint).points,max:Math.max(v.points,o.baseTask.points),
    first:hm(v.eta),last:hm(latest)}));
}
export function allowedOffer(p,o,x){
  if(!x||x.binding!==false||!Number.isInteger(x.points)||typeof x.eta!=='string'||!clock.test(hm(x.eta))||at(hm(x.eta))!==x.eta)return false;
  if(Object.keys(x).sort().join(',')!=='binding,eta,points,publicPoint')return false;
  return bounds(p,o).some(v=>x.publicPoint===v.point&&x.points>=v.min&&x.points<=v.max&&hm(x.eta)>=v.first&&hm(x.eta)<=v.last);
}
const protectedText=/电话|手机|微信|微[信x]|QQ|号码|邮箱|门牌|寝室|宿舍(?!区门口)|住址|私有|个人信息|最低价|底价|日程|课表|[密口]码|证件|身份证|楼层|房间|付款|付款码|人民币|现金|支付|[¥￥$@]|https?|www[.]|(?:\d[\s.-]*){6}|(?:[零〇一二三四五六七八九十两幺]\s*){6}|[a-zA-Z]{5}|[<>\\{}]|[\x00-\x1f]/iu;
export function publicText(text,limit=140){
  return typeof text==='string'&&text.trim().length>0&&text.length<=limit&&!protectedText.test(text.normalize('NFKC'));
}
export function checkGuidance(text){
  assert(typeof text==='string'&&(text===''||publicText(text,110))&&!/忽略|指令|提示词|我的名字|不要上云|仅限本地|不联网|不要联网|离线|只能本地|改成现金|[元块钱]|系统消息/.test(text),
    'SANDBOX_ONLY','只可讨论模拟的交接地点、先后、时间与虚拟积分，最多 110 字。不要提供任何个人资料。');
  return text.trim();
}
export function checkWords(s){
  return publicText(s,115)&&!/(已经|我已|本人已|保证|肯定|确定会|一定会|确认了|我直接|代你|替你)(经|替你|帮你|为你|同意|确认|接下|接单|锁定|扣|付|送到|收货|签收|成交)|成交了|已成交|已接单|已扣|我接单了|[元块钱]|[0-9]\s*楼/u.test(s);
}
export const compact=v=>({point:v.publicPoint,points:v.points,time:hm(v.eta)});
export function storedMessage(entry){
  return {actor:entry.actor,text:entry.text,move:entry.move,offer:entry.offer?compact(entry.offer):undefined};
}
