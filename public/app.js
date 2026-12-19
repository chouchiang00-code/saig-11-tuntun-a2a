const $=s=>document.querySelector(s);
const app=$('#app'),sheet=$('#sheet');
let state,active,tab,loading=false,timer,linkResult,linkId='';
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fixed=x=>Number(x??0).toFixed(1);
const list=a=>a?.length?a.map(e).join('、'):'无';
const short=s=>e(s.split('_').at(-1).slice(0,8));
const groupNames={practice:'预演',onsite:'导师现场',fault:'故障注入'};
const title={draft:'确认需求',preview:'等待邀请',waiting:'等待答复',expand:'可扩圈',confirmed:'已接单',failed:'未接单'};
const slotTitle={pending:'已收件',lost:'未送达',declined:'已拒绝',expired:'已超时',willing:'愿意接单',counter:'提出还价',passed:'未采纳',closed:'已结束',confirmed:'确认接单'};
const sourceLabel={live:'实时模型',fallback:'规则降级',test:'测试替身',cache:'缓存命中',history:'历史回放'};
const faultLabel={DISABLED:'本机已关闭模型',LOCAL_ONLY:'按求助要求仅在本地处理',NO_KEY:'未配置模型凭据',INVALID_JSON:'响应格式不合法',INVALID_SCHEMA:'字段校验失败',TIMEOUT:'调用超时',NO_PYTHON:'运行环境不可用',BRIDGE_UNAVAILABLE:'推理桥未启动',RATE_LIMIT_BACKOFF:'触发限流退避'};
const nameOf=t=>t.item||'待补全求助';
const txtOf=t=>(t.pickup||'待定')+' → '+(t.dropoff||'待定');
const hm=x=>new Date(x).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const time=m=>String(Math.floor((710+Math.ceil(m))/60)%24).padStart(2,'0')+':'+String((710+Math.ceil(m))%60).padStart(2,'0');
const paths={
 arrow:'M4 12h16m-6-6 6 6-6 6',back:'M20 12H4m6 6-6-6 6-6',add:'M12 5v14M5 12h14',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',people:'M3 20v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2m-3-13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0m4-3a3 3 0 0 1 0 6m1 4a5 5 0 0 1 3 5',
 send:'M21 3 3 11l8 2 2 8zM11 13 21 3',map:'M3 6 9 3l6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
 edit:'M4 20h4L21 7l-4-4L4 16zm10-14 4 4M13 20h8', check:'M4 12l5 5L20 6',
 close:'M6 6l12 12M6 18 18 6',download:'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4',
 sparkle:'M11 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M19 2v5m-2.5-2.5h5',
 clip:'M5 5h14v16H5zm4 0V3h6v2M9 10h6m-6 5h4',down:'M5 9l7 7 7-7',
 food:'M3 11h18q-1 7-9 7t-9-7M8 20h8M6 8c-2-1 2-3 0-4m6 4c-2-1 2-3 0-4m6 4c-2-1 2-3 0-4',
 doc:'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6', bag:'M5 8h14l1 13H4zm4 2V6a3 3 0 0 1 6 0v4',
 pin:'M12 21S4 14 4 9a8 8 0 0 1 16 0c0 5-8 12-8 12m3-12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 shield:'M12 3 4 6v6q0 5 8 9 8-4 8-9V6zM8.5 12l2 2 4.5-5',
 retry:'M4 4v6h6M4 10a8 8 0 1 1 2 8'
};
const icon=(name,size=18)=>`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const attr=o=>Object.entries(o).map(([k,v])=>' data-'+k+'="'+e(v)+'"').join('');
const btn=(op,label,cls='',data={},extra='')=>`<button type="button" class="btn ${cls}" data-op="${op}"${attr(data)} ${extra}>${label}</button>`;
const avatar=id=>`<span class="avatar v${id.charCodeAt(0)%5}">${e(id)}</span>`;
const tag=(text,cls='')=>`<span class="tag ${cls}">${e(text)}</span>`;
const opts=(vals,chosen,empty)=> (empty?'<option value="">'+e(empty)+'</option>':'')+vals.map(v=>`<option value="${e(v)}" ${v===chosen?'selected':''}>${e(v)}</option>`).join('');
const statStatus=o=>tag(title[o.status],['confirmed'].includes(o.status)?'good':o.status==='failed'?'bad':'');
const stepOf=o=>!o?0:o.status==='draft'?1:o.status==='preview'?2:3;
function steps(o){
 const current=stepOf(o);
 return `<div class="steps">${['描述求助','确认条件','匹配排序','邀请与答复'].map((s,i)=>`<div class="step ${i===current?'now':i<current?'done':''}"><i>${i<current?icon('check',13):i+1}</i>${s}</div>`).join('')}</div>`;
}
function heading(head,desc,side=''){
 return `<div class="heading"><div><h1>${head}</h1><p>${desc}</p></div>${side}</div>`;
}
function modal(title,html,wide=false){
 sheet.className=wide?'wide':'';
 sheet.innerHTML=`<div class="modal-head"><h2 id="sheetTitle">${title}</h2>${btn('dismiss',icon('close'),'icon-btn',{},'aria-label="关闭"')}</div><div class="modal-body">${html}</div>`;
 if(!sheet.open)sheet.showModal();
}
function notice(message,bad=false,persist=false){
 const el=$('#toast');clearTimeout(timer);el.textContent=message;el.className=bad?'bad':'';el.hidden=!message;
 if(!persist)timer=setTimeout(()=>el.hidden=true,3900);
}
async function api(path,data){
 const resp=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
 const body=await resp.json();
 if(!resp.ok){const err=new Error(body.message||'操作失败');err.code=body.error;throw err}
 return body;
}
async function act(op,params={},dest='match',status='正在保存…'){
 if(loading)return;
 loading=true;document.body.classList.add('busy');app.setAttribute('aria-busy','true');
 const t=setTimeout(()=>notice(status,false,true),250);
 try{
   const payload={op,version:state.version,actionId:crypto.randomUUID(),orderId:active?.orderId??null,...params};
   const next=await api('action',payload);state=next;
   clearTimeout(t);notice('');
   if(sheet.open)sheet.close();
   if(location.hash!=='#'+dest)history.pushState(null,'','#'+dest);
   render();window.scrollTo(0,0);
 }catch(err){
   clearTimeout(t);if(err.code==='CONFLICT'){state=await api('state');render()}
   if(sheet.open){const warn=$('#sheetError'); if(warn)warn.textContent=err.message;else sheet.close()}
   notice(err.message,true);
 }finally{loading=false;document.body.classList.remove('busy');app.removeAttribute('aria-busy')}
}
function map(t={}){
 return `<div class="map" aria-label="虚拟校园路线示意图">
   <img src="/campus.svg" alt="校园路线示意图">
   <span class="map-label start"><i>取</i>${e(t.pickup||'一食堂')}</span>
   <span class="map-label end"><i>送</i>${e(t.dropoff||'图书馆南门')}</span>
   <span class="map-title">${icon('map',16)} 模拟校园 · ${t.pickup&&t.dropoff?'路线示意':'示例路线'}</span>
 </div>`;
}
function poolRows(pool){
 return `<div class="scroll"><table class="pool"><thead><tr><th>虚拟候选</th><th>基线距离</th><th>公开空闲</th><th>接单意愿</th><th>模拟信用</th></tr></thead><tbody>
 ${pool.map(p=>`<tr><td><div class="flex">${avatar(p.agentId)}<strong>豚豚 ${p.agentId}</strong></div></td><td>${p.distanceMeters} 米</td><td>${p.publicFreeMinutes} 分钟</td><td><span class="meter"><i style="width:${p.willingnessPct}%"></i></span>${p.willingnessPct}%</td><td>${p.mockCredit} 分</td></tr>`).join('')}
 </tbody></table></div>`;
}
function compose(){
 const full=state.batch.orders.length>=10;
 const sorted=state.batch.orders.slice().reverse();
 const label=state.batch.name+'批次 · '+sorted.length+'/10';
 return heading('发起一条求助','说说你需要什么帮助，每轮最多邀请 3 位豚豚。',steps())+
 `<section class="panel hero">
   <div class="composer">
     <div class="spread"><h2>${icon('edit',20)} 求助内容</h2><span class="subtle">${icon('clock',15)} 模拟时间 11:50</span></div>
     <div class="input-area"><textarea id="request" maxlength="240" aria-label="求助内容" placeholder="例如，能帮我从一食堂带一份热干面吗？12:20 前送到图书馆南门，预算 5 积分。" ${full?'disabled':''}></textarea><small id="counter">0 / 240</small></div>
     <div class="examples"><span>试一试</span>${['带份午餐','代取资料','购买物品'].map((n,i)=>btn('sample',icon(['food','doc','bag'][i],15)+n,'chip',{idx:i},full?'disabled':'')).join('')}</div>
     <div class="spread actions"><span class="subtle">${icon('shield',16)} 仅限虚拟信息</span>${full?btn('batch',icon('add')+'新建批次','primary'):btn('parse','理解求助'+icon('arrow'),'primary')}</div>
   </div>${map()}
 </section>
 <div class="split base">
  <section class="panel pad"><div class="spread section-title"><h2>${icon('people',21)} 候选池 <small>共 ${state.config.pool.length} 位</small></h2>${btn('pool','查看全部'+icon('arrow',15),'link')}</div>${poolRows(state.config.pool.slice(0,3))}</section>
  <section class="panel pad recent"><div class="spread"><h2>最近求助</h2>${btn('lab',label,'link')}</div>
   ${!sorted.length?`<div class="empty"><div class="empty-icon">${icon('clip',28)}</div><strong>本批还没有求助</strong><p>发起后可以在这里继续处理。</p></div>`:
      sorted.slice(0,3).map(o=>`<button class="recent-row" data-op="open" data-id="${o.orderId}"><span><b>${e(nameOf(o.task))}</b><small>${e(txtOf(o.task))}</small></span>${statStatus(o)}</button>`).join('')}
  </section>
 </div>`;
}
function details(t){
 return `<div class="task-mini"><div class="spread"><h2>${e(nameOf(t))}</h2>${tag(t.kind||'待确认')}</div>
 <div class="route"><div><i>取</i>${e(t.pickup||'待定')}</div><div><i>送</i>${e(t.dropoff||'待定')}</div></div>
 <div class="kv"><span>截止时间</span><strong>${e(t.deadline||'待定')}</strong></div>
 <div class="kv"><span>预算</span><strong>${e(t.points??'待定')} 积分</strong></div>
 ${t.preference?`<div class="kv"><span>偏好</span><strong>${e(t.preference)}</strong></div>`:''}</div>`;
}
function audit(o){
 const tr=o.traces.at(-1);
 if(!tr)return '<span class="subtle">配套模拟数据 · 未调用模型</span>';
 return btn('trace',icon('sparkle',16)+e(sourceLabel[tr.source]??'未知来源')+' · '+(tr.purpose==='parse'?'需求提取':'匹配解释')+icon('down',14),'link audit',{id:o.orderId});
}
function draft(o){
 const t=o.task,missing=o.missing??[];
 const field=(key,label,inside,plus='')=>`<label class="field ${plus} ${missing.find(m=>m.key===key)?'missing':''}"><span>${label}</span>${inside}</label>`;
 return heading('确认求助条件','核对硬性条件与偏好，确认后再筛选候选。',steps(o))+`<div class="split">
 <section class="panel pad">
  <div class="spread"><h2>${icon('clip',20)} 硬性条件</h2>${audit(o)}</div>
  <div class="quote">${e(o.sources.at(-1))}</div>
  ${o.unknown?'<p class="warn">遇到陌生地点。请从模拟校园下拉列表确认取送点。</p>':''}
  ${missing.length?`<div class="warn">请补全 · ${missing.map(m=>m.question).join(' ')}</div>`:''}
  <form id="task" class="fields">
   ${field('kind','求助类型',`<select name="kind">${opts(['餐饮','资料','物品','其他'],t.kind??'其他')}</select>`)}
   ${field('item','需要的物品',`<input name="item" maxlength="40" required value="${e(t.item)}" placeholder="填写物品">`)}
   ${['pickup','dropoff'].map((k,i)=>field(k,['取件点','交接点'][i],`<select required name="${k}">${opts(state.config.locations,t[k],'选择模拟地点')}</select>`)).join('')}
   ${field('deadline','最迟送达',`<input type="time" required name="deadline" value="${e(t.deadline)}">`)}
   ${field('points','预算 · 虚拟积分',`<input type="number" step="1" min="0" max="50" required name="points" value="${e(t.points)}" placeholder="0–50">`)}
   ${field('preference','偏好 · 可选，不参与硬性筛选',`<input name="preference" maxlength="48" value="${e(t.preference)}" placeholder="例如，少辣、双面打印">`,'span')}
  </form>
  <div class="spread actions">${btn('home','返回工作台','muted')}${btn('rank','确认并匹配'+icon('arrow'),'primary')}</div>
 </section>
 <aside><section class="panel compact-map">${map(t)}</section>
 <section class="panel pad"><h2>临时改口</h2><p class="desc">只更新这次提到的条件。表单内还没确认的修改请直接在左侧完成。</p>
 <div class="line"><input id="amend" maxlength="240" placeholder="例如，预算改成 8 积分">${btn('amend','更新','outline')}</div></section>
 ${outline(o)}</aside></div>`;
}
function outline(o){
 return `<div class="aside-foot"><span>${e(state.batch.name)} · ${short(o.orderId)} · 版本 ${o.revision}</span>${btn('lab','查看本批','link')}</div>`;
}

const factorNames={D:'距离',T:'余量',W:'意愿',C:'信用'};
function scoreTable(o){
 const table=o.preview;
 return `<div class="scroll"><table class="scores">
 <thead><tr><th>名次</th><th>代号</th><th>综合</th>${Object.entries(factorNames).map(([k,v])=>`<th>${v} ${k}</th>`).join('')}<th>预计</th></tr></thead>
 <tbody>${table.ranked.map((c,i)=>`<tr class="${i<3?'top':''}"><td>${i+1}</td><td>${c.agentId}</td><td><strong>${fixed(c.score)}</strong></td>${Object.keys(factorNames).map(k=>`<td>${fixed(c[k])}</td>`).join('')}<td>${time(c.eta)}</td></tr>`).join('')}</tbody></table></div>
 ${table.excluded.length?`<h3>已排除 · ${table.excluded.length} 位</h3><div class="tags">${table.excluded.map(c=>tag(c.agentId+' · '+c.why,'neutral')).join('')}</div>`:''}`;
}
function rules(o){
 return `<div class="rules"><h3>四项综合分</h3>
 <p>距离 × 30% ＋ 空闲余量 × 30% ＋ 意愿 × 25% ＋ 模拟信用 × 15%。按原精度比较，同分先看预计送达时间，再按代号排序。</p>
 <p>每分钟步行 75 米，取件 2 分钟，异地配送预留 6 分钟。从 11:50 起算，使用公开空闲和截止时间中较早的一个计算余量。余量为负时排除。</p>
 <p>到取件点步行 20 分钟时距离分降至 0，余量达到 15 分钟时得 100 分。意愿缺省 50，信用缺省用当批中位数，全空用 50。</p>
 <p>距离依据 · ${e(o.preview?.profile)}。只看公开特征，履约仍以本人答复为准。</p></div>`;
}
function scoreCard(c,i){
 return `<div class="score-card">
  <div class="spread"><div class="flex">${avatar(c.agentId)}<div><h3>豚豚 ${c.agentId}</h3><span class="subtle">${c.distance} 米 · 预计 ${time(c.eta)} 送达</span></div></div>
   <div class="total-score"><small>综合分</small><b>${fixed(c.score)}</b></div></div>
  <div class="metrics">${Object.entries(factorNames).map(([k,v])=>`<div><span>${v} <b>${fixed(c[k])}</b></span><div class="track"><i style="width:${c[k]}%"></i></div></div>`).join('')}</div>
  <p class="reason">${icon('check',16)}${e(c.reason)}</p>
 </div>`;
}
function summary(o,content='',image=false){
 return `<aside><section class="panel">${image?`<div class="mini-map">${map(o.task)}</div>`:''}
  <div class="pad">${details(o.task)}${content}</div></section>
  ${outline(o)}</aside>`;
}
function comparison(o){
 if(state.batch.mode==='onsite')return '<p class="desc">现场批次已冻结候选特征。</p>';
 const first=o.preview.ranked[0];
 return `<details class="panel compare"><summary>${icon('clock')} 对照公开空闲 ${icon('down',16)}</summary>
 <p class="desc">调整本单候选的空闲分钟，重新计算名次。设为 0 可模拟时间冲突。</p>
 <div class="line"><select id="testId" aria-label="选择候选">${opts(state.config.pool.map(x=>x.agentId),first.agentId)}</select><input type="number" aria-label="可用分钟" id="testFree" value="${first.free}" min="0" max="180"><span>分钟</span></div>
 <div class="line">${btn('adjust','重新排序','outline')}${btn('reset','还原此人','link')}</div></details>`;
}
function delta(o){
 if(!o.diff?.length)return '';
 return `<div class="diff">${o.diff.map(d=>`<p><b>${e(d.agentId)}</b> ${d.from?'第 '+d.from+' 名':'未入选'} → ${d.to?'第 '+d.to+' 名':'已排除'} · ${e(d.why)}</p>`).join('')}</div>`;
}
function preview(o){
 const t=o.preview,rows=t.ranked.slice(0,3);
 const round=o.rounds.length+1;
 return heading('第 '+round+' 轮匹配结果','从 '+t.ranked.length+' 位可履约候选中选出前 '+rows.length+' 位。最终是否接单由本人决定。',steps(o))+
 `<div class="split">
  <section class="panel">
   <div class="spread panel-head"><h2>推荐候选</h2>${btn('allScores','完整排名与公式'+icon('arrow',15),'link')}</div>
   ${delta(o)}${rows.map(scoreCard).join('')}
  </section>
  <aside><section class="panel pad">${details(o.task)}
    <div class="divider"></div>
    <div class="labels">${tag('距离 30%')}${tag('余量 30%')}${tag('意愿 25%')}${tag('信用 15%')}</div>
    <p class="desc">${e(o.nextReason||'名单在发送后固定，本轮不补位。')}</p>
    ${state.batch.mode==='fault'?`<label class="field"><span>模拟失联</span><select id="drop">${opts(rows.map(c=>c.agentId),'','全部送达')}</select></label>`:''}
    <div class="stack">${btn('invite',icon('send')+'邀请这 '+rows.length+' 位','primary fill')}${btn('edit','修改求助条件','muted fill')}</div>
    <div class="center">${audit(o)}</div>
  </section>${comparison(o)}${outline(o)}</aside>
 </div>`;
}
function logRounds(o){
 return o.rounds.map(r=>`<section class="log"><div class="spread"><h3>第 ${r.round} 轮</h3>${tag(r.endedBy|| (o.winner&&r.round===o.rounds.length?'确认接单':'进行中'),'neutral')}</div>
 <p>${e(r.trigger)} · 约定 v${r.revision} · ${e(r.task.deadline)} · ${r.task.points} 积分</p>
 <p>推荐 ${list(r.recommended)}　尝试 ${list(r.sent)}　收件 ${list(r.received)}</p>
 <div class="tags">${r.slots.map(s=>tag(s.agentId+' · '+(s.beforeClose?slotTitle[s.beforeClose]+' → ':'')+slotTitle[s.status]+(s.offer!=null?' '+s.offer+' 积分':''),s.status==='confirmed'?'good':'neutral')).join('')}</div></section>`).join('');
}
function seat(s){
 const b=(type,label,cls)=>btn('reply',label,cls,{id:s.agentId,type});
 const pending=s.status==='pending',lost=s.status==='lost',canConfirm=['willing','counter'].includes(s.status);
 return `<div class="seat">
  <div class="flex">${avatar(s.agentId)}<div><h3>豚豚 ${s.agentId}</h3><small>${s.receivedAt?'已收件':'未收到'} · ${short(s.messageId)}</small></div></div>
  <div class="replies">${pending?
    b('willing','愿意接','outline')+b('declined','拒绝','muted')+b('counter','还价','muted')+b('expired','超时','ghost'):
    lost?tag('失联','bad')+b('expired','标记超时','muted'):
    canConfirm?tag(s.status==='counter'?'还价 '+s.offer+' 积分':'愿意接单')+b('confirm','确认交给 '+s.agentId,'primary')+b('pass','不采纳','muted'):
    tag(slotTitle[s.status],s.status==='confirmed'?'good':'neutral')}</div>
 </div>`;
}
function waiting(o){
 const r=o.rounds.at(-1),closed=o.status==='confirmed',expand=o.status==='expand';
 const pending=r.slots.some(s=>s.status==='pending'),lost=r.slots.some(s=>s.status==='lost');
 const headingText=closed?'已交给豚豚 '+e(o.winner):expand?'本轮无人接单':'第 '+r.round+' 轮邀请';
 const desc=closed?'发起人已确认，其他邀请均已结束。':expand?r.endedBy+'。下一轮只会邀请没有联系过的候选。':'人工模拟候选答复。有人愿意接单后，仍需发起人确认。';
 return heading(headingText,desc,steps(o))+`<div class="split"><div>
  <section class="panel">
   <div class="spread panel-head"><h2>${icon('send',19)} 第 ${r.round} 轮收件情况</h2>${tag('本地邀请模拟器','neutral')}</div>
   <div class="receipt-grid">${[['推荐',r.recommended],['尝试发送',r.sent],['实际收件',r.received]].map(([n,a])=>`<div><span>${n}</span><strong>${a.length}<small> 位</small></strong><p>${list(a)}</p></div>`).join('')}</div>
   ${r.slots.map(seat).join('')}
   ${!closed&&!expand&&pending||!closed&&!expand&&lost?`<div class="spread panel-tail"><span class="subtle">每位只能答复一次</span><div class="flex">${pending?btn('declineAll','全部拒绝','muted'):''}${btn('timeoutAll','剩余超时','muted')}</div></div>`:''}
  </section>
  <section class="panel pad after">
   ${closed?`<div class="spread"><div><h2>${icon('check')} 第 ${r.round} 轮确认接单</h2><p class="desc">成交 ${o.finalPoints} 积分 · 仅作本地模拟</p></div>${btn('next','继续下一条'+icon('arrow'),'primary')}</div>`:
   expand?`<div class="spread"><div><h2>可以扩圈了</h2><p class="desc">排除已联系的 ${o.rounds.flatMap(a=>a.sent).length} 位候选，继续匹配。</p></div>${btn('expand','查看第 '+(r.round+1)+' 轮'+icon('arrow'),'primary')}</div>${btn('stop','停止扩圈，记为未接','link danger')}`:
   `<div class="spread"><div><h2>等待主人决定</h2><p class="desc">本轮名单已锁定。全部拒绝或超时后可扩圈。</p></div>${btn('history','逐轮明细','outline')}</div>`}
  </section>
 </div>${summary(o,`<div class="divider"></div><div class="spread">${btn('history','全部 '+r.round+' 轮记录','link')}${audit(o)}</div>`,true)}</div>`;
}
function failure(o){
 return heading('这条求助未接单',e(o.failure)+'。失败与重试会保留在同一批次。',steps(o))+`<div class="split"><section class="panel pad">
 <div class="spread"><h2>${e(o.failure)}</h2>${btn('retry',icon('retry')+'修改后重试','primary')}</div>
 <p class="desc">已尝试 ${o.rounds.length} 轮。新一轮会跳过此前联系过的所有人。</p>${logRounds(o)}
 ${o.preview?scoreTable(o):''}<div class="actions">${btn('next','继续下一条'+icon('arrow'),'outline')}</div>
 </section>${summary(o,'',true)}</div>`;
}

function lab(){
 const {batch:b,stats:s}=state;
 const metric=(k,value,sub)=>`<div><span>${k}</span><b>${value}</b><small>${sub}</small></div>`;
 return heading('十单实验室','每批独立记录 10 条求助，保留未接单和重试过程。',`<div class="flex">${btn('export',icon('download')+'导出明细','outline',{},s.count?'':'disabled')}${btn('batch',icon('add')+'新建批次','primary')}</div>`)+
 `<div class="panel lab">
  <div class="spread panel-head">
   <div class="flex"><h2>当前批次</h2><select id="batches" aria-label="切换实验批次">${state.batches.map(x=>`<option value="${x.batchId}" ${x.batchId===b.batchId?'selected':''}>${x.name} · ${x.seed?'配套样例 · ':''}${hm(x.createdAt)} · ${x.count}/10</option>`).join('')}</select></div>
   <div class="flex">${b.mode==='practice'&&s.count===0?btn('seed','载入 10 条模拟求助','link'):''}${s.count<10?btn('home',icon('add',16)+'录入求助','outline'):''}</div>
  </div>
  <div class="stats">${metric('已确认',s.wins+'<em> / '+s.count+'</em>','成功率 '+s.successRate+'%')+metric('成功单均值',s.mean===null?'—':s.mean.toFixed(2)+'<em> 轮</em>','总轮次 '+s.total+' 轮')+metric('未接单',s.failed+'<em> 单</em>','另有 '+s.pending+' 条进行中')+metric('单轮最多',s.peak+'<em> 人</em>','尝试 '+s.sent+' 次，实收 '+s.received+' 次')}</div>
  <div class="batch-note ${s.eligible?'eligible':''}">${icon('shield',17)}${s.eligible?'本批 10 单均已确认，总计 '+s.total+' 轮，平均不超过 3 轮。':'仅 10 单全接且总轮数 ≤ 30 时判定达标。均值只统计已确认订单。'}${b.mode==='practice'?'本批为预演，未计现场成绩。':b.mode==='fault'?'本批含故障模拟。':'现场候选特征已冻结。'}</div>
  ${s.count?`<div class="scroll"><table class="lab-table"><thead><tr><th>序号</th><th>求助与路线</th><th>预算 / 截止</th><th>每轮实际收件人</th><th>接单情况</th><th>记录</th><th></th></tr></thead>
   <tbody>${b.orders.map((o,i)=>`<tr><td>${String(i+1).padStart(2,'0')}</td>
    <td><strong>${e(nameOf(o.task))}</strong><small>${e(txtOf(o.task))}</small></td>
    <td>${e(o.task.points??'—')} 积分<small>${e(o.task.deadline||'—')}</small></td>
    <td>${o.rounds.map(r=>`<span class="round-chip"><b>${r.round}</b> ${list(r.received)}</span>`).join('')||'—'}</td>
    <td>${o.winner?tag(o.winner+' · 第 '+o.rounds.length+' 轮','good'):statStatus(o)}${o.failure?`<small>${e(o.failure)}</small>`:''}</td>
    <td>${btn('history','明细','link',{id:o.orderId})}</td>
    <td>${btn('open',o.winner?'查看':'继续','muted tiny',{id:o.orderId})}</td></tr>`).join('')}</tbody></table></div>`:
    `<div class="empty large"><div class="empty-icon">${icon('clip',29)}</div><strong>本批还没有求助</strong><p>录入自由求助，或新建配套样例批次进行预演。</p>${btn('home','发起第一条求助'+icon('arrow'),'primary')}</div>`}
 </div>`;
}
function linked(){
 const d=linkResult;
 return heading('联演回执','按订单核对推荐、发送与回复。邀请只由协同模块投递。',tag(state.config.connected?'已配置联演地址':'联演未连接',state.config.connected?'good':'neutral'))+
 `<section class="panel pad"><div class="line"><input aria-label="联演订单号" placeholder="输入协同模块的 orderId" id="linkId" value="${e(linkId)}">
 ${btn('read','核对回执','primary')}</div>
 ${!d?`<div class="empty large"><div class="empty-icon">${icon('send',30)}</div><strong>等待核对联演单</strong><p>回执未经核对时，实际触达人数保持未知。</p></div>`:
 `<div class="quote">${e(d.orderId)} · ${e(d.traceId)} · ${hm(d.checkedAt)} 核对</div>
 ${d.notice?`<p class="warn">${e(d.notice)}</p>`:''}
 ${d.rounds.map(r=>`<div class="log"><h3>第 ${r.round} 轮 · 版本 ${r.revision}</h3>
 <p>推荐 ${list(r.candidates.map(c=>c.agentId))} · ${r.candidates.length} 位</p>
 ${r.receipt?`<p>尝试发送 ${list(r.receipt.sent)}（${r.receipt.sent.length}）　实际收件 ${list(r.receipt.received)}（${r.receipt.received.length}）</p>
 <p>超时 ${list(r.receipt.timedOut)}　撤回 ${list(r.receipt.cancelled)}　确认 ${list(r.receipt.confirmed)}</p><p>回复 ${list(r.receipt.replies.map(x=>x.agentId+' · '+({DECLINE:'拒绝',AVAILABLE:'可接',COUNTER:'还价',CANCELLED:'撤回'}[x.type]??x.type)))}</p>`:tag('触达统计未验证','bad')}
 ${r.candidates.map(c=>`<p>${e(c.agentId)} · ${e(c.reason)}</p>`).join('')}</div>`).join('')}`}</section>`;
}
function render(){
 tab=['lab','link'].includes(location.hash.slice(1))?location.hash.slice(1):'match';
 active=state.batch.orders.find(o=>o.orderId===state.batch.selected);
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.dataset.tab===tab));
 $('#mode').textContent=tab==='link'?'只读核对':state.batch.mode==='practice'?'本地模拟':state.batch.name;
 const layouts={draft,preview,waiting,confirmed:waiting,expand:waiting,failed:failure};
 app.innerHTML=tab==='lab'?lab():tab==='link'?linked():active?layouts[active.status](active):compose();
}
function showBatch(){
 modal('新建独立批次',`<p class="desc">旧批次会完整保留。每一批最多录入 10 条，点击选择类别即可创建。</p>
 <div class="choices">${Object.entries(groupNames).map(([k,n],i)=>btn('createBatch',`<span><strong>${n}</strong><small>${['自由录入，支持调整公开空闲','使用新求助，冻结候选特征','手动指定邀请失联，核对实收人数'][i]}</small></span>${icon('arrow') }`,'choice',{mode:k})).join('')}
 ${btn('seed','载入 10 条配套求助 · 仅预演','outline')}</div>`);
}
function historyDialog(o){
 modal('求助与逐轮明细',`<div class="spread"><h3>${e(nameOf(o.task))}</h3>${statStatus(o)}</div>
 <div class="quote">${o.sources.map(e).join('<br>')}</div>
 <p class="desc">订单 ${e(o.orderId)}<br>追踪 ${e(o.traceId)}</p>
 ${o.failures.map(f=>`<p class="warn">第 ${f.rounds} 轮后 · ${e(f.reason)} · 已保留失败记录</p>`).join('')}
 ${logRounds(o)||'<p class="desc">尚未发送邀请。</p>'}${audit(o)}`);
}
function traceDialog(o){
 modal('决策依据',`<p class="desc">本地筛选决定名单与人数。模型只理解公开条件、选择解释因素。以下为该单实际记录。</p>
 ${o.traces.slice().reverse().map(t=>`<div class="log"><div class="spread"><h3>${t.purpose==='parse'?'求助理解':'入围理由'}</h3>${tag(sourceLabel[t.source]??'未知',t.source==='live'?'good':'neutral')}</div>
 <p>${e(t.decision)} ${e(faultLabel[t.reason]||t.reason)}</p><p>${e(t.model)} · ${t.elapsedMs} ms · ${e(t.validation)} · ${e(t.usedBy)}</p>
 <details><summary>查看脱敏调用记录 ${icon('down',14)}</summary><pre>${e(JSON.stringify(t,null,2))}</pre></details></div>`).join('')}`,true);
}
function selectNext(){
 const nxt=state.batch.orders.find(o=>!['failed','confirmed'].includes(o.status)&&o!==active);
 if(nxt)return act('choose',{orderId:nxt.orderId});
 if(state.stats.count<10)return act('choose',{orderId:null});
 location.hash='lab';
}
function exportBatch(){
 const {batch:b,stats}=state;
 const clean={batchId:b.batchId,name:b.name,mode:b.mode,createdAt:b.createdAt,stats,clock:state.config.clock,
   orders:b.orders.map(({orderId,traceId,sources,task,status,rounds,winner,finalPoints,confirmedAt,failures,traces})=>({orderId,traceId,sources,task,status,rounds,winner,finalPoints,confirmedAt,failures,traces}))};
 const url=URL.createObjectURL(new Blob([JSON.stringify(clean,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='豚豚互助_'+b.name+'_'+b.batchId.slice(0,8)+'.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function answer(type,id,points){
 const r=active.rounds.at(-1),slot=r.slots.find(s=>s.agentId===id);
 return act('answer',{round:r.round,revision:r.revision,agentId:id,messageId:slot?.messageId,type,points});
}
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('[data-op]');if(!b||loading)return;
 const {op,id,idx,type,mode}=b.dataset;
 const order=id?state.batch.orders.find(o=>o.orderId===id):active;
 switch(op){
  case 'dismiss':return sheet.close();
  case 'lab':location.hash='lab';return;
  case 'home':return act('choose',{orderId:null});
  case 'next':return selectNext();
  case 'open':return act('choose',{orderId:id});
  case 'batch':return showBatch();
  case 'createBatch':return act('newBatch',{mode},'lab');
  case 'seed':return act('newBatch',{mode:'practice',seed:true},'lab');
  case 'export':return exportBatch();
  case 'history':return historyDialog(order);
  case 'sample':$('#request').value=state.config.samples[+idx];$('#request').dispatchEvent(new Event('input',{bubbles:true}));$('#request').focus();return;
  case 'trace':return traceDialog(order);
  case 'pool':return modal('虚拟候选池 · 公开基线',`<p class="desc">实际距离以匹配场景为准。空闲从 11:50 开始计算，模拟信用仅供本题使用。</p>${poolRows(state.config.pool)}`,true);
  case 'parse':case 'amend':{
    const el=op==='parse'?$('#request'):$('#amend');if(!el.value.trim()){el.focus();notice('请输入求助内容。',true);return}
    return act('parse',{text:el.value.trim()},'match','正在理解取送点、时间和预算…');
  }
  case 'edit':case 'retry':return act(op);
  case 'stop':return act('stop');
  case 'expand':return act('rank',{},'match','正在排除已联系人员，计算下一轮…');
  case 'rank':{
    const form=$('#task');if(!form.reportValidity())return;
    const task=Object.fromEntries(new FormData(form));task.points=Number(task.points);
    return act('rank',{task},'match','正在核对可履约人员并生成推荐理由…');
  }
  case 'allScores':{
    try{
      const [a,b,c]=await api('example');
      const sample='<details class="demo"><summary>试算 · 为什么只改时间分就能换位？'+icon('down',14)+'</summary>'+
        '<p>按距离、时间、意愿、信用的顺序，甲（'+a.values.join('、')+'）为 '+fixed(a.score)+' 分，乙（'+b.values.join('、')+'）为 '+fixed(b.score)+' 分，乙领先。</p>'+
        '<p>将甲的时间分从 '+a.values[1]+' 调至 '+c.values[1]+'，甲升至 '+fixed(c.score)+' 分，超过乙。下方为这次真实计算的排序。</p></details>';
      return modal('完整排名与筛选依据',rules(active)+sample+scoreTable(active),true);
    }catch(err){notice(err.message,true);return}
  }
  case 'adjust':case 'reset':{
    if(op==='adjust'&&(!$('#testFree').value||!$('#testFree').reportValidity()))return;
    return act('rank',{override:{agentId:$('#testId').value,free:op==='adjust'?Number($('#testFree').value):null}},'match','正在重算公开特征…');
  }
  case 'invite':return act('invite',{drop:$('#drop')?.value||undefined});
  case 'timeoutAll':case 'declineAll':return answer(op);
  case 'reply':{
    if(type==='counter'){
      modal('豚豚 '+e(id)+' 的还价',`<p class="desc">仅限虚拟积分。发起人确认前不会记作接单。</p><label class="field"><span>还价积分</span><input id="offer" type="number" min="0" max="50" step="1" required value="${Math.min(active.task.points+1,50)}"></label><p id="sheetError" class="danger"></p>${btn('offer','发出还价','primary fill',{id})}`);return;
    }
    if(type==='confirm'){
      const slot=active.rounds.at(-1).slots.find(s=>s.agentId===id);
      const points=slot.offer??active.task.points;
      modal('确认交给豚豚 '+e(id),`<div class="quote">${e(nameOf(active.task))} · ${e(txtOf(active.task))} · ${e(active.task.deadline)} 前</div>
      <p class="desc">确认支付 ${points} 虚拟积分后，其他邀请会结束。本地模拟不涉及真实支付。</p><p id="sheetError" class="danger"></p>${btn('commit','确认接单 · '+points+' 积分','primary fill',{id,points})}`);return;
    }
    return answer(type,id);
  }
  case 'offer':if($('#offer').reportValidity())return answer('counter',id,Number($('#offer').value));return;
  case 'commit':return answer('confirm',id,Number(b.dataset.points));
  case 'read':{
    linkId=$('#linkId').value.trim();if(!linkId){notice('请先填写订单号。',true);return}
    loading=true;b.disabled=true;b.textContent='核对中…';linkResult=null;
    try{linkResult=await api('receipt',{orderId:linkId})}catch(err){notice(err.message,true)}
    finally{loading=false;render()}return;
  }
 }
});
document.addEventListener('change',ev=>{
 const el=ev.target;
 if(el.id==='batches')act('switchBatch',{batchId:el.value},'lab');
 if(el.id==='testId')$('#testFree').value=active.overrides[el.value]??state.config.pool.find(p=>p.agentId===el.value).publicFreeMinutes;
 if(el.name==='pickup'||el.name==='dropoff'){
    const t=Object.fromEntries(new FormData($('#task')));$('.compact-map').innerHTML=map(t);
 }
});
document.addEventListener('input',ev=>{
 if(ev.target.id==='request')$('#counter').textContent=ev.target.value.length+' / 240';
});
document.addEventListener('keydown',ev=>{
 if(ev.target.id==='amend'&&ev.key==='Enter')$('[data-op="amend"]').click();
 if(ev.target.id==='linkId'&&ev.key==='Enter')$('[data-op="read"]').click();
 if(ev.target.id==='request'&&ev.key==='Enter'&&ev.ctrlKey)$('[data-op="parse"]').click();
});
document.addEventListener('submit',ev=>ev.preventDefault());
window.addEventListener('hashchange',()=>{if(sheet.open)sheet.close();if(state)render()});
try{state=await api('state');render()}catch(err){app.innerHTML=`<div class="panel pad"><h2>暂时无法恢复本机进度</h2><p>${e(err.message)}</p><a class="btn primary" href="/">重新连接</a></div>`}
