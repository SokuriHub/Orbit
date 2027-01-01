'use strict';
let libraryView=null;
function closeLibrary() {
  const view=libraryView;
  if(!view)return;
  libraryView=null;
  view.worker?.terminate();
  for(const waiter of view.waiters.values())waiter.reject(Error('Импорт закрыт'));
  view.waiters.clear();
}
function libraryWorker(view,payload) {
  if(!view.worker) {
    const worker=view.worker=new Worker('/export-reader.js');
    worker.onmessage=({data})=>{
      const task=view.waiters.get(data.serial);
      if(!task)return;
      view.waiters.delete(data.serial);
      data.error ? task.reject(Error(data.error)) : task.resolve(data);
    };
    worker.onerror=()=>{
      for(const task of view.waiters.values())task.reject(Error('Не удалось обработать файл экспорта.'));
      view.waiters.clear();worker.terminate();view.worker=null;
    };
  }
  return new Promise((resolve,reject)=>{
    const serial=++view.serial;
    view.waiters.set(serial,{resolve,reject});
    view.worker.postMessage({...payload,serial});
  });
}
function localEntries() {
  return S.rooms.map(r=>({kind:'orbit',room:r.id,id:r.id,account:r.lead,cwd:r.cwd,title:r.name,updated:r.updated,
    match:S.jobs.filter(j=>j.room===r.id && ['solo','lead'].includes(j.role)).map(j=>j.prompt).join(' ')}));
}
async function openLibrary(profile='') {
  modal('Локальные чаты',
    '<div class="libraryTop"><div class="finder">'+i('search')+'<input id="libQuery" type="search" autocomplete="off" placeholder="Название, папка, профиль или ID чата" aria-label="Поиск чатов"></div>'+
    '<select aria-label="Источник" id="libSource">'+opt('','Все профили')+opt('orbit','Только Orbit')+
    S.accounts.map(a=>opt(a.id,profileLabel(a),a.id===profile)).join('')+opt('chatgpt','Экспорт ChatGPT')+'</select>'+
    '<label class="modeField"><input id="libArchived" type="checkbox"> Архив</label>'+
    '<input type="file" id="libFile" accept=".json,.zip" multiple hidden>'+button('lib-file','Импорт ChatGPT','','border','Выбрать ZIP или JSON экспорта ChatGPT')+'</div>'+
    '<div id="libPane"><section><div id="libNote" class="sub"></div><div id="libList"></div></section>'+
    '<section id="libPreview"><div class="empty">'+art+'<h2>Открыть переписку</h2>'+
    '<p class="sub">Просмотр читает локальную историю. Модель получит контекст только при отправке сообщения.</p></div></section></div>');
  dialog.classList.add('libraryModal');
  const view=libraryView={serial:0,version:0,preview:0,rows:[],files:[],waiters:new Map(),selected:null};
  $('#libQuery').oninput=()=>{view.limit=80;listLibrary(view)};
  $('#libQuery').onkeydown=event=>{
    if(event.key==='Enter'){event.preventDefault();$('#libList .libItem')?.click()}
  };
  $('#libSource').onchange=()=>{
    if($('#libSource').value==='chatgpt'&&!view.files.length)$('#libFile').click();
    refreshLibrary(view).catch(problem);
  };
  $('#libArchived').onchange=()=>refreshLibrary(view).catch(problem);
  $('#libFile').onchange=async e=>{
    const files=[...e.target.files];
    if(!files.length)return;
    e.target.value='';
    const stamp=++view.version;
    view.preview++;
    $('#libSource').value='chatgpt';
    $('#libArchived').checked=false;
    $('#libArchived').disabled=true;
    $('#libNote').textContent='Разбираю экспорт на этом компьютере…';
    $('#libList').replaceChildren();
    $('#libPreview').innerHTML='<div class="empty">'+art+'<h2>Экспорт ChatGPT</h2><p class="sub">Orbit сохранит только выбранную переписку. Изображения и вложения останутся в архиве.</p></div>';
    $('#err').hidden=true;
    try {
      const result=await libraryWorker(view,{files});
      if(view!==libraryView||view.version!==stamp)return;
      view.files=result.list.map(x=>({...x,kind:'chatgpt',id:'file-'+x.index,account:'ChatGPT',cwd:''}));
      $('#libQuery').value='';
      await refreshLibrary(view);
    } catch(error) {
      if(view===libraryView&&stamp===view.version){view.files=[];$('#libNote').textContent='Ошибка чтения экспорта';problem(error)}
    }
  };
  $('#libQuery').focus();
  await refreshLibrary(view);
}
async function refreshLibrary(view) {
  if(view!==libraryView)return;
  const source=$('#libSource').value;
  const stamp=++view.version;
  view.selected=null;view.preview++;view.limit=80;
  const local=source==='orbit' || source==='chatgpt';
  if(local)$('#libArchived').checked=false;
  $('#libArchived').disabled=local;
  const archived=$('#libArchived').checked;
  view.rows=source==='chatgpt'?[...view.files]:archived?[]:localEntries().filter(x=>!source||source==='orbit'||x.account===source);
  view.errors=[];view.loading=!local;
  $('#libPreview').innerHTML='<div class="empty">'+art+'<h2>'+(source==='chatgpt'?'История ChatGPT':'Открыть переписку')+'</h2>'+
    '<p class="sub">'+(source==='chatgpt'?'Выберите ZIP или JSON из экспорта ChatGPT. Сохранится текст выбранной ветки.':
    'Просмотр читает локальную историю. Контекст будет передан выбранному профилю при отправке сообщения.')+'</p></div>';
  $('#err').hidden=true;
  listLibrary(view);
  if(local)return;
  const pending=S.accounts.filter(a=>!source || source===a.id);
  const knownRooms=new Set(view.rows.map(x=>x.room));
  async function next() {
    while(pending.length && view===libraryView && view.version===stamp) {
      const account=pending.shift().id;
      try {
        let cursor=null;const seen=new Set();
        do {
          if(seen.has(cursor))throw Error('Повтор страницы истории');
          seen.add(cursor);
          const data=await api('libraryList',{account,cursor,archived});
          if(view!==libraryView || view.version!==stamp)return;
          for(const row of data.rows){
            if(row.room && knownRooms.has(row.room)){
              const local=view.rows.find(x=>x.room===row.room);
              local.match+=' '+row.id+' '+row.title+' '+row.account;
              continue;
            }
            view.rows.push({...row,kind:'codex'});
          }
          cursor=data.cursor;
          listLibrary(view);
        }while(cursor);
      } catch(e) {view.errors.push(account+' · '+e.message)}
    }
  }
  await Promise.all(Array.from({length:Math.min(4,pending.length)},next));
  if(view!==libraryView || view.version!==stamp)return;
  view.loading=false;listLibrary(view);
}
function listLibrary(view) {
  if(view!==libraryView)return;
  const query=$('#libQuery').value.trim().toLowerCase().split(/\s+/);
  const list=view.rows.map((row,index)=>({row,index})).filter(({row:x})=>{
    const value=[x.title,x.cwd,x.account,account(x.account)?.name,x.id,x.match].join(' ').toLowerCase();
    return query.every(word=>value.includes(word));
  }).sort((a,b)=>b.row.updated-a.row.updated);
  const note=$('#libNote');
  note.textContent=(view.loading?'Поиск… · ':'Найдено · ')+list.length+
    (view.errors.length?' · Ошибок '+view.errors.length:'');
  note.title=view.errors.join('\n');
  $('#libList').innerHTML=list.slice(0,view.limit).map(({row,index})=>{
    const source=row.kind==='chatgpt'?'ChatGPT':(row.kind==='orbit'?'Orbit':'Codex')+' · '+who(row.account);
    return button('lib-item','<span class="libName cut">'+esc(row.title)+'</span><span class="libMeta"><span class="cut">'+source+'</span>'+
      '<small>'+(row.updated?date(row.updated):'')+'</small></span>'+(row.cwd?'<small class="cut">'+esc(short(row.cwd))+'</small>':''),index,
      'libItem '+(view.selected===row?'chosen':''),row.title+' · '+(row.cwd || 'ChatGPT'));
  }).join('')+(list.length>view.limit?button('lib-more','Показать ещё','','border'):'')+
    (!list.length && !view.loading?'<div class="empty"><p class="sub">По этому запросу чатов нет</p></div>':'')+
    (view.errors.length?'<div class="notice">'+esc(view.errors.join('\n'))+'</div>':'');
}
function importMessages(rows) {
  return rows.map(x=>'<div class="sampleTurn">'+(x.prompt?'<div class="samplePrompt">'+esc(x.prompt)+'</div>':'')+
    (x.text?rich(x.text):'')+'</div>').join('');
}
async function previewLibrary(view,row,earlier=false) {
  const count=++view.preview;
  const panel=$('#libPreview');
  view.selected=row;
  listLibrary(view);
  const isFile=row.kind==='chatgpt';
  if(!earlier){
    panel.innerHTML='<div class="empty"><p class="sub">Читаю переписку…</p></div>';
    $('#err').hidden=true;
  }
  let data;
  try {
    data=isFile?await libraryWorker(view,{index:row.index,before:earlier?view.before:undefined}):
      await api('libraryPreview',{account:row.account,id:row.id,archived:row.archived,cursor:earlier?view.before:null});
  }catch(error){
    if(view===libraryView&&count===view.preview)panel.innerHTML='<div class="notice">'+esc(error.message)+'</div>';
    return;
  }
  if(view!==libraryView || count!==view.preview)return;
  view.before=isFile?data.before:data.cursor;
  const previous=view.before?button('lib-earlier','Предыдущие сообщения','','border'):'';
  if(earlier) {
    const chat=$('#libSample');
    const old=chat.scrollHeight;
    chat.querySelector('[data-act=lib-earlier]')?.remove();
    chat.insertAdjacentHTML('afterbegin',previous+importMessages(data.rows));
    chat.scrollTop+=chat.scrollHeight-old;
    return;
  }
  const info=view.info=data.info||row,linked=!!info.linkable;
  const defaultProfile=account(row.account);
   view.loginVersion=defaultProfile?.loginVersion;
   view.desktopVersion=account('Default')?.loginVersion;
  const lead=(defaultProfile&&!defaultProfile.blocked&&defaultProfile.state==='online'?defaultProfile:null) ||
    S.accounts.filter(availableProfile).sort(preferCapacity)[0] || defaultProfile || S.accounts[0];
  panel.innerHTML='<div class="previewTitle"><h3 class="cut" title="'+esc(info.title)+'">'+esc(info.title)+'</h3>'+
    '<small>'+(isFile?'ChatGPT · '+row.count+' записей':'Codex · '+who(row.account)+' · '+esc(info.id))+'</small></div>'+
    '<div id="libSample">'+previous+(importMessages(data.rows)||'<p class="sub">Здесь нет текстовых сообщений.</p>')+'</div>'+
    '<div class="libOptions">'+(linked?'<label class="modeField"><input type="checkbox" id="libLink" checked> Продолжать в исходном чате Codex</label>':'')+
    '<p class="sub" id="libExplain"></p>'+
    '<div class="row"><input id="libCwd" placeholder="Папка проекта" aria-label="Папка проекта" value="'+esc(info.cwd||pref.cwd||room?.cwd||'')+'">'+
    button('lib-browse',i('folder'),'','border','Выбрать папку')+'</div>'+
    '<div class="row"><select id="libLead" aria-label="Профиль для продолжения">'+S.accounts.map(a=>opt(a.id,profileLabel(a)+' · '+availability(a),lead?.id===a.id)).join('')+
    '</select>'+button('lib-use','Открыть в Orbit','','primary')+'</div></div>';
  const refresh=()=>{
    const checked=$('#libLink')?.checked;
    const different=$('#libLead').value!==info.account;
    const folder=$('#libCwd');
    folder.disabled=!!checked;
    if(checked)folder.value=info.cwd;
    $('[data-act=lib-browse]').hidden=!!checked;
    $('#libExplain').textContent=checked?
      (different?'Другой профиль получит недавнюю историю. Его ответы останутся в Orbit.':
      'Ответы владельца продолжат исходный чат. При смене профиля история останется в Orbit.') :
      (info.active?'В Codex ещё идёт работа. ':info.archived?'Чат в архиве. ':'')+
      'Текст сохранится в Orbit. Новые ответы останутся здесь. Начальный доступ к проекту только для чтения.';
  };
  if(linked)$('#libLink').onchange=refresh;
  $('#libLead').onchange=refresh;
  refresh();
  $('#libSample').scrollTop=$('#libSample').scrollHeight;
}
async function libraryAction(k,id,el) {
  if(k==='lib-open')return openLibrary();
  const view=libraryView;
  if(!view)return;
  if(k==='lib-file')return $('#libFile').click();
  if(k==='lib-more'){view.limit+=80;listLibrary(view);return}
  if(k==='lib-browse') {
    const file=await api('pick');
    if(file && view===libraryView && el.isConnected)$('#libCwd').value=file;
    return;
  }
  if(k==='lib-item'){
    const row=view.rows[+id];
    if(!row)return;
    if(row.room){dialog.close();return openRoom(row.room)}
    return previewLibrary(view,row);
  }
  if(k==='lib-earlier'){
    el.disabled=true;
    try{return await previewLibrary(view,view.selected,true)}
    finally{el.disabled=false}
  }
  if(k==='lib-use'){
    const row=view.selected;
    const params={loginVersion:view.loginVersion,desktopVersion:view.desktopVersion,lead:$('#libLead').value,cwd:$('#libCwd').value.trim(),linked:!!$('#libLink')?.checked};
    if(!params.cwd)throw Error('Выберите рабочую папку');
    if(!params.lead)throw Error('Сначала подключите профиль');
    el.disabled=true;el.textContent='Открываю…';
    try{
      let rid;
      if(row.kind==='chatgpt'){
        const data=await libraryWorker(view,{index:row.index,all:true});
        if(view!==libraryView||view.selected!==row)return;
        rid=await api('chatgptOpen',{...params,name:row.title,sourceId:data.sourceId,rows:data.rows});
      }else rid=await api('libraryOpen',{...params,account:row.account,id:row.id,archived:row.archived});
      if(view!==libraryView||view.selected!==row)return;
      dialog.close();await openRoom(rid);$('#chatText').focus();
      toast('Чат открыт. Сообщения не отправлялись.');
    }finally{el.disabled=false;el.textContent='Открыть в Orbit'}
  }
}
