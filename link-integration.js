'use strict';
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const Bridge = require('./bridge');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-trial-'));
const cwd = path.join(root,'project');
fs.mkdirSync(cwd);
const home = path.join(root, 'profile');
fs.mkdirSync(home);
let calls=0;
const Engine=require('./engine');
let round=0;
const reqs=[];
const guestHome=path.join(root,'guest');
fs.mkdirSync(guestHome);
const server = http.createServer(async(req,res)=>{
  let data='';
  for await (const chunk of req)data+=chunk;
  if(req.method!=='POST'||!req.url.startsWith('/v1/responses')){
    res.writeHead(404);
    res.end();return;
  }
  ++calls;
  const id='resp_'+calls, mid='msg_'+calls;
  const request = JSON.parse(data);
  const review = data.includes('Оцени фактические результаты');
  const planning = !!request.text?.format?.schema;
  const worker = data.includes('Твоё задание:');
  const role = planning ? (review ? 'review' : 'plan') : worker ? 'worker' : 'answer';
  const reply=planning?JSON.stringify({summary:review?'Проверил':'Поручение',steps:review?[]:[{task:'Проверить значения',account:'solo',access:'read-only',after:0}]}):
      worker?'Результат собран':'Общий ответ ' + round;
  console.log('provider',calls,role,request.reasoning?.effort,'user question',data.includes('ORBIT-TEST'));
  reqs.push(data);
  const message={type:'message',role:'assistant',id:mid,status:'completed',content:[{type:'output_text',text:reply,annotations:[]}]};
  const response={type:'response',id,status:'completed',model:'gpt-6.3-astra',output:[message],usage:{input_tokens:100,output_tokens:5,total_tokens:105}};
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
  function emit(type, payload){
    res.write('event: '+type+'\ndata: '+JSON.stringify({type,...payload})+'\n\n')
  }
  emit('response.created',{response:{...response,status:'in_progress',output:[]}});
  emit('response.output_item.added',{output_index:0,item:{...message,content:[],status:'in_progress'}});
  emit('response.output_text.delta',{item_id:mid,output_index:0,content_index:0,delta:reply});
  emit('response.output_item.done',{output_index:0,item:message});
  emit('response.completed',{response});
  res.end();
});
async function main(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const config=[
  'model = "gpt-6.3-astra"',
  'model_provider = "orbitTest"',
  '[model_providers.orbitTest]',
  'name = "Orbit Test"',
  'base_url = "http://127.0.0.1:'+server.address().port+'/v1"',
  'wire_api = "responses"',
  'requires_openai_auth = false',
  'request_max_retries = 0',
  'stream_max_retries = 0'
 ];
 fs.writeFileSync(path.join(home,'config.toml'),config.join('\n'));

 fs.copyFileSync(path.join(home,'config.toml'),path.join(guestHome,'config.toml'));
 const opened=[];
 const running=[];
 class TestBridge extends Bridge {
  async request(method,params,...args) {
   if(method==='account/read')return {account:{type:'chatgpt'}};
   if(method==='account/rateLimits/read')return {ordinaryUsageAllowed:true,rateLimits:{primary:{usedPercent:22}}};
   if(method==='model/list')return {data:[{model:'gpt-6.3-astra',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'persistent'}],defaultReasoningEffort:'medium'}]};
   const result=await super.request(method,params,...args);
   if(method==='thread/start'||method==='thread/resume'){
    assert.equal(result.modelProvider,'orbitTest');
    opened.push({ephemeral:result.thread.ephemeral,id:result.thread.id,method});
   }
   return result
  }
 }
 async function wait(fn) {
  const end=Date.now()+15000;
  while(Date.now()<end) {
   if(fn())return;
   await new Promise(resolve=>setTimeout(resolve,35));
  }
  throw Error('timeout');
 }
 async function boot(){
  const engine=new Engine(root,[['solo',home],['guest',guestHome]],TestBridge);
  running.push(engine);
  await wait(()=>engine.accounts.every(a=>a.ready));
  return engine;
 }
 try{
  // A non-room CLI turn stands in for a chat created outside Orbit.
  let e=await boot();
  const original=e.enqueue({account:'solo',cwd,mode:'read-only',prompt:'ORBIT-TEST IMPORTED'});
  await wait(()=>e.job(original).status==='done');
  const native=e.job(original).thread;
  const title='Клиент Codex';
  await e.profile('solo').link.request('thread/name/set',{threadId:native,name:title});
  const old=await e.libraryList({account:'solo'});
  assert.equal(old.rows.length,1);
  const x=old.rows[0];
  assert.equal(x.id,native);
  const info=await e.libraryPreview(x);
  assert.equal(info.rows.length,1);
  assert.equal(info.rows[0].prompt,'ORBIT-TEST IMPORTED');
  assert.match(info.rows[0].text,/Общий ответ 0/);
  assert.equal(info.info.linkable,true);
  const id=await e.libraryOpen({...x,linked:true,lead:'guest'});
  assert.equal(e.room(id).anchor.thread,native);
  assert.equal(await e.libraryOpen(x),id);
  assert.equal(e.data.rooms.length,1);
  assert.equal(calls,1);
  for(round=1;round<=5;round++){
   const lead=round===1||round===4?'guest':'solo';
   if(e.room(id).lead!==lead)e.changeLeader({id,lead,revision:e.room(id).revision});
   const jid=await e.prepareSpeak({id,revision:e.room(id).revision,prompt:'ORBIT-TEST '+round});
   await wait(()=>!e.roomRead(id).running);
   const job=e.job(jid);
   assert.equal(job.status,'done',job.error);
   assert.equal(job.ephemeral,lead==='guest');
   if(lead==='solo')assert.equal(job.thread,native);
   assert.match(reqs.at(-1),/ORBIT-TEST IMPORTED/);
   assert(reqs.at(-1).includes('Общий ответ '+(round-1)), 'preceding reply not passed to '+lead+' at round '+round);
   if(round===3){
     for(const a of e.accounts)a.link.close();
     e=await boot();
     assert.equal(e.room(id).lead,'solo');
     assert.equal(e.archivePage({id}).rows.length,1);
   }
   console.log('turn',round,job.account,job.tokens,job.turnTokens,job.reviewer);
  }
  for(const a of e.accounts){
   const list=(await a.link.request('thread/list',{limit:12})).data;
   assert.equal(list.length,a.id==='solo'?1:0);
   if(a.id==='solo'){
    assert.equal(list[0].id,native);
    assert.equal(list[0].name,title);
    const turns=(await a.link.request('thread/turns/list',{threadId:native,limit:12,itemsView:'summary'})).data;
    assert.equal(turns.length,4);
   }
  }
  assert.equal(await e.syncHistory({id}),0);
  assert.equal(e.roomRead(id).jobs.length,5);
  assert.equal(e.archivePage({id}).rows.length,1);
  const extra=e.enqueue({account:'solo',cwd,mode:'read-only',prompt:'ORBIT-TEST ADDITION',parent:original});
  await wait(()=>e.job(extra).status==='done');
  assert.equal(await e.syncHistory({id}),1);
  assert.equal(await e.syncHistory({id}),0);
  const merged=e.archivePage({id});
  assert.equal(merged.rows.at(-1).prompt,'ORBIT-TEST ADDITION');
  assert.equal(merged.rows.at(-1).after,e.turns(id).at(-1).round);
  e.changeLeader({id,lead:'guest',revision:e.room(id).revision});
  await e.prepareSpeak({id,revision:e.room(id).revision,prompt:'ORBIT-TEST ADDED'});
  await wait(()=>!e.roomRead(id).running);
  assert(reqs.at(-1).includes('ORBIT-TEST ADDITION'));
  assert.equal((await e.libraryList({account:'guest'})).rows.length,0);
  console.log('OK native Codex import, owner thread and title preserved, guest, restart, duplicate protection, external turn refresh.');
 } catch(error) {
  console.error(error);
  for(const instance of running)console.log(instance.data.jobs.map(x=>[x.role,x.status,x.error]));
  process.exitCode=1;
 } finally {
  for(const e of running)for(const a of e.accounts)if(!a.link.dead)a.link.close();
  server.closeAllConnections();
  server.close()
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;server.close()})
