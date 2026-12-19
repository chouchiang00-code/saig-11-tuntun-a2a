const $=id=>document.getElementById(id);
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const short=s=>s?.slice(-8)?.toUpperCase()||'';
const hm=s=>s?.slice(11,16)??'待补充';
const name={DRAFT:'待补充',AUTHORIZATION:'等待授权',MATCHING:'匹配中',INVITATION:'待发邀请',NEGOTIATING:'协商中',CONFIRMING:'等待双方确认',COMMITTING:'核验中',LOCKED:'已锁单',DELIVERED:'待收货',PAYING:'核验支出',COMPLETED:'已收货',REVIEWED:'已互评',EXHAUSTED:'本轮结束',CANCELLED:'已取消',CLOSED:'已关闭'};
const purpose={parse:'理解需求',propose:'首轮报价',ask:'发起方提问',bargain:'受邀方回应',compare:'比较提案'};
const receipt={MATCH:'匹配',INVITE:'邀请',COMMIT:'约定',RECEIVE:'收货'};
const actionName={delivered:'完成交接',rated:'给出评价',received:'收到评价',declined:'本人婉拒',passed:'对方婉拒'};
const glyphs={
  "chat": "M5.5 17.5l-2.5 3V6.6C3 4.6 4.6 3 6.6 3H17.5A3.5 3.5 0 0 1 21 6.5v7.4a3.6 3.6 0 0 1-3.6 3.6H5.5ZM8 9h8m-8 4h5",
  "order": "M6 4H4v17l4-2 4 2 4-2 4 2V4h-2M8 3h8v4H8zM8 11h8m-8 4h5",
  "users": "M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2m20-1v-1a5 5 0 0 0-4-5m-2-11a4 4 0 0 1 0 8M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  "user": "M19.5 21v-1.5a5.5 5.5 0 0 0-5.5-5.4h-4a5.5 5.5 0 0 0-5.5 5.4V21M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  "activity": "M2 12h5l3.5-9L15 21l3-9h4",
  "eye": "M2 12q10-15 20 0-10 15-20 0ZM12 9a3 3 0 1 1 0 6 3 3 0 1 1 0-6Z",
  "lock": "M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm1 0V7a5 5 0 1 1 10 0v3m-5 4v3",
  "network": "M12 3a3 3 0 1 0 .01 0M5 15a3 3 0 1 0 .01 0m14 0a3 3 0 1 0 .01 0M12 9v3m-7 3v-3h14v3",
  "spark": "M10 4c0 6-3 9-8 9 5 0 8 3 8 9 0-6 3-9 8-9-5 0-8-3-8-9Zm9-2v6m-3-3h6",
  "time": "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19ZM12 7v5l3.5 2",
  "coin": "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19ZM12 7l4 5-4 5-4-5 4-5Z",
  "arrow": "M5 12h14m-6-6 6 6-6 6",
  "ext": "M5.5 18.5l13-13m-10 0h10v10",
  "trace": "M7 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h2m10 0h2a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-2M8 12h.1m3.9 0h.1m3.9 0h.1",
  "grid": "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  "layers": "M12 3 2 8.3 12 14l10-5.7L12 3ZM2 12.5 12 18l10-5.5M2 16.6 12 22l10-5.4",
  "badge": "M12 2 4 5v6c0 5.7 4.2 9.1 8 11 3.8-1.9 8-5.3 8-11V5ZM8.5 11.8l2.5 2.5 4.8-5",
  "memory": "M4.5 4.7 12 2l7.5 2.7L22 12l-2.5 7.3L12 22l-7.5-2.7L2 12zM12 8v8M8 12h8M9 9l6 6m0-6-6 6",
  "check": "M5 12.5 10 17 19 7",
  "down": "m6 9 6 6 6-6",
  "close": "m6 6 12 12M18 6 6 18",
  "expand": "M9 4H4v5M15 4h5v5M9 20H4v-5m11 5h5v-5",
  "shrink": "M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5",
  "send": "m3 10 18-7-7 18-3-8-8-3Zm8 3L21 3",
  "sort": "M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4",
  "pin": "M19.5 10C19.5 16 12 22 12 22S4.5 16 4.5 10a7.5 7.5 0 1 1 15 0ZM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  "more": "M4.5 12h.2m7 0h.2m7 0h.2",
  "score": "m12 2.5 3 6.3 7 .9-5 4.9 1.2 6.9-6.2-3.3-6.2 3.3L7 14.6 2 9.7l7-.9z",
  "menu": "M3 6h18M3 12h18M3 18h18",
  "food": "M3 11h18q-1.5 9-9 9t-9-9ZM9 20v1h6v-1M7 8q-2-1 0-3t0-2m5 5q-2-1 0-3t0-2m5 5q-2-1 0-3t0-2",
  "plus": "M4 12h16m-8-8v16",
  "guides": "M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3ZM12 6v15",
  "copy": "M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"
};
const icon=(key,size=18)=>'<svg class="ico" aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyphs[key]+'"/></svg>';
const face=a=>{
  const idx=Array.from(a||'A').reduce((k,v)=>k+v.charCodeAt(0),-65);
  const [bg,tee,hair,skin]=[
    ['#d6eaff','#4176ed','#263759','#ffe0bb'],
    ['#e5e0fa','#8975d1','#452d40','#f7c29c'],
    ['#ffe7c7','#f3913b','#52322d','#ffdcaf'],
    ['#ccf2e8','#1ca189','#27384f','#f7c99e']
  ][idx%4];
  const style=idx%4;
  return `<span class="face" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none">
    <circle cx="24" cy="24" r="24" fill="${bg}"/>
    ${style===2||style===1?`<path d="M10 35C7 28 8 10 20 8c15-3 17 7 18 19l2 7c-3 3-9 4-16 4Z" fill="${hair}"/>`:''}
    <path d="M8 42q3-10 16-10t16 10q-15 12-32 0" fill="${tee}"/>
    <path d="M17 33q7 11 14 0l-7-2Z" fill="white"/><rect x="21" y="27" width="6" height="9" rx="3" fill="${skin}"/>
    <path d="M13 20Q9 19 10 23t4 3c1 11 19 11 20 0q4 1 4-4t-4-2C36 4 12 4 13 20Z" fill="${skin}"/>
    ${style===2?`<path d="M12 24C7 10 17 5 25 7q14 1 10 16c-2-6-8-3-12-10-3 6-7 4-11 11Z" fill="${hair}"/><path d="m30 13 3 3" stroke="#ffb23c" stroke-width="2.2" stroke-linecap="round"/>`:`<path d="M13 23Q6 7 18 8q10-6 13 0 9 0 4 15l-4-8q-3 4-11 3l1-3-6 3Z" fill="${hair}"/>`}
    <path d="M19 22v1m10-1v1" stroke="#2c2833" stroke-width="2.3" stroke-linecap="round"/>
    <path d="M22 27q2 2 4 0" stroke="#b45c43" stroke-width="1.3" stroke-linecap="round"/>
    ${style===0||style===3?`<g stroke="#273048" stroke-width="1.25"><circle cx="18.5" cy="22.5" r="3.8"/><circle cx="29.5" cy="22.5" r="3.8"/><path d="M22 22h4"/></g>`:''}
  </svg></span>`
};
const letter=a=>`<span class="letter color${a.charCodeAt(0)%4}">${e(a)}</span>`;
const act=(text,k,style='primary',rest='')=>`<button type="button" class="${style}" data-action="${k}" ${rest}>${text}</button>`;
const chip=(s,c='')=>`<span class="chip ${c}">${e(s)}</span>`;
const json=x=>`<pre>${e(JSON.stringify(x,null,2))}</pre>`;
const info=(label,data,open=false)=>`<details ${open?'open':''}><summary>${e(label)}</summary>${json(data)}</details>`;
const userToken='a2a-session', url=new URL(location.href);
let token=sessionStorage.getItem(userToken)||'observer', home, current, fleet=[], model, memory, peer, selected, oid=url.searchParams.get('order'), last='',busy=false,seq=0,phase='',noticeTimer;
let sortBy='smart',expanded=false,previousChat='',lastMatrix='',lastStudy='',lastWorker='';
const drafts=new Map();
function seatLabel(){
  const label=me()==='observer'?'进入主人席位':'我的豚豚 · '+me();
  if($('seat').textContent.trim()!==label)$('seat').innerHTML=icon('user',17)+'<span>'+e(label)+'</span>';
}
let followLatest=!url.searchParams.has('order');
const me=()=>home?.actor||'observer';
const owner=()=>me()!=='observer'&&me()===current?.requester;
const linkTo=target=>target+(oid?'?order='+encodeURIComponent(oid):'');
const titleLine=()=>current?.task?.item||'带饭互助';
function notify(s){
  $('notice').textContent=s;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').textContent='',4600);
}
function clearDialog(){
  const dialog=$('modal');
  if(dialog.open)dialog.close();
  dialog.replaceChildren();
  memory=null;
}
function leaveSeat(){
  ++seq;
  sessionStorage.removeItem(userToken);
  token='observer';home=null;current=null;last='';
  clearDialog();
  for(const id of ['composer','offers','stream','people','study','order','pick'])$(id).replaceChildren();
  $('notice').textContent='';
  drafts.clear();previousChat='';lastMatrix='';lastWorker='';lastStudy='';seatLabel();
  for(const id of ['steps','stage','worker','matrix'])$(id).replaceChildren();
}
async function api(path,body){
  const sentToken=token;
  const r=await fetch(path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(70000)});
  const data=await r.json();
  if(sentToken!==token)throw Error('当前身份已切换');
  if(!r.ok){
    if(data.error==='LOGIN_REQUIRED'&&token!=='observer'&&token===sentToken)leaveSeat();
    throw Error(data.message||'请求没有完成');
  }
  return data;
}

