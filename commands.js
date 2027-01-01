'use strict';
let suggestions=[],selectionIndex=0,fromButton=false,commandTail=Promise.resolve();
function myCommands() {
  return (S.commands||[]).filter(c=>c.enabled).map(c=>({...c,custom:true,description:c.description||'Моя команда'}));
}
function hidePalette(){
 const menu=$('#palette');
 if(!menu)return;
 menu.hidden=true;menu.replaceChildren();suggestions=[];selectionIndex=0;fromButton=false;
 $('#chatText').removeAttribute('aria-activedescendant');
 $('#chatText').setAttribute('aria-expanded','false');
}
function highlightCommand(){
 const nodes=$('#palette').querySelectorAll('[role=option]');
 nodes.forEach((node,index)=>{
   const chosen=index===selectionIndex;
   node.classList.toggle('chosen',chosen);
   node.setAttribute('aria-selected',String(chosen));
   if(chosen){
     node.scrollIntoView({block:'nearest'});
     $('#chatText').setAttribute('aria-activedescendant',node.id);
   }
 });
}
function suggestCommands(menu=false){
 const value=$('#chatText').value;
 const match=value.match(/^\/([^\s/]*)$/);
 if(!menu && !match)return hidePalette();
 const term=(menu?'':match[1]).toLowerCase();
 fromButton=menu;
 suggestions=[...myCommands(),...orbitCatalog].filter(c=>c.name.includes(term)||c.alias?.some(x=>x.startsWith(term))||c.description.toLowerCase().includes(term));
 if(!suggestions.length)return hidePalette();
 suggestions.sort((a,b)=>Number(b.name===term)-Number(a.name===term)||Number(b.name.startsWith(term))-Number(a.name.startsWith(term)));
 selectionIndex=0;
 const box=$('#palette');
 box.innerHTML=suggestions.map((c,index)=>'<button type="button" id="suggest'+index+'" role="option" data-act="cmd-pick" data-id="'+index+'"><b>/'+esc(c.name)+'</b>'+
   '<span class="cut">'+esc(c.description)+'</span><small>'+esc(c.custom?'Шаблон':c.args||'')+'</small></button>').join('');
 box.hidden=false;box.scrollTop=0;$('#chatText').setAttribute('aria-expanded','true');
 highlightCommand();
}
function editComposer(text){
 const field=$('#chatText');
 field.value=text;field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();
 field.setSelectionRange(field.value.length,field.value.length);
}
async function pickSuggestion(index,insert=false) {
 const cmd=suggestions[index];
 if(!cmd)return;
 const existing=fromButton?$('#chatText').value:'';
 hidePalette();
 if(insert || cmd.name==='goal'){
   if(existing.trim())return toast('Допишите или сохраните текущий текст перед вводом команды.');
   editComposer('/'+cmd.name+' ');return;
 }
 await handleSlash('/'+cmd.name,{keep:!!existing});
}
function statusModal(){
 if(!room)return;
 const ids=[...new Set([room.lead,...room.team])];
 const cards=ids.map(id=>{
   const a=account(id);
   if(!a)return '<p>'+esc(id)+' · Профиль не найден</p>';
   const label=id===room.lead?(room.auto?'Ведущий':'Исполнитель'):room.auto?'Участник':'Резерв';
   return '<div class="statusProfile" style="--tone:'+tone(S.accounts.indexOf(a))+'"><div class="row">'+orb(S.accounts.indexOf(a))+
     '<div><strong>'+esc(profileLabel(a))+'</strong><p class="sub">'+label+' · '+esc(availability(a))+'</p></div>'+
     button('info',i('more'),id,'square','Подробнее о профиле')+'</div><div class="quotaRow">'+quotaMeters(a)+'</div>'+
     (room.roles?.[id]?.role?'<p class="sub">'+esc(room.roles[id].role)+'</p>':'')+'</div>';
 }).join('');
 const last=room.jobs.at(-1)?.round;
 const source=room.localOnly?'Только Orbit':room.differentHistory?'История другого входа Codex Desktop · продолжение в Orbit':room.anchor?'Владелец истории Codex · '+who(room.anchor.account):'Чат Codex появится после отправки';
 const note=room.running?'<p class="sub">Состав команды и доступ можно редактировать после завершения запроса.</p>':'';
 modal('Статус чата','<p class="sub">'+esc(room.name)+' · '+esc(room.cwd)+'</p><p>'+source+'</p>'+
   '<div class="workStats">'+esc(room.model||'Модель по умолчанию')+(room.persistent?' · Persistent':'')+
   (room.autoReview?' · Автопроверка':' · Вручную')+' · '+(room.mode==='read-only'?'Только чтение':'Правка проекта')+'</div>'+
   (room.transfer?'<p class="sub">'+who(room.transfer.from)+' → '+who(room.transfer.to)+' · '+esc(room.transfer.reason)+'</p>':'')+
   '<div class="statusList">'+cards+'</div>'+(last?'<h3>Последний запрос</h3>'+roundStats(room.jobs.filter(j=>j.round===last)):'')+
   note+'<div class="row right">'+button('room-leader','Выбрать аккаунт','','border')+
   (room.running?'':button('room-edit','Настройки','','primary'))+'</div>');
}
function modelDialog(){
 const a=account(room.lead);
 const allowed=room.persistent?a?.persistentModels:a?.modelList;
 modal('Модель чата','<p class="sub">'+who(room.lead)+(room.persistent?' · Persistent':'')+
   '. Выбор действует со следующего запроса. Для профилей без этой модели используется доступная модель.</p>'+
   '<div class="leaderChoices">'+['',...(allowed||[])].map(x=>button('cmd-select-model',
   '<span>'+esc(x || 'Авто')+'</span>'+(x===(room.model||'')?i('check'):''),x,'leaderOption border'+(x===(room.model||'')?' chosen':''))).join('')+'</div>');
 dialog.dataset.room=room.id;dialog.dataset.revision=room.revision;
}
function commandManager(){
 const list=(S.commands||[]).map(c=>{
   return '<div class="templateLine"><div class="cut"><b>/'+esc(c.name)+'</b><p class="sub cut">'+esc(c.description||c.text.slice(0,90))+'</p></div>'+
     button('cmd-toggle',c.enabled?'Включена':'Выключена',c.id,c.enabled?'chosen':'border')+
     button('cmd-edit',i('settings'),c.id,'square','Редактировать /'+c.name)+'</div>';
 }).join('');
 modal('Команды Orbit','<p class="sub">Введите / в поле сообщения. Свои команды вставляют готовый текст для проверки перед отправкой.</p>'+
   '<div class="commandTitle row"><h3>Мои команды</h3>'+button('cmd-edit',i('plus')+'Добавить','','border')+'</div>'+
   (list||'<p class="sub">Например, /проверка с инструкцией проверить изменения и запустить тесты.</p>')+
   '<div class="commandTitle"><h3>Встроенные</h3></div><div class="commandList">'+orbitCatalog.map(c=>
    '<div><b>/'+c.name+'</b><span>'+esc(c.description)+'</span><small>'+esc(c.args)+'</small></div>').join('')+'</div>');
}
function editCommand(id) {
 const cmd=S.commands.find(c=>c.id===id);
 modal(cmd?'Изменить команду':'Своя команда',
   '<label for="commandName">Название без пробелов</label><input id="commandName" maxlength="33" placeholder="Например, /test" value="'+esc(cmd?.name)+'">'+
   '<label for="commandDesc">Подсказка в меню</label><input id="commandDesc" maxlength="90" value="'+esc(cmd?.description)+'">'+
   '<label for="commandText">Шаблон сообщения</label><textarea class="field" rows="5" id="commandText" maxlength="12000" placeholder="Проверь изменения в {{input}} и запусти тесты.">'+esc(cmd?.text)+'</textarea>'+
   '<p class="sub">Вместо <code>{{input}}</code> появится текст после команды. Без метки он добавится в конце.</p>'+
   '<label class="modeField"><input type="checkbox" id="commandEnabled" '+(cmd&&!cmd.enabled?'':'checked')+'> Показывать в меню /</label>'+
   '<div class="row right">'+(cmd?button('cmd-delete','Удалить',id,'danger'):'')+button('cmd-manage','Отмена')+button('cmd-save','Сохранить',id,'primary')+'</div>');
 $('#commandName').focus();
}
function handleSlash(raw,options={}) {
 const id=room?.id,typed=$('#chatText').value;
 const execute=()=>{
   if(!id || id!==room?.id)return true;
   if(!options.keep && $('#chatText').value!==typed)return true;
   return runSlash(raw,options);
 };
 const result=commandTail.then(execute);
 commandTail=result.catch(()=>{});
 return result;
}
async function runSlash(raw,{keep=false}={}) {
 const found=raw.match(/^\/([\p{L}\d_-]+)(?:\s+([\s\S]*))?$/u);
 if(!found || !room)return false;
 const name=found[1].toLowerCase(),arg=(found[2]||'').trim();
 const cmd=[...myCommands(),...orbitCatalog].find(c=>c.name===name || c.alias?.includes(name));
 if(!cmd)throw Error('Команда /'+name.slice(0,40)+' не найдена. Откройте /commands.');
 const key=cmd.name,current=room,typed=$('#chatText').value;
 const args={id:current.id,revision:current.revision};
 if(!cmd.custom && ['persistent','goal'].includes(key) && persistentIntent(raw,current.persistent).prompt){
   if(current.running)throw Error('Дождитесь окончания задания. Для следующего запроса режим можно изменить отдельно.');
   return false;
 }
 hidePalette();
   if(cmd.custom){
     const input=keep?$('#chatText').value:arg;
     const text=cmd.text.includes('{{input}}') ? cmd.text.replaceAll('{{input}}',()=>input) : cmd.text+(input?'\n'+input:'');
     if(text.length>60000)throw Error('Сообщение превышает 60 000 символов');
     editComposer(text);hidePalette();toast('Шаблон вставлен. Проверьте текст перед отправкой.');return true;
   }
   if(arg && !['persistent','goal','permissions','model','account'].includes(key))throw Error('Используйте /'+key+' без аргументов');
   switch(key) {
    case 'account':{
      if(!arg){selectLeader();break}
      const matches=S.accounts.filter(a=>[a.id,a.name].some(v=>v.toLowerCase()===arg.toLowerCase()));
      if(matches.length!==1)throw Error('Укажите уникальное имя профиля или выберите его через /account');
      await api('leader',{...args,lead:matches[0].id,loginVersion:matches[0].loginVersion});await poll(true);break;
    }
    case 'status':statusModal();break;
    case 'team':if(current.running)statusModal();else roomConfig(current,true);break;
    case 'model':
      if(arg){await api('model',{...args,model:/^(auto|авто)$/i.test(arg)?'':arg});await poll(true)}
      else modelDialog();
      break;
    case 'commands':commandManager();break;
    case 'history':openLibrary().catch(problem);break;
    case 'new':roomConfig(null);break;
    case 'pause':case 'resume':
      if(!!current.held!==(key==='pause')){await api('holdRoom',{...args,value:key==='pause'});await poll(true)}
      toast(key==='pause'?'Приостановлен запуск следующих шагов':S.paused?'Чат снят с паузы. Очередь приостановлена.':'Чат снят с паузы');break;
    case 'stop':{
      const task=current.jobs.find(j=>active(j)||j.status==='queued');
      if(!task)throw Error('В этом чате нет активных задач');
      await api('stopRound',{id:task.round});await poll(true);break;
    }
    case 'permissions':{
      if(arg && !/^(auto|manual|авто|вручную)$/i.test(arg))throw Error('Используйте /permissions auto или /permissions manual');
      const value=arg?/^(auto|авто)$/i.test(arg):!current.autoReview;
      await api('autoReview',{...args,value});await poll(true);
      toast(value?'Включена автопроверка Codex':'Включено ручное подтверждение');break;
    }
    case 'persistent':case 'goal':{
      const {persistent}=persistentIntent(raw,current.persistent);
      await api('persistent',{...args,value:persistent});await poll(true);
      toast(persistent?'Persistent включён':'Persistent выключен');break;
    }
    case 'copy':{
      const text=current.jobs.findLast(j=>['solo','report'].includes(j.role)&&j.publicText)?.publicText ||
        (archive.rows.length?archive.rows:current.seed||[]).findLast(x=>x.text)?.text;
      if(!text)throw Error('В чате нет готового ответа');
      await navigator.clipboard.writeText(text);toast('Скопировано');break;
    }
    case 'sync':{
      const count=await api('syncHistory',args);
      await poll(true);toast(count?'Загружено записей · '+count:'История уже актуальна');break;
    }
   }
   if(!keep && room?.id===current.id && $('#chatText').value===typed){
     $('#chatText').value='';sizeComposer();updateModePreview();
     await cacheDraft(current.id,'',0);
   }
   return true;
}
async function commandAction(k,id,el) {
 if(k==='cmd-menu'){
   if(!$('#palette').hidden){hidePalette();return}
   $('#chatText').focus();suggestCommands(true);return;
 }
 if(k==='cmd-pick')return pickSuggestion(Number(id));
 if(k==='cmd-manage')return commandManager();
 if(k==='cmd-edit')return editCommand(id);
 if(k==='cmd-model')return modelDialog();
 if(k==='cmd-status')return statusModal();
 if(k==='cmd-sync')return handleSlash('/sync',{keep:true});
 if(k==='cmd-select-model'){
   await api('model',{id:dialog.dataset.room,revision:+dialog.dataset.revision,model:id});
   dialog.close();return poll(true);
 }
 if(['cmd-save','cmd-toggle','cmd-delete'].includes(k)){
   const existing=S.commands.find(c=>c.id===id);
   if(k==='cmd-delete' && !el.dataset.check){el.dataset.check='yes';el.textContent='Подтвердить удаление';return}
   const params=k==='cmd-save'?{id,name:$('#commandName').value,description:$('#commandDesc').value,text:$('#commandText').value,enabled:$('#commandEnabled').checked}:
     k==='cmd-toggle'?{...existing,enabled:!existing.enabled}:{id,remove:true};
   el.disabled=true;
   try{S.commands=await api('saveCommand',params);commandManager();await poll(true)}finally{el.disabled=false}
 }
}
$('#chatText').addEventListener('keydown',e=>{
 if(e.isComposing || e.defaultPrevented)return;
 if(!$('#palette').hidden){
   if(['ArrowDown','ArrowUp'].includes(e.key)){
     e.preventDefault();
     selectionIndex=(selectionIndex+(e.key==='ArrowDown'?1:-1)+suggestions.length)%suggestions.length;
     highlightCommand();return;
   }
   if(e.key==='Escape'){e.preventDefault();hidePalette();return}
   if((e.key==='Enter'||e.key==='Tab')&&!e.shiftKey){
     e.preventDefault();if(!e.repeat)pickSuggestion(selectionIndex,e.key==='Tab').catch(problem);return;
   }
 }
 if(e.key==='Enter'&&!e.shiftKey&&!e.altKey){
   e.preventDefault();
   if(!e.repeat)roomAction('room-send').catch(problem);
 }
});
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('#palette,#chatText,[data-act=cmd-menu]'))hidePalette();
 if(!e.target.closest('.roomList,.drawer'))document.body.classList.remove('drawerOpen');
});
document.addEventListener('keydown',e=>{if(!dialog.open&&e.key==='Escape')document.body.classList.remove('drawerOpen')});
