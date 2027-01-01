'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),Bridge=require('./bridge');
const {updateLimits, supportReason, sameAccount, busyAccount, knownPlan, codexSnapshot} = require('./capacity');
const {bindingKey, AccountNames, ownerKey, maskedAddress, authStamp, updateName, clearLogin, clearQuota, rememberDesktop} = require('./profiles');
const {isApprovalSuccess,guardianMessage,reviewEvent,recordUsage,manualStart,manualEnd} = require('./approvals');
const uid=()=>crypto.randomUUID(),now=()=>Date.now();
const {activity,titleOf} = require('./library');
const busy=j=>['starting','running','stopping'].includes(j.status);
const safe=s=>String(s||'').slice(0,2000);
function assert(v,msg){if(!v)throw Error(msg)}
class Engine {
 constructor(root,homes,Connection=Bridge){
  this.root=root;this.Connection=Connection;this.accounts=[];this.seq=0;this.file=path.join(root,'orbit.json');
  this.data={jobs:[],paused:false,labels:{}};this.issue='';
  if(fs.existsSync(this.file)){
   try{this.data=JSON.parse(fs.readFileSync(this.file,'utf8'));assert(Array.isArray(this.data.jobs),'state')}
   catch{this.data=JSON.parse(fs.readFileSync(this.file+'.bak','utf8'));this.issue='Восстановлена резервная копия. Проверьте очередь.';fs.renameSync(this.file,this.file+'.damaged-'+now())}
  }
  this.data.rooms??=[];
  this.data.labels??={};
  this.accountNames = new AccountNames(root);
  for(const room of this.data.rooms) room.autoReview ??= !!room.auto;
  for(const job of this.data.jobs) {
    if(job.status==='queued' && job.room) job.autoReview = this.room(job.room).autoReview;
    if(isApprovalSuccess(job.reviewNotice)) guardianMessage(job,job.reviewNotice);
  }
  for(const j of this.data.jobs)if(busy(j)||j.status==='queued'){
   if(busy(j)){j.status='interrupted';j.error='Сервер остановлен. Проверьте файлы перед повтором.'}
   if(!j.room || !this.data.rooms.find(room => room.id === j.room)?.held || j.status === 'interrupted') this.data.paused=true
  }
  this.restoreAnchors();
  for(const [id,home] of homes)this.add(id,home);
 }
 add(id,home){
  if(this.accounts.find(a=>a.id===id))return;
  const desktop=id==='Default';
  const a={id,home,link:null,run:null,requests:[],v:{id,desktop},stamp:desktop?authStamp(home):null};
  clearLogin(a);
  updateName(this,a);
  this.accounts.push(a);this.connect(a);return a
 }
 dirty(){this.seq++}
 save(){
  this.dirty();
  try{
   const tmp=this.file+'.tmp';
   fs.writeFileSync(tmp,JSON.stringify(this.data),{flush:true});
   if(fs.existsSync(this.file))fs.copyFileSync(this.file,this.file+'.bak');
   fs.renameSync(tmp,this.file)
  }catch(e){this.issue='Ошибка записи. Очередь приостановлена. '+e.message;this.data.paused=true;throw e}
 }
 view(){
  const rooms = this.data.rooms.map(({rule, seed, roles, desktopOwner, anchor, ...room}) => ({
    ...room, anchor:anchor && {...anchor,desktopOwner:undefined}, busy: this.turns(room.id).some(job => busy(job) || job.status === 'queued')
  }));
  const jobs = this.data.jobs.map(({log,attempts,steering,decision,constraints,changes,turnError,desktopOwner,...job}) => ({
    ...job, prompt: job.room ? (job.role==='work'?'Шаг исполнителя':job.prompt.slice(0,500)) : job.prompt,
    waiting: this.waitReason(job)
  }));
  return {
    version: 7, rooms, jobs, teams:this.data.teams||[], commands:this.data.commands||[], seq: this.seq, host: this.testHost || os.hostname(), issue: this.issue,
    paused: this.data.paused, accounts: this.accounts.map(a => ({
      ...(a.pendingSwitch ? {id:a.id,desktop:true,name:'Codex Desktop',state:'connecting',
        pendingSwitch:true,recent:[],modelList:[],persistentModels:[],balance:-1} : a.v),
      requests:a.requests, ready:!!a.ready && !a.pendingSwitch,
      peers:this.accounts.filter(b=>a!==b && sameAccount(a,b)).map(b=>b.id),
      occupiedBy:busyAccount(this.accounts,a)?.id
    }))
  };
 }
 async connect(account){
  if (account.connecting) return account.connecting;
  account.connecting = (async () => {
    try {
      const previous = account.link;
      account.link = null;
      if (previous && !previous.dead) previous.close();
      account.v.state = 'connecting';
      account.ready = false;
      this.dirty();
      const link = new this.Connection(account.home, event => {
        if (account.link !== link) return;
        try { this.event(account, event); }
        catch (error) { this.issue = error.message; this.dirty(); }
      });
      account.link = link;
      await link.init();
      await this.refresh(account);
    } catch (error) {
      account.v.state = 'offline';
      account.v.error = safe(error.message);
      this.dirty();
    }
  })().finally(() => { account.connecting = null; });
  return account.connecting;
 }
 async capabilities(account, link){
  const [catalog, sandbox] = await Promise.allSettled([
    link.request('model/list', {limit: 100}),
    link.request('windowsSandbox/readiness')
  ]);
  if (account.link !== link) return;
  const view = account.v;
  if (sandbox.status === 'fulfilled') {
    view.sandbox = sandbox.value.status;
    view.canWrite = sandbox.value.status === 'ready';
  }
  if (catalog.status === 'fulfilled') {
    const models = catalog.value.data.filter(model => !model.hidden);
    view.defaultModel = models.find(model => model.isDefault)?.model;
    view.modelList = models.map(model => model.model);
    view.persistentModels = models.filter(model => model.supportedReasoningEfforts?.some(
      item => item.reasoningEffort === 'persistent')).map(model => model.model);
    view.defaultEffort = Object.fromEntries(models.map(m => [m.model, m.defaultReasoningEffort]));
  }
 }
 applyLimits(account,snapshot,allowed,full,sampledAt=Date.now()){
  // Profiles stay separate for local history and permissions. Usage belongs to the account.
  const peers=this.accounts.filter(a=>sameAccount(a,account));
  const checked=Math.max(...peers.map(a=>a.checkAfter||0));
  for (const peer of peers){
    if(peer.pendingSwitch || sampledAt < (peer.snapshotAt||0))continue;
    peer.snapshotAt=sampledAt;
    peer.checkAfter=checked;
    updateLimits(peer,snapshot,allowed,full,sampledAt);
  }
 }
 async readLimits(account, link){
  const sampledAt = Date.now(), generation=account.generation;
  try {
    const result = await link.request('account/rateLimits/read');
    if (account.link !== link || generation!==account.generation || account.pendingSwitch) return;
    if (result.accountId) {
      if(account.identity && account.identity !== result.accountId) clearQuota(account);
      account.identity = result.accountId;
    }
    const snapshot=codexSnapshot(result);
    if (!snapshot && result.ordinaryUsageAllowed == null && result.rateLimits?.limitId) {
      account.v.limitError='Codex не вернул общий лимит';
      return;
    }
    this.applyLimits(account, snapshot, result.ordinaryUsageAllowed, true, sampledAt);
  } catch (error) {
    if (account.link === link && generation===account.generation) account.v.limitError = safe(error.message);
  }
 }
 async refresh(account){
  if (account.refreshing) return account.refreshing;
  if (account.pendingSwitch) return;
  const link = account.link;
  account.refreshing = (async () => {
    const view = account.v;
    try {
      const result = await link.request('account/read', {refreshToken:false});
      if (account.link !== link || account.pendingSwitch) return;
      const user = result.account;
      const owner = ownerKey(result);
      const workspace = user?.workspaceName || '';
      const changed = account.owner !== owner || account.workspace !== workspace || account.authType !== user?.type;
      if (view.desktop && account.run && (changed || !user)) {
        account.pendingSwitch = view.pendingSwitch = true;
        account.ready = false;
        return;
      }
      if (changed || !user) clearLogin(account);
      account.owner = owner;
      account.binding = bindingKey(owner, workspace);
      const oldName = this.data.labels[account.id];
      if (!view.desktop && owner && oldName && oldName !== account.id) {
        if (!Object.hasOwn(this.accountNames.names,owner)) this.accountNames.set(owner,oldName);
        delete this.data.labels[account.id];
        this.save();
      }
      account.authType = user?.type;
      account.workspace = workspace;
      account.loginType = user?.planType || '';
      account.loginPlan = knownPlan(user?.planType) || (user?.type !== 'chatgpt' ? knownPlan(user?.type) : '');
      view.state = user ? 'online' : 'login';
      view.error = '';
      if(view.planSource !== 'limits' || !user) {
        view.plan = account.loginPlan;
        view.planSource = view.plan ? 'login' : '';
      }
      view.checked = now();
      view.user = maskedAddress(user);
      updateName(this,account);
      this.dirty();
      if (!user) return;
      rememberDesktop(this,account);
      await Promise.all([
        this.readLimits(account, link),
        this.capabilities(account, link),
        this.history(account).catch(() => {})
      ]);
      if (account.link !== link || link.dead || account.pendingSwitch) return;
      account.ready = true;
      this.pump();
    } catch (error) {
      if (account.link === link) {
        view.error = safe(error.message);
        view.state = 'offline';
        account.ready = false;
      }
    } finally { this.dirty(); }
  })().finally(() => { account.refreshing = null; });
  return account.refreshing;
 }
 async history(a){
  if(a.loading===a.link||a.v.state!=='online'||a.pendingSwitch)return;
  const link=a.link, generation=a.generation;
  a.loading=link;
  try{
   const olderSteps = this.data.jobs.filter(j => j.room && j.account === a.id && j.thread && !j.ephemeral &&
     this.data.rooms.find(room => room.id === j.room)?.anchor?.thread !== j.thread);
   const excludedThreadIds = [...new Set(olderSteps.map(j => j.thread))].slice(-100);
   const r=await link.request('thread/list', {limit:12, sortKey:'updated_at', excludedThreadIds});
   if(a.link!==link||generation!==a.generation||a.pendingSwitch)return;
   const list=r.data.map(t=>({id:t.id,title:titleOf(t).slice(0,110),cwd:t.cwd,updated:t.updatedAt,activity:activity(t,a.home)}));
   if(JSON.stringify(list)!==JSON.stringify(a.v.recent)){a.v.recent=list;this.dirty()}
  }finally{if(a.loading===link)a.loading=null}
 }
 event(a,{method,id,params:p={}}){
  const j=a.run;
  if(method==='offline'){
   a.v.state='offline';if(!j)a.requests=[];
   if(j)this.finish(a,'interrupted','Связь с Codex прервана');
  }else if(method==='account/rateLimits/updated'){
   if (a.pendingSwitch || a.v.state !== 'online' || p.accountId && a.identity && p.accountId !== a.identity) return;
   const snapshot=codexSnapshot(p);
   if (!snapshot) return;
   this.applyLimits(a, snapshot, p.ordinaryUsageAllowed, false);
   this.pump();
  }
  else if(method==='account/login/completed'||method==='account/updated'){
   if(a.v.desktop && a.run && method==='account/updated' && !p.reason){
    a.pendingSwitch=a.v.pendingSwitch=true;a.ready=false;
   } else if(a.refreshing){
    const link=a.link;
    a.refreshing.then(()=>{if(link===a.link&&!link.dead)this.refresh(a)});
   } else this.refresh(a);
  }
  else if(id!=null){
   const kind={'item/commandExecution/requestApproval':'command','item/fileChange/requestApproval':'file','item/tool/requestUserInput':'question'}[method];
   if(!kind||!j||p.threadId!==j.thread||(p.turnId&&j.turn&&j.turn!==p.turnId)){a.link.send({id,error:{code:-32601,message:'Unsupported or unrelated request'}});return}
   if(a.requests.some(r=>r.id===id&&r.job===j.id))return;
   const request={id,job:j.id,kind,command:p.command,reason:p.reason,cwd:p.cwd||j.cwd,questions:p.questions,scope:p.grantRoot|| (p.networkApprovalContext?JSON.stringify(p.networkApprovalContext):''),changes:j.changes||[]};
   if(kind==='command'||kind==='file')manualStart(j,request);
   a.requests.push(request);
   if(request.reviewKey)this.save()
  }else if(j&&p.threadId===j.thread){
   if(method==='turn/started'){
    if(j.turn && j.turn!==p.turn.id)return;
    j.turn=p.turn.id;
    j.status=j.cancel?'stopping':'running';
   }
   if(p.turnId&&j.turn&&j.turn!==p.turnId)return;
   if(method==='item/autoApprovalReview/started'||method==='item/autoApprovalReview/completed'){
    const completed=method.endsWith('/completed');
    reviewEvent(j,p,completed);
    if(completed)this.save();
   }else if(method==='serverRequest/resolved'){
    const request=a.requests.find(r=>r.job===j.id&&r.id===p.requestId);
    if(request){
     manualEnd(j,request,'resolved');
     a.requests=a.requests.filter(r=>r!==request);
     this.save();
    }
   }else if(method==='guardianWarning'){
    guardianMessage(j,p.message);
    this.save();
   }else if(method==='item/agentMessage/delta'){
    let line=j.log.slice(j.attemptStart || 0).find(l=>l.id===p.itemId);
    if(!line){line={id:p.itemId,kind:'answer',text:'',at:now()};j.log.push(line)}
    line.text+=p.delta
   }else if(method==='item/started'||method==='item/completed'){
    const t=p.item;let kind,text;
    if(t.type==='sleep'){
     kind='sleep';
     text='Ожидание · '+Math.ceil(t.durationMs/1000)+' с';
     if(method==='item/started')j.wakeAt=now()+t.durationMs;
     else delete j.wakeAt;
    }
    if(t.type==='agentMessage'){
     kind='answer';text=t.text;
     if(method === 'item/completed' && t.questions?.length) this.askAsync(a, j, t);
    }
    if(t.type==='commandExecution'){kind='cmd';text=t.command}
    if(t.type==='fileChange'){kind='file';j.changes=t.changes.map(x=>x.path);text=j.changes.join('\n')}
    if(t.type==='mcpToolCall'){kind='tool';text=t.server+' / '+t.tool}
    if(kind){
     let l=j.log.slice(j.attemptStart || 0).find(x=>x.id===t.id);
     if(!l){l={id:t.id,at:now()};j.log.push(l)}
     Object.assign(l,{kind,text:text||l.text||'',state:t.status,phase:t.phase});
     if (t.delivery) l.delivery = t.delivery;
     if (t.questions?.length) l.questions = t.questions;
     if(kind==='cmd'&&t.aggregatedOutput)l.output=t.aggregatedOutput.slice(-6000);
     if(method==='item/completed')this.save()
    }
   }else if(method==='thread/tokenUsage/updated'&&j.turn&&j.turn===p.turnId)recordUsage(this,j,p.tokenUsage);
   else if(method==='turn/completed'&&(!j.turn||j.turn===p.turn.id)){
    this.finish(a,p.turn.status==='completed'?'done':p.turn.status==='interrupted'?'cancelled':'failed',p.turn.error)
   }else if(method==='error'&&!p.willRetry){
    j.turnError={message:safe(p.error?.message),codexErrorInfo:p.error?.codexErrorInfo};
    j.error=j.turnError.message;
   }
  }else return;
  this.dirty()
 }
 job(id){const j=this.data.jobs.find(x=>x.id===id);assert(j,'Задача не найдена');return j}
 profile(id){const a=this.accounts.find(x=>x.id===id);assert(a,'Профиль не найден');return a}
 batch(p){
  const plan=this.job(p.id),ids=[],length=this.data.jobs.length;
  assert(!plan.room&&plan.status==='done'&&plan.plan&&!plan.children,'План отсутствует или уже распределён');
  assert(Array.isArray(p.steps)&&p.steps.length&&p.steps.length<=6,'От 1 до 6 задач');
  try{
   for(const step of p.steps){
    assert(Number.isInteger(step.after)&&step.after>=0&&step.after<=ids.length,'Проверьте порядок запуска');
    ids.push(this.enqueue({account:step.account,cwd:plan.cwd,prompt:step.prompt,mode:step.mode,autoReview:plan.autoReview===true,after:ids[step.after-1]},true))
   }
   plan.children=ids;this.save()
  }catch(e){this.data.jobs.splice(length);delete plan.children;throw e}
  this.pump();return ids
 }
 enqueue(p,defer=false){
  const a=this.profile(p.account);
  const prompt=String(p.prompt||'').trim();
  assert(prompt&&prompt.length<=60000,'Введите задачу до 60 000 символов');
  if(!defer || !p.room){
   this.checkLoginVersion(a,p.loginVersion);
   const issue = supportReason(a, p);
   assert(!issue, issue);
   if(p.persistent && p.model)assert(a.v.persistentModels?.includes(p.model),'Выберите модель с поддержкой Persistent.');
  }
  assert(typeof p.cwd==='string'&&/^[a-z]:[\\/]/i.test(p.cwd),'Выберите локальную папку');
  const cwd=fs.realpathSync.native(p.cwd);
  assert(fs.statSync(cwd).isDirectory()&&/^[a-z]:[\\/]/i.test(cwd),'Нужна локальная папка');
  if(p.parent){const j=this.job(p.parent);assert((!j.room||p.room===j.room)&&j.account===a.id&&j.thread&&j.cwd.toLowerCase()===cwd.toLowerCase()&&['done','cancelled'].includes(j.status),'Чат пока нельзя продолжить')}
  if(p.after)this.job(p.after);
  assert(!p.forward||p.after,'Выберите предыдущую задачу');
  const j={id:uid(),account:a.id,cwd,prompt,mode:p.mode==='workspace-write'?'workspace-write':'read-only',model:a.v.modelList.includes(p.model)?p.model:'',parent:p.parent||null,after:p.after||null,forward:!!p.forward,created:now(),log:[],status:'queued'};
  const desktopOwner = p.room ? this.room(p.room).desktopOwner : a.v.desktop ? a.binding : null;
  if (desktopOwner) j.desktopOwner = desktopOwner;
  if (p.parent && a.v.desktop && this.job(p.parent).desktopOwner && this.job(p.parent).desktopOwner!==a.binding)
    throw Error('Для продолжения вернитесь к предыдущему входу в Codex Desktop или откройте задание в чате.');
  j.persistent = p.persistent === true;
  j.autoReview = p.room ? this.room(p.room).autoReview === true : (p.autoReview ?? (p.parent ? this.job(p.parent).autoReview : true)) === true;
  j.requestedModel = j.model;
  if(p.fork){
   const t=a.v.recent.find(t=>t.id===p.fork);
   assert(t&&!p.plan&&!p.parent&&fs.realpathSync.native(t.cwd).toLowerCase()===cwd.toLowerCase(),'Выберите исходную папку и профиль этой сессии');
   j.fork=p.fork
  }
  if(p.plan){j.plan=true;j.mode='read-only';j.parent=null}
  this.data.jobs.push(j);if(!defer){this.save();this.pump()}return j.id
 }
 async stop(j){
  if(j.status==='queued'){j.status='cancelled';j.end=now();this.save();return}
  const a=this.profile(j.account);assert(a.run===j,'Уже завершено');
  j.cancel=true;j.status='stopping';this.dirty();
  if(j.turn) {
   try {
    await a.link.request('turn/interrupt',{threadId:j.thread,turnId:j.turn});
   }catch(error){
    if(a.run!==j)return;
    if(/no (?:active|running) turn|turn (?:has )?already (?:finished|completed)/i.test(error.message)){
     this.finish(a,'cancelled');
     return;
    }
    j.error='Не удалось подтвердить остановку. '+safe(error.message);
    this.save();
    throw error
   }
  }
 }
 askAsync(account, job, item) {
  const id = 'question-' + item.id;
  if (account.requests.some(r => r.id === id) || job.log.some(l => l.id === item.id && l.reply)) return;
  const questions = item.questions.map((question,index) => ({
    id: 'q' + index, question: question.title,
    options: (question.options || []).map(label => ({label}))
  }));
  account.requests.push({
    id, kind: 'async-question', messageId: item.id, job: job.id, turn: job.turn, questions
  });
 }
 async respond(p){
  const a=this.profile(p.account),r=a.requests.find(x=>x.id===p.id&&x.job===p.job);
  assert(r,'Запрос уже закрыт');
  if (r.kind === 'async-question') {
   const job = this.job(r.job);
   assert(a.run === job && r.turn === job.turn && job.status === 'running', 'Шаг уже завершился');
   assert(!r.sending, 'Ответ уже отправляется');
   const reply = r.questions.map(question => {
    const value = String(p.answers?.[question.id]?.answers?.[0] ?? '').trim();
    assert(value && value.length <= 12000, 'Заполните ответ на каждый вопрос');
    return question.question + '\nОтвет пользователя: ' + value;
   }).join('\n\n');
   r.sending = true;
   try {
    await a.link.request('turn/steer', {
     threadId:job.thread, expectedTurnId:r.turn,
     input:[{type:'text',text:reply,text_elements:[]}]
    });
    const line = job.log.find(l => l.id === r.messageId);
    if (line) line.reply = reply;
    if (job.room) {
     const root = this.job(job.round);
     root.steering ||= [];
     root.steering.push(reply);
    }
    a.requests = a.requests.filter(x => x !== r);
    this.save();
   } finally { r.sending = false; }
   return;
  }
  const result=r.kind==='question'?{answers:p.answers||{}}:{decision:p.allow===true?'accept':'decline'};
  const current=this.job(r.job);
  if(r.kind==='question' && current.room) {
    const reply=(r.questions||[]).map(q=>{
      const values=result.answers[q.id]?.answers;
      return Array.isArray(values) && values.length ? String(q.question||'')+'\nОтвет пользователя: '+values.join(', ') : '';
    }).filter(Boolean).join('\n\n');
    if(reply){
      const root=this.job(current.round);
      root.steering ||= [];
      root.steering.push(reply.slice(0,60000));
    }
  }
  a.link.send({id:r.id,result});
  manualEnd(this.job(r.job),r,p.allow===true?'approved':'denied');
  a.requests=a.requests.filter(x=>x!==r);
  this.save()
 }
}
Object.assign(Engine.prototype, require('./profiles').operations, require('./rooms'), require('./dispatch'), require('./library').operations, require('./controls').operations);
module.exports=Engine;