const plate=`<svg class="dish" viewBox="0 0 196 160" fill="none" aria-hidden="true">
<defs>
 <linearGradient id="bowl" x1=".02" y1=".4" x2=".94" y2=".6"><stop stop-color="#fff"/><stop offset=".5" stop-color="#fcffff"/><stop offset=".8" stop-color="#d3e3ff"/><stop offset="1" stop-color="#b0cdfd"/></linearGradient>
 <linearGradient id="wood" x1=".18" y1=".91" x2=".67" y2=".04"><stop stop-color="#e58e29"/><stop offset="1" stop-color="#ffd77c"/></linearGradient>
 <linearGradient id="egg" x2="0" y2="1"><stop stop-color="#ffca31"/><stop offset="1" stop-color="#f68519"/></linearGradient>
 <radialGradient id="soup"><stop stop-color="#ffcf66"/><stop offset=".84" stop-color="#ffa334"/><stop offset="1" stop-color="#ed7c27"/></radialGradient>
</defs>
<g stroke="#a4d9ff" stroke-linecap="round" stroke-width="3" opacity=".85">
<path d="M63 56c-11-15 14-17 4-34M84 50c-10-12 10-19 4-35M101 46c-6-8 6-12 4-21"/>
</g>
<g fill="#fff1b9"><path d="M133 21q0 9-8 9 8 1 8 9 1-8 8-9-7 0-8-9M32 55q0 7-7 8 7 0 7 7 1-7 7-7-6-1-7-8M160 105q0 7-7 8 7 0 7 7 1-7 7-7-6-1-7-8"/></g>
<circle cx="49" cy="24" r="2.2" fill="#aedbff"/><circle cx="168" cy="73" r="2.5" fill="#ffe17d"/>
<ellipse cx="98" cy="141" rx="53" ry="7" fill="#11348b" opacity=".25"/>
<g transform="rotate(-9 96 96)">
 <rect x="74" y="127" width="41" height="13" rx="5" fill="url(#bowl)"/>
 <path fill="url(#bowl)" d="M32 81c3 30 24 54 63 54 38 0 57-25 61-54Z"/>
 <path d="M34 91c22 18 102 19 120 0" stroke="#699eff" stroke-width="4"/>
 <path d="M80 117c9 8 20 9 29-1" stroke="#3770ec" stroke-width="4" stroke-linecap="round"/>
 <circle cx="70" cy="113" r="2.6" fill="#3770ec"/><circle cx="119" cy="112" r="2.6" fill="#3770ec"/>
 <ellipse cx="94" cy="81" rx="62" ry="19.7" fill="#fff"/>
 <ellipse cx="94" cy="81" rx="56.5" ry="15.9" fill="url(#soup)"/>
 <g fill="url(#wood)" stroke="#ffd77c" stroke-width="1"><path d="M105 76 168 15q6-3 6 3l-66 60Z"/><path d="m116 79 68-44q6-2 4 4l-70 43Z"/></g>
 <g stroke-linecap="round"><path d="M158 25l3 4m-7 0 3 4m16 10 2 4m-7-1 2 4" stroke="#ea7740" stroke-width="3"/>
 <path d="M49 84q9-15 22-4t22-1c20-24 21 29 43-1M50 88c15-13 21 8 42-3 19-11 26 13 40 2M62 72c17-8 17 14 33-2 10-10 15 7 19 5M80 91q15-10 27 1" stroke="#fff0aa" stroke-width="3.7"/></g>
 <path d="M111 73q-11-31 4-23 4 2 4 16 4-22 15-13 6 6-12 19 20-13 19-1-3 9-30 2" fill="#42b67d"/>
 <ellipse transform="rotate(13 76 70)" cx="76" cy="70" rx="19.5" ry="12.8" fill="#fff8df"/>
 <ellipse transform="rotate(13 76 70)" cx="76" cy="70" rx="10.8" ry="8.2" fill="url(#egg)"/>
 <path d="M71 66q3-2 6-1" stroke="#ffef9c" stroke-width="2.5" stroke-linecap="round"/>
 <path d="M57 84l4-3m40-3 4 3m11 5 4-4m-30 6 4-2m36-6 4 2" stroke="#209c70" stroke-width="4"/>
</g></svg>`;
const bag=`<svg class="dish" viewBox="0 0 196 160" fill="none" aria-hidden="true"><ellipse cx="93" cy="137" rx="58" ry="8" fill="#143dab" opacity=".3"/><g transform="rotate(-10,90,80)"><path d="M48 52h90l8 79H40z" fill="#ffcb60"/><path d="M127 52h12l7 79h-19" fill="#ff963e"/><path d="M67 64V42a20 20 0 0 1 40 0v22" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M70 95q15 20 32 0" stroke="#945d15" stroke-width="4" stroke-linecap="round"/><circle cx="63" cy="91" r="3" fill="#945d15"/><circle cx="110" cy="91" r="3" fill="#945d15"/></g></svg>`;
const progress={DRAFT:0,AUTHORIZATION:0,MATCHING:0,INVITATION:1,EXHAUSTED:1,NEGOTIATING:2,CONFIRMING:3,COMMITTING:3,LOCKED:4,DELIVERED:4,PAYING:4,COMPLETED:5,REVIEWED:6};
function orderPanel(){
  const o=current, step=progress[o?.stage];
  $('stage').innerHTML=o?chip(name[o.stage]||'处理中',step===6?'done':step==null?'muted':'live'):'';
  $('steps').innerHTML=step==null?'':['匹配','邀请','协商','确认','交接','互评'].map((x,k)=>`<li class="${k<step?'past':k===step?'now':''}" ${k===step?'aria-current="step"':''}><i>${k<step?icon('check',11):k+1}</i>${x}</li>`).join('');
  if(!o){
    $('order').innerHTML=bag+'<div class="type">我的互助单</div><h2>等待新任务</h2><p>这里只展示你可以查看的订单。</p>';
    return;
  }
  const task=(o.stage==='NEGOTIATING'?o.baseTask:o.task)||o.task||{};
  const plateIcon=/面|食堂|饭|餐|粥|饼|包子|粉|水饺/.test([task.item,task.pickup].join(''))?plate:bag;
  $('order').innerHTML=`<div class="ticketTop">
      <div class="type">${icon('order',15)}互助单<span>#${short(oid)}</span></div>
      <h2 title="${e(titleLine())}">${e(titleLine())}</h2>${plateIcon}
      <div class="places"><span>${e(task.pickup||'待定')}</span>${icon('arrow',17)}<span>${e(task.publicPoint||'待定')}</span></div>
    </div>
    <div class="ticketFoot">
      <div><small>${icon('time',15)}${o.selected?'约定时间':'最晚送达'}</small><b>${hm(task.deadline)}</b></div>
      <div><small>${icon('coin',15)}${o.paid?'本单支出':o.selected?'约定报酬':'初始预算'}</small><b>${e(task.points??'—')}<em>积分</em></b></div>
    </div>`;
}
function drawFleet(){
  const alive=fleet.filter(x=>x.ready).length;
  const active=new Set([current?.requester,...(current?.rounds?.at(-1)?.sent||[]),...peerList()]);
  $('alive').innerHTML=`<i class="bulb"></i>${alive}/${fleet.length} 在线`;
  $('fleetCount').textContent=alive;
  const matrix=fleet.map(s=>`<button class="node ${!s.ready?'down':active.has(s.agent)?'engaged':''} ${selected===s.agent?'focus':''} ${s.queue?'talking':''}" data-agent="${s.agent}" aria-pressed="${selected===s.agent}" aria-label="智能体 ${s.agent}，${s.ready?'进程在线':'重连中'}${active.has(s.agent)?'，本单参与':''}" title="${s.agent} · ${s.ready?'PID '+s.pid:'离线'}">${s.agent}</button>`).join('');
  if(matrix!==lastMatrix){
    const key=document.activeElement?.dataset.agent;
    $('matrix').innerHTML=matrix;lastMatrix=matrix;
    if(key)$('matrix').querySelector('[data-agent="'+key+'"]')?.focus({preventScroll:true});
  }
  const z=fleet.find(s=>s.agent===selected);
  if(!z)return;
  const person=home.people.find(p=>p.agentId===z.agent);
  const worker=`<div class="row"><div class="miniProfile">${face(selected)}<div><b>豚豚 ${e(selected)}</b><small>${z.queue?'处理中':!z.ready?'重连中':!person?.online?'暂不接收邀请':active.has(z.agent)?'本单参与':'在线待命'}</small></div></div>
       ${z.card?`<a class="textBtn" target="_blank" rel="noopener" href="${e(z.card)}">智能体名片 ${icon('ext',14)}</a>`:chip('正在重启','gold')}</div>
    <div class="stats"><span>PID <b>${z.pid||'—'}</b></span><span>端口 <b>${z.port||'—'}</b></span><button class="textBtn" data-action="inspect">详情 ${icon('arrow',13)}</button></div>`;
  if(worker!==lastWorker){$('worker').innerHTML=worker;lastWorker=worker}
}
function inspect(){
  const a=fleet.find(v=>v.agent===selected);if(!a)return;
  const p=home.people.find(v=>v.agentId===selected);
  show('智能体详情',`<div class="profileRow">${face(a.agent)}<div><h3>豚豚 ${e(a.agent)}</h3><p>${e(p?.style||'校园互助')} · ${p?.online?'在线':'暂不可用'}</p></div></div>
    <dl class="facts">${[['进程 PID',a.pid],['本机端口',a.port],['任务',a.tasks],['反馈',a.episodes],['队列',a.queue],['重启次数',a.restarts]].map(([k,v])=>`<div><dt>${k}</dt><dd>${v??'—'}</dd></div>`).join('')}</dl>
    <p>每位豚豚各有一个进程、任务队列和记忆库。仅本人能查看记忆内容。</p>
    ${a.card?`<a class="button light" target="_blank" rel="noopener" href="${e(a.card)}">打开 A2A 名片 ${icon('ext')}</a>`:''}`);
}

