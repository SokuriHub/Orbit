'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),zlib=require('node:zlib');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
// Everything below runs in a disposable copy. The mock never starts a Codex process.
class Mock {
 constructor(home,notify){this.emit=notify;this.home=home;this.id=require('node:path').basename(home);this.n=0}
 async init(){}
 close(){}
 async request(m,p) {
   const main='018fffff-1111-7abc-88ab-111111111111';
   const old='018fffff-1111-7abc-88ab-222222222222';
   const archived='018fffff-1111-7abc-88ab-333333333333';
   const title='Разработка игры';
   const data=[{id:main,name:title,updatedAt:1798770501},{id:old,name:'Редактор диалогов',updatedAt:1798766901}];
   if(m==='thread/list') {
     if(this.id!=='Account-1')return {data:[]};
     const rows=(p.archived?[{id:archived,name:'Старый проект',updatedAt:1798770101}]:data)
       .filter(t=>!p.includedThreadIds||p.includedThreadIds.includes(t.id))
       .map(t=>({...t,cwd:__dirname,ephemeral:false,status:{type:'notLoaded'},source:'vscode',model:'test-1'}));
     if(rows.length>1 && p.limit===80)return {data:rows.slice(p.cursor?1:0,p.cursor?2:1),nextCursor:p.cursor?null:'next'};
     return {data:rows};
   }
   if(m==='thread/turns/list') {
     const turns=Array.from({length:p.threadId===main?40:1},(_,n)=>({
       id:'old'+n,startedAt:1798766412+n,status:'completed',items:[
         {type:'userMessage',content:[{type:'text',text:n===39?'Какие проверки мы уже сделали?':n===38?'Давай проверим обновление игры':'Тест '+n}]},
         {type:'reasoning',summary:['SECRET_A'],content:['SECRET_B']},
         {type:'commandExecution',command:'SECRET_CMD'},
         {type:'agentMessage',id:'message-not-shown',phase:'commentary',text:'SECRET_UPDATE'},
         {type:'agentMessage',id:'answer'+n,phase:'final_answer',text:n===39?
           '## Проверки игры\n\nПрошли **три сценария**. Результаты собраны в таблице.\n\n| Сценарий | Результат |\n| --- | --- |\n| Первый вход | Готово |\n| Получение награды | Готово |\n| Повторный запуск | Готово |\n\nОсталось проверить управление на телефоне.':
           'Ответ '+n}
       ]
     })).reverse();
     const index=Number(p.cursor||0);
     return {data:turns.slice(index,index+p.limit),nextCursor:index+p.limit<turns.length?String(index+p.limit):null};
   }
   if(m==='account/read')return {account:{type:'chatgpt',planType:'plus'}};
   if(m==='windowsSandbox/readiness')return {status:this.id==='Account-3'?'notConfigured':'ready'};
   if(m==='account/rateLimits/read')return {ordinaryUsageAllowed:true,rateLimits:{primary:{usedPercent:this.id==='Account-1'?62:12},secondary:{usedPercent:36}}};
   if(m==='model/list')return {data:[{model:'test-1',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'persistent'}],defaultReasoningEffort:'medium'},{model:'test-2',supportedReasoningEfforts:[]}]};
   if(m==='thread/start'||m==='thread/resume')return {thread:{id:p.threadId||'session'+(++this.n),ephemeral:!!p.ephemeral},model:p.model||'test-1',approvalsReviewer:p.approvalsReviewer};
   if(m==='turn/start'){
     const threadId=p.threadId,id='turn'+(++this.n),goal=p.input[0].text;
     const reply=goal==='Проверь инвентарь'?'Проверил **инвентарь**. Ошибок нет.':goal==='Лимит'?'Резерв сработал':'Всё готово';
     setTimeout(()=>{
       if(this.id==='Account-1'&& goal==='Лимит'){
         this.emit({method:'turn/completed',params:{threadId,turn:{id,status:'failed',error:{codexErrorInfo:'usageLimitExceeded',message:'Usage limit reached'}}}});
         return;
       }
       this.emit({method:'item/completed',params:{threadId,turnId:id,item:{id:'log1',type:'reasoning',summary:['SECRET_1']}}});
       this.emit({method:'item/completed',params:{threadId,turnId:id,item:{id:'log2',type:'agentMessage',phase:'commentary',text:'SECRET_2'}}});
       this.emit({method:'item/completed',params:{threadId,turnId:id,item:{id:'log3',type:'agentMessage',phase:'final_answer',text:reply}}});
       this.emit({method:'turn/completed',params:{threadId,turn:{id,status:'completed'}}});
     },110);
     return {turn:{id}};
   }
   if(m==='thread/unsubscribe'||m==='thread/name/set')return {};
   throw Error('Unexpected request '+m);
 }
}
function sampleExport() {
 const message=(role,text,info={})=>({author:{role},content:{content_type:'text',parts:[text]},...info});
 return [{id:'018fffff-1111-7abc-88ab-444444444444',title:'Проект в ChatGPT',current_node:'answer',mapping:{
   sys:{parent:null,message:message('system','SECRET_SYS')},
   start:{parent:'sys',message:message('user','Наш план')},
   rejectedBranch:{parent:'start',message:message('assistant','SECRET_OTHER')},
   work:{parent:'start',message:message('assistant','SECRET_LOG',{channel:'analysis'})},
   tool:{parent:'work',message:message('tool','SECRET_ACTION')},
   hidden:{parent:'tool',message:message('assistant','SECRET_B',{metadata:{is_visually_hidden_from_conversation:true}})},
   answer:{parent:'hidden',message:message('assistant','## Итоги\n\n**Экспорт** загружен. Список задач:\n\n1. Проверка\n2. Повторный запуск\n\n~~~js\nconst a = 1 < 2;\n~~~\n<img src=x onerror=alert(1)> [ссылка](javascript:alert)\n<oai-mem-citation>SECRET_C</oai-mem-citation>',{channel:'final'})}
 }},{id:'00',title:'Второй диалог',current_node:'x',mapping:{x:{parent:null,message:message('user','НЕ ИМПОРТИРУЕМ')}}}];
}
function zip(name,text) {
 const file=Buffer.from(text),filename=Buffer.from(name),data=zlib.deflateRawSync(file);
 const head=Buffer.alloc(30),dir=Buffer.alloc(46),end=Buffer.alloc(22);
 head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(8,8);
 head.writeUInt32LE(zlib.crc32(file),14);head.writeUInt32LE(data.length,18);
 head.writeUInt32LE(file.length,22);head.writeUInt16LE(filename.length,26);
 dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(20,4);head.copy(dir,6,4,30);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
 end.writeUInt32LE(dir.length+filename.length,12);end.writeUInt32LE(head.length+filename.length+data.length,16);
 return Buffer.concat([head,filename,data,dir,filename,end]);
}

