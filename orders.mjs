import {alive,syncProfile} from './network/fleet.mjs';
import {allowedOffer} from './network/terms.mjs';
import {visibleTalk,autoRequest,begin,stopTalk,openTalk} from './network/dialogue.mjs';
import {id,assert,requester,senderOf,isRequester,twoRequesters,fixture,campus,fields,missing,validateTask,rankOptions,equal,envelope,later,hm,profilePatch,items} from './domain.mjs';
import {profiles,profile,setProfile,order,list,save,serial,cached,pending,debit,events,capacityFor,dueHolds} from './store.mjs';
import {signature,match,recheck,createPlan,decide,consume,flush,checkMode,status} from './services.mjs';
import {agents,extract,modelInfo} from './agents.mjs';
import {current,note,publish,reserve,dispatch,inviteOf,requests,withdraw,outstanding,expire,abort,sourceLabel,waiting,scheduleExpiry,invitationDeadline,resumePeer} from './messaging.mjs';

const forbidden=()=>assert(false,'WRONG_OWNER','此操作仅限对应主人',403);
const onlyOwner=(o,actor)=>{if(actor!==senderOf(o))forbidden();};
const inStage=(o,...stages)=>assert(stages.includes(o.stage),'BAD_STAGE','订单状态已变化，请查看最新进度',409);
const requireTrue=(b,...keys)=>assert(keys.every(k=>b[k]===true),'EXPLICIT_CONSENT','请逐项确认涉及的预算、见面或支出条件');
const participants=(o,actor)=>{if(![senderOf(o),o.locked].includes(actor))forbidden();};
const auditable=(o,actor)=>actor===senderOf(o)||actor==='observer'||o.rounds.some(r=>r.sent.includes(actor));
export function canSee(o,actor){return auditable(o,actor);}
const recordQuestion=(o,text,trace)=>{
  const needed=missing(o.task);
  o.chat.push({input:text||'未识别到菜单或公共点',answer:needed.length?'还需要'+needed.map(k=>fields[k]).join('、')+'，可以一起告诉我。':'任务卡已整理好。请先核对条件，再决定是否授权匹配。',source:sourceLabel(trace)});
  o.stage=needed.length?'DRAFT':'AUTHORIZATION';
  if(!needed.length){
    validateTask(o.task,o.now);
    o.allowedPoints=[...new Set([o.task.publicPoint,...(o.task.publicPoint.startsWith('图书馆')?campus.defaultAlternatives:[])])];
    createPlan(o,'MATCH');
  }
  note(o,needed.length?'等待补齐任务':'任务卡已就绪',senderOf(o),needed.map(k=>fields[k]).join('、'));
};
const op=(actor,b)=>{assert(typeof b.opId==='string'&&/^[\w-]{8,96}$/.test(b.opId),'BAD_OP','需要 8 至 96 位唯一 opId');return {key:actor+'/'+b.opId,body:b};};
const blank=sender=>({requester:sender,orderId:id('order'),traceId:id('trace'),started:Date.now(),connections:signature(),seq:0,revision:1,round:0,stage:'DRAFT',now:fixture.clock,task:{},baseTask:{},responses:{},rounds:[],messages:[],timeline:[],traces:[],receipts:[],credit:[],reviews:{},chat:[],accepted:[],allowedPoints:[],selected:null,locked:null,paid:null});
export async function create(actor,b){
  if(!isRequester(actor))forbidden();
  const key=op(actor,b);
  return serial('operation/'+key.key,async()=>{
    const prev=cached(key.key,b);
    if(prev)return view(prev,actor);
    const o=blank(actor);
    const result=await extract(o,b.text);
    o.task=result.task;o.traces.push(result.trace);recordQuestion(o,result.safeText,result.trace);
    save(o,key);
    return view(o,actor);
  });
}
function invalidate(o,reason){
  o.revision++;
  o.accepted=[];o.selected=null;o.suggestion=null;o.plan=null;o.commit=null;delete o.hold;
  note(o,reason,'服务','旧版本确认全部失效');
}
function clearInvites(o){
  if(o.rounds.length)withdraw(o);
  o.responses={};o.candidates=[];o.suggestion=null;
}
async function rank(o){
  inStage(o,'MATCHING');
  const c=await match(o);
  o.candidates=c;
  if(!c.length){o.stage='EXHAUSTED';o.plan=null;note(o,'本单暂无更多可联系同学');return;}
  const ids=c.map(v=>v.agentId);
  o.rounds.push({round:o.round,status:'RECOMMENDED',recommended:ids,sent:[],received:[],timedOut:[],cancelled:[],confirmed:[],replies:[]});
  o.stage='INVITATION';createPlan(o,'INVITE',ids);note(o,'匹配到 '+ids.length+' 位同学','服务','尚未发送邀请');
}
async function authorize(o){
  await decide(o,senderOf(o));
  await consume(o);
  o.baseTask={...o.task};o.maxBudget=o.task.points;o.round++;o.stage='MATCHING';o.plan=null;
  note(o,'已授权本次预算和匹配所需交接点',senderOf(o));
  save(o);
  await rank(o);
}
async function invite(o){
  const ids=current(o).recommended;
  await decide(o,senderOf(o));
  await recheck(o,ids);
  await consume(o);
  o.plan=null;
  reserve(o);
}
function validOffer(o,actor,index){
  const r=o.responses[actor],option=r?.options[index];
  assert(option&&r.profileVersion===profile(actor)?.version&&allowedOffer(profile(actor),o,option)&&option.eta>o.now,'STALE_OFFER','候选条件已变化，旧报价已失效',409);
  return option;
}
function select(o,b){
  assert(!openTalk(o),'TALK_RUNNING','请先等待本轮结束或暂停协商，再选择条件',409);
  const a=b.agentId;
  assert(typeof a==='string'&&agents.has(a)&&Number.isInteger(b.index),'BAD_OFFER','请选择一条实际收到的公开方案');
  const opt=validOffer(o,a,b.index);
  requireAvailable(o,a);
  abort(o);
  invalidate(o,'生成双方确认的新版约定');
  o.selected=a;o.choice=b.index;o.task={...o.baseTask,publicPoint:opt.publicPoint,points:opt.points,deadline:opt.eta};
  o.stage='CONFIRMING';
  createPlan(o,'COMMIT');
  for(const [from,to] of [[senderOf(o),a],[a,senderOf(o)]])publish(o,envelope(o,from,to,'REQUEST_APPROVAL',{...o.task,binding:false},inviteOf(o,a).msg.messageId));
  note(o,'等待双方分别确认',senderOf(o),a+' · '+opt.publicPoint+' · '+hm(opt.eta)+' · '+opt.points+' 积分');
}
async function commit(o){
  inStage(o,'COMMITTING');
  const r=await consume(o);
  assert(r.actionId===o.commit.actionId,'ACTION_CONFLICT','核销回执不匹配',409);
  o.locked=o.selected;o.stage='LOCKED';current(o).confirmed=[o.locked];o.plan=null;
  withdraw(o,o.selected);
  for(const actor of [senderOf(o),o.locked])publish(o,envelope(o,'ORDER',actor,'COMMIT',{...o.task,helper:o.locked,actionId:r.actionId,binding:true},inviteOf(o,o.locked).msg.messageId));
  note(o,'双方确认完成，已锁定 '+o.locked,'服务','其他邀请已撤回，暂未扣分');
}
async function accept(o,actor,b){
  if(![senderOf(o),o.selected].includes(actor))forbidden();
  requireTrue(b,'meet');
  if(actor===senderOf(o)&&o.task.points>o.maxBudget)requireTrue(b,'raise');
  validOffer(o,o.selected,o.choice);
  assert(!o.accepted.includes(actor),'ALREADY_CONFIRMED','本人已确认本版约定',409);
  requireAvailable(o,o.selected);
  const reserving=actor===o.selected;
  if(reserving){
    // Reserve before the external decision. A crash cannot produce two outstanding consumes.
    o.hold={expiresMs:Date.now()+180000,until:later(o.now,3)};
    save(o);
  }
  try{
    await decide(o,actor);
    validOffer(o,o.selected,o.choice);
    requireAvailable(o,o.selected);
    if(o.hold&&o.hold.expiresMs<=Date.now()){
      expireReservation(o);save(o);dispatch(o.orderId);
      assert(false,'HOLD_EXPIRED','暂留已超时，请重新确认',409);
    }
  }catch(err){
    if(reserving&&o.hold&&o.stage==='CONFIRMING'&&!o.accepted.includes(actor)){delete o.hold;save(o);}
    throw err;
  }
  o.accepted.push(actor);
  if(actor===senderOf(o)&&o.task.points>o.maxBudget){note(o,'主人单独确认上调预算',actor,o.task.points+' 积分');o.raiseConfirmed=o.revision;}
  publish(o,envelope(o,actor,actor===senderOf(o)?o.selected:senderOf(o),'OWNER_ACCEPT',{...o.task,binding:false},inviteOf(o,o.selected).msg.messageId),'PROCESSED','主人确认');
  note(o,'同意本版见面与积分条件',actor,'第 '+o.revision+' 版');
  if(o.accepted.length===2){
    assert(o.task.points<=o.maxBudget||o.raiseConfirmed===o.revision,'BUDGET_REQUIRED','需单独确认新预算',409);
    delete o.hold;
    o.stage='COMMITTING';o.commit={actionId:o.plan.actionId,selected:o.selected,revision:o.revision};
    note(o,'正在核验整组授权');save(o);await commit(o);
  }
}
function reject(o,a,label='主人拒绝了本次帮忙',source='主人决定'){
  const r=o.responses[a];
  assert(r&&r.options.length,'NOT_ELIGIBLE','当前没有可拒绝的提案',409);
  if(o.talk?.peer===a)stopTalk(o,'该提案已撤回');
  const selected=o.selected===a;
  if(selected){
    o.task={...o.baseTask};invalidate(o,'本版约定已撤回');o.stage='NEGOTIATING';
  }
  r.options=[];r.type='DECLINE';r.source=source;o.suggestion=null;
  publish(o,envelope(o,a,senderOf(o),'DECLINE',{options:[]},inviteOf(o,a).msg.messageId),'PROCESSED',source);
  current(o).replies.push({agentId:a,type:'DECLINE'});
  note(o,label,a,'可以调整地点、预算或继续寻找');
}
function notAvailable(o,a){
  if(!o.responses[a]?.options?.length)return;
  reject(o,a,'本次暂时不便帮忙','接单规则');
  o.issue={error:'CANDIDATE_UNAVAILABLE',message:a+' 暂时不便接单。可选其他同学，或继续寻找。'};
  save(o);
  dispatch(o.orderId);
}
function requireAvailable(o,a){
  const held=capacityFor(a);
  if(!held||held.oid===o.orderId)return;
  if(held.phase!=='PENDING')notAvailable(o,a);
  assert(false,'CANDIDATE_UNAVAILABLE','暂时不便接单，请查看最新进度',409);
}
function expireReservation(o){
  if(o.stage!=='CONFIRMING'||!o.hold)return false;
  const selected=o.selected;
  if(o.now<o.hold.until)o.now=o.hold.until;
  o.task={...o.baseTask};
  invalidate(o,'等待确认超时，旧确认已失效');o.stage='NEGOTIATING';
  expire(o);
  publish(o,envelope(o,selected,senderOf(o),'WITHDRAW',{reason:'REVOKED'},inviteOf(o,selected).msg.messageId),'PROCESSED','接单规则');
  o.issue={error:'HOLD_EXPIRED',message:'等待确认已超时，未锁单或扣分。请重新选择方案。'};
  return true;
}
// Never forward another order's identifier, location, cost or decision into this order.
function fallbackOtherOrders(a,ownerOrder){
  for(const snap of list()){
    if(snap.orderId===ownerOrder||snap.stage!=='CONFIRMING'||snap.selected!==a)continue;
    serial(snap.orderId,()=>{
      const other=order(snap.orderId),held=capacityFor(a);
      if(held?.oid===ownerOrder&&held.phase!=='PENDING'&&other.stage==='CONFIRMING'&&other.selected===a){
        notAvailable(other,a);
      }
    }).catch(err=>console.warn('[候选恢复]',err.code||err.name));
  }
}
events.on('claimed',fallbackOtherOrders);
function purgeExpired(){
  for(const {oid} of dueHolds()){
    serial(oid,()=>{
      const o=order(oid);
      if(o.hold?.expiresMs<=Date.now()&&expireReservation(o)){save(o);dispatch(oid);}
    }).catch(err=>console.warn('[确认到期]',err.code||err.name));
  }
}
function makeEvent(o,type,payload){
  o.credit.push({eventId:id('event'),traceId:o.traceId,orderId:o.orderId,type,...payload,at:o.now});
}
async function sendCredit(o){
  try{await flush(o);o.creditIssue='';}
  catch(e){o.creditIssue=e.message;note(o,'事件暂存，等待有序补发','服务',e.code);}
}
async function pay(o){
  const r=await consume(o);
  o.paid=r.actionId;o.stage='COMPLETED';o.plan=null;
  makeEvent(o,'COMPLETED',{requester:senderOf(o),helper:o.locked});
  note(o,'已收货，记入一次虚拟支出',senderOf(o),o.task.points+' 积分');
  save(o);
  await sendCredit(o);
}
function access(o,actor){
  assert(actor!=='observer'&&auditable(o,actor),'FORBIDDEN','当前身份没有此操作权限',403);
}
function renew(o){
  const p=o.plan;
  if(!p)return;
  o.deniedAction=p.actionId;
  if(p.purpose==='COMMIT'){
    o.stage='CONFIRMING';o.accepted=[];o.commit=null;delete o.hold;o.revision++;
    createPlan(o,'COMMIT');
    for(const [from,to] of [[senderOf(o),o.selected],[o.selected,senderOf(o)]])publish(o,envelope(o,from,to,'REQUEST_APPROVAL',{...o.task,binding:false},inviteOf(o,o.selected).msg.messageId));
  }else if(p.purpose==='RECEIVE'){
    o.stage='DELIVERED';createPlan(o,'RECEIVE');
  }else createPlan(o,p.purpose,p.purpose==='INVITE'?current(o).recommended:undefined);
  note(o,'旧授权失效，等待重新确认','服务','本次没有锁单或支出');
}
export async function command(actor,oid,b){
  const key=op(actor,{...b,orderId:oid});
  return serial('operation/'+key.key,()=>serial(oid,async()=>{
    const o=order(oid);access(o,actor);
    const replay=cached(key.key,key.body);
    if(replay)return view(replay,actor);
    if(o.hold?.expiresMs<=Date.now()&&expireReservation(o)){save(o);dispatch(oid);}
    assert(o.revision===b.revision,'STALE_REVISION','约定版本已更新，旧操作失效',409);
    checkMode(o);
    const act=b.action;
    let replacement=null;
    if(!['accept','decline','revoke','deliver','review','retry','terminate'].includes(act))onlyOwner(o,actor);
    o.issue=null;
    try{
      switch(act){
        case 'say':{
          inStage(o,'DRAFT','AUTHORIZATION');
          const {task,safeText,trace}=await extract(o,b.text);
          if(o.stage==='AUTHORIZATION')invalidate(o,'修改任务卡');
          o.task=task;o.traces.push(trace);recordQuestion(o,safeText,trace);
          break;
        }
        case 'authorize':
          inStage(o,'AUTHORIZATION');requireTrue(b,'budget','location');
          validateTask(o.task,o.now);
          if(b.onlyOriginal===true)o.allowedPoints=[o.task.publicPoint];
          await authorize(o);break;
        case 'invite':
          inStage(o,'INVITATION');requireTrue(b,'location');
          assert(equal(current(o).recommended,b.audience),'AUDIENCE_CHANGED','请按当前名单明确确认');
          autoRequest(o,b);
          await invite(o);break;
        case 'negotiate':
          inStage(o,'NEGOTIATING');
          assert(!waiting(o),'WAITING','仍有同学在回复，请等待本轮收件结束',409);
          begin(o,b);note(o,'开始续谈',actor,'正在与 '+b.agentId+' 讨论可行条件');break;
        case 'stopTalk':
          inStage(o,'NEGOTIATING');stopTalk(o);note(o,'暂停续谈',actor);break;
        case 'select':
          inStage(o,'NEGOTIATING');select(o,b);break;
        case 'accept':
          inStage(o,'CONFIRMING');await accept(o,actor,b);break;
        case 'decline':
          inStage(o,'NEGOTIATING','CONFIRMING');
          if(actor===senderOf(o))forbidden();
          if(o.selected===actor)await decide(o,actor,o.accepted.includes(actor)?'REVOKE':'REJECT');
          reject(o,actor);break;
        case 'revoke':{
          inStage(o,'CONFIRMING');
          if(actor!==senderOf(o)&&actor!==o.selected)forbidden();
          if(o.accepted.includes(actor))await decide(o,actor,'REVOKE');
          const selected=o.selected;
          o.task={...o.baseTask};invalidate(o,'撤销本版约定，双方需重新确认');o.stage='NEGOTIATING';
          publish(o,envelope(o,actor,actor===senderOf(o)?selected:senderOf(o),'WITHDRAW',{reason:'REVOKED'},inviteOf(o,selected).msg.messageId),'PROCESSED','主人决定');
          break;
        }
        case 'next':case 'edit':{
          if(act==='next')inStage(o,'NEGOTIATING');
          else inStage(o,'AUTHORIZATION','MATCHING','INVITATION','NEGOTIATING','EXHAUSTED');
          const fresh=['MATCHING','INVITATION','EXHAUSTED'].includes(o.stage);
          if(fresh)assert(b.replaceOrder===true,'REPLACE_REQUIRED','此名单尚未投递，请先确认取消旧单并新建草稿',422);
          if(o.stage==='NEGOTIATING'&&outstanding(o).length)assert(b.withdrawRound===true,'WITHDRAW_REQUIRED','本轮仍有有效提案或待回复邀请，请先确认整轮撤回',422);
          const prior={...(o.baseTask.item?o.baseTask:o.task)};
          clearInvites(o);
          if(fresh){
            replacement={...blank(senderOf(o)),task:prior,replaces:o.orderId,now:o.now};
            note(replacement,'已从取消的互助单复制任务卡',senderOf(o),'请填写要修改的条件，旧名单和授权均不沿用');
            invalidate(o,'原匹配已取消，另建草稿');o.stage='CANCELLED';o.replacedBy=replacement.orderId;break;
          }
          invalidate(o,act==='edit'?'重新编辑需求':'准备继续寻找');
          o.task=prior;o.baseTask={};
          o.stage=act==='edit'?'DRAFT':'AUTHORIZATION';
          if(o.stage==='AUTHORIZATION')createPlan(o,'MATCH');
          break;
        }
        case 'advance':
          if(o.stage==='CONFIRMING'&&o.hold&&o.accepted.includes(o.selected)){
            o.now=o.hold.until;expireReservation(o);break;
          }
          inStage(o,'NEGOTIATING');assert(o.now<o.expiresAt,'ALREADY_EXPIRED','本轮等待已结束',409);
          o.now=later(o.now,3);expire(o);note(o,'模拟时钟推进 3 分钟');break;
        case 'cancel':
          inStage(o,'DRAFT','AUTHORIZATION','MATCHING','INVITATION','NEGOTIATING','CONFIRMING','EXHAUSTED');
          clearInvites(o);invalidate(o,'主人取消本次互助');o.stage='CANCELLED';break;
        case 'terminate':{
          inStage(o,'LOCKED');participants(o,actor);
          assert(b.confirm===true,'TERMINATION_CONSENT','双方需分别明确同意终止本单');
          o.stopVotes??=[];
          assert(!o.stopVotes.includes(actor),'ALREADY_CONFIRMED','已提出终止，等待对方决定',409);
          o.stopVotes.push(actor);
          note(o,'提出终止本单',actor,'终止需要两人同意，当前仍保留约定');
          if(o.stopVotes.length===2){
            o.stage='CANCELLED';current(o).status='CANCELLED';
            for(const a of [senderOf(o),o.locked]){
              publish(o,envelope(o,'ORDER',a,'WITHDRAW',{reason:'CLOSED'},inviteOf(o,o.locked).msg.messageId),'PROCESSED','双方同意');
            }
            note(o,'双方同意终止，约定已关闭','服务','没有扣分或完单事件');
          }
          break;
        }
        case 'deliver':
          inStage(o,'LOCKED');if(actor!==o.locked)forbidden();
          delete o.stopVotes;
          o.stage='DELIVERED';createPlan(o,'RECEIVE');note(o,'已送到约定交接点',actor,'等待发起人核对收货');break;
        case 'receive':
          inStage(o,'DELIVERED');requireTrue(b,'received','spend');
          await decide(o,actor);o.stage='PAYING';save(o);await pay(o);break;
        case 'review':
          inStage(o,'COMPLETED','REVIEWED');participants(o,actor);
          assert(!o.reviews[actor],'ALREADY_REVIEWED','本次互助已经评价过了',409);
          assert(Number.isInteger(b.stars)&&b.stars>=1&&b.stars<=5,'BAD_STARS','请选择 1 至 5 星');
          o.reviews[actor]=b.stars;
          makeEvent(o,'REVIEW',{from:actor,to:actor===senderOf(o)?o.locked:senderOf(o),stars:b.stars});
          if(Object.keys(o.reviews).length===2)o.stage='REVIEWED';
          note(o,'已提交评价',actor,o.stage==='REVIEWED'?'双方互评完成':'等待另一位主人');
          save(o);await sendCredit(o);break;
        case 'retry':
          if(o.stage==='MATCHING'){onlyOwner(o,actor);await rank(o);}
          else if(o.stage==='COMMITTING'){if(actor!==senderOf(o)&&actor!==o.selected)forbidden();await commit(o);}
          else if(o.stage==='PAYING'){onlyOwner(o,actor);await pay(o);}
          else if(['COMPLETED','REVIEWED'].includes(o.stage)){participants(o,actor);await sendCredit(o);}
          else if(o.stage==='NEGOTIATING')onlyOwner(o,actor);
          else assert(false,'RECONFIRM','请重新勾选并确认本次操作',409);
          break;
        default:assert(false,'UNKNOWN_ACTION','没有此操作',404);
      }
      save(o,key,replacement);
    }catch(err){
      if(err.status>=500||err.reconfirm||err.code==='AUDIENCE_CHANGED'&&o.stage==='INVITATION'||['PAYING','COMMITTING'].includes(o.stage)&&act==='retry'||(status.policy==='拒绝'&&['accept','authorize','invite','receive','decline'].includes(act))){
        const persisted=order(oid);
        if(err.reconfirm)renew(persisted);
        persisted.issue={error:err.code??'NOT_VERIFIED',message:err.reconfirm?'旧授权已过期、拒绝或撤销，请核对新申请后重新确认。':err.status?err.message:'暂时无法核验，请重试'};
        note(persisted,'本次操作未继续','服务',persisted.issue.error);
        save(persisted);
      }
      throw err;
    }
    if(o.stage==='NEGOTIATING')dispatch(oid);
    return view(replacement??o,actor);
  }));
}
export function view(o,actor){
  assert(auditable(o,actor),'FORBIDDEN','不能读取其他人的互助单',403);
  const full=actor===senderOf(o)||actor==='observer';
  const mine=actor===o.selected||actor===o.locked;
  const msgs=full?o.messages:o.messages.filter(e=>[e.msg.from,e.msg.to].includes(actor));
  const invited=msgs.findLast(e=>e.msg.type==='REQUEST');
  const result={requester:senderOf(o),orderId:o.orderId,traceId:o.traceId,revision:o.revision,round:o.round,seq:o.seq,stage:o.stage,now:o.now,started:o.started,task:full||mine?o.task:invited?.msg.payload,
    selected:full||mine?o.selected:null,locked:full||mine?o.locked:null,accepted:full||mine?o.accepted:[],responses:full?o.responses:o.responses[actor]?{[actor]:o.responses[actor]}:{},
    ...visibleTalk(o,actor,full),messages:msgs,issue:full||mine?o.issue:null,expiresAt:o.expiresAt,connections:o.connections,
    traces:full?o.traces:o.traces.filter(t=>t.agentId===actor),
    timeline:full?o.timeline:o.timeline.filter(e=>e.actor===actor||mine&&e.actor==='服务'),
    reviews:full||mine?o.reviews:{},paid:full||mine?debit(o.orderId)?.points??0:0,creditPending:full||mine?pending(o.orderId).length:0,creditIssue:full||mine?o.creditIssue:null};
  if((full||mine)&&o.stopVotes)result.stopVotes=o.stopVotes;
  if((full||mine)&&o.stage==='CONFIRMING'&&o.hold&&o.accepted.includes(o.selected))result.confirmBy=o.hold.until;
  if(waiting(o)&&(full||invited?.msg.round===o.round))result.replyDeadline=new Date(invitationDeadline(o)).toISOString();
  if(o.issue?.error==='CANDIDATE_UNAVAILABLE'&&o.responses[actor]?.source==='接单规则')result.issue=o.issue;
  if(full)Object.assign(result,{outstanding:outstanding(o),replaces:o.replaces,replacedBy:o.replacedBy,maxBudget:o.maxBudget,chat:o.chat,allowedPoints:o.allowedPoints,rounds:o.rounds,candidates:o.candidates||[],suggestion:o.suggestion,baseTask:o.baseTask,
    receipts:o.receipts.map(r=>({purpose:r.purpose,revision:r.revision,approvalIds:r.approvals.map(e=>e.approvalId),...r.result})),credit:o.credit,actionId:o.plan?.actionId});
  if(!full&&!mine&&(invited?.msg.round!==o.round||invited?.status==='REJECTED'||o.locked||['CANCELLED','REVIEWED','COMPLETED','EXHAUSTED','AUTHORIZATION','MATCHING','INVITATION','DRAFT'].includes(o.stage)))result.stage='CLOSED';
  if(!full&&o.stage==='NEGOTIATING'&&invited?.status==='RECEIVED')result.permitted=agents.get(actor).permitted(o);
  return result;
}
export function home(actor){
  const p=profile(actor);
  const held=capacityFor(actor);
  const capacity=p&&!isRequester(actor)?{limit:1,state:held?.phase??'FREE',expiresAt:held?.expiresMs?new Date(held.expiresMs).toISOString():null}:undefined;
  return {actor,requester:isRequester(actor)?actor:requester,network:true,twoRequesters,capacity,clock:fixture.clock,campus:{pickups:Object.keys(campus.pickups),destinations:Object.keys(campus.destinations),items},mode:signature(),status,model:modelInfo(),
    people:profiles().map(({agentId,mode,style,fictionalBuilding})=>({agentId,style,fictionalBuilding,online:mode!=='offline'&&alive(agentId)})),
    self:p,orders:list().filter(o=>auditable(o,actor)).map(o=>{const v=view(o,actor);return {orderId:v.orderId,requester:v.requester,stage:v.stage,task:v.task,revision:v.revision,round:v.round,seq:v.seq,
      ...(capacity?{canChoose:o.stage==='CONFIRMING'&&o.selected===actor&&!o.accepted.includes(actor),usingSlot:held?.oid===o.orderId}:{})};})};
}
export async function changeProfile(actor,b){
  assert(!isRequester(actor)&&actor!=='observer','FORBIDDEN','只有候选主人能修改本人接单策略',403);
  return serial('profile/'+actor,async()=>{
    const p=profilePatch(profile(actor),b);
    const active=list().filter(o=>o.rounds.some(r=>r.sent.includes(actor))&&['NEGOTIATING','CONFIRMING','COMMITTING'].includes(o.stage));
    assert(!active.some(o=>o.selected===actor&&o.stage==='COMMITTING'),'COMMIT_IN_PROGRESS','正在核验成交回执，稍后再编辑',409);
    await syncProfile(p);
    setProfile(p);
    for(const snap of active)await serial(snap.orderId,()=>{
      const o=order(snap.orderId);
      if(o.responses[actor]?.options.length&&['NEGOTIATING','CONFIRMING'].includes(o.stage)){
        reject(o,actor,'个人策略已更新，旧报价失效');
        save(o);
      }
      dispatch(o.orderId);
    });
    events.emit('tick',null);
    return p;
  });
}
export function restart(){
  events.on('peer-up',a=>{for(const o of list())resumePeer(o,a)});
  for(const o of list()){
    if(o.stage==='NEGOTIATING'){scheduleExpiry(o);dispatch(o.orderId);}
    if(o.stage==='CONFIRMING'&&o.hold&&!o.accepted.includes(o.selected)){
      delete o.hold;save(o); // No consume was attempted before the candidate decision was persisted.
    }else if(o.stage==='CONFIRMING'&&o.accepted.includes(o.selected)&&!o.hold){
      o.hold={until:later(o.now,3),expiresMs:capacityFor(o.selected)?.expiresMs??Date.now()};save(o);
    }
  }
  purgeExpired();
  for(const p of profiles()){
    const held=capacityFor(p.agentId);
    if(held&&(!held.expiresMs||held.expiresMs>Date.now()))fallbackOtherOrders(p.agentId,held.oid);
  }
  setInterval(purgeExpired,1000).unref();
}