function peerList(){
  const a=current?.requester;
  return [...new Set([...(current?.rounds?.at(-1)?.sent||[]),...Object.keys(current?.responses||{}),...(current?.channels?.map(w=>w.agent)||[])])].filter(x=>x&&x!==a);
}
const currentThread=()=>[me(),oid,current?.round,peer].join('/');
function rememberDraft(){
  const el=$('hint');
  if(!el||!previousChat||!token||token==='observer')return;
  drafts.set(previousChat,{hint:el.value,turns:$('turns').value});
}
function trackBottom(){
  const s=$('stream');
  s.classList.toggle('scrolled',s.scrollTop>18);
  $('bottom').hidden=s.scrollHeight-s.clientHeight-s.scrollTop<90;
}
function latest(){
  const s=$('stream');s.scrollTop=s.scrollHeight;trackBottom();
}
function chat(reset){
  const o=current,people=peerList();
  const messages=(o?.speech||[]).filter(x=>x.peer===peer);
  const r=o?.responses?.[peer];
  const talking=o?.talk?.state==='running',inThread=o?.talk?.peer===peer;
  $('people').innerHTML=people.map(a=>{
    const type=o.responses[a]?.type;
    const label=o.locked===a?'已接单':o.talk?.peer===a&&talking?'谈判中':o.suggestion?.consensus&&o.suggestion.agentId===a?'已谈妥':type==='COUNTER'?'有还价':type==='AVAILABLE'?'可行':type==='DECLINE'?'婉拒':'待回复';
    return `<button class="contact ${a===peer?'on':''}" data-peer="${a}" aria-pressed="${a===peer}">${face(a)}<b>${e(a)}</b><small>${label}</small></button>`;
  }).join('');
  const stream=$('stream'),follow=reset||stream.scrollHeight-stream.clientHeight-stream.scrollTop<75;
  const pos=stream.scrollTop;
  rememberDraft();previousChat=currentThread();
  let prev='',html='',roundNumber=0;
  for(const m of messages){
    const group=m.conversation+'-'+m.turn;
    if(group!==prev){
      const label=m.turn?'第 '+(++roundNumber)+' 轮续谈':m.round>1?'新邀请 · 首次报价':'首次报价';
      html+=`<div class="divider">${label}</div>`;
    }
    prev=group;
    const right=m.actor===o.requester;
    const at=new Date(m.at);
    const stamp=Number.isFinite(at.getTime())?at.toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,hour:'2-digit',minute:'2-digit'}):'';
    const modelName=o.traces.find(t=>t.callId===m.callId)?.model;
    html+=`<article class="balloon ${right?'outgoing':''}">${face(m.actor)}<div class="words">
      <div class="by"><b>${right?'发起方':'受邀方'} ${e(m.actor)}</b><small>${e(m.move)}</small><time title="实际发送时间（北京时间）">${stamp}</time></div>
      <p>${e(m.text)}</p><button class="meta" data-proof="${e(m.id)}" title="查看这句的模型校验和 A2A 消息">${icon('spark',13)}${e(modelName||'模型记录')}<i></i>${(m.elapsedMs/1000).toFixed(2)} s ${icon('ext',13)}</button>
    </div></article>`;
  }
  if(!messages.length){
    const title=!o?'等待第一笔互助':!people.length?'还没有发出邀请':r?.type==='DECLINE'?'豚豚 '+e(peer)+' 已婉拒':r?'本轮仅有结构化报价':'正在等对方回复';
    const note=!o?'发出邀请后，这里会逐句展示协商过程。':!people.length?'请先在互助单中完成任务核对及授权。':r?.type==='DECLINE'?'可切换其他同学查看提议。对方的个人日程保持私密。':r?'未收到可展示的模型发言，可直接查看公开提案。':'报价到达后会自动显示。';
    html=`<div class="blank"><span>${icon(r?.type==='DECLINE'?'lock':'chat',26)}</span><h3>${title}</h3><p>${note}</p></div>`;
  }
  if(inThread&&o?.talk){
    const phase=o.talk.phase;
    if(talking)html+=`<div class="thinking"><i></i>${e(phase)}…</div>`;
    else if(o.stage==='NEGOTIATING')html+=`<div class="outcome ${o.talk.state==='paused'?'warn':''}">${icon(o.suggestion?.consensus?'check':'activity',15)}${e(phase)}</div>`;
  }
  if(r?.type==='DECLINE'&&messages.length&&o?.talk?.state!=='ended')html+='<div class="divider">此提议已撤回</div>';
  stream.innerHTML=html;
  const canAsk=owner()&&r?.options?.length&&o.stage==='NEGOTIATING'&&o.channels?.some(w=>w.agent===peer&&w.round===o.round&&w.state==='TASK_STATE_INPUT_REQUIRED');
  const {hint='',turns='3'}=drafts.get(previousChat)||{};
  const guide=o?.stage==='REVIEWED'?'互助已完成，双方已互评':o?.locked?'本单由 '+e(o.locked)+' 接单':o?.stage==='CANCELLED'?'本单已取消':o?.stage==='CONFIRMING'?'等待双方核对约定':!o?'观察模式':me()==='observer'?'你正在旁观协商':r?.type==='DECLINE'?'本轮已婉拒':'由主人最后确认';
  $('composer').innerHTML=talking?
    `<div class="row"><div><strong>${e(o.requester)} 和 ${e(o.talk.peer)} 正在协商</strong><p>已完成 ${o.talk.turn} / ${o.talk.max} 个来回，达成一致后会提前结束。</p></div>${owner()?act('暂停续谈','stopTalk','light'):chip('进行中')}</div>`:
    canAsk?`<form id="talk"><textarea id="hint" aria-label="补充谈判要求" maxlength="110" placeholder="想怎么谈？例如「预算不变，能在东门再等两分钟吗？」">${e(hint)}</textarea>
      <div class="row"><select id="turns" aria-label="自动谈判来回上限">${[1,2,3,4].map(n=>`<option value="${n}" ${String(n)===turns?'selected':''}>最多 ${n} 个来回</option>`).join('')}</select>
      <button class="primary" type="submit">与 ${e(peer)} 继续谈 ${icon('send',16)}</button></div></form>`:
    `<div class="row"><div><strong>${icon(me()==='observer'?'eye':'badge',16)}${guide}</strong><p>${o?.locked?'可查看双方确认、交接和互评记录。':o?.stage==='NEGOTIATING'?'进入本人席位后可继续谈判，发言不会自动扣分。':'接单和支出均需主人确认。'}</p></div>${me()==='observer'?act('进入主人席位','login','primary'):'<a class="button light" href="'+e(linkTo('/'))+'">处理订单 '+icon('arrow',15)+'</a>'}</div>`;
  if(follow)latest();else{stream.scrollTop=pos;trackBottom()}
}

