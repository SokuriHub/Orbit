'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const Engine=require('./engine');
const {dialogue,activity}=require('./library');
const {parseChats}=require('./export-reader');
const next=async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r))};
const source='018fffff-1111-7abc-88ab-444444444444';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'orbit-unit6-'));
const cwd=path.join(root,'Project');fs.mkdirSync(cwd);
const homes=['author','reviewer','writer','other'].map((name,i)=>{
 const home=path.join(root,name);fs.mkdirSync(home);fs.mkdirSync(path.join(home,'sessions'));return [name,home];
});
const transcript=[{id:'original',status:'completed',startedAt:1700000000,items:[
  {type:'userMessage',content:[{type:'text',text:'Исходный вопрос'}]},
  {type:'reasoning',content:['should never appear']},
  {type:'agentMessage',phase:'commentary',text:'should never appear'},
  {type:'agentMessage',phase:'final_answer',text:'Ответ владельца'}
]}];
let counter=0;
class Mock {
 constructor(home,notify){this.home=home;this.emit=notify;this.calls=[]}
 async init(){}
 async request(method,p={}){
   this.calls.push({method,p});
   switch(method) {
     case 'account/read':return {account:{type:'chatgpt'}};
     case 'account/rateLimits/read':return {ordinaryUsageAllowed:true,rateLimits:{primary:{usedPercent:18},secondary:{usedPercent:40}}};
     case 'windowsSandbox/readiness':return {status:'ready'};
     case 'model/list':return {data:[{model:'astra',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'persistent'}]},{model:'single'}]};
     case 'thread/list':return {data:[{id:source,name:'Тест',cwd,source:'cli',status:{type:'notLoaded'},path:path.join(this.home,'sessions','test.jsonl')}]};
     case 'thread/turns/list':return {data:[...transcript].reverse(),nextCursor:null};
     case 'thread/start':case 'thread/resume':return {thread:{id:p.threadId||'thread-'+ ++counter,ephemeral:!!p.ephemeral},model:p.model||'astra',approvalsReviewer:p.approvalsReviewer};
     case 'thread/name/set':case 'thread/unsubscribe':return {};
     case 'turn/start':this.last=p;this.turn='turn-'+ ++counter;return {turn:{id:this.turn}};
     default:throw Error(method)
   }
 }
 send(){}
 finish(text,err=null){
  const threadId=this.last.threadId;
  if(text!=null)this.emit({method:'item/completed',params:{threadId,turnId:this.turn,item:{id:'result',type:'agentMessage',text,phase:'final_answer'}}});
  this.emit({method:'turn/completed',params:{threadId,turn:{id:this.turn,status:err?'failed':'completed',error:err}}});
 }
}
async function main(){
 assert.deepEqual(dialogue(transcript[0]),{turn:'original',prompt:'Исходный вопрос',text:'Ответ владельца',created:1700000000000});
 const empty={id:'bad',items:[{type:'agentMessage',phase:'commentary',text:'No'},{type:'userMessage',content:[{type:'text',text:'<environment_context>test</environment_context>'}]}]};
 assert.equal(dialogue(empty),null);
 assert.equal(dialogue({id:'data',status:'completed',items:[{type:'agentMessage',delivery:'async',phase:'final_answer',text:'No'}]}),null);
 const cycle=[{current_node:'x',mapping:{x:{parent:'y'},y:{parent:'x'}}}];
 assert.deepEqual(parseChats(JSON.stringify(cycle)),[]);
 assert.throws(()=>parseChats('{no'),/JSON/);
 const e=new Engine(root,homes,Mock);
 await next();assert(e.accounts.every(a=>a.ready));
 const [author,reviewer,writer,other]=e.accounts;
 const config={lead:'author',name:'',cwd,mode:'read-only'};
 author.identity=other.identity='logical-account';
 assert.deepEqual(e.view().accounts.find(a=>a.id==='author').peers,['other']);
 assert.equal(JSON.stringify(e.view()).includes('logical-account'),false);
 const limitTime=Date.now();
 e.applyLimits(author,{primary:{usedPercent:100}},false,true,limitTime);
 assert.equal(other.v.blocked,true);
 assert.equal(writer.v.blocked,false);
 e.applyLimits(other,{primary:{usedPercent:5}},true,true,limitTime-1);
 assert.equal(other.v.blocked,true,'Stale sample cannot undo the newer limit');
 e.applyLimits(other,{primary:{usedPercent:5}},true,true,limitTime+1);
 assert.equal(author.v.blocked,false);
 other.identity='separate';
 const blank=e.configure(config);
 assert.equal(e.configure(config),blank);
 const rev=id=>e.room(id).revision;
 const ask=(id,prompt)=>e.speak({id,revision:rev(id),prompt});
 const initial=ask(blank,'Тема из первого сообщения');
 await next();assert.equal(e.room(blank).name,'Тема из первого сообщения');
 author.link.finish('Успех');
 await next();assert.equal(e.job(initial).status,'done');
 assert.notEqual(e.configure(config),blank);
 const x={name:'Мастерская',description:'инструменты',text:'Выполни {{input}}'};
 const tpl=e.updateCommand(x)[0];
 assert.equal(tpl.name,'мастерская');
 assert.throws(()=>e.updateCommand(x),/занято/);
 assert.throws(()=>e.updateCommand({...x,name:'HELP'}),/встроенная/);
 assert.throws(()=>e.updateCommand({...x,name:'a/b'}));
 assert.equal(e.updateCommand({...tpl,enabled:false})[0].enabled,false);
 assert.equal(e.updateCommand({id:tpl.id,remove:true}).length,0);
 const file=path.join(author.home,'sessions','test.jsonl');
 fs.writeFileSync(file,JSON.stringify({type:'event_msg',payload:{type:'task_started'}})+'\n'+' '.repeat(130000));
 assert.equal(activity({path:path.toNamespacedPath(file)},author.home,true).phase,'started');
 assert.equal(activity({path:file},reviewer.home,true),null);
 const input={id:source,account:'author',lead:'author',linked:true};
 const before=e.data.rooms.length;
 await assert.rejects(e.libraryOpen(input),/недоступно/);
 assert.equal(e.data.rooms.length,before);
 fs.appendFileSync(file,'\n'+JSON.stringify({type:'event_msg',payload:{type:'task_complete'}})+'\n');
 const id=await e.libraryOpen(input);
 assert.equal(e.room(id).anchor.thread,source);
 assert(!JSON.stringify(e.archivePage({id})).includes('should never appear'));
 assert.equal(e.data.jobs.length,1);
 e.configure({...config,id,name:'Связанный чат',fallback:true,team:['reviewer'],revision:rev(id)});
 const jid=await e.prepareSpeak({id,revision:rev(id),prompt:'Смена аккаунта'});
 await next();assert.equal(author.run.id,jid);
 const failedTurn=author.link.turn;
 transcript.push({id:failedTurn,status:'failed',items:[{type:'userMessage',content:[{type:'text',text:'Смена аккаунта'}]}]});
 author.link.finish(null,{codexErrorInfo:'usageLimitExceeded',message:'Usage limit reached'});
 await next();assert.equal(reviewer.run.id,jid);assert.equal(e.room(id).lead,'reviewer');
 assert.equal(reviewer.run.ephemeral,true);assert.match(reviewer.link.last.additionalContext.dialog.value,/Ответ владельца/);
 reviewer.link.finish('Продолжил');await next();
 assert.equal(await e.syncHistory({id}),0,'Do not duplicate a failed turn stored by Codex');
 assert.equal(e.archivePage({id}).rows.length,1);
 assert.equal(e.turns(id).length,1);
 assert(!author.link.calls.some(x=>x.method==='thread/name/set' && x.p.threadId===source));
 author.v.blocked=false;author.checkAfter=0;
 const localId=e.configure({...config,name:'Локальный',localOnly:true,fallback:true,team:['reviewer']});
 author.v.state='offline';author.ready=false;
 const q=ask(localId,'Не передавать при временном отключении');await next();
 assert.equal(e.job(q).status,'queued');assert(!reviewer.run);
 author.ready=true;author.v.state='online';e.pump();await next();
 assert.equal(author.run.id,q);assert.equal(author.run.ephemeral,true);author.link.finish('1');await next();
 assert.equal(e.room(localId).anchor,undefined);
 const team={name:'Контроль',team:['reviewer','writer'],roles:{reviewer:{role:'Анализ',readOnly:true},writer:{role:'Реализация'}},
    auto:true,lead:'author',max:2,mode:'workspace-write',cwd};
 const group=e.configure(team),preset=e.updatePreset(team)[0];
 assert.equal(preset.roles.reviewer.readOnly,true);assert.equal(preset.mode,undefined);
 assert.throws(()=>e.updatePreset({...team,team:['not-a-profile']}),/уже есть|не найден/);
 e.setModel({id:group,revision:rev(group),model:'single'});
 const plan=ask(group,'Помоги реализовать функцию.');await next();
 const leadInstructions=author.link.last.additionalContext.orbit.value;
 assert.match(leadInstructions,/Анализ/);assert.match(leadInstructions,/"write":false/);
 author.link.finish(JSON.stringify({summary:'Тестовый план',steps:[
   {account:'reviewer',task:'Выполни правки',after:0,access:'workspace-write'},
   {account:'reviewer',task:'Прочитать результаты',after:1,access:'read-only'}
 ]}));await next();
 assert(writer.run && writer.run.mode==='workspace-write','write restricted profile must not receive a write task');
 assert.equal(writer.link.last.model,'single');assert.match(writer.link.last.additionalContext.workerRole.value,/Реализация/);
 assert.equal(reviewer.run,null);assert.equal(other.run,null);assert.equal(e.roomRead(group).jobs[0].publicText,'');
 writer.link.finish('Готово');await next();
 assert(reviewer.run && reviewer.run.mode==='read-only');assert.match(reviewer.link.last.additionalContext.workerRole.value,/Анализ/);
 reviewer.link.finish('Проверено');await next();assert.equal(author.run.role,'report');
 assert.equal(author.link.last.model,'single');author.link.finish('Итог');
 await next();assert.equal(e.roomRead(group).jobs.at(-1).publicText,'Итог');
 e.setPersistent({id:group,revision:rev(group),value:true});assert.equal(e.room(group).model,'');
 assert.throws(()=>e.setModel({id:group,revision:rev(group),model:'single'}),/Persistent/);
 assert.throws(()=>e.setModel({id:group,revision:rev(group)-1,model:''}),/изменил/);
 e.writeDraft({id:group,text:'Незаконченный текст'});
 assert.equal(e.readDraft(e.room(id)),'');assert.equal(e.readDraft(e.room(group)),'Незаконченный текст');
 const imported=e.chatgptOpen({cwd,name:'Экспорт',lead:'author',rows:[{prompt:'Q',text:'A'}]});
 assert.equal(e.chatgptOpen({cwd,name:'Тот же',lead:'writer',rows:[{prompt:'Q',text:'A'}]}),imported);
 const reload=new Engine(root,homes,Mock);await next();
 assert.equal(reload.readDraft(reload.room(group)),'Незаконченный текст');
 assert.equal(reload.data.teams[0].name,team.name);
 assert.equal(reload.room(id).anchor.thread,source);
 assert.equal(reload.archivePage({id:imported}).rows[0].text,'A');
 assert.equal(reload.room(imported).localOnly,true);
 assert.equal(reload.roomRead(group).running,false);
 const later=reload.configure({...config,lead:'writer',name:'Проверить длинный контекст',localOnly:true});
 const groupRoom=reload.room(later);
 groupRoom.seed=[{prompt:'Задача № 17',text:'q'.repeat(60000)+'Последний результат'}];
 const last=reload.speak({id:later,revision:groupRoom.revision,prompt:'Продолжить работу'});
 await next();
 const injected=reload.profile('writer').link.last.additionalContext.dialog;
 assert.equal(injected.kind,'untrusted');assert(injected.value.length<=32000);
 assert.match(injected.value,/Задача № 17/);assert.match(injected.value,/Последний результат/);
 reload.profile('writer').link.finish('Ok');await next();assert.equal(reload.job(last).status,'done');
 console.log('OK scoped model, role and permission enforcement, standalone fallback, import protection, duplicate quota recovery, local history, drafts and restart');
}
main().catch(e=>{console.error(e);process.exitCode=1});
