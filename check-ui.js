const {chromium}=require('playwright'),cp=require('node:child_process'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'orbit-view-'));
 for(const f of ['server.js','runtime.js','profiles.js','bridge.js','engine.js','approvals.js','rooms.js','capacity.js','dispatch.js','persistence.js','chats.js','chats.css','index.html','ui.js','ui.css','mark.svg','controls.js','library.js','catalog.js','commands.js','shelf.js','markdown.js','export-reader.js'])fs.copyFileSync(f,path.join(dir,f));
 const fake=!process.argv.includes('--real-profiles');
 if(fake) {
  for(let n=1;n<=3;n++)fs.mkdirSync(path.join(dir,'Codex-CMD','Account-'+n),{recursive:true});
  fs.mkdirSync(path.join(dir,'.codex'));
 }
 if(fake)fs.writeFileSync(path.join(dir,'bridge.js'),`module.exports=class {
 constructor(home,notify){this.emit=notify;this.id=require('node:path').basename(home);
 if(this.id==='.codex')this.id=require('fs').existsSync(require('path').join(home,'auth.json'))?'Account-3':'desk'}
 async init(){}
 close(){}
 async request(m,p){
 if(m==='account/read')return {account:{type:'chatgpt',email:this.id+'@example.invalid',planType:'plus'}};
 if(m==='thread/list')return {data:[]};
 if(m==='windowsSandbox/readiness')return {status:'ready'};
 if(m==='model/list')return {data:[{model:'gpt-6.3-astra',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'persistent'}],defaultReasoningEffort:'medium'}]};
 if(m==='account/rateLimits/read'&&this.id==='Account-3')return {accountId:this.id,ordinaryUsageAllowed:true,
  rateLimitsByLimitId:{codex:{planType:'free',primary:{windowDurationMins:43200,usedPercent:0},secondary:null}}};
 if(m==='account/rateLimits/read')return {accountId:this.id,ordinaryUsageAllowed:true,rateLimits:{planType:'plus',primary:{windowDurationMins:300,usedPercent:35},secondary:{windowDurationMins:10080,usedPercent:27}}};
 if(m==='thread/start'||m==='thread/resume')return {thread:{id:p.threadId||'test'},model:'mock',approvalsReviewer:p.approvalsReviewer};
 if(m==='turn/steer'){
   if(!p.input[0].text.includes('Продолжить сейчас'))throw Error('Incorrect reply');
   this.emit({method:'item/completed',params:{threadId:'test',item:{type:'agentMessage',id:'result',text:'Ответ получен',phase:'final_answer'}}});
   this.emit({method:'turn/completed',params:{threadId:'test',turn:{id:'question',status:'completed'}}});
   return {turnId:'question'};
 }
 if(m==='turn/start'){
 if(p.input[0].text==='Задать вопрос'){
  setTimeout(()=>{
   for(const item of [
     {type:'agentMessage',id:'async-question',delivery:'async',phase:'final_answer',text:'Как поступить?',questions:[{title:'Как поступить?',options:['Подождать','Продолжить сейчас']}]},
     {type:'agentMessage',id:'other',phase:'commentary',text:'Дополнительное сообщение'}
   ])this.emit({method:'item/completed',params:{threadId:'test',item}})
  },120);
  return {turn:{id:'question'}}
 }
 const review={threadId:p.threadId,turnId:'ok',reviewId:'r-1',action:{type:'command'},startedAtMs:100,completedAtMs:250,review:{status:'approved',rationale:'Local read'}};
 setTimeout(()=>{
  this.emit({method:'item/autoApprovalReview/completed',params:review});
  this.emit({method:'guardianWarning',params:{threadId:p.threadId,message:'Automatic approval review approved (risk: low, authorization: high): Local read'}});
 },42);
 const text=p.additionalContext?.results&&p.outputSchema?JSON.stringify({summary:'Проверено',steps:[]}):p.outputSchema?JSON.stringify({summary:'Проверка двух этапов',steps:[{task:'Проверка',account:'Account-1',after:0},{task:'Вторая задача',account:'Account-2',after:1}]}):'**Проверка** <img src=x onerror=alert(1)>';
 setTimeout(()=>{this.emit({method:'item/completed',params:{threadId:'test',item:{type:'agentMessage',id:'msg',text}}});this.emit({method:'turn/completed',params:{threadId:'test',turn:{id:'ok',status:'completed'}}})},150);
 return {turn:{id:'ok'}}
 }
 }
 }`);
 const s=cp.spawn(process.execPath,['server.js','--test-ui'],{env:fake?{...process.env,LOCALAPPDATA:dir,USERPROFILE:dir}:process.env,cwd:dir,windowsHide:true,stdio:['ignore','pipe','inherit']});
 const url=await new Promise(r=>s.stdout.once('data',d=>r(d.toString().trim())));
 const browser=await chromium.launch({channel:'msedge',headless:true,env:process.env});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:910}});page.setDefaultTimeout(12000);
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 await page.goto(url);await page.waitForSelector('.roomList');await page.click('nav [data-id=grid]');await page.waitForSelector('.card');await page.waitForTimeout(fake?500:5400);
 if(fake){
  const free=page.locator('.card[data-id="Account-3"]');
  const desktop=page.locator('.card[data-id="Default"]');
  assert.equal(await free.locator('.meter').count(),1);
  assert.match(await free.innerText(),/Free/);
  assert.match(await free.innerText(),/30 дн\./);
  assert.match(await free.innerText(),/100%/);
  assert.doesNotMatch(await free.innerText(),/5 ч|Неделя/);
  assert.match(await desktop.innerText(),/Codex Desktop/);
  assert.equal(await desktop.locator('.meter').count(),2);
  await page.selectOption('#profileKind','free-plan');
  assert.equal(await page.locator('.card').count(),1);
  await page.selectOption('#profileKind','desktop');
  assert.equal(await desktop.count(),1);
  await page.selectOption('#profileKind','all');
  await free.locator('[data-act=info]').click();
  assert.equal(await page.locator('#modal .meter').count(),1);
  await page.fill('#name','Account-3 · Личный');
  await page.click('#modal [data-act=rename]');
  await page.waitForFunction(()=>document.querySelector('.card[data-id="Account-3"]').innerText.includes('Личный'));
  await page.screenshot({path:path.join(os.tmpdir(),'orbit-profiles-demo.png')});
  await page.click('[data-act=planner]');await page.fill('#cwd',dir);await page.fill('#text','Проверить проект');
  await page.click('[data-act=submit]');await page.click('[data-act=reviewplan]');
  assert.equal(await page.locator('.planrow').count(),2);await page.click('[data-act=launchplan]');
  await page.waitForFunction(()=>document.querySelector('[data-act=continue]')&&document.querySelector('#metrics').innerText.includes('В работе'));
  await page.waitForTimeout(1800);await page.click('[data-act=pill][data-id=done]');
  assert.equal(await page.locator('.job').count(),3);assert.equal(await page.locator('#details img').count(),0);
  await page.click('nav [data-id=chats]');
  await page.click('.roomList [data-act=room-new]');
  await page.fill('#roomName','Проект · Интерфейс');await page.fill('#rule','Правило А');await page.fill('#roomCwd',dir);
  await page.selectOption('#flow','auto');await page.check('.member[value="Account-2"]');
  await page.click('[data-act=room-save]');await page.waitForSelector('#persistent');
  assert.equal(await page.getAttribute('#persistent','aria-pressed'),'false');
  assert.equal(await page.getAttribute('#reviewMode','aria-pressed'),'true');
  await page.click('#reviewMode');await page.waitForSelector('#reviewMode[aria-pressed=false]');
  await page.reload();await page.waitForSelector('#reviewMode[aria-pressed=false]');
  await page.click('#reviewMode');await page.waitForSelector('#reviewMode[aria-pressed=true]');
  await page.click('#persistent');
  await page.waitForSelector('#persistent[aria-pressed=true]');
  await page.fill('#chatText','Проверить интерфейс');
  await page.click('#chatSend');await page.waitForSelector('#conversation .assistant .markdown');
  await page.click('.roomList [data-act=room-new]');await page.fill('#roomName','Анализ');await page.fill('#rule','Правило Б');await page.fill('#roomCwd',dir);
  await page.click('[data-act=room-save]');await page.waitForFunction(()=>document.querySelector('#roomHead').innerText.includes('Анализ'));
  assert(!(await page.innerText('#conversation')).includes('Проверить интерфейс'));
  await page.click('[data-act=room-leader]');
  assert.match(await page.innerText('#modal h2'),/Сменить аккаунт/);
  await page.click('#modal [data-act=room-set-leader][data-id="Account-3"]');
  await page.waitForFunction(()=>document.querySelector('[data-act=room-leader]').textContent.includes('Account-3'));
  await page.fill('#chatText','делаем игру в персистент моде');
  assert.equal(await page.getAttribute('#persistent','aria-pressed'),'true');
  await page.fill('#chatText','Сохранить черновик');
  assert.equal(await page.getAttribute('#persistent','aria-pressed'),'false');
  await page.locator('#roomItems .job').filter({hasText:'Интерфейс'}).click();await page.waitForSelector('.taskstep');
  await page.setViewportSize({width:1280,height:760});
  assert(!(await page.innerText('#conversation')).includes('Automatic approval review approved'));
  assert.doesNotMatch(await page.innerText('#conversation'),/Участники|автопроверок|Проверка двух этапов|Вторая задача/);
  await page.click('[data-act=room-activity]');
  assert.match(await page.innerText('#modal'),/Участники · Account-1 · Account-2/);
  assert.match(await page.innerText('#modal'),/автопроверок 5/);
  await page.click('#modal [data-act=close]');
  await page.screenshot({path:path.join(os.tmpdir(),'orbit-chat.png')});
  assert.equal(await page.getAttribute('#persistent','aria-pressed'),'true');
  await page.click('[data-act=room-leader]');
  await page.click('[data-act=room-set-leader][data-id="Account-2"]');
  await page.waitForFunction(()=>document.querySelector('[data-act=room-leader]').textContent.includes('Account-2'));
  await page.click('[data-act=room-edit]');assert.equal(await page.inputValue('#rule'),'Правило А');
  assert.equal(await page.inputValue('#leader'),'Account-2');
  await page.click('#modal [data-act=close]');
  await page.locator('#roomItems .job').filter({hasText:'Анализ'}).click();await page.waitForFunction(()=>document.querySelector('#chatText').value==='Сохранить черновик');
  await page.keyboard.press('Control+Enter');await page.waitForSelector('#conversation .assistant .markdown');
  await page.reload();await page.waitForSelector('#conversation .turn');assert.equal(await page.locator('#roomItems .job').count(),2);
  assert.match(await page.innerText('[data-act=room-leader]'),/Account-3/);
  await page.click('[data-act=room-leader]');
  await page.click('#modal [data-act=room-set-leader][data-id="Account-1"]');
  await page.waitForFunction(()=>document.querySelector('[data-act=room-leader]').textContent.includes('Account-1'));
  assert.match(await page.innerText('#conversation'),/Сохранить черновик/);
  await page.fill('#chatText','/persistent on');await page.click('#chatSend');await page.waitForSelector('#persistent[aria-pressed=true]');
  await page.reload();await page.waitForSelector('#persistent[aria-pressed=true]');
  assert.equal(await page.locator('#conversation .turn').count(),1);
  await page.click('[data-act=room-hold]');
  await page.waitForFunction(()=>document.querySelector('[data-act=room-hold]').innerText==='Продолжить чат');
  await page.fill('#chatText','Задать вопрос');await page.click('#chatSend');
  await page.waitForSelector('.waitingReason');
  assert.match(await page.innerText('.waitingReason'),/Чат на паузе/);
  await page.click('[data-act=room-hold]');
  await page.waitForSelector('.questionNote');assert.match(await page.innerText('.questionNote'),/Как поступить/);
  await page.waitForSelector('#warning [data-act=review]');
  await page.click('.questionNote [data-act=review]');
  await page.click('.answerChoice:nth-of-type(2)');
  assert.equal(await page.inputValue('#reply0'),'Продолжить сейчас');
  await page.click('[data-act=answer]');
  await page.waitForFunction(()=>document.querySelector('#conversation').innerText.includes('Ответ получен'));
  assert.equal(await page.locator('.questionNote').count(),0);
  for (const [width,height] of [[1440,940],[1280,760],[1024,740],[874,845],[450,880]]){
    await page.setViewportSize({width,height});
    const sizes=await page.evaluate(()=>['#chatBox','#roomHead','#conversation'].map(s=>{
      const el=document.querySelector(s);return [s,el.scrollWidth,el.clientWidth];
    }));
    assert(sizes.every(([s,w,c])=>w<=c+3),JSON.stringify({width,sizes}));
  }
  await page.setViewportSize({width:1320,height:910});
  await page.click('[data-act=room-leader]');
  await page.click('[data-act=room-set-leader][data-id="Default"]');
  await page.waitForFunction(()=>document.querySelector('#roomHead').innerText.includes('Codex Desktop'));
  fs.writeFileSync(path.join(dir,'.codex','auth.json'),'fixture');
  await page.waitForSelector('#desktopNotice:visible');
  await page.click('#desktopNotice button');
  const option=page.locator('[data-act=room-set-leader][data-id="Default"]');
  assert.match(await option.innerText(),/Личный/);
  assert.match(await option.innerText(),/Free/);
  assert.match(await option.innerText(),/30 дн\./);
  assert.match(await option.innerText(),/Общий лимит с Account-3/);
  assert.doesNotMatch(await option.innerText(),/5 ч|Неделя/);
  assert(await option.isEnabled());
  await page.screenshot({path:path.join(os.tmpdir(),'orbit-switch-demo.png')});
  await option.click();
  await page.waitForSelector('#desktopNotice',{state:'hidden'});
  await page.click('#chatFoot [data-act=cmd-status]');
  assert.equal(await page.locator('#modal .meter').count(),1);
  assert.match(await page.innerText('#modal'),/Free/);
  assert.doesNotMatch(await page.innerText('#modal'),/5 ч|Неделя/);
  await page.click('#modal [data-act=close]');
  await page.click('nav [data-id=grid]');
  await page.waitForSelector('.desktopProfile');
  assert.match(await desktop.innerText(),/Личный/);
  assert.match(await desktop.innerText(),/Общий лимит/);
  assert.equal(await desktop.locator('.meter').count(),1);
  console.log('OK live Desktop login replacement, alias, shared quota, single Free window on cards, status and picker');
  assert.deepEqual(errors,[]);console.log('OK auto-review switch, solo transfer, desktop and narrow chat widths');console.log('OK rooms, auto dispatch, summary, drafts, reload');console.log('OK planner, two assignments, UI updates, escaping');return
 }
 const screenshot=async n=>page.screenshot({path:path.join(os.tmpdir(),'orbit-'+n+'.png')});
 await screenshot('home');
 console.log('cards',await page.locator('.card').count(),await page.locator('#metrics').innerText());
 const click=async k=>page.locator('[data-act="'+k+'"]:visible').first().click();
 await click('assign');await page.fill('#text','Тест без запуска');await screenshot('task');await click('close');
 await click('settings');await click('color');await click('close');await click('info');await click('close');
 await page.locator('nav [data-act=page][data-id=history]').click();
 await page.waitForFunction(()=>document.querySelector('#libNote')?.textContent.includes('Найдено'));
 console.log('recent',await page.locator('.libItem').count());
 await click('close');
 await page.locator('nav [data-act=page][data-id=grid]').click();
 await page.fill('#profileFind','Account-1');assert.equal(await page.locator('.card').count(),1);
 await page.fill('#profileFind','');await page.check('#byBalance');
 assert((await page.locator('.card').count())>=1);await page.uncheck('#byBalance');
 for(const [w,h] of [[1280,720],[1050,760],[870,800],[430,840]]){
  await page.setViewportSize({width:w,height:h});await screenshot(w);
  console.log(w,await page.evaluate(()=>[document.documentElement.scrollWidth,document.querySelector('main').scrollWidth,document.querySelector('main').clientWidth,document.querySelector('.split').getBoundingClientRect().bottom]))
 }
 const resp=await fetch(url.split('#')[0]+'api',{method:'POST',body:'{}'});assert.equal(resp.status,403);
 assert.deepEqual(errors,[]);console.log('OK');
 }catch(e){const page=browser.contexts()[0]?.pages()[0];if(page&&fake)await page.screenshot({path:path.join(os.tmpdir(),'orbit-ui-fail.png')});throw e}finally{await browser.close();s.kill()}
})().catch(e=>{console.error(e.stack);process.exit(1)})
