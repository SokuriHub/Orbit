'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const Engine=require('./engine');
const {codexSnapshot,updateLimits,periods,availableBalance,selectProfile,supportReason}=require('./capacity');
const {ownerKey}=require('./profiles');

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const period=(windowDurationMins,usedPercent)=>({windowDurationMins,usedPercent});
const paid={limitId:'codex',planType:'plus',primary:period(300,50),secondary:period(10080,20)};
const free={limitId:'codex',planType:'free',primary:period(43200,0),secondary:null};
const result=(snapshot,accountId='pool')=>({ordinaryUsageAllowed:true,accountId,
  rateLimits:paid,rateLimitsByLimitId:{codex:snapshot,other:{limitId:'other',primary:period(15,100)}}});
function quotas(){
 const a={v:{},loginPlan:'plus'};
 updateLimits(a,paid,true,true);
 assert.equal(a.v.plan,'plus');
 updateLimits(a,codexSnapshot(result(free)),true,true);
 assert.equal(a.v.plan,'free');
 assert.equal(a.v.planSource,'limits');
 assert.deepEqual(periods(a.v),[{minutes:43200,remainingPct:100}]);
 assert.equal(availableBalance(a.v),100);
 updateLimits(a,{limitId:'other',primary:period(60,100)},false,false);
 assert.equal(a.v.blocked,false);
 assert.equal(codexSnapshot({rateLimits:{limitId:'other'}}),null);
 updateLimits(a,{primary:{usedPercent:22}},undefined,false);
 assert.deepEqual(periods(a.v),[{minutes:43200,remainingPct:78}]);
 updateLimits(a,{primary:period(300,100),planType:'plus'},false,true);
 assert.equal(a.v.blocked,true);
 updateLimits(a,free,undefined,false);
 assert.equal(a.v.blocked,true);
 updateLimits(a,free,true,true);
 assert.equal(a.v.blocked,false);
 updateLimits(a,{planType:'free',secondary:period(1440,null)},true,true);
 assert.deepEqual(periods(a.v),[{minutes:1440,remainingPct:null}]);
 assert.equal(availableBalance(a.v),-1);
 updateLimits(a,{planType:'free',primary:{usedPercent:-1},secondary:null},true,true);
 assert.deepEqual(periods(a.v),[]);
 updateLimits(a,{},true,true);
 assert.equal(a.v.planSource,'login');
 updateLimits(a,{planType:'go',primary:period(15,25)},true,true);
 assert.equal(a.v.plan,'go');
 assert.deepEqual(periods(a.v),[{minutes:15,remainingPct:75}]);
 updateLimits(a,{planType:'free',spendControlReached:true},true,true);
 assert.equal(a.v.blocked,true);
 updateLimits(a,{planType:'plus',rateLimitReachedType:'other'},true,true);
 assert.equal(a.v.blocked,true);
 console.log('OK free, paid, dynamic durations, absent windows, sparse updates, authoritative plan, spend control');
}
const user=(name,workspaceName='')=>({account:{type:'chatgpt',planType:'plus',email:name+'@example.invalid',workspaceName}});
let person='first', workspace='',fail=false,sequence=0;
const seen=[];
class Mock {
 constructor(home,notify){this.home=path.basename(home);this.notify=notify;this.calls=[];seen.push(this)}
 close(){this.dead=true;this.notify({method:'offline'})}
 async init(){}
 async request(method,p={}){
  this.calls.push({method,p});
  const name=this.home==='desktop'?person:this.home;
  switch(method){
   case 'account/read':return name?user(name,this.home==='desktop'?workspace:''):{account:null};
   case 'account/rateLimits/read':
    if(fail)throw Error('offline');
    return result(name==='first'?free:paid,name+':'+(this.home==='desktop'?workspace:''));
   case 'model/list':return {data:[{model:name+'-model',isDefault:true}]};
   case 'windowsSandbox/readiness':return {status:'ready'};
   case 'thread/list':return {data:[]};
   case 'thread/start':case 'thread/resume':return {thread:{id:p.threadId||'thread-'+ ++sequence,ephemeral:p.ephemeral},model:name+'-model'};
   case 'turn/start':this.thread=p.threadId;this.turn='turn-'+ ++sequence;return {turn:{id:this.turn}};
   case 'thread/name/set':case 'thread/unsubscribe':return {};
   default:throw Error('Unexpected '+method);
  }
 }
 finish(){this.notify({method:'turn/completed',params:{threadId:this.thread,turn:{id:this.turn,status:'completed'}}})}
}
async function desktop(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'orbit-identity-'));
 const homes=[['Default','desktop'],['Personal','first'],['Work','second']].map(([id,f])=>{
  const home=path.join(dir,f);fs.mkdirSync(home);return [id,home];
 });
 const marker=path.join(homes[0][1],'auth.json');
 fs.writeFileSync(marker,'fixture');
 const e=new Engine(dir,homes,Mock);
 const [d,one,two]=e.accounts;
 await Promise.all(e.accounts.map(a=>a.connecting));
 const refresh=async()=>{await e.inspectDesktop();await tick();await d.connecting;await tick()};
 assert.equal(d.v.plan,'free');
 assert.equal(d.v.name.startsWith('Codex Desktop'),true);
 assert.deepEqual(e.view().accounts[0].peers,['Personal']);
 const label='Личный';
 e.renameProfile({account:d.id,name:label,loginVersion:d.v.loginVersion});
 assert.equal(one.v.name,label);
 assert.equal(d.v.alias,label);
 const firstLogin=d.v.loginVersion;
 const room=e.configure({cwd:dir,lead:d.id,auto:false,name:'Test'});
 const speak=prompt=>e.speak({id:room,revision:e.room(room).revision,prompt});
 const first=speak('hello');
 await tick();assert.equal(e.job(first).ephemeral,false);
 d.link.finish();await tick();
 const anchor=e.room(room).anchor.thread;
 const old=d.link;
 fs.writeFileSync(marker,'fixture refreshed');
 await refresh();
 assert.equal(d.v.alias,label);
 assert.equal(e.desktopMismatch(e.room(room)),false);
 assert.equal(d.v.changedAt,0);
 assert.throws(()=>e.renameProfile({account:d.id,name:'old window',loginVersion:firstLogin}),/Вход изменился/);
 const loginVersion=d.v.loginVersion;
 e.holdRoom({id:room,value:true,revision:e.room(room).revision});
 const queued=speak('held');
 person='second';
 fs.writeFileSync(marker,'fixture switched again');
 await refresh();
 assert.equal(d.v.alias,'');
 assert.equal(d.v.plan,'plus');
 assert(d.v.changedAt);
 assert.deepEqual(e.view().accounts[0].peers,['Work']);
 assert(e.roomRead(room).desktopMismatch);
 assert.equal(one.v.name,label);
 assert.equal(one.v.plan,'free');
 assert.equal(two.v.plan,'plus');
 assert(!JSON.stringify(e.view()).includes(d.owner));
 assert(!JSON.stringify(e.view()).includes('first@example.invalid'));
 assert(!JSON.stringify(e.roomRead(room)).includes(d.binding));
 old.notify({method:'account/rateLimits/updated',params:{rateLimits:free}});
 assert.equal(d.v.plan,'plus');
 d.link.notify({method:'account/rateLimits/updated',params:{accountId:'other',rateLimits:free}});
 assert.equal(d.v.plan,'plus');
 e.holdRoom({id:room,value:false,revision:e.room(room).revision});
 await tick();
 assert.equal(e.job(queued).status,'queued');
 assert.match(supportReason(d,e.job(queued)),/другой аккаунт/);
 assert.throws(()=>e.changeLeader({id:room,revision:e.room(room).revision,lead:d.id,loginVersion}),/Вход изменился/);
 e.changeLeader({id:room,revision:e.room(room).revision,lead:d.id,loginVersion:d.v.loginVersion});
 await tick();
 assert.equal(e.job(queued).status,'running');
 assert.equal(e.job(queued).ephemeral,true);
 assert.equal(e.room(room).anchor.thread,anchor);
 assert(!d.link.calls.find(c=>c.method==='thread/resume'));
 const active=d.link;
 person='first';fs.writeFileSync(marker,'active - changed');
 await e.inspectDesktop();
 assert(d.pendingSwitch);
 assert.equal(e.view().accounts[0].limits,undefined);
 assert.equal(d.link,active);
 active.finish();await refresh();
 assert.equal(d.v.alias,label);
 assert.equal(d.v.plan,'free');
 assert.equal(e.job(queued).status,'done');
 assert.throws(()=>speak('wrong login'),/сменился аккаунт/);
 e.changeLeader({id:room,revision:e.room(room).revision,lead:d.id});
 const resumed=speak('back');
 await tick();
 assert.equal(e.job(resumed).thread,anchor);
 d.link.finish();await tick();
 one.link.notify({method:'account/rateLimits/updated',params:{rateLimits:{limitId:'codex',primary:{usedPercent:100}}}});
 assert(d.v.blocked&&one.v.blocked);
 fail=true;await e.refresh(d);
 assert.equal(d.v.plan,'free');assert(d.v.limitError);
 assert(d.v.blocked);
 fail=false;
 await e.refresh(d);
 assert(!d.v.blocked&&!one.v.blocked);
 person='second';
 await e.inspectDesktop(true);await refresh();
 assert.equal(d.v.alias,'');assert.equal(d.v.plan,'plus');
 workspace='changed';
 await e.inspectDesktop(true);await refresh();
 assert.deepEqual(e.view().accounts[0].peers,[]);
 person='';await e.inspectDesktop(true);await refresh();
 assert.equal(d.v.state,'login');assert.equal(d.v.plan,'');assert.equal(d.v.limits,null);
 assert(!d.ready);assert.equal(d.v.user,'');
 person='first';workspace='';
 await e.inspectDesktop(true);await refresh();
 assert.equal(d.v.name,'Codex Desktop · '+label);
 const team=e.configure({cwd:dir,lead:one.id,auto:true,team:[one.id,two.id]});
 const job={role:'work',room:team,round:first,account:'missing'};
 const stub={accounts:e.accounts,room:()=>e.room(team),job:()=>({team:[one.id,two.id]})};
 assert.equal(selectProfile(stub,job),two);
 assert.equal(selectProfile(stub,{...job,account:one.id}),one);
 const saved=JSON.parse(fs.readFileSync(e.file));
 saved.labels.Default='Wrong';
 delete saved.desktopOwner;
 for(const r of saved.rooms){delete r.desktopOwner;if(r.anchor)delete r.anchor.desktopOwner}
 fs.writeFileSync(e.file,JSON.stringify(saved));
 const e2=new Engine(dir,homes,Mock);
 await Promise.all(e2.accounts.map(a=>a.connecting));
 assert(e2.roomRead(room).desktopMismatch);
 assert(e2.roomRead(room).unverifiedDesktop);
 assert.equal(e2.profile('Default').v.alias,label);
 assert.equal(ownerKey(user('first')),ownerKey(user('FIRST')));
 console.log('OK Desktop login, aliases, peers, stale events, history consent, token refresh, busy switch, logout, restart');
}
quotas();
desktop().catch(err=>{console.error(err);process.exitCode=1});