function proposals(){
  const o=current,s=o?.suggestion;
  const options=Object.entries(o?.responses||{}).flatMap(([agentId,r])=>r.options.map((v,index)=>({...v,index,agentId,best:s?.agentId===agentId&&s.index===index,latest:r.latest===index})));
  const smart=(a,b)=>Number(b.best)-Number(a.best)||Number(b.latest)-Number(a.latest)||a.points-b.points||a.eta.localeCompare(b.eta);
  options.sort((a,b)=>sortBy==='cost'?a.points-b.points||smart(a,b):sortBy==='eta'?a.eta.localeCompare(b.eta)||smart(a,b):smart(a,b));
  const live=o?.traces?.filter(t=>t.source==='live').length??0;
  $('mode').textContent=(model?.model||'本地')+' · 本单实调 '+live+' 次';
  const chosen=o?.selected;
  $('bidCount').textContent=chosen?1:options.length;
  const explanation=s?.consensus?'双方已谈妥，待主人确认':s?.experience?'参考了本人的履约反馈':s?'结合预算、地点和到达时间推荐':o?.talk?.state==='running'?'正在协商，结束后将重新比较':'核对后再选方案';
  const header=`<div class="row"><h2>${icon('layers',19)}${chosen?'双方约定':'公开提案'}</h2>${chip(chosen?'第 '+o.revision+' 版':options.length+' 个方案','muted')}</div>`;
  const selectable=owner()&&o.stage==='NEGOTIATING'&&o.talk?.state!=='running';
  const choose=(v,main=false)=>selectable?act(main?'选择此方案 '+icon('arrow',15):'选择','select',main?'primary full':'textBtn',`data-sender="${v.agentId}" data-index="${v.index}" aria-label="选择 ${v.agentId} 的 ${hm(v.eta)} ${e(v.publicPoint)} ${v.points} 积分方案"`):'';
  const recommended=options.find(v=>v.best);
  const card=(v,title,extra)=>`<div class="highlight"><div class="row"><b>${icon(chosen?'badge':'spark',16)}${title}</b><span class="miniTag">${e(v.agentId)} 的方案</span></div>
    <div class="spot"><strong>${e(v.publicPoint)}</strong><span><b>${v.points}</b> 积分</span></div>
    <div class="arrival">${icon('time',14)}${hm(v.eta)} 到达</div>
    <div class="reason">${extra}</div>${chosen?'':choose(v,true)}</div>`;
  let body='';
  if(chosen){
    body=card({...o.task,agentId:chosen,eta:o.task.deadline},o.locked?'已锁单':'待确认',`${o.accepted.length} / 2 位已确认 · ${o.paid?'已支出 '+o.paid+' 积分':'尚未扣分'}`);
  }else if(!options.length){
    body=`<div class="blank">${icon('layers',25)}<b>暂无可选提案</b><p>收到报价后会自动更新</p></div>`;
  }else{
    if(recommended)body=card(recommended,'推荐方案',explanation);
    const rows=options.filter(v=>!v.best);
    if(rows.length){
      body+=`<div class="row sortbar"><h3>${recommended?'其他报价':'全部报价'}</h3>
        <label>${icon('sort',14)}<select id="sort" aria-label="其他报价排序">${Object.entries({smart:'综合排序',eta:'最早到达',cost:'积分最低'}).map(([k,v])=>`<option value="${k}" ${sortBy===k?'selected':''}>${v}</option>`).join('')}</select>${icon('down',13)}</label></div>
        <div class="offerList">${rows.map(v=>`<div class="offerLine">
        <button class="offerWho" data-offer-peer="${v.agentId}" title="查看与 ${v.agentId} 的对话">${letter(v.agentId)}<span>${e(v.publicPoint)}</span></button>
        <time>${hm(v.eta)}</time><b class="price ${Number(v.points)>Number(o.baseTask?.points)?'over':''}">${v.points} 分</b>${choose(v)}</div>`).join('')}</div>`;
    }
    if(!recommended)body+=`<p>${explanation}</p>`;
  }
  $('offers').innerHTML=header+body+(chosen||!selectable&&!recommended?`<a class="button light full" href="${e(linkTo('/'))}">${me()==='observer'?'打开主人窗口':'查看与处理互助单'} ${icon('arrow',15)}</a>`:'');
}
function study(){
  const total=fleet.reduce((s,x)=>s+(x.episodes??0),0),used=fleet.filter(x=>x.episodes>0).length;
  const user=me()!=='observer';
  const label=user?'查看我的记忆':'登录查看';
  const body=`<div class="row"><h2>${icon('memory',19)}长期记忆</h2>${act(label+icon('arrow',14),user?'memory':'login','textBtn')}</div>
    <div class="twin"><div><b>${total}</b><small>累计反馈</small></div>
      <div><b>${used}<em> / ${fleet.length}</em></b><small>有经验的智能体</small></div></div>
    <p>${current?.suggestion?.experience?'本单推荐已参考历史反馈。':'交接、互评和婉拒会影响后续建议。'}${user?'仅本人可查看偏好。':''}</p>`;
  if(body!==lastStudy){$('study').innerHTML=body;lastStudy=body}
}
function setView(key){
  document.body.dataset.view=key;
  document.querySelectorAll('#mobileTabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===key)));
  if(key==='chat')latest();
}
function focusChat(enable){
  expanded=enable;document.body.classList.toggle('focused',enable);
  const label=enable?'收起对话':'展开对话';
  const b=$('focus');
  b.setAttribute('aria-pressed',String(enable));b.title=label;b.setAttribute('aria-label',label);
  b.innerHTML=icon(enable?'shrink':'expand',18);
  if(document.activeElement!==b)b.focus({preventScroll:true});
  if(enable)$('center').setAttribute('aria-label','聚焦协商对话');
  else $('center').removeAttribute('aria-label');
  for(const el of document.querySelectorAll('header.site,.toolbar,.members,.ticket,#mobileTabs,.rightRail,footer,#empty'))el.inert=enable;
  latest();
}

async function reload(reset=false){
  const version=++seq;
  try{
    const [h,network]=await Promise.all([api('/api/home'),api('/api/fleet')]);
    if(version!==seq)return;
    home=h;fleet=network.agents;model=home.model;
    const priorId=current?.orderId,prevTalk=current?.talk?.id;
    oid=followLatest&&me()==='observer'?h.orders[0]?.orderId:h.orders.find(v=>v.orderId===oid)?.orderId||h.orders[0]?.orderId;
    const chosen=oid?await api('/api/orders/'+oid):null;
    if(version!==seq)return;
    current=chosen;
    const fresh=reset||priorId!==oid;
    if(fresh)sortBy='smart';
    const key=JSON.stringify([me(),oid,current?.seq,current?.channels?.length,home.orders.map(x=>[x.orderId,x.stage])]);
    if(key!==last||fresh){
      last=key;
      const all=peerList();
      if(fresh||!all.includes(peer)||!!current?.talk?.id&&prevTalk!==current.talk.id)peer=current?.talk?.peer||current?.selected||all.find(x=>current.responses[x]?.type==='COUNTER')||all[0];
      if(fresh||!selected||!!current?.talk?.id&&prevTalk!==current.talk.id)selected=peer||current?.requester||home.actor;
      if(!fleet.some(x=>x.agent===selected))selected=fleet[0]?.agent;
      if(!current&&expanded)focusChat(false);
      $('empty').hidden=!!current;
      $('pickWrap').hidden=!current;
      document.body.classList.toggle('noOrder',!current);
      $('pick').innerHTML=h.orders.map(o=>`<option value="${e(o.orderId)}">${e(o.task?.item||'新任务')} · #${short(o.orderId)}</option>`).join('');
      if(oid)$('pick').value=oid;
      $('classic').href=linkTo('/observer');
      $('classic').hidden=h.twoRequesters;
      seatLabel();
      $('start').innerHTML=me()===h.requester?icon('plus',17)+'发起互助':'主人窗口 '+icon('ext',16);
      $('start').href=me()===h.requester?'/?new=1':linkTo('/');
      if(oid)history.replaceState(null,'',linkTo('/studio'));
      orderPanel();proposals();chat(fresh);
    }
    drawFleet();study();
    const online=fleet.filter(x=>x.ready).length;
    $('connect').textContent=online+' 个进程在线';
    $('presence').classList.toggle('partial',online!==fleet.length);
    $('time').textContent='更新于 '+new Date().toLocaleTimeString('zh-CN',{hour12:false});
    $('banner').hidden=true;
  }catch(error){
    $('banner').hidden=false;$('banner').textContent=error.message+'。正在重新连接，当前保留上次读取的记录。';
    $('connect').textContent='重新连接中'; $('presence').classList.add('partial');
  }
}
function show(title,content){
  const d=$('modal');
  d.innerHTML=`<div class="row"><h2 id="modalTitle">${e(title)}</h2>${act(icon('close',19),'close','plain','aria-label="关闭"')}</div>${content}<p class="warn" id="dialogError" hidden></p>`;
  if(!d.open)d.showModal();
  d.scrollTop=0;
}
function detailLine(t){
  if(!t)return '<p>此席位只可查看自己的调用摘要。</p>';
  return `<dl class="facts"><div><dt>模型</dt><dd>${e(t.model)}</dd></div><div><dt>实测耗时</dt><dd>${(t.elapsedMs/1000).toFixed(2)} 秒</dd></div><div><dt>使用结果</dt><dd>${e(t.source==='live'?'实时调用':t.reason||t.source)}</dd></div></dl>
    <p>${e(t.decision||'')}</p>`;
}
function protocol(proof){
  const o=current;if(!o)return show('协议与推理记录','<p>还没有订单。</p>');
  if(proof){
    const line=o.speech.find(x=>x.id===proof);
    const trace=o.traces.find(t=>t.callId===line?.callId);
    const channel=o.channels.find(x=>[x.toMessage,x.fromMessage].includes(line?.messageId));
    return show('查看本句依据',`<p>${e(line.actor)} → ${e(line.to)}　·　${e(line.text)}</p>`+detailLine(trace)+(trace?info('模型与校验',trace):'')+info('公开提议',line.offer||'本轮未报价')+info('A2A 消息',channel||'等待回复'));
  }
  show('协议与推理记录',`<p>${e(titleLine())}　·　${o.channels.length} 次跨进程收发　·　${o.messages.length} 条业务消息</p>
    <section>${json({orderId:o.orderId,traceId:o.traceId})}<h3>模型来源</h3>
    ${o.traces.map(t=>info(t.agentId+' · '+(purpose[t.purpose]||t.purpose)+' · '+(t.source==='live'?'实时调用':t.reason||t.source)+' · '+t.elapsedMs+' ms',t)).join('')}</section>
    <section><h3>A2A 1.0 / JSON-RPC</h3>${o.channels.map(x=>info(o.requester+' → '+x.agent+'　'+short(x.taskId)+' · '+x.state.replace('TASK_STATE_',''),x)).join('')}</section>
    <section><h3>授权与结果</h3>${(o.receipts||[]).map(v=>info(receipt[v.purpose]+'核销',v)).join('')}${info('信用端事件',o.credit||[])}</section>
    <section><h3>业务消息 · tuntun/1</h3>${o.messages.map(x=>info(x.msg.from+' → '+x.msg.to+' · '+x.msg.type,x)).join('')}</section>`);
}
async function showMemory(){
  memory=await api('/api/memory');
  const m=memory;
  show('豚豚 '+m.actor+' 的长期记忆',`<div class="row"><b>共 ${m.count} 条个人反馈</b>${chip(m.enabled?'学习中':'学习已暂停',m.enabled?'':'gold')}</div>
    <p>履约带来正反馈，评价按星级折算。初始均值为 50%，每条反馈都会更新伙伴、交接点或路线的偏好。只对可行报价排序，不修改信用分。</p>
    <section><h3>当前偏好</h3>${m.beliefs.map(x=>`<div class="meter"><span>${x.feature==='peer'?'伙伴 ':''}${e(x.label)}</span><div class="bartrack"><b style="width:${100*x.mean}%"></b></div><span>${Math.round(100*x.mean)}% · ${x.n}条</span></div>`).join('')||'<p>没有可用经验，按初始条件比较。</p>'}</section>
    <section><h3>最近的反馈</h3>${m.episodes.map(x=>info(actionName[x.kind]+' · '+x.peer+' · '+x.point+(x.stars?' · '+x.stars+' 星':'')+' · '+short(x.orderId),x)).join('')||'<p>完成交接后再来看看。</p>'}</section>
    <div class="actions">${act(m.enabled?'暂停学习':'恢复学习',m.enabled?'pause':'resume','light')}${act('重启我的进程','askRestart','light')}${act('清除本人经验','askForget','danger')}</div>
    <p>暂停后保留历史，停止学习和引用。清除只影响本人偏好与反馈记忆，订单和授权凭据仍保留。</p>`);
}
function login(){
  show('进入主人席位',`<p>用启动时生成的虚构角色码进入。A 可以提出新的要求，接单人可在另一个标签页确认。每个标签只保留一个身份。</p>
    <form id="signIn"><label>本次虚构角色码<input type="password" name="code" inputmode="text" autocomplete="off" placeholder="输入本机角色码" maxlength="24" required></label>
    <button class="primary full" type="submit">进入协商室</button></form>`);
  $('signIn').elements.code.focus();
}
function profile(){
  show('我的豚豚 · '+me(),`<p>此标签页已进入 ${e(me())} 席位。查看私有反馈或返回任务页完成确认。</p>
    <div class="actions">${act('我的长期记忆','memory','primary')}<a class="button light" href="${e(linkTo('/'))}">处理订单 ↗</a>${act('退出到观察模式','logout','light')}</div>`);
}
async function locked(fn){
  if(busy)return;
  busy=true;
  try{await fn()}catch(err){
    if($('modal').open&&$('dialogError')){$('dialogError').hidden=false;$('dialogError').textContent=err.message}
    else notify(err.message);
  }finally{busy=false}
}
async function action(k,other={}){
  if(!current)return;
  await api('/api/orders/'+oid+'/actions',{revision:current.revision,opId:crypto.randomUUID(),action:k,...other});
  await reload();
}
$('toggleMenu').onclick=()=>{
  const open=$('nav').classList.toggle('open');
  $('toggleMenu').setAttribute('aria-expanded',String(open));
};
function closeMenu(){
  $('nav').classList.remove('open');$('toggleMenu').setAttribute('aria-expanded','false');
}
document.addEventListener('click',event=>{if(!event.target.closest('#toggleMenu'))closeMenu()});
$('focus').onclick=()=>focusChat(!expanded);
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||$('modal').open)return;
  if(expanded)focusChat(false);else closeMenu();
});
$('bottom').onclick=latest;
$('stream').addEventListener('scroll',trackBottom,{passive:true});
const threadObserver=new ResizeObserver(()=>{if($('bottom').hidden)latest();else trackBottom()});
threadObserver.observe($('stream'));
$('offers').onchange=event=>{
  if(event.target.id!=='sort')return;
  sortBy=event.target.value;proposals();$('sort')?.focus({preventScroll:true});
};
$('seat').onclick=()=>me()==='observer'?login():profile();
$('protocol').onclick=()=>protocol();
$('pick').onchange=ev=>{followLatest=false;oid=ev.target.value;reload(true)};
$('modal').addEventListener('close',()=>{if(!$('modal').open)clearDialog()});
document.addEventListener('submit',ev=>{
  ev.preventDefault();
  const form=ev.target;
  locked(async()=>{
    if(form.id==='signIn'){
      const result=await api('/api/session',{code:form.elements.code.value});
      if(result.actor==='observer')throw Error('请使用本人席位码');
      token=result.token;sessionStorage.setItem(userToken,token);
      clearDialog();await reload(true);
      if(!expanded)$('seat').focus({preventScroll:true});
    }
    if(form.id==='talk'){
      const hint=$('hint').value.trim(),rounds=Number($('turns').value);
      const draftKey=previousChat;
      await action('negotiate',{agentId:peer,guidance:hint,turns:rounds});
      drafts.delete(draftKey);
    }
  });
});
document.addEventListener('click',ev=>{
  const t=ev.target.closest('button');if(!t)return;
  const {agent,peer:which,proof,action:key,view,offerPeer}=t.dataset;
  if(view){setView(view);return}
  if(offerPeer){
    peer=offerPeer;selected=peer;drawFleet();chat(true);setView('chat');
    $('people').querySelector('[data-peer="'+peer+'"]')?.focus({preventScroll:true});return;
  }
  if(key==='inspect'){inspect();return}
  if(agent){selected=agent;drawFleet();return}
  if(which){peer=which;selected=peer;drawFleet();chat(true);$('people').querySelector('[data-peer="'+peer+'"]')?.focus({preventScroll:true});return}
  if(proof)return protocol(proof);
  if(key==='close'){clearDialog();return}
  if(!key)return;
  locked(async()=>{
    if(key==='login')return login();
    if(key==='logout'){
      try{await api('/api/logout',{})}finally{leaveSeat();await reload(true)}return;
    }
    if(key==='memory')return showMemory();
    if(key==='askRestart')return show('重启自己的进程？','<p>只会重启 '+e(me())+'。进行中的推理可能中断，记忆和已保存的提案会保留。</p>'+act('确认重启','restart'));
    if(key==='askForget')return show('清除自己的经验？','<p>仅清除当前席位的反馈和偏好，不能撤销。不会改变其他人的学习记录或平台订单。</p>'+act('确认清除本人经验','forget','danger'));
    if(['resume','pause','forget'].includes(key)){
      await api('/api/memory',{actor:me(),action:key,confirm:key==='forget'});
      await reload();return showMemory();
    }
    if(key==='restart'){
      t.disabled=true;const r=await api('/api/agent/restart',{actor:me(),confirm:true});
      await reload();show('进程重新上线',`<p>原 PID ${r.before}　→　当前 PID ${r.after}</p><p>已从磁盘载入 ${r.episodes} 条反馈。</p>${act('查看本人记忆','memory')}`);return;
    }
    if(key==='stopTalk')return action('stopTalk');
    if(key==='select'){
      await action('select',{agentId:t.dataset.sender,index:Number(t.dataset.index)});
      location.href=linkTo('/');
    }
  });
});
async function init(){
  const status=await api('/health');
  const names={12:'授权与隐私',14:'互评信用',15:'需求匹配',desk:'联演台'};
  $('nav').innerHTML='<a class="active" href="/" title="打开带饭互助单"><b>11</b>带饭互助</a>'+['12','14','15','desk'].filter(k=>status.links?.[k]).map(k=>`<a href="${e(status.links[k])}" rel="noopener" target="_blank">${k==='desk'?icon('grid',16):'<b>'+k+'</b>'}${names[k]}${k==='desk'?icon('ext',14):''}</a>`).join('');
  await reload(true);
  let polling=false;
  const poll=async()=>{if(!busy&&!polling&&!document.hidden){polling=true;try{await reload()}finally{polling=false}}};
  setInterval(poll,1800);document.addEventListener('visibilitychange',poll);
}
init().catch(err=>{$('banner').hidden=false;$('banner').textContent=err.message;});