async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'orbit-view6-'));
 for(const f of ["server.js","runtime.js","profiles.js","bridge.js","engine.js","approvals.js","rooms.js","capacity.js","dispatch.js","persistence.js","chats.js","chats.css","index.html","ui.js","ui.css","mark.svg","controls.js","library.js","catalog.js","commands.js","shelf.js","markdown.js","export-reader.js"])fs.copyFileSync(f,path.join(dir,f));
 fs.writeFileSync(path.join(dir,'bridge.js'),'module.exports='+Mock.toString());
 const fixture=path.join(dir,'project');
 fs.mkdirSync(fixture);
 for(let n=1;n<=3;n++)fs.mkdirSync(path.join(dir,'Codex-CMD','Account-'+n),{recursive:true});
 fs.writeFileSync(path.join(dir,'preferences.json'),JSON.stringify({cwd:fixture,size:16,panel:'#101012',accent:'#f3a5db'}));
 const s=cp.spawn(process.execPath,['server.js','--test-ui'],{env:{...process.env,LOCALAPPDATA:dir,USERPROFILE:dir},cwd:dir,windowsHide:true,stdio:['ignore','pipe','inherit']});
 const url=await new Promise(r=>s.stdout.once('data',d=>r(d.toString().trim())));
 let browser,page;
 const shot=async n=>page.screenshot({path:path.join(os.tmpdir(),'orbit-'+n+'.png')});
 try{
  browser=await chromium.launch({channel:'msedge',headless:true,env:process.env});
  page=await browser.newPage({viewport:{width:1440,height:910}});page.setDefaultTimeout(7500);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  const click=async selector=>page.locator(selector).first().click();
  const act=async k=>click('[data-act="'+k+'"]:visible');
  const has=async (q,t)=>page.locator(q).filter({hasText:t}).first().waitFor({state:'visible'});
  const send=async message=>{await page.fill('#chatText',message);await page.locator('#chatText').press('Enter')};
  const get=selector=>page.innerText(selector);
  const snapshot=()=>JSON.parse(fs.readFileSync(path.join(dir,'orbit.json'),'utf8'));
  const close=()=>click('#modal [data-act="close"]');
  await page.goto(url);await page.waitForSelector('.roomList');
  await page.keyboard.press('Control+o');await has('#libNote','Найдено');
  assert.equal(await page.locator('.libItem').count(),2);
  await page.check('#libArchived');await has('.libItem','Старый проект');
  await act('lib-item');await has('#libSample','Ответ 0');assert.equal(await page.locator('#libLink').count(),0);
  await page.uncheck('#libArchived');await has('.libItem','Редактор диалогов');
  await page.fill('#libQuery','Разработка');await act('lib-item');await has('#libSample','Результаты собраны');
  assert.equal(await page.locator('#libSample .sampleTurn').count(),24);
  assert.doesNotMatch(await get('#libSample'),/SECRET/);await shot('library');
  await act('lib-earlier');await has('#libSample','Тест 0');assert.equal(await page.locator('#libSample .sampleTurn').count(),40);
  await page.selectOption('#libLead','Account-2');assert(await page.isChecked('#libLink'));
  await act('lib-use');await has('#roomHead','Account-2');await has('#conversation','Результаты собраны');
  assert.equal(snapshot().jobs.length,0);assert.equal(snapshot().rooms.length,1);
  assert.equal(await page.locator('.archiveTurn').count(),32);
  assert.equal(await page.locator('#conversation table').count(),1);
  await act('room-earlier');await has('#conversation','Тест 0');
  await page.keyboard.press('Control+o');await has('#libNote','Найдено');
  await page.fill('#libQuery','018fffff-1111-7abc-88ab-111111111111');await act('lib-item');
  await page.waitForSelector('#modal',{state:'hidden'});assert.equal(snapshot().rooms.length,1);
  await send('/account Account-1');await has('#roomHead','Account-1');
  await send('/model test-2');await has('#roomModel','test-2');
  await send('/persistent on');await page.waitForSelector('#persistent[aria-pressed=true]');await has('#roomModel','Авто');
  await send('/persistent off');await page.waitForSelector('#persistent[aria-pressed=false]');
  await send('/permissions manual');await page.waitForSelector('#reviewMode[aria-pressed=false]');
  await send('/permissions auto');await page.waitForSelector('#reviewMode[aria-pressed=true]');
  await send('/pause');await has('#roomHead','Продолжить чат');
  await send('/resume');await page.waitForFunction(()=>!document.querySelector('#roomHead').innerText.includes('Продолжить чат'));
  assert.equal(snapshot().jobs.length,0);
  await page.fill('#chatText','Тестовый черновик');
  await page.waitForTimeout(430);await page.reload();await page.waitForFunction(()=>document.querySelector('#chatText').value==='Тестовый черновик');
  await page.fill('#chatText','/');await page.waitForSelector('#palette button');
  await page.keyboard.press('ArrowDown');await page.keyboard.press('Tab');assert.equal(await page.inputValue('#chatText'),'/model ');
  await page.fill('#chatText','/');await page.keyboard.press('Escape');assert(await page.isHidden('#palette'));await page.fill('#chatText','');
  await act('cmd-manage');await act('cmd-edit');
  await page.fill('#commandName','/account');await page.fill('#commandDesc','Проверить файлы');
  await page.fill('#commandText','Проверь {{input}}');await act('cmd-save');await has('#err','встроенная');
  await page.fill('#commandName','/проверка');await act('cmd-save');await has('#modal','/проверка');
  await act('cmd-toggle');await has('.templateLine','Выключена');
  await act('cmd-toggle');await has('.templateLine','Включена');
  await close();await page.reload();await page.waitForSelector('#chatText');
  await send('/проверка инвентарь');await page.waitForFunction(()=>document.querySelector('#chatText').value==='Проверь инвентарь');
  assert.equal(snapshot().jobs.length,0);await page.keyboard.press('Enter');await has('#conversation','Ошибок нет');
  assert.equal(snapshot().jobs.length,1);assert.doesNotMatch(await get('#conversation'),/SECRET/);
  await send('/status');await has('#modal','Статус чата');await close();
  await send('/team');await page.waitForSelector('#flow');
  await page.selectOption('#flow','auto');await page.check('.member[value="Account-2"]');
  await page.locator('.memberRow').filter({hasText:'Account-2'}).locator('.memberRole').fill('Проверяет интерфейс');
  await page.locator('.memberRow').filter({hasText:'Account-2'}).locator('.memberRead').check();
  await page.fill('#presetName','Разработка');await act('room-preset-save');await has('#presetFeedback','сохранены');
  await act('room-none');await page.selectOption('#teamPreset','');await page.selectOption('#teamPreset',{label:'Разработка'});
  assert.equal(await page.locator('.member:checked').count(),2);
  await shot('team');
  await act('room-save');await has('#roomHead','Команда · 2');
  assert.equal(snapshot().rooms[0].roles['Account-2'].readOnly,true);
  await click('#roomHead [data-act=room-edit]');await page.selectOption('#flow','solo');await page.check('#soloReserve');
  await act('room-save');await has('#roomHead','Резерв · 1');
  await send('Лимит');await has('#conversation','Резерв сработал');await has('#roomHead','Account-2');
  assert.equal(snapshot().jobs.at(-1).attempts.length,1);
  assert.equal(snapshot().jobs.at(-1).ephemeral,true);
  assert.equal(snapshot().rooms[0].anchor.account,'Account-1');
  await page.waitForTimeout(100);
  await page.locator('#conversation').evaluate(x=>{x.scrollTop=x.scrollHeight});await shot('clean');
  await page.fill('#chatText','/');await shot('menu');await page.keyboard.press('Escape');await page.fill('#chatText','');
  console.log('OK search, archive, pagination, return to room, model, slash, commands, drafts, saved team, quota failover');

  for(const zipped of [true,false]){
   await page.keyboard.press('Control+o');await page.waitForSelector('#libFile',{state:'attached'});
   const exported=JSON.stringify(sampleExport());
   const file=zipped?{name:'history.zip',mimeType:'application/zip',buffer:zip('data/conversations-001.json',exported)}:
    {name:'conversations.json',mimeType:'application/json',buffer:Buffer.from(exported)};
   await page.setInputFiles('#libFile',file);await has('.libItem','Проект в ChatGPT');
   await page.locator('.libItem').filter({hasText:'Проект в ChatGPT'}).click();await has('#libSample','Экспорт');
   assert.doesNotMatch(await get('#libSample'),/SECRET/);assert.equal(await page.locator('#libSample img,#libSample a').count(),0);
   assert.equal(await page.locator('#libSample .snippet pre').count(),1);
   await act('lib-use');await page.waitForSelector('#modal',{state:'hidden'});await has('#roomHead','Проект в ChatGPT');
   assert.equal(snapshot().rooms.length,2);
   assert.equal(snapshot().jobs.length,2);
  }
  assert.equal(snapshot().rooms.at(-1).localOnly,true);
  const local=fs.readFileSync(path.join(dir,'library',snapshot().rooms.at(-1).id+'.json'),'utf8');
  assert.doesNotMatch(local,/SECRET|НЕ ИМПОРТИРУЕМ/);
  assert.match(local,/Экспорт/);
  await send('Продолжай');await has('#conversation','Всё готово');
  assert.equal(snapshot().jobs.at(-1).ephemeral,true);
  assert(!snapshot().rooms.at(-1).anchor);
  for(const [w,h] of [[1440,940],[1280,720],[1024,728],[874,845],[450,880],[390,680]]){
    await page.setViewportSize({width:w,height:h});
    const sizes=await page.evaluate(()=>['#rooms','#conversation','#chatBox','#roomHead','#belowComposer'].map(s=>{
      const el=document.querySelector(s);return [s,el.scrollWidth,el.clientWidth,el.getBoundingClientRect().bottom];
    }));
    assert(sizes.every(([s,width,client,bottom])=>width<=client+3 && bottom<=h+1),JSON.stringify({w,h,sizes}));
    if(w===450)await shot('narrow');
  }
  assert.deepEqual(errors,[]);
  console.log('OK ZIP + JSON, only current visible branch, deduplication, Markdown and local-only mode, mobile widths');
 }catch(e){if(page){await shot('extended-fail');console.log('Error label:',await page.locator('#err').textContent({timeout:300}).catch(()=>''))}throw e}
 finally{await browser?.close();s.kill()}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={zip,sampleExport};
