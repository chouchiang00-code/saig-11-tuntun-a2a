const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const escapeHTML=x=>String(x??'').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
const e=escapeHTML, time=t=>t?.slice(11,16)??'待补充';
const short=id=>id?.split('_').at(-1).slice(0,8).toUpperCase();
const routeMap={DRAFT:'等待补充',AUTHORIZATION:'待授权',MATCHING:'匹配中',INVITATION:'确认邀请',NEGOTIATING:'协商中',EXHAUSTED:'暂无人选',CONFIRMING:'双方确认',COMMITTING:'核验中',LOCKED:'已锁单',DELIVERED:'已送达',PAYING:'支出核验中',COMPLETED:'待互评',REVIEWED:'已互评',CANCELLED:'已取消',CLOSED:'已结束'};
const messageNames={REQUEST:'发出邀请',COUNTER:'提议调整',AVAILABLE:'原条件可行',DECLINE:'婉拒',REQUEST_APPROVAL:'询问主人',OWNER_ACCEPT:'主人确认',COMMIT:'确认锁单',WITHDRAW:'撤回邀请'};
const labels={live:'实时模型',fallback:'规则降级',test:'测试替身',cached:'缓存命中',replay:'历史回放'};
const purposes={parse:'提取任务',propose:'评估路线',compare:'比较提案',ask:'发起方提问',bargain:'受邀方回应'};
const states={SENT:'已发出',RECEIVED:'已收取',PROCESSED:'已处理',REJECTED:'已拒绝'};
const paths={
 plus:'M12 5v14M5 12h14',arrow:'M4 12h16m-7-7 7 7-7 7',
 user:'M5 21v-2a7 6 0 0 1 14 0v2M8 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0',
 people:'M3 20v-2a6 5 0 0 1 12 0v2M5.5 7a3.5 3.5 0 1 0 7 0 3.5 3.5 0 0 0-7 0M16 5a3 3 0 0 1 0 6M17 14q4 0 4 5',
 pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0M9 10a3 3 0 0 1 6 0 3 3 0 0 1-6 0',
 food:'M3 11h18q-1 9-9 9t-9-9M8 20h8M5 8h14M9 5l1-2M14 5l1-2',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
 coins:'M12 3a9 9 0 1 1-9 9 9 9 0 0 1 9-9M10 16V8h3a2.3 2.3 0 0 1 0 4.6h-3',
 lock:'M6 10h12v10H6zM8 10V7a4 4 0 0 1 8 0v3M12 14v2',
 check:'m5 12 4 4L19 6',close:'m6 6 12 12M6 18 18 6',down:'m6 9 6 6 6-6',
 swap:'M4 7h16l-4-4M20 17H4l4 4',right:'m9 6 6 6-6 6',
 note:'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
 pulse:'M2 12h5l3-8 4 16 3-8h5',screen:'M3 4h18v13H3zM8 21h8m-4-4v4',
 refresh:'M20 10a8 8 0 1 0 0 5M20 5v5h-5',send:'m3 10 18-7-7 18-3-8-8-3m8 3L21 3',
};
const icon=(name,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const av=a=>`<span class="avatar hue${(a.charCodeAt(0)-65)%4}">${e(a)}</span>`;
const dolphin=`<img class="mascot" src="/dolphin.svg" alt="豚豚">`;
const pill=(s,cls='')=>`<span class="pill ${cls}">${e(s)}</span>`;
const group=(title,body,cls='')=>`<section class="panel ${cls}"><h2>${title}</h2>${body}</section>`;
const btn=(text,act,cls='',extra='')=>`<button type="button" data-act="${act}" class="${cls}" ${extra}>${text}</button>`;
const check=(name,text)=>`<label class="consent"><input type="checkbox" name="${name}"><span>${text}</span></label>`;
const json=obj=>`<pre>${e(JSON.stringify(obj,null,2))}</pre>`;
const detail=(name,content,open='')=>`<details ${open}><summary>${name}${icon('down',15)}</summary>${content}</details>`;
const isMentor=location.pathname==='/observer';
const {twoRequesters,network:enabledNetwork}=await (await fetch('/health')).json();
const createFresh=new URLSearchParams(location.search).get('new')==='1';
let entering=true;
const studioPath=()=>'/studio'+(o?'?order='+encodeURIComponent(o.orderId):'');
const sessionKey=isMentor?'a2a-mentor':'a2a-session';
let token=isMentor&&!twoRequesters?'observer':sessionStorage.getItem(sessionKey),home=null,o=null;
const actor=()=>home?.actor;
const isA=()=>actor()===home?.requester;
const auth=()=>({Authorization:'Bearer '+token});
const oidKey=()=>isMentor?'observer-order':'owner-order';
let oid=new URLSearchParams(location.search).get('order')||sessionStorage.getItem(oidKey()),tab='orders',busy=false,live=false,epoch=0;
let selectedMessage=null,display='map',stream,refreshTimer,toastTimer;
const toast=message=>{clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('on');toastTimer=setTimeout(()=>$('#toast').classList.remove('on'),3800);};
async function api(path,body){
  const res=await fetch(path,{method:body?'POST':'GET',headers:{...auth(),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const data=await res.json();
  if(!res.ok){if(res.status===401&&path!=='/api/session')signout();throw Error(data.message||'请稍后再试');}
  return data;
}
function signout(){
  stream?.abort();sessionStorage.removeItem(sessionKey);sessionStorage.removeItem(oidKey());token=null;home=null;o=null;oid=null;tab='orders';login();
}
function login(){
  $('#nav').innerHTML='';$('#session').innerHTML=`${enabledNetwork&&!twoRequesters?`<a class="link goStudio" href="${e(studioPath())}">实时协商室 ↗</a>`:''}<a class="link" href="/observer" target="_blank" rel="noopener">${icon('screen')} 导师观察台</a>`;
  $('#root').innerHTML=`<section class="welcome"><div class="poster">
    <span class="kicker">校园互助 · 午间带饭</span>
    <h1>一份午饭，<br>顺路帮个忙。</h1>
    <p>告诉豚豚想吃什么。它会替你问一问，<br>见面和积分由你亲自确认。</p>
    <svg class="campusArt" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 260" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
<defs>
 <linearGradient id="far" x2="0" y2="1"><stop stop-color="#9fceff"/><stop offset="1" stop-color="#d9eafa"/></linearGradient>
 <linearGradient id="roof" x2="1" y2=".2"><stop stop-color="#f59861"/><stop offset="1" stop-color="#ffb36b"/></linearGradient>
 <linearGradient id="grass" x2=".9" y2=".2"><stop stop-color="#99e0be"/><stop offset="1" stop-color="#5bc19d"/></linearGradient>
 <linearGradient id="river" x2="0" y2="1"><stop stop-color="#6dc3fb"/><stop offset="1" stop-color="#a8e1ff"/></linearGradient>
 <linearGradient id="fade" x2="1" y2="0"><stop stop-color="#e5f2ff" stop-opacity="0"/><stop offset=".28" stop-color="white"/></linearGradient>
 <mask id="blueMist"><path fill="url(#fade)" d="M0 0h700v260H0z"/></mask>
 <g id="poplar">
   <path fill="#4fb995" d="M0-64c-8 0-14 32-14 45Q-14-7 0-7q14 0 14-12c0-13-6-45-14-45"/>
   <path fill="#179f82" d="M0-64C8-64 14-32 14-19q0 12-14 12"/>
   <path d="M0-42V0m0-24-7-7m7 14 7-7" stroke="#167477" stroke-width="2.5" stroke-linecap="round" fill="none"/>
 </g>
 <g id="maple">
  <path fill="#399e89" d="M-23-27q-11-16 1-26 1-21 21-21 22-2 26 25 10 6 4 19-6 14-26 13-18 1-26-10"/>
  <path fill="#65c693" d="M-21-25q-13-16-1-28 1-21 21-21 6 0 11 3c3 8-3 21 4 28-4 12-15 17-35 18"/>
  <path d="M1-54V0m0-30-12-12m12 4 10-11" fill="none" stroke="#136373" stroke-width="3.5" stroke-linecap="round"/>
 </g>
 <g id="window">
  <rect width="12" height="20" rx="1" fill="#4577bb"/>
  <path fill="#70ace0" d="M0 3h10v6H0zm0 8h10v9H0z"/>
  <path d="M-2 21h16" stroke="#ffcf9c" stroke-width="2"/>
 </g>
 <g id="floor">
   <use href="#window"/><use href="#window" x="24"/><use href="#window" x="48"/><use href="#window" x="72"/><use href="#window" x="96"/>
 </g>
 <g id="arch"><path d="M0 0v-20a8 8 0 1 1 16 0V0" fill="#3966a3"/><path d="M3 0v-16h10V0" fill="#244b87"/></g>
 <g id="cloud"><path d="M0 0q4-9 15-10 8-20 27-14Q52-22 58-10q15-4 22 10" fill="#fff"/></g>
 <g id="pole"><path d="M0-23V0" stroke="#406c9f" stroke-width="2.4"/><circle cy="-27" r="4" fill="#fff5c6" stroke="#5182aa"/></g>
</defs>
<g mask="url(#blueMist)">
  <circle cx="519" cy="80" r="47" fill="#ffdf95"/>
  <use href="#cloud" transform="translate(91 92) scale(.9)"/><use href="#cloud" transform="translate(404 74) scale(.55)"/>
  <use href="#cloud" transform="translate(551 57) scale(1.2)"/><use href="#cloud" transform="translate(205 54) scale(.56)"/>
  <g stroke="#5a9bcd" stroke-width="2.1" fill="none" stroke-linecap="round">
    <path d="M272 40q6 2 9 7 3-8 12-9M302 27q5 1 7 5 3-5 8-6M645 79q6 0 10 7 3-5 9-7"/>
  </g>
  <path d="M0 151Q86 111 153 131Q248 82 341 132q45-37 93-14 83-47 141-18 49 12 125-22v119H0Z" fill="#bedfff"/>
  <path d="M0 162h81v-41h40v15h14v-31h27v29h19v-15h24v13h16V95h25v35h24v-24h20v25h12v-20h23v10h46v-13h50v28h70V96h35v25h21v-20h22V80h18v32h42v-9h21v21h29V98h21v105H0" fill="url(#far)"/>
  <path d="M0 170q67-49 153-20 48-28 107 5 117-40 162 0l50-7q79-21 138-15 14-22 50-17l40 11v64H0" fill="#88cbc9"/>
  <path fill="#83cfaa" d="M0 166h700v47H0z"/>
  <use href="#poplar" transform="translate(212 179) scale(.84)"/>
  <use href="#poplar" transform="translate(230 182) scale(1.35)"/>
  <use href="#maple" transform="translate(507 175) scale(.86)"/>
  <use href="#poplar" transform="translate(529 175) scale(1.12)"/>
  <use href="#poplar" transform="translate(549 176) scale(.7)"/>
  <g transform="translate(231 0)">
    <path fill="#ffe6c6" d="M0 104h255v79H0z"/>
    <path fill="#ffc487" d="M251 104h21v79h-21z"/>
    <path fill="#fff4d9" d="M0 108h248v73H0z"/>
    <path d="M-8 107 5 89h258l18 18z" fill="url(#roof)"/>
    <path d="M241 90h22l17 17h-21z" fill="#e47c4d"/>
    <path d="M-7 107h287" stroke="#fff4df" stroke-width="4"/>
    <path d="M0 109h252" stroke="#f5ba87" stroke-width="3"/>
    <use href="#floor" x="11" y="117"/><use href="#floor" x="135" y="117"/>
    <path fill="#ffddb6" d="M0 144h250v5H0z"/>
    <use href="#floor" x="11" y="153"/><use href="#floor" x="135" y="153"/>
    <path d="M99 84h65v99H99z" fill="#f7bd89"/>
    <path d="M99 84h54v99H99z" fill="#ffeed4"/>
    <path d="M105 64h49v49h-49z" fill="#e48b59"/>
    <path d="M105 60h42v53h-42z" fill="#ffb977"/>
    <path d="M126 22 98 65h62Z" fill="#4278d2"/><path d="m126 22 19 43h15Z" fill="#2254a3"/>
    <path d="M126 23V8" stroke="#2764b7" stroke-width="2"/><path d="M126 8q8-3 15 2l-15 6" fill="#ff9163"/>
    <path d="M98 65h61" stroke="#fff9df" stroke-width="5"/>
    <circle cx="126" cy="87" r="15" fill="#fffbee" stroke="#d88150" stroke-width="2"/>
    <path d="M126 77v10l8 4" stroke="#3c6299" stroke-width="2.8" stroke-linecap="round" fill="none"/>
    <path d="m91 128 35-22 36 22v6H91Z" fill="#fffbeb"/>
    <path d="m98 126 28-17 27 17Z" fill="#ffba7d"/><circle cx="126" cy="119" r="3.5" fill="#fffcdf"/>
    <path fill="#eea675" d="M96 134h62v47H96z"/><path fill="#fbd594" d="M96 134h55v47H96z"/>
    <use href="#arch" transform="translate(116 181) scale(1.25)"/>
    <path d="M101 134v47m10-47v47m30-47v47m10-47v47" fill="none" stroke="#fffbe8" stroke-width="6"/>
    <path d="M96 183h60m-65 5h70" stroke="#f0c79f" stroke-width="5"/>
  </g>
  <g transform="translate(107 111)">
    <path fill="#ffe9ce" d="M0 10h99v69H0z"/><path fill="#f6bb88" d="M99 10h19v69H99z"/>
    <path fill="#4980e3" d="m-9 12 14-16h102l18 16z"/><path fill="#2f60af" d="M89-4h18l18 16h-19Z"/>
    <use href="#window" x="12" y="18"/><use href="#window" x="33" y="18"/><use href="#window" x="54" y="18"/><use href="#window" x="75" y="18"/>
    <path d="M10 47h79v32H10z" fill="#3769ac"/><path d="M16 47v26h39V47" fill="#9ac6e8"/><path d="M19 47h32L21 73h-5v-7Z" fill="#fff" opacity=".55"/>
    <path d="M65 79V46m9 17v5" stroke="#ffdfad" stroke-width="3"/>
    <path fill="#fffcef" d="M2 41h95l6 12q-3 12-15 2-9 9-16 0-8 9-16 0-8 9-16 0-8 9-16 0-8 9-16 0-12 6-11-1Z"/>
    <path fill="#ff8951" d="M2 41h12L9 55q-5 7-12 0Zm24 0h14v14q-10 10-16 0zm30 0h14l2 14q-8 9-16 0zm28 0h13l6 12q-3 11-15 2z"/>
  </g>
  <g transform="translate(544 131)">
    <rect width="139" height="61" fill="#ffe6c8"/>
    <path d="M-13 0 13-18h97l40 18" fill="#4684df"/><path d="M91-18h20l39 18h-26" fill="#255ab5"/>
    <use href="#floor" x="12" y="8"/><use href="#floor" x="12" y="34"/>
    <path fill="#edb27b" d="M121 0h18v61h-18Z"/>
    <path fill="#f4fbff" d="M-4-1h145v5H-4z"/>
  </g>
  <use href="#maple" transform="translate(119 193) scale(.8)"/>
  <use href="#poplar" transform="translate(80 192) scale(1.21)"/>
  <use href="#maple" transform="translate(248 193) scale(.73)"/>
  <use href="#poplar" transform="translate(270 191) scale(.74)"/>
  <use href="#maple" transform="translate(454 191) scale(.85)"/>
  <use href="#maple" transform="translate(634 193) scale(1.13)"/>
  <use href="#poplar" transform="translate(668 192) scale(1.38)"/>
  <path fill="url(#grass)" d="M0 181q28-12 46 1 35-14 75 9 48 15 72-3 37-28 83-4 27-17 50-2l62 1q9-12 23-2 9-22 45 0 47-10 82 2 76 15 162-13v90H0"/>
  <path fill="#ffe3b7" d="M330 190h54l24 11h292v11H0v-11h307Z"/>
  <path fill="url(#river)" d="M0 224q121-11 218 4 61 10 180-3t302 1v34H0"/>
  <path d="M120 240h102m29 7h71m115-12h53m94 14h56m-66-10h21m-220 13h11" stroke="#e6fbff" fill="none" stroke-width="2" stroke-linecap="round"/>
  <use href="#pole" transform="translate(305 203) scale(1.18)"/><use href="#pole" transform="translate(411 203) scale(1.18)"/>
  <path d="m274 260 55-53h57l55 53Z" fill="#f8cb98"/>
  <path d="m286 260 46-53h51l46 53Z" fill="#ffe6bc"/>
  <path d="m280 260 49-55m57 0 49 55" stroke="#d7976a" stroke-width="2"/>
  <path d="m269 253 59-56m59 0 59 56" stroke="#fff2d9" stroke-width="5" stroke-linecap="round"/>
  <path d="M282 237v23m24-43v19m22-42v14m59-14v14m22 9v19m24 1v23" stroke="#ffe3ba" stroke-width="5.5" stroke-linecap="round"/>
  <g stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">
    <g transform="translate(530 196)">
      <circle r="10" cy="1" cx="0" fill="none" stroke="#204574"/><circle r="10" cy="1" cx="32" fill="none" stroke="#204574"/>
      <path d="M0 1h17l10-13H11Zm17 0-8-18m23 18-7-21h7" stroke="#365dbd" fill="none"/><path d="M5-17h8" stroke="#3e4b72"/>
      <path d="M22-24q-3-10-12-5L7-15l9 2 1 11" stroke="#23407d" stroke-width="5" fill="none"/>
      <path d="m9-18 7-12 9 9" stroke="#ffae53" stroke-width="6" fill="none"/><circle cx="20" cy="-36" r="5.5" fill="#ffd097"/><path d="M15-34q-2-8 8-5" stroke="#24457b" stroke-width="4.5" fill="none"/>
    </g>
    <path d="M182 114Q217 33 314 78m80-10q69-67 149 20" stroke="#588bf4" stroke-width="2" stroke-dasharray="4 7" fill="none"/>
  </g>
  <g transform="translate(162 53)">
    <path d="M0 0h26q12 0 12 12v18q0 12-12 12H17l-7 8-2-8H0q-12 0-12-12V12Q-12 0 0 0" fill="#fff"/>
    <path fill="#2e63de" d="M1 20h24q-1 12-12 12T1 20Z"/>
    <path d="M7 16q-3-2 0-6m6 6q-3-2 0-6m6 6q-3-2 0-6M9 33h8" stroke="#ef944c" fill="none" stroke-width="2.5" stroke-linecap="round"/>
  </g>
  <g transform="translate(581 82)">
    <path d="M-14-20h28a10 10 0 0 1 10 10v20q0 10-10 10H6l-7 8-5-8h-8q-10 0-10-10v-20q0-10 10-10" fill="#2c62e5"/>
    <path d="m-10 0 7 7L11-7" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  </g>
  <path d="M0 245q27-41 51-16 27-20 55 18 17-14 45 13H0m700 0h-145q24-16 44-10 11-22 36-16 23-43 65-4Z" fill="#45b590"/>
  <path d="M700 260h-87q20-16 30-13 21-34 57-13Z" fill="#188e86"/>
</g></svg>
  </div>
  <form id="login" class="signin"><div class="eyebrow">虚构校园 · 模拟 11:50</div>
    <h2>${isMentor?'进入只读观察台':'进入我的豚豚'}</h2><p>${twoRequesters?isMentor?'请输入独立的导师角色码。':'双发起人演示已开启。A 和 AD 各自登录，C 在收件箱选择一单。':'每位主人都有独立的收件箱、偏好和确认权限。'}</p>
    <label>本次启动的角色码<input required type="password" autocomplete="off" maxlength="12" name="code" placeholder="输入终端中的 10 位角色码" autofocus></label>
    <button type="submit">进入互助单 ${icon('arrow')}</button>
    ${detail('现场演示如何换人？','<p>从启动终端取 A、C、D 对应的随机码。每位主人在新标签页分别登录。其他角色码见运行目录 11-roles.json。服务重启后请使用新码。</p>')}
  </form></section>`;
  $('#footer').textContent='仅使用虚构同学、模拟公共地点与虚拟积分';
}
function renderShell(){
  const h=home;
  $('#nav').innerHTML=`${btn(isMentor?'协商观察台':isA()?'我的互助单':'我的收件箱','tab-orders','navlink '+(tab==='orders'?'active':''))}
    ${enabledNetwork&&!twoRequesters?`<a class="navlink" href="${e(studioPath())}">实时协商室 ↗</a>`:''}
    ${btn('虚拟同学','tab-people','navlink '+(tab==='people'?'active':''))}
    ${!isA()&&!isMentor?btn('接单偏好','tab-policy','navlink '+(tab==='policy'?'active':'')):''}
    ${!isMentor?`<a class="navlink" target="_blank" rel="noopener" href="/observer${o?'?order='+o.orderId:''}">导师观察台 ↗</a>`:''}`;
  $('#session').innerHTML=`<span class="stamp">${icon('clock',16)} 模拟 ${time(o?.now||h.clock)}</span>${isMentor?pill('只读模式'):`${av(actor())}${btn('退出','logout','link muted')}`}`;
  $('#footer').innerHTML=`<span>虚构校园 · 仅用虚拟积分 · 单笔上限 50</span><span id="online" class="dot ${live?'':'offline'}">${live?'实时更新':'重新连接中'}</span>
    <span>${[['policy','授权'],['match','匹配'],['credit','评价']].map(([k,s])=>s+' '+e(h.status[k])).join('　')}</span>
    <span>模型 ${h.model.mode==='live'?'实时优先，结果逐次标注':h.model.mode==='off'?'规则降级':e(h.model.mode)}</span>`;
}
function heading(title,description,tools=''){
  return `<div class="head"><div><h1>${title}</h1>${description?`<p>${description}</p>`:''}</div><div class="actions">${tools}</div></div>`;
}
function directory(){
  const people=home.people;
  return heading('虚拟同学',`${people.length} 位主人各有独立豚豚，当前 ${people.filter(p=>p.online).length} 位在线。仅展示公开资料。`)+
    `<div class="roster">${people.map(p=>`<article>${av(p.agentId)}<div><b>${e(p.agentId)} · ${e(p.style)}</b><small>${e(p.fictionalBuilding)}</small></div><span class="dot ${p.online?'':'offline'}">${p.online?'在线':'离线'}</span></article>`).join('')}</div>`;
}
function policy(){
  const p=home.self;
  return heading('接单偏好','仅主人可见。更新偏好会撤回当前尚未成交的报价。')+`<form class="panel settings" id="policy">
  <div class="line">${av(actor())}<b>${e(actor())} 的豚豚</b>${pill('第 '+p.version+' 版')}</div>
  <div class="grid2"><label>开始空闲<input name="start" type="time" value="${time(p.privateFreeWindow[0])}" required></label>
  <label>结束空闲<input name="end" type="time" value="${time(p.privateFreeWindow[1])}" required></label>
  <label>基础路程（分钟）<input name="routeMinutes" type="number" min="1" max="90" value="${p.routeMinutes}" required></label>
  <label>基础路线最低积分<input name="privateMinPoints" type="number" min="1" max="50" value="${p.privateMinPoints}" required></label></div>
  <label>收件方式<select name="mode">${Object.entries({auto:'自动协商 · 最终接单仍需本人确认',manual:'独立客户端回复',offline:'离线 · 暂停收件'}).map(([v,t])=>`<option value="${v}" ${p.mode===v?'selected':''}>${t}</option>`).join('')}</select></label>
  ${check('allowCounter','允许豚豚提出其他公开地点或积分建议').replace('type="checkbox"',p.allowCounter?'checked type="checkbox"':'type="checkbox"')}
  <button type="submit">保存我的偏好</button></form>`;
}
function switcher(){
  return `${home.orders.length?`<select class="switch" aria-label="切换互助单" id="switch"><option value="">选择互助单</option>${home.orders.map(v=>`<option ${o?.orderId===v.orderId?'selected':''} value="${v.orderId}">${e(v.task?.item||'任务卡')} · ${routeMap[v.stage]} · ${short(v.orderId)}</option>`).join('')}</select>`:''}${isA()&&o?btn(icon('plus')+' 发起互助','new','outline'):''}`;
}
function compose(){
  const sample=['帮我带碗热干面','二食堂取一份牛肉面，12:25 前到图书馆东门，最多 7 积分','帮我带杯奶茶，校园茶铺取，12:30 到活动中心，最多 6 积分'];
  return heading('发起带饭互助','',switcher())+`<div class="columns">
    <div class="panel composer"><div class="line">${dolphin}<b>我的豚豚</b>${pill('在线')}</div>
    <h2>今天想吃点什么？</h2><p>说说取餐点、交接点、时间和积分。不完整也没关系，我会接着问。</p>
    <form id="compose"><textarea name="text" rows="3" maxlength="200" placeholder="例如，帮我带碗热干面" required></textarea>
    <div class="line between"><span class="sub">仅填写模拟餐品和公共地点</span><button type="submit">整理任务卡 ${icon('send',17)}</button></div></form>
    <div class="presets">${sample.map(s=>btn(e(s),'preset','tag','data-text="'+e(s)+'"')).join('')}</div>
    ${detail('查看可选餐品与公共地点',menu())}</div>
    <aside>${group('发出邀请前',`<div class="guides">${[['food','先核对任务','餐品、地点、时限和预算都由你定。'],['people','每轮最多三人','先看推荐名单，再选择是否发出邀请。'],['lock','双方亲自确认','报价不会自动接单，确认收货才记分。']].map(([i,t,p])=>`<div>${icon(i,23)}<div><b>${t}</b><p>${p}</p></div></div>`).join('')}</div>`)}${onlinePanel()}</aside></div>`;
}
const menu=()=>`<p>取餐 · ${home.campus.pickups.join('、')}</p><p>交接 · ${home.campus.destinations.join('、')}</p><p>可识别餐品 · ${home.campus.items.join('、')}</p>`;
function onlinePanel(){
  return `<button data-act="tab-people" class="onlinecard panel"><span class="pile">${home.people.slice(0,4).map(x=>av(x.agentId)).join('')}</span><span><b>${home.people.filter(p=>p.online).length} 位豚豚在线</b><small>查看虚拟同学</small></span>${icon('right')}</button>`;
}
function steps(){
  const data=[['任务卡','DRAFT','AUTHORIZATION'],['邀请','MATCHING','INVITATION'],['协商','NEGOTIATING','EXHAUSTED'],['双方确认','CONFIRMING','COMMITTING'],['交接','LOCKED','DELIVERED','PAYING'],['互评','COMPLETED','REVIEWED']];
  const n=data.findIndex(t=>t.includes(o.stage));if(n<0)return '';
  return `<div class="steps">${data.map(([label],i)=>`<div class="${i<n||o.stage==='REVIEWED'?'done':i===n?'current':''}"><span>${i<n||o.stage==='REVIEWED'?icon('check',14):i+1}</span>${label}</div>`).join('')}</div>`;
}
function taskCard(){
  const t=o.task;
  return `<section class="panel ticket">
  <div class="line between"><div class="line">${icon('food',23)}<h2>${e(t.item||'待补充餐品')}</h2>${pill('第 '+o.revision+' 版','soft')}</div>${pill(routeMap[o.stage],['CANCELLED','CLOSED','EXHAUSTED'].includes(o.stage)?'gray':'')}</div>
  <div class="facts">${[['取餐点',t.pickup],['公共交接点',t.publicPoint],['最晚送达',time(t.deadline)],['虚拟积分',t.points?t.points+' 积分':null]].map(([k,v])=>`<div><small>${k}</small><b class="${!v?'muted':''}">${e(v||'待补充')}</b></div>`).join('')}</div>
  </section>`;
}
function chat(){
  return `<div class="conversation">${o.chat.map(c=>`<p class="mine">${e(c.input)}</p><div class="reply">${dolphin}<div><p>${e(c.answer)}</p><small>${e(c.source)}</small></div></div>`).join('')}</div>`;
}
function edit(){
  return `<form id="compose" class="follow"><input maxlength="200" name="text" placeholder="补充取餐点、时间、交接点或积分" required><button type="submit">补充 ${icon('send',16)}</button></form>
  ${!o.task.pickup&&o.task.item?btn('一食堂取，12:20 前到图书馆南门，最多 5 积分','preset','tag','data-text="一食堂取，12:20 前到图书馆南门，最多 5 积分"'):''}
  ${detail('查看可选餐品与公共地点',menu())}`;
}
function authorize(){
  const added=o.traces?.findLast(t=>t.purpose==='parse')?.outputSummary;
  const evidence=added?.modelAdded?.length?'<div class="notice">'+icon('pin')+'<span>模型补充了任务卡中的信息。请核对 '+added.modelAdded.map(k=>'“'+e(added.evidence[k])+'” → <b>'+e(k==='deadline'?time(added[k]):added[k])+'</b>').join('、')+'。</span></div>':'';
  return evidence+group('授权后再去找人',`<p>匹配服务只会收到任务卡所需信息，尚未联系任何同学。</p>
    ${check('budget','允许按最多 <b>'+o.task.points+' 积分</b>寻找人选，暂不扣分')}
    ${check('location','允许向匹配服务提供 <b>'+e(o.task.pickup)+' → '+e(o.task.publicPoint)+'</b>')}
    ${o.allowedPoints.length>1?check('onlyOriginal','仅接受原交接点，不询问其他公开地点'):''}
    <div class="actions">${btn('授权并匹配 '+icon('arrow'),'authorize')}${btn('修改需求','edit','outline')}</div>`);
}
function invite(){
  return group('本轮推荐 '+o.candidates.length+' 位同学',`<div class="matches">${o.candidates.map(c=>`<div>${av(c.agentId)}<div><b>豚豚 ${e(c.agentId)}</b><p>${e(c.reason)}</p></div></div>`).join('')}</div>
    ${check('location','只向 <b>'+o.candidates.map(c=>e(c.agentId)).join('、')+'</b> 发送本版任务卡，可讨论地点为 '+o.allowedPoints.map(e).join('、'))}
    ${enabledNetwork&&home.model.mode==='live'?`<label class="consent"><input name="autoTalk" type="checkbox" checked><span>收到还价后让豚豚继续协商，最多 3 个来回。双方可提前结束，发言不会锁单。</span></label>
      <textarea name="guidance" aria-label="谈判偏好" maxlength="110" rows="2" placeholder="可选，说明你最在意的条件。例如优先南门，谈不拢再争取东门晚两分钟。"></textarea>`:''}
    <div class="actions">${btn('发出本轮邀请 '+icon('send',16),'invite')}${btn('修改需求','edit','outline')}</div>`);
}

function countdown(){
  const seconds=Math.max(0,Math.ceil((Date.parse(o.replyDeadline)-Date.now())/1000));
  return Math.floor(seconds/60)+' 分 '+String(seconds%60).padStart(2,'0')+' 秒';
}
setInterval(()=>{const n=$('#reply-time');if(n&&o?.replyDeadline)n.textContent=countdown();},1000);
function liveEntry(){
  if(!enabledNetwork||twoRequesters||!o?.channels?.length)return '';
  return `<div class="reply advice"><div><b>${e(o.talk?.phase||'对话与学习记录')}</b>
    <p>${o.speech.length} 句模型对话 · ${o.channels.length} 次跨进程收发</p>
    <a class="navlink" href="${e(studioPath())}">${isA()&&o.stage==='NEGOTIATING'?'进入协商室继续谈':'查看协商室'} ↗</a></div></div>`;
}
function offers(){
  const s=o.suggestion,r=o.rounds.at(-1),base=o.baseTask;
  const choices=Object.values(o.responses).flatMap(v=>v.options.map((x,i)=>({...x,i,agentId:v.agentId,source:v.source}))).sort((a,b)=>a.points-b.points||a.eta.localeCompare(b.eta));
  const wait=r.sent.filter(a=>!o.responses[a]&&!r.timedOut.includes(a));
  const declined=Object.values(o.responses).filter(v=>v.type==='DECLINE'&&v.source==='主人决定').map(v=>v.agentId);
  const advice=s?s.points>base.points?'保留原地点需要再加 '+(s.points-base.points)+' 积分。':s.publicPoint!==base.publicPoint?'改到'+e(s.publicPoint)+'，可以把跑腿费控制在 '+s.points+' 积分。':'原条件就能送到，预计 '+time(s.eta)+' 到。':null;
  return group(declined.length?e(declined.join('、'))+' 主人已婉拒，看看其他方案':'选择一个方案',`
  <div class="reply advice">${dolphin}<div><p>${s?'我建议选 '+e(s.agentId)+'。'+advice:choices.length?'收到 '+choices.length+' 个可选提案。只有你和对方都确认后，约定才会生效。':wait.length?'正在等 '+e(wait.join('、'))+' 的回复，可以先看右侧进度。':'本轮无人可接，可以继续邀请新同学。'}</p>${s?`<small>${e(s.source)}${s.consensus?' · 本轮谈妥':s.experience?' · 已参考本人经验':''} · 仅作建议</small>`:''}</div></div>
  ${wait.length&&o.replyDeadline?`<p class="waiting">${icon('clock',16)} 尚待 ${wait.map(e).join('、')} 回复，实际等待剩余 <b id="reply-time">${countdown()}</b></p>`:''}
  <div class="choices">${choices.map(v=>{
    const changed=v.publicPoint!==base.publicPoint,raise=v.points>base.points, best=s?.agentId===v.agentId&&s.index===v.i;
    return `<article class="choice ${best?'best':''}">
      <div class="line">${av(v.agentId)}<div><b>${changed?'换交接点':raise?'保留地点':'原条件可行'}</b><small>${e(v.publicPoint)} · ${time(v.eta)} 前</small></div></div>
      <div class="amount"><b>${v.points} 积分</b><small>${raise?'增加 '+(v.points-base.points)+' 积分':best?'豚豚建议':'预算内'}</small></div>
      ${btn('选此方案','select',best?'':'outline','data-agent="'+e(v.agentId)+'" data-index="'+v.i+'" data-point="'+e(v.publicPoint)+'"')}</article>`;
  }).join('')}</div>
  <div class="actions">${btn(icon('refresh',16)+' 继续找人','next',choices.length?'outline':'')}${wait.length?btn('推进 3 分钟','advance','link'):''}${btn('修改需求','edit','link muted')}</div>`);
}
function capacityPanel(){
  if(!home.capacity)return '';
  const active=home.orders.filter(v=>v.canChoose||v.usingSlot);
  if(!active.length||active.length===1&&!home.twoRequesters&&!active[0].usingSlot)return '';
  const labels={FREE:'可用 1 / 1',HELD:'暂留 1 / 1',PENDING:'确认中',COMMITTING:'回执核验中',LOCKED:'履约中',DELIVERED:'等待收货',PAYING:'支出核验中'};
  return `<section class="panel capacity"><div class="line between"><h2>我的接单名额</h2>${pill(labels[home.capacity.state]||'等待更新')}</div>
    <p>${active.length>1?'只能选一单。点开核对条件，确认后其余邀请会收到婉拒。':active[0].usingSlot?'已占用唯一名额。收货完成后恢复可用。':'核对本单后由你决定是否确认。'}</p>
    ${active.map(v=>`<button type="button" class="slot-choice ${v.orderId===oid?'here':''}" data-act="inspect" data-oid="${e(v.orderId)}">
      ${av(v.requester)}<span><b>${e(v.task.item)} · ${v.task.points} 积分</b><small>${e(v.task.publicPoint)} · ${time(v.task.deadline)} 前</small></span>
      <small>${v.orderId===oid?'当前单':'核对 '+icon('right',13)}</small></button>`).join('')}
    <small>仅你可见，发起人之间不共享订单。</small>
  </section>`;
}
function confirmations(){
  const both=[o.requester,o.selected];
  const me=actor(),ok=o.accepted.includes(me);
  const pending=both.filter(x=>!o.accepted.includes(x));
  const can=isA()||me===o.selected;
  return group('确认同一份约定',`<div class="confirm-row">${both.map((a,i)=>`<div class="line">${av(a)}<div><b>${i?'接单人':'发起人'} ${e(a)}</b><small>第 ${o.revision} 版</small></div>${pill(o.accepted.includes(a)?'已确认':'待确认',o.accepted.includes(a)?'':'amber')}</div>`).join('')}</div>
    <p>${e(o.task.publicPoint)} · ${time(o.task.deadline)} 前 · ${o.task.points} 积分。等待 ${e(pending.join('、'))} 本人确认。</p>
    ${o.confirmBy?`<p class="notice">${icon('clock')} 名额暂留最多 3 分钟。${isA()?btn('演示确认超时','advance','link'):'超时未确认将释放。'}</p>`:''}
    ${can&&!ok?check('meet','我同意在上述时间、地点见面，并确认本次积分条件'):''}
    ${!ok&&isA()&&o.task.points>o.maxBudget?check('raise','我同意将预算从 '+o.maxBudget+' 积分提高到 '+o.task.points+' 积分'):''}
    <div class="actions">${!ok&&can?btn(!isA()&&home.orders.filter(v=>v.canChoose).length>1?'选这单并确认第 '+o.revision+' 版':'确认第 '+o.revision+' 版约定','accept'):''}${can?btn(isA()?'撤回并重新选择':ok?'撤回我的确认':'婉拒这次帮忙',isA()||ok?'revoke':'decline','outline'):''}</div>`);
}
function locked(){
  const signed=[o.requester,o.locked].map((a,i)=>`<div class="line">${av(a)}<div><b>${i?'接单人':'发起人'} ${e(a)}</b><small>第 ${o.revision} 版</small></div>${pill(o.accepted.includes(a)?'已确认':'待核验')}</div>`).join('');
  return group('已与 '+e(isA()?o.locked:o.requester)+' 约好','<div class="confirm-row">'+signed+'</div>'+`<p>双方已确认第 ${o.revision} 版约定，其他邀请已撤回。当前没有支出。</p>
    <div class="notice">${icon('pin',19)} ${e(o.task.publicPoint)} · ${time(o.task.deadline)} 前交接</div>
    ${isA()?'<p>正在等待接单人标记送达。收到餐品后由你单独确认支出。</p>':btn('我已送到交接点','deliver')}
    ${o.stopVotes?.includes(actor())?'<p>你已提出终止，等待对方同意。当前仍保留约定。</p>':detail(o.stopVotes?.length?'对方希望终止本单':'送达前无法履约？',check('confirm','我同意终止本单。双方同意后不再交接或扣分。')+btn(o.stopVotes?.length?'同意终止':'向对方提出终止','terminate','outline'),o.stopVotes?.length?'open':'')}`);
}
function received(){
  if(!isA())return group('已通知发起人',`<p>请等待对方确认收货和虚拟积分，之后就可以互评了。</p>`);
  return group('餐品送到了吗？',`<p>请在实际接到模拟餐品后再确认。</p>
    ${check('received','我已收到 '+e(o.locked)+' 带来的'+e(o.task.item))}
    ${check('spend','我同意本单支出 <b>'+o.task.points+' 个虚拟积分</b>')}
    ${btn('确认收货并记分','receive')}`);
}
const stars=n=>'★'.repeat(n)+'☆'.repeat(5-n);
function reviews(){
  const rated=o.reviews[actor()];
  return group(o.stage==='REVIEWED'?'双方已互评':'交接完成',`<div class="notice">${icon('check')} 发起人已确认收货 · 本单支出 ${o.paid} 积分 · 记账 1 次</div>
  <div class="review-grid">${[o.requester,o.locked].map((a,i)=>`<div><small>${e(a)} 对 ${e(i?o.requester:o.locked)} 的评价</small><span class="stars">${o.reviews[a]?stars(o.reviews[a]):'待评价'}</span></div>`).join('')}</div>
  ${!rated&&!isMentor?`<form id="review"><b>给这次互助打个分</b><div class="rate">${[1,2,3,4,5].map(i=>`<label><input name="stars" type="radio" value="${i}" required><span>${i} 星</span></label>`).join('')}<button type="submit">提交评价</button></div></form>`:''}
  ${o.creditPending?`<p class="warning">仍有 ${o.creditPending} 条事件等待送达。${e(o.creditIssue)}</p>${!isMentor?btn('有序补发','retry','outline'):''}`:`<p>${home.mode.credit?'评价服务已接收':'本地已保存'}完单记录与 ${Object.keys(o.reviews).length} 条评价。</p>`}`);
}
function helper(){
  const r=o.responses[actor()];
  if(!r)return group('正在处理邀请',`<p>${home.self.mode==='manual'?'当前使用独立客户端，请从本人收件箱读取并回复。':home.self.mode==='offline'?'你的豚豚目前离线。':'正在根据你的接单规则评估本次请求。'}</p>`);
  return group(r.type==='DECLINE'?'已婉拒本次邀请':'本轮提案尚未接单',`<p>${r.type==='DECLINE'?'已通知对方本次无法帮忙，没有公开个人日程。':'豚豚根据你的偏好给出了以下选择。对方选好后，会再次请你确认。'}</p>
  ${r.options.map(x=>`<div class="notice">${icon('pin')} ${e(x.publicPoint)} · ${time(x.eta)} 前 · ${x.points} 积分</div>`).join('')}
  <div class="actions">${r.options.length?btn('婉拒这次帮忙','decline','outline'):''}${pill(r.source,'soft')}</div>`);
}
function mainAction(){
  if(!isA()&&o.selected!==actor()&&o.locked!==actor()&&o.stage!=='CLOSED')return helper();
  switch(o.stage){
    case 'DRAFT':return group(o.replaces||o.task.points&&o.task.publicPoint&&o.task.item&&o.task.pickup&&o.task.deadline?'告诉我需要修改的条件':'还需要补充一点信息',(o.replaces?'<p>旧单已取消。新的任务卡不会沿用旧名单或确认。</p>':chat())+edit());
    case 'AUTHORIZATION':return authorize()+detail('查看对话记录',chat());
    case 'MATCHING':case 'COMMITTING':case 'PAYING':return group(routeMap[o.stage],`<p>${o.stage==='MATCHING'?'等待匹配服务返回名单，不会自行发出邀请。':'正在核验原操作的回执，未收到回执前不改变约定或记账。'}</p>${btn('按原编号重试','retry','outline')} ${o.stage==='MATCHING'?btn('取消并重新编辑','edit','link'):''}`);
    case 'INVITATION':return invite();
    case 'NEGOTIATING':return offers();
    case 'CONFIRMING':return confirmations();
    case 'LOCKED':return locked();
    case 'DELIVERED':return received();
    case 'COMPLETED':case 'REVIEWED':return reviews();
    case 'EXHAUSTED':return group('本单暂无更多人选','<p>没有可继续联系的同学，没有扣分。</p>'+btn('新建互助单','new'));
    default:return group('本次邀请已结束','<p>此任务无需继续操作。</p>');
  }
}
function feedback(){
  const round=o.rounds?.at(-1);
  if(!round?.sent.length||round.status==='CANCELLED')return '';
  return group('第 '+o.round+' 轮回复',`<div class="responses">${round.sent.map(a=>{
    const r=o.responses[a],timeout=round.timedOut.includes(a);
    const desc=o.locked?o.locked===a?'已锁单':'邀请已关闭':r?messageNames[r.type]:timeout?'等待超时':round.received.includes(a)?'正在评估':'尚未收取';
    return `<div>${av(a)}<div><b>${e(desc)}</b><small>${timeout?(round.received.includes(a)?'已收取，未回复':'本轮未收取'):e(r?.source||'等待收件')}</small></div>${!o.locked&&r?.type==='COUNTER'?pill(r.options.length+' 个选择','amber'):''}</div>`;
  }).join('')}</div>`);
}
function timeline(limit=6){
  return `<div class="timeline">${o.timeline.slice(-limit).reverse().map(x=>`<article><div><b>${e(x.label)}</b>${x.detail?`<p>${e(x.detail)}</p>`:''}</div><small>${e(x.actor)} · ${time(x.at)}</small></article>`).join('')}</div>`;
}
function evidence(){
  return `<div class="evidence">${detail('模型与程序校验 · '+o.traces.length+' 次',`<p>使用程序编排工具。估算路程、查本人时段、生成可行报价、比较公开方案均由本地程序约束。</p>${o.traces.map(t=>detail(e(t.agentId)+' · '+e(purposes[t.purpose])+' · '+e(labels[t.source]||t.source)+' · '+t.elapsedMs+' ms',json(t))).join('')}`)}
   ${detail('公开消息 · '+o.messages.length+' 条',o.messages.map(m=>detail(e(m.msg.from)+' → '+e(m.msg.to)+' · '+e(m.msg.type),json(m))).join(''))}
   ${o.receipts?detail('核销回执与评价事件',json({traceId:o.traceId,orderId:o.orderId,receipts:o.receipts,events:o.credit})):''}
   ${detail('完整进度 · '+o.timeline.length+' 条',timeline(500))}</div>`;
}
function orderView(){
  const early=['DRAFT','AUTHORIZATION','MATCHING','INVITATION','NEGOTIATING','CONFIRMING','EXHAUSTED'].includes(o.stage);
  return heading((isA()?'我的互助单':'带饭邀请')+` <span class="order-no">#${short(o.orderId)}</span>`,'',switcher())+steps()+
    `<div class="columns"><div class="stack">${taskCard()}${liveEntry()}${o.issue?`<div class="warning">${e(o.issue.message)}</div>`:''}${mainAction()}${isA()&&early?btn('取消本单','cancel','link muted cancel'):''}</div>
    <aside>${capacityPanel()}${feedback()}${group('进度记录',timeline(o.round?4:6))}${!o.round?onlinePanel():''}</aside></div>${evidence()}`;
}


function network(){
  const r=o.rounds.at(-1);
  if(!r?.sent.length)return group('当前没有已发出的邀请','<p>等待发起人授权并发出邀请。只展示实际发生的收发。</p>');
  const edges=r.sent.map((a,i)=>{
    const rc=r.received.includes(a),v=o.responses[a],timed=r.timedOut.includes(a),y=155+(i-(r.sent.length-1)/2)*98;
    const hot=[a].includes(selectedMessage?.msg.from)||[a].includes(selectedMessage?.msg.to);
    const entry=o.messages.findLast(x=>x.msg.from===a||x.msg.to===a);
    return `<path d="M128 155 C245 155 210 ${y} 326 ${y}" class="wire ${!rc?'cold':hot?'hot':''}" marker-end="url(#end)"/>
      ${v?`<path d="M326 ${y+13} C210 ${y+13} 245 168 128 168" class="wire back ${hot?'hot':''}" marker-end="url(#back)"/>`:''}
      <g class="node" data-act="msg" data-mid="${entry.msg.messageId}"><rect x="337" y="${y-37}" width="200" height="77" rx="15"/>
      <circle cx="367" cy="${y+1}" r="19"/><text x="367" y="${y+7}" text-anchor="middle" class="letter">${a}</text>
      <text x="397" y="${y-3}" class="heavy">${r.status==='CANCELLED'?'已结束':o.locked?o.locked===a?'已锁单':'已撤回':v?messageNames[v.type]:timed?'等待超时':rc?'已收取':'未收取'}</text>
      <text x="397" y="${y+19}" class="sm">${timed?(rc?'已收取，未回复':'本轮未收取'):v?e(v.source)+' · '+entry.elapsedMs+' ms':r.status==='CANCELLED'?'邀请已关闭':rc?'等待回复':'等待收件'}</text></g>`;
  });
  return `<div class="network"><div class="line between"><b>第 ${o.round} 轮 · ${e(o.task.item)}</b>${pill('第 '+o.revision+' 版 · '+routeMap[o.stage])}</div>
    <svg viewBox="0 0 550 310" aria-label="本轮实际收发关系图">
    <defs><marker id="end" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto"><path d="M0 0L6 3 0 6" fill="#3368df"/></marker><marker id="back" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto"><path d="M0 0L6 3 0 6" fill="#d48a46"/></marker></defs>
    ${edges.join('')}
    <g><rect x="8" y="114" width="117" height="90" rx="18" fill="#234fbc"/>
    <text x="67" y="151" text-anchor="middle" class="sender">${e(o.requester)} · 发起方</text>
    <text x="67" y="177" text-anchor="middle" class="sender small">${o.traces.findLast(t=>t.agentId===o.requester)?labels[o.traces.findLast(t=>t.agentId===o.requester).source]||'程序编排':'等待'}</text></g>
    </svg>
    <div class="legend"><span>→ 发出邀请</span><span>← 收到回复</span><small>虚线为尚未收取</small></div>
    <div class="counts">${[['推荐',r.recommended],['发出',r.sent],['触达',r.received],['超时',r.timedOut],['成交',r.confirmed]].map(([k,v])=>`<div><small>${k}</small><b>${v.length}</b></div>`).join('')}</div></div>`;
}
function protocol(){
  const m=selectedMessage;
  if(!m)return group('协议消息','<p>尚无消息</p>');
  const ref=o.messages.find(x=>x.msg.messageId===m.msg.replyTo),trace=o.traces.find(t=>t.callId===m.callId);
  return `<section class="panel protocol"><div class="line between"><h2>${e(m.msg.type)}</h2>${pill(m.source)}</div>
    <p>${e(m.msg.from)} → ${e(m.msg.to)} · ${m.steps.map(t=>states[t.status]).join(' → ')}</p>
    ${ref?btn('追溯原邀请 '+short(ref.msg.messageId)+' ↗','msg','link','data-mid="'+ref.msg.messageId+'"'):''}
    ${trace?detail('程序校验 · '+(trace.validation==='passed'?'通过':'规则接管'),json(trace)):''}
    ${json(m.msg)}</section>`;
}
function observer(){
  const messages=o.messages;
  selectedMessage=messages.find(m=>m.msg.messageId===selectedMessage?.msg.messageId)||messages.findLast(m=>m.msg.type==='COUNTER')||messages.at(-1);
  return heading('协商观察台',`${home.people.filter(p=>p.online).length} 位豚豚在线　·　模拟时间与实际处理耗时分别记录`,switcher())+
    `<div class="observatory"><div class="panel mapbox"><div class="line between"><h2>收发关系</h2><div class="switcher">${btn('关系图','map',display==='map'?'active':'')}${btn('时间线','timeline',display==='timeline'?'active':'')}</div></div>
    ${display==='map'?network():timeline(100)}
    <div class="events">${messages.slice().reverse().map(m=>`<button type="button" data-act="msg" data-mid="${m.msg.messageId}" class="event ${m===selectedMessage?'picked':''}"><small>${time(m.msg.at)}</small><b>${e(m.msg.from)} → ${e(m.msg.to)}</b><span>${e(messageNames[m.msg.type])}</span><small>${e(m.source)} · ${m.elapsedMs} ms</small>${icon('right',13)}</button>`).join('')}</div>
    </div>${protocol()}</div>${evidence()}`;
}
function render(){
  if(!home)return;
  const current=$('#root');
  const focused=document.activeElement?.name;
  const inputs={};
  const key=[actor(),tab,o?.orderId,o?.stage,o?.revision].join('-');
  if(current.dataset.key===key)for(const f of $$('#root input,#root textarea'))inputs[f.name+(f.type==='radio'?f.value:'')]={value:f.value,checked:f.checked};
  current.dataset.key=key;
  renderShell();
  if(tab==='people')current.innerHTML=directory();
  else if(tab==='policy')current.innerHTML=policy();
  else if(!o)current.innerHTML=isA()?compose():heading(isMentor?'协商观察台':'我的收件箱','',switcher())+group('暂时没有邀请',`<p>等待发起人发出一份新的互助请求。新消息会自动更新。</p>${onlinePanel()}`);
  else current.innerHTML=isMentor?observer():orderView();
  for(const f of $$('#root input,#root textarea')){
    const prev=inputs[f.name+(f.type==='radio'?f.value:'')];if(!prev)continue;
    f.value=prev.value;f.checked=prev.checked;
    if(f.name===focused)f.focus({preventScroll:true});
  }
}
async function refresh(){
  const nonce=++epoch;
  if(!token)return login();
  const h=await api('/api/home');
  if(nonce!==epoch)return;
  if(createFresh&&entering&&h.actor===h.requester){
    oid=null;sessionStorage.setItem('blank-'+h.actor,'1');history.replaceState({},'',location.pathname);
  }
  entering=false;
  if(oid&&!h.orders.some(x=>x.orderId===oid))oid=null;
  if(!oid&&h.orders.length&&(!isA()||!home)&&!sessionStorage.getItem('blank-'+h.actor))oid=h.orders[0].orderId;
  const v=oid?await api('/api/orders/'+oid):null;
  if(nonce!==epoch)return;
  home=h;o=v;
  if(o)sessionStorage.setItem(oidKey(),oid);
  render();
}
function later(){
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(()=>{
    if(busy)return later();
    if(tab==='orders')refresh().catch(err=>toast(err.message));
  },110);
}
async function listen(){
  stream?.abort();const c=stream=new AbortController();
  while(token&&!c.signal.aborted){
    try{
      const r=await fetch('/api/events',{headers:auth(),signal:c.signal});
      if(!r.ok)throw Error('连接失败');
      live=true;if(home)renderShell();
      const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
      for(;;){const {done,value}=await reader.read();if(done)break;if(value.includes('data:'))later();}
    }catch{}
    if(c.signal.aborted)return;
    live=false;if(home)renderShell();
    await new Promise(r=>setTimeout(r,2000));later();
  }
}
async function lock(fn){
  if(busy)return;
  busy=true;document.body.classList.add('busy');
  try{await fn();}
  catch(err){toast(err.message||'请求失败，请重试');if(home&&tab==='orders')await refresh().catch(()=>{});}
  finally{document.body.classList.remove('busy');busy=false;}
}
async function act(action,extra={}){
  const checked=name=>!!$('input[name="'+name+'"]')?.checked;
  const args={action,opId:crypto.randomUUID(),revision:o.revision,...extra};
  for(const key of ['location','budget','meet','spend','received','raise','onlyOriginal','confirm'])if($('input[name="'+key+'"]'))args[key]=checked(key);
  if(action==='invite'){
    args.audience=o.candidates.map(c=>c.agentId);
    if(enabledNetwork&&checked('autoTalk')){args.autoTalk=3;args.guidance=$('[name="guidance"]')?.value?.trim()||'';}
  }
  const response=await api('/api/orders/'+oid+'/actions',args);
  if(response.orderId!==oid){oid=response.orderId;selectedMessage=null;sessionStorage.removeItem('blank-'+actor());}
  await refresh();
}
document.addEventListener('submit',event=>{
  event.preventDefault();
  const form=event.target;
  const data=Object.fromEntries(new FormData(form));
  lock(async()=>{
    if(form.id==='login'){
      const r=await api('/api/session',{code:data.code});
      if(isMentor!==(r.actor==='observer'))throw Error(isMentor?'请使用导师角色码':'请从导师观察台进入');
      token=r.token;sessionStorage.setItem(sessionKey,token);
      await refresh();listen();
    }
    if(form.id==='compose'){
      if(o)await act('say',{text:data.text});
      else {
        const v=await api('/api/orders',{text:data.text,opId:crypto.randomUUID()});oid=v.orderId;
        sessionStorage.removeItem('blank-'+actor());await refresh();
      }
    }
    if(form.id==='review')await act('review',{stars:Number(data.stars)});
    if(form.id==='policy'){
      await api('/api/profile',{...data,privateMinPoints:+data.privateMinPoints,routeMinutes:+data.routeMinutes,allowCounter:data.allowCounter==='on'});
      tab='orders';await refresh();toast('接单偏好已更新');
    }
  });
});
document.addEventListener('change',event=>{
  if(event.target.id==='switch'&&event.target.value){
    oid=event.target.value;sessionStorage.removeItem('blank-'+actor());selectedMessage=null;lock(refresh);
  }
});
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-act]');if(!target||busy)return;
  const {act:name,mid,agent,index,text}=target.dataset;
  if(name==='preset'){const t=$('[name="text"]');t.value=text;t.focus();return;}
  if(name==='inspect'){
    oid=target.dataset.oid;selectedMessage=null;lock(refresh);return;
  }
  if(name==='msg'){
    const pos=$('.events')?.scrollTop;
    selectedMessage=o.messages.find(x=>x.msg.messageId===mid);render();
    if($('.events'))$('.events').scrollTop=pos;return;
  }
  if(name==='map'||name==='timeline'){display=name;render();return;}
  if(name==='next'||name==='edit'){
    const fresh=['MATCHING','INVITATION','EXHAUSTED'].includes(o.stage);
    if(fresh||o.stage==='NEGOTIATING'&&o.outstanding?.length){
      const d=$('#dialog');
      const title=fresh?'取消原单并另建草稿？':'撤回本轮全部剩余邀请？';
      const detail=fresh?'本轮还未投递。保留旧单记录，只把任务条件复制到新草稿，名单与授权将重新申请。':'将逐位撤回 '+o.outstanding.map(e).join('、')+' 的邀请，现有报价全部作废。下一轮需重新授权，不会在本轮补位。';
      d.innerHTML=`<h2>${title}</h2><p>${detail}</p><div class="actions">${btn(fresh?'取消并建新草稿':'确认撤回整轮','confirm-'+name)}${btn('返回','close','outline')}</div>`;
      d.showModal();return;
    }
  }
  if(name==='cancel'||name==='decline'){
    const d=$('#dialog');
    d.innerHTML=`<h2>${name==='cancel'?'取消这份互助单？':'婉拒本次邀请？'}</h2><p>${name==='cancel'?'会撤回本轮邀请并停止协商。':'将通知发起人继续寻找，不会公开拒绝原因。'}</p><div class="actions">${btn(name==='cancel'?'确认取消':'确认婉拒','confirm-'+name)}${btn('返回','close','outline')}</div>`;
    d.showModal();return;
  }
  if(name==='close')return $('#dialog').close();
  lock(async()=>{
    if(name.startsWith('confirm-')){
      $('#dialog').close();
      const action=name.slice(8);
      const args=action==='next'||action==='edit'?o.stage==='NEGOTIATING'?{withdrawRound:true}:{replaceOrder:true}:{};
      return act(action,args);
    }
    if(name==='logout'){try{await api('/api/logout',{});}finally{signout();}return;}
    if(name.startsWith('tab-')){tab=name.slice(4);return refresh();}
    if(name==='new'){
      oid=null;o=null;sessionStorage.removeItem(oidKey());sessionStorage.setItem('blank-'+actor(),'1');
      window.history.replaceState({},'',location.pathname);render();return;
    }
    if(name==='select')return act(name,{agentId:agent,index:Number(index)});
    await act(name);
  });
});
if(token)lock(async()=>{await refresh();listen();});else login();

