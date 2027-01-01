'use strict';
let room=null,roomSending=false,roomReadSeq=0;
const drafts=new Map(),draftTimers=new Map();
const who=id=>esc(account(id)?.name||id);
const profileLabel=a=>a.name===a.id ? a.id : a.name+' ('+a.id+')';
let archive={id:null,before:0,version:0,rows:[]},visibleRounds=32;
function cacheDraft(id,value,delay=330){
  drafts.set(id,value);
  clearTimeout(draftTimers.get(id));
  function write(){
    draftTimers.delete(id);
    return api('draft',{id,text:value}).catch(problem);
  }
  if(delay)draftTimers.set(id,setTimeout(write,delay));else return write();
}
window.addEventListener('pagehide',()=>{
 for(const [id,timer] of draftTimers) {
  clearTimeout(timer);
  fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({action:'draft',id,text:drafts.get(id)||''}),keepalive:true}).catch(()=>{});
 }
 draftTimers.clear();
});
async function loadRoom(){
 const id=S.rooms?.find(r=>r.id===pref.lastRoom)?.id||S.rooms?.at(-1)?.id,seq=++roomReadSeq;
 const r=id?await api('room',{id}):null;
 if(seq!==roomReadSeq)return;
 let nextArchive=archive;
 if(id && r.origin && (archive.id!==id || archive.version!==r.origin.version)) {
   try{nextArchive={id,...await api('archivePage',{id})}}
   catch(e){nextArchive={id,rows:[],before:0,error:e.message}}
 }else if(!r?.origin)nextArchive={id,rows:[],before:0};
 if(seq!==roomReadSeq)return;
 if(room?.id!==r?.id){
  if(id && !drafts.has(id)){
    const value=await api('getDraft',{id});
    if(seq!==roomReadSeq)return;
    if(!drafts.has(id))drafts.set(id,value);
  }
  if(room && drafts.get(room.id)!==$('#chatText').value)cacheDraft(room.id,$('#chatText').value);
  $('#chatText').value=drafts.get(id)||'';
  hidePalette();visibleRounds=32;
 }
 room=r;archive=nextArchive;
}
async function openRoom(id){
 page='chats';filter='';pref.lastRoom=id;pref.startPage='chats';
 document.body.classList.remove('drawerOpen');
 await persist();await poll(true)
}
const roomTitle = room => room.auto ? 'Команда' : room.localOnly ? 'Локальный' : 'Диалог';

function availability(profile) {
  const info = [planName(profile)];
  if (profile.state==='online') info.push(profile.blocked ? 'Лимит' : profile.ready===false ? 'Проверяем' :
    profileBusy(profile) ? 'Занят' : quotaText(profile));
  if (profile.canWrite === false) info.push('Чтение');
  if (profile.peers?.length)info.push(quotaPeers(profile));
  return info.join(' · ');
}

function presetOptions(id) {
  return opt('','Выбрать состав',!id)+(S.teams||[]).map(t=>opt(t.id,t.name,t.id===id)).join('');
}
function teamInput() {
  const members=[...dialog.querySelectorAll('.member:checked')];
  return {lead:$('#leader').value,auto:$('#flow').value==='auto',fallback:$('#soloReserve').checked,
    max:$('#steps').value,team:members.map(x=>x.value),roles:Object.fromEntries(members.map(x=>{
      const row=x.closest('.memberRow');
      return [x.value,{role:row.querySelector('.memberRole').value.trim(),readOnly:row.querySelector('.memberRead').checked}];
    }))};
}
function syncConfig() {
  const team=$('#flow').value==='auto';
  const fallback=!team && $('#soloReserve').checked;
  $('#reserveField').hidden=team;
  $('#teamConfig').hidden=!(team||fallback);
  $('#teamConfig').classList.toggle('reserves',fallback);
  $('#teamHeading').textContent=team?'Исполнители и роли':'Резервные профили';
  for(const row of dialog.querySelectorAll('.memberRow')) {
    const member=row.querySelector('.member');
    row.hidden=fallback && member.value===$('#leader').value;
    row.querySelector('.memberSettings').hidden=!team || !member.checked;
  }
  $('#teamHelp').textContent=team?'Ведущий выбирает задачи и проверяет результат. Ограничения на запись действуют и при замене исполнителя.':
    'Если у основного профиля закончится лимит, Orbit продолжит этот же запрос с доступного резерва. Один исполнитель за раз.';
  const total=[...dialog.querySelectorAll('.member:checked')].filter(x=>!x.closest('.memberRow').hidden).length;
  $('#memberCount').textContent=' · '+total;
  const model=$('#chatModelChoice');
  const prior=model.value || model.dataset.initial || '';
  const a=account($('#leader').value);
  const options=($('#roomPersistent').checked?a?.persistentModels:a?.modelList)||[];
  model.innerHTML=opt('','Авто',!options.includes(prior))+options.map(x=>opt(x,x,x===prior)).join('');
  delete model.dataset.initial;
}
function applyPreset() {
  const option=S.teams.find(t=>t.id===$('#teamPreset').value);
  $('#presetName').value=option?.name||'';
  $('#presetRemove').hidden=!option;
  if(!option)return;
  if(account(option.lead))$('#leader').value=option.lead;
  $('#steps').value=String(option.max);
  for(const row of dialog.querySelectorAll('.memberRow')){
    const member=row.querySelector('.member'),settings=option.roles?.[member.value];
    member.checked=option.team.includes(member.value);
    row.querySelector('.memberRole').value=settings?.role||'';
    row.querySelector('.memberRead').checked=!!settings?.readOnly;
  }
  syncConfig();
}
function roomConfig(old,focusTeam=false) {
  const dirs=[...new Set([pref.cwd,...S.rooms.map(r=>r.cwd),...S.jobs.map(j=>j.cwd),
    ...S.accounts.flatMap(a=>a.recent.map(x=>x.cwd))].filter(Boolean))];
  const preferred=S.accounts.filter(availableProfile).sort(preferCapacity);
  const lead=old?.lead || preferred.find(a=>!profileBusy(a))?.id ||
    preferred[0]?.id || S.accounts[0]?.id;
  const profiles=S.accounts.map(a=>opt(a.id,profileLabel(a)+' · '+availability(a),a.id===lead)).join('');
  const members=S.accounts.map(a=>{
    const checked=old?.team?.includes(a.id)??(a.id===lead);
    const settings=old?.roles?.[a.id];
    return '<div class="memberRow"><label class="memberTop"><input type="checkbox" class="member" value="'+esc(a.id)+'" '+(checked?'checked':'')+
      '><span class="cut">'+esc(profileLabel(a))+'</span><small>'+esc(availability(a))+'</small></label>'+
      '<div class="memberSettings row"><input class="memberRole" placeholder="Роль или инструкция, например тестирование" aria-label="Роль '+esc(a.id)+'" maxlength="600" value="'+esc(settings?.role)+'">'+
      '<label><input type="checkbox" class="memberRead" '+(settings?.readOnly?'checked':'')+'> Только чтение</label></div></div>';
  }).join('');
  modal(old?'Настройки чата':'Новый чат',
    '<label for="roomName">Название</label><input id="roomName" maxlength="90" placeholder="Если оставить пустым, возьму первое сообщение" value="'+esc(old?.name)+'">'+
    '<label for="roomCwd">Папка проекта</label><div class="row"><input id="roomCwd" list="roomPaths" value="'+
    esc(old?.cwd||pref.cwd||room?.cwd||'')+'" placeholder="C:\\Projects\\…" '+(old?.origin?.linked?'disabled':'')+'><datalist id="roomPaths">'+
    dirs.map(p=>opt(p,p)).join('')+'</datalist>'+(old?.origin?.linked?'':button('room-pick',i('folder'),'','border','Выбрать папку'))+'</div>'+
    '<div class="row"><div><label for="flow">Режим</label><select id="flow">'+opt('solo','Один агент',!old?.auto)+
      opt('auto','Оркестратор',old?.auto)+'</select></div><div><label for="leader">Аккаунт или ведущий</label><select id="leader">'+profiles+'</select></div></div>'+
    '<label class="modeField" id="reserveField"><input type="checkbox" id="soloReserve" '+(old?.fallback?'checked':'')+'> Резерв при исчерпании лимита</label>'+
    '<div id="teamConfig"><div class="presetBlock"><label for="teamPreset">Сохранённые команды</label><div class="row"><select id="teamPreset">'+presetOptions()+'</select>'+
       '<input placeholder="Название команды" id="presetName" maxlength="60" aria-label="Название команды">'+button('room-preset-save','Сохранить','','border')+
       '<button id="presetRemove" type="button" class="square" title="Удалить состав" data-act="room-preset-delete" hidden>'+i('close')+'</button></div><small id="presetFeedback"></small></div>'+
       '<div class="memberHeader"><strong><span id="teamHeading"></span><span id="memberCount"></span></strong>'+button('room-all','Все доступные','','border')+
       button('room-none','Снять выбор')+'</div><p class="sub" id="teamHelp"></p>'+
       '<input id="memberFilter" type="search" aria-label="Поиск участника" placeholder="Найти профиль" '+(S.accounts.length<6?'hidden':'')+'><div class="teamline">'+members+'</div>'+
       '<div class="presetBlock"><label for="steps">Максимум заданий исполнителям на сообщение</label><select id="steps">'+
       [1,2,3,4,5,6].map(n=>opt(n,n,old?.max===n||!old&&n===3)).join('')+'</select></div>'+
       '<p class="sub">Отмеченные профили могут получить недавнюю историю и инструкции чата. Периоды и остатки зависят от тарифа и данных Codex.</p></div>'+
    '<label for="rule">Постоянные инструкции</label><textarea class="field" rows="3" id="rule" maxlength="12000" placeholder="Цель, ограничения и формат ответа для всех участников">'+esc(old?.rule)+'</textarea>'+
    '<div class="row"><div><label for="access">Доступ к проекту</label><select id="access">'+opt('read-only','Только чтение',old?.mode!=='workspace-write')+
    opt('workspace-write','Правка проекта',old?.mode==='workspace-write')+'</select></div>'+
    '<div><label for="chatModelChoice">Модель</label><select id="chatModelChoice" data-initial="'+esc(old?.model)+'"></select></div></div>'+
    '<label class="modeField"><input type="checkbox" id="roomReview" '+((old?.autoReview??true)?'checked':'')+'> Автопроверка Codex для всех участников</label>'+
    '<label class="modeField"><input type="checkbox" id="roomPersistent" '+(old?.persistent?'checked':'')+'> ∞ Persistent · работать до результата</label>'+
    (!old?'<label class="modeField"><input id="onlyLocal" type="checkbox"> Хранить переписку только в Orbit</label><p class="sub">В этом режиме запуски временные. Codex получит недавнюю историю для каждого ответа. Без галочки у владельца будет один сохранённый чат.</p>':
      '<p class="sub">'+(old.localOnly?'История сохраняется в Orbit.':'При смене аккаунта история остаётся в этом чате.')+'</p>')+
    '<div class="row right configFooter">'+button('close','Отмена')+button('room-save',old?'Сохранить':'Создать чат',old?.id||'','primary')+'</div>');
  dialog.classList.add('configModal');
  dialog.dataset.revision=old?.revision??'';
  dialog.dataset.desktopVersion=account('Default')?.loginVersion||'';
  $('#leader').onchange=()=>{
    if($('#flow').value==='solo' && !$('#soloReserve').checked)
      dialog.querySelectorAll('.member').forEach(x=>x.checked=x.value===$('#leader').value);
    syncConfig();
  };
  $('#memberFilter').oninput=e=>{
    const term=e.target.value.trim().toLowerCase();
    for(const row of dialog.querySelectorAll('.memberRow')){
      const a=account(row.querySelector('.member').value);
      row.classList.toggle('filtered',!profileLabel(a).toLowerCase().includes(term));
    }
  };
  $('#teamPreset').onchange=()=>{delete $('#presetRemove').dataset.check;$('#presetFeedback').textContent='';applyPreset()};
  for(const node of dialog.querySelectorAll('#flow,#roomPersistent,#soloReserve,.member'))node.onchange=syncConfig;
  syncConfig();
  if(focusTeam)$('#flow').focus();
  else $('#roomName').focus();
}

function roomList(current) {
  const groups=new Map();
  for(const item of [...S.rooms].sort((a,b)=>b.updated-a.updated)) {
    const key=item.cwd.toLowerCase();
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item);
  }
  return [...groups.values()].map(items=>{
    const cwd=items[0].cwd;
    const heading='<div class="projectName" title="'+esc(cwd)+'">'+i('folder')+'<span class="cut">'+esc(short(cwd))+'</span></div>';
    return heading+items.map(t=>{
      const tasks=S.jobs.filter(j=>j.room===t.id);
      const last=tasks.findLast(j=>['solo','lead'].includes(j.role));
      const pending=tasks.find(active)||tasks.find(j=>j.status==='queued');
      const respond=S.accounts.some(a=>a.requests.some(x=>tasks.some(j=>j.id===x.job)));
      const source=t.origin?.kind==='chatgpt'?'ChatGPT':t.origin?.kind==='codex'?'Codex':roomTitle(t);
      const label=respond?'Ждёт ответа':t.held?'На паузе':pending?states[pending.status]:!last && !t.origin && !t.anchor?'Новый':source;
      const status=respond||t.held?'waiting':pending?.status;
      const stamp=new Date(t.updated).toDateString()===new Date().toDateString()?time(t.updated):new Date(t.updated).toLocaleDateString('ru',{day:'numeric',month:'short'});
      return button('room-open','<span class="roomName">'+(status?dot(status):'')+(t.persistent?'<b>∞</b> ':'')+esc(t.name)+'</span>'+
        '<span class="jobtop"><span class="cut">'+esc(label)+' · '+who(t.lead)+'</span><small>'+stamp+'</small></span>',t.id,
        'job '+(t.id===current?.id?'focus':''),t.name+' · '+(last?.prompt?.slice(0,120)||t.cwd));
    }).join('');
  }).join('');
}

function updateModePreview() {
  if (!room) return;
  const requested = persistentIntent($('#chatText').value, room.persistent).persistent;
  const enabled = room.running ? !!room.persistent : requested;
  const toggle = $('#persistent');
  toggle.setAttribute('aria-pressed', String(enabled));
  toggle.title = (enabled ? 'Выключить' : 'Включить') + ' Persistent' +
    (room.running ? ' со следующего сообщения' : '') + '. GPT-6.3 Astra работает до результата и может расходовать больше лимита.';
  const hint = room.mode === 'read-only' ? 'Чтение' : 'Правка проекта';
  const ongoing = room.jobs.find(j => active(j) || j.status === 'queued');
  const next = room.running && ongoing && !!ongoing.persistent !== !!room.persistent;
  $('#chatHint').textContent = next ? 'Режим изменён для следующей задачи' : hint +
    (enabled ? ' · Astra' : '') + (!room.running && requested !== !!room.persistent ? ' · по запросу' : '');
}

$('#chatText').addEventListener('input',()=>{
 if(!room)return;
 cacheDraft(room.id,$('#chatText').value);updateModePreview();sizeComposer();suggestCommands();
 $('#chatSend').disabled=roomSending || (room.running&&!room.jobs.some(j=>j.status==='running')&&!$('#chatText').value.trim().startsWith('/'));
});

function renderRoomList(current) {
  $('#roomItems').innerHTML = roomList(current) ||
    '<div class="empty"><p class="sub">Отдельная история и команда для каждой цели</p></div>';
}

function workStats(job) {
 const stats=job.stats;
 if (!stats || !(job.at || stats.auto || stats.manual || stats.tokens!=null)) return '';
 const parts=[];
 if (job.autoReview!==undefined) parts.push(job.reviewer==='user'?'Ручной режим':
   job.reviewer==='auto_review'||job.reviewer==='guardian_subagent'?'Автопроверка Codex':
   job.autoReview?'Запрошена автопроверка':'Запрошено ручное подтверждение');
 const seconds=ms=>Number((ms / 1000).toFixed(1)).toLocaleString('ru')+' с';
 if(stats.auto)parts.push('Проверено '+(stats.approved+stats.rejected)+' из '+stats.auto+' за '+seconds(stats.reviewMs));
 if(stats.rejected)parts.push('Не одобрено '+stats.rejected);
 if(stats.manual)parts.push('Вручную '+stats.manual+' · ожидание '+seconds(stats.manualMs));
 if(stats.tokens!=null)parts.push(Number(stats.tokens).toLocaleString('ru')+' ток.'+
   (stats.cached==null?'':' (из кэша '+Number(stats.cached).toLocaleString('ru')+')'));
 return parts.length?'<div class="workStats">'+esc(parts.join(' · '))+'</div>':'';
}
function roundStats(jobs){
 const stats=jobs.map(j=>j.stats||{});
 const counted=stats.filter(s=>s.tokens!=null);
 const total=key=>stats.reduce((v,s)=>v+(s[key]||0),0);
 if(!counted.length && !total('auto') && !total('manual'))return '';
 const pieces=[];
 if(counted.length)pieces.push(Number(total('tokens')).toLocaleString('ru')+' ток.'+
   (counted.length!==jobs.length?' за '+counted.length+' из '+jobs.length+' этапов':''));
 if(counted.length && counted.every(s=>s.cached!=null))pieces.push('из кэша '+Number(total('cached')).toLocaleString('ru'));
 else if(counted.some(s=>s.cached!=null))pieces.push('из кэша ≥ '+Number(total('cached')).toLocaleString('ru'));
 if(total('auto'))pieces.push('автопроверок '+total('auto')+' за '+(total('reviewMs')/1000).toLocaleString('ru',{maximumFractionDigits:1})+' с');
 if(total('manual'))pieces.push('вручную '+total('manual')+' · ожидание '+(total('manualMs')/1000).toLocaleString('ru',{maximumFractionDigits:1})+' с');
 const profiles=[...new Set(jobs.filter(j=>j.at).flatMap(j=>[...(j.transfers||[]).map(a=>a.account),j.account]))];
 const identities = profiles.length > 1 ? '<div>Участники · '+profiles.map(esc).join(' · ')+'</div>' : '';
 return '<div class="roundStats" title="По данным Codex. Кэш входит в общий счётчик. Время проверок суммируется и на параллельных шагах.">'+identities+esc(pieces.join(' · '))+'</div>';
}
function messageBubble(text,created) {
  return '<div class="entry user" title="'+(created?date(created):'')+'">'+esc(text)+'</div>';
}
function historicMessages(rows,source) {
  return rows.map(x=>'<section class="turn archiveTurn">'+(x.prompt?messageBubble(x.prompt,x.created):'')+
    (x.text?'<div class="entry assistant">'+rich(x.text)+'<div class="answerFooter">'+
    '<small>'+esc(source||x.account||'Orbit')+'</small>'+button('room-copy-archive',i('copy'),String((archive.rows.length?archive.rows:room.seed||[]).indexOf(x)),'square','Копировать ответ')+'</div></div>':'')+'</section>').join('');
}
function progressLabel(jobs) {
  const live=jobs.filter(active);
  const review=live.find(j=>j.stats?.checking);
  if(review)return 'Codex проверяет разрешение';
  if(live.length>1)return 'Работают '+live.length+' агента';
  const j=live[0];
  if(j?.wakeAt)return 'Ожидание до '+time(j.wakeAt);
  if(j?.status==='stopping')return 'Останавливаю работу';
  if(j)return ({lead:'Планирование',work:'Выполнение задачи',review:'Проверка результата',report:'Подготовка ответа'})[j.role]||
    ({cmd:'Выполнение команды',file:'Изменение файлов',tool:'Работа с инструментом'})[j.activity]||'В работе';
  if(jobs.some(j=>j.status==='queued'))return 'В очереди';
  if(jobs.some(j=>j.status==='interrupted'))return 'Прервано';
  if(jobs.at(-1)?.status==='cancelled')return 'Остановлено';
  if(jobs.at(-1)?.status==='failed')return 'Ошибка';
  return 'Ход работы';
}
function renderRound(jobs,r) {
  const first=jobs[0], reply=jobs.find(j=>['solo','report'].includes(j.role));
  const live=jobs.some(active),pending=jobs.find(j=>j.status==='queued');
  const label=progressLabel(jobs);
  const outline=button('room-activity',(live?'<span class="workingMark"></span>':'')+esc(label)+i('next'),first.id,'taskstep','Ход работы и статистика');
  let html='<section class="turn" data-round="'+first.id+'">'+messageBubble(first.prompt,first.created);
  const updates=jobs.flatMap(j=>j.steering||[]);
  for(const item of updates)html+=messageBubble(item);
  if(live || pending || !reply?.publicText)html+=outline;
  if(pending&&!live){
    const reason=jobs.find(j=>j.status==='queued' && !j.after && !j.wait?.length)?.waiting || pending.waiting;
    if(reason)html+='<div class="waitingReason">'+esc(reason)+'</div>';
    if(!r.held&&!S.paused)html+=button('room-leader',r.auto?'Сменить ведущего':'Выбрать другой аккаунт',r.id,'border');
  }
  if(reply?.publicUpdate && !reply.publicText && live)html+='<div class="publicUpdate">'+esc(reply.publicUpdate.slice(-900))+'</div>';
  for(const j of jobs){
    const req=account(j.account)?.requests.find(x=>x.job===j.id);
    for(const update of j.updates||[]) {
      if(update.text!==reply?.publicText)html+='<div class="publicUpdate">'+rich(update.text)+'</div>';
    }
    if(req){
      const text=req.questions?.map(q=>q.question).join('\n')||req.reason||'Требуется решение';
      html+='<div class="notice questionNote"><b>'+who(j.account)+' ждёт ответа</b><div>'+esc(text)+'</div>'+button('review','Ответить',j.id,'border')+'</div>';
    }
    const warning=j.reviewWarning || j.reviewNotice;
    if(warning && (active(j) || !reply?.publicText))html+='<div class="notice">'+esc(warning)+'</div>';
    if(j.error && !reply?.publicText && !live && !pending && ['failed','interrupted'].includes(j.status))
      html+='<div class="notice">'+esc(j.error)+'</div>';
  }
  if(reply?.publicText) {
    html+='<div class="entry assistant">'+rich(reply.publicText)+
       '<div class="answerFooter">'+button('room-copy',i('copy'),reply.id,'square','Скопировать ответ')+
       '<small>'+who(reply.account)+'</small>'+(!live&&!pending?outline:'')+'</div></div>';
  } else if(!pending && !live && jobs.some(j=>j.role==='work' && j.status==='done')) {
    html+='<p class="sub">Сохранились результаты отдельных шагов. Их можно открыть в ходе работы.</p>';
  }
  return html+'</section>';
}
function drawConversation(r) {
  const box=$('#conversation');
  const same=box.dataset.room===r.id;
  const selection=getSelection();
  if(same&&selection.toString()&&box.contains(selection.anchorNode))return;
  const bottom=!same||box.scrollHeight-box.scrollTop-box.clientHeight<70,top=box.scrollTop;
  const groups=new Map();
  for(const job of r.jobs) {
    if(!groups.has(job.round))groups.set(job.round,[]);
    groups.get(job.round).push(job);
  }
  const rounds=Array.from(groups.entries()), source=r.origin?.kind==='chatgpt'?'ChatGPT':r.origin?.account;
  const earlier=rounds.length>visibleRounds;
  const rows=archive.rows.length?archive.rows:(r.seed||[]);
  let html=archive.error?'<div class="notice">'+esc(archive.error)+'</div>':'';
  if(earlier||archive.before)html+='<div class="older">'+button('room-earlier','Предыдущие сообщения','','border')+'</div>';
  if(!earlier)html+=historicMessages(rows.filter(x=>!x.after),source);
  for(const [id,jobs] of rounds.slice(-visibleRounds)) {
    html+=renderRound(jobs,r);
    html+=historicMessages(rows.filter(x=>x.after===id),source);
  }
  if(!html)html='<div class="empty welcome">'+art+'<h2>С чего начнём?</h2><p class="sub">'+
    (r.auto?'Ведущий распределит работу между участниками.':'Опишите задачу или продолжите существующую переписку.')+'</p>'+
    '<div class="row">'+button('lib-open',i('history')+'Открыть чат','','border')+button('room-edit',i('settings')+'Настроить','','border')+'</div></div>';
  if(!same||html!==box.lastHTML) {
    box.innerHTML=html;box.lastHTML=html;box.dataset.room=r.id;
    box.scrollTop=bottom?box.scrollHeight:top;
  }
  showEndButton();
}
function showEndButton(){
 const box=$('#conversation');
 $('#toEnd').hidden=box.scrollHeight-box.scrollTop-box.clientHeight<150;
}
$('#conversation').addEventListener('scroll',showEndButton);
function sizeComposer() {
 const field=$('#chatText');
 if(!field.isConnected || page!=='chats')return;
 field.style.height='auto';
 field.style.height=Math.min(field.scrollHeight,Math.min(240,window.innerHeight*0.28))+'px';
}
window.addEventListener('resize',()=>{sizeComposer();showEndButton()});
function renderRoom() {
 const box=$('#conversation'),r=room,head=$('#roomHead');
 renderRoomList(r);
 $('#composerDock').hidden=!r;
 const notice=$('#desktopNotice');
 notice.hidden=!r?.desktopMismatch;
 if (!notice.hidden) notice.innerHTML=i('screen')+'<span>'+
  (r.unverifiedDesktop?'Проверьте вход Codex Desktop для этого чата.':'В Codex Desktop сменился аккаунт.')+
  ' '+(r.lead==='Default'?'Для продолжения выберите исполнителя.':'Новый вход не будет получать задания автоматически.')+
  '</span>'+button('room-leader','Выбрать аккаунт',r.id,'border');
 const available=S.accounts.filter(a=>a.state==='online'&&a.ready!==false&&!a.blocked&&!profileBusy(a));
 $('#availableCount').textContent=available.length+' / '+S.accounts.length;
 $('#availableCount').parentElement.title='Свободных профилей '+available.length+' · отдельных аккаунтов '+distinctProfiles(available);
 $('#queueToggle').innerHTML=i(S.paused?'play':'pause')+(S.paused?'Запустить очередь':'Пауза очереди');
 $('#queueToggle').classList.toggle('chosen',S.paused);
 const drawer=button('room-list',i('panel'),'','square drawer','Показать или скрыть чаты');
 if(!r){
  head.innerHTML=drawer+'<h2>Чаты Orbit</h2>';
  box.innerHTML='<div class="empty welcome">'+art+'<h2>С чего начнём?</h2><p class="sub">Создайте чат для проекта или откройте историю Codex и ChatGPT.</p><div class="row">'+button('room-new','Новый чат','','primary')+button('lib-open','Открыть чат','','border')+'</div></div>';
  box.lastHTML='';box.dataset.room='';return;
 }
 const running=r.jobs.find(x=>active(x)||x.status==='queued');
 const leaderButton=button('room-leader',r.lead==='Default'?i('screen')+' '+(r.desktopMismatch?'Проверить вход':'Codex Desktop')+' ⌄':
  (r.auto?'Ведущий · ':'Аккаунт · ')+who(r.lead)+' ⌄',r.id,'border leaderButton'+(r.lead==='Default'?' desktopRail':''), (account(r.lead)?.name||r.lead)+' · '+(r.auto?'Сменить ведущего':'Сменить аккаунт'));
 const lead=account(r.lead);
 const label=r.auto?'Команда · '+r.team.length:r.fallback?'Резерв · '+(r.team.length-1):r.origin?.linked?'Codex':r.localOnly?'Локальный чат':'Один агент';
 const tip=esc(r.cwd+(r.transfer?' · '+r.transfer.from+' → '+r.transfer.to+' · '+r.transfer.reason:''));
 const heading=drawer+'<div class="roomCaption cut"><h2 class="cut" title="'+esc(r.name)+'">'+esc(r.name)+'</h2><div class="sub cut" title="'+tip+'">'+esc(short(r.cwd))+' · '+label+'</div></div>'+
  '<div class="row headActions">'+leaderButton+button('room-hold',r.held?'Продолжить чат':i('pause'),r.id,r.held?'primary':'square',
    r.held?'Снять паузу с этого чата':'Приостановить следующие шаги чата')+
  (running?button('room-stop',i('stop')+'Остановить',running.round,'border stopButton'):'')+
  button('room-edit',i('settings'),'','square','Модель, инструкции и команда')+'</div>';
 if(head.lastHTML!==heading){head.innerHTML=heading;head.lastHTML=heading}
 const confirm=$('#reviewMode');
 confirm.setAttribute('aria-pressed',String(!!r.autoReview));
 confirm.textContent=r.autoReview?'Автопроверка':'Вручную';
 confirm.title=(r.autoReview?'Codex проверяет разрешения':'Вы проверяете разрешения')+
  (r.auto?' у всей команды':' в этом диалоге')+'. Изменение действует со следующего запуска.';
 const canSteer=r.jobs.some(j=>j.status==='running');
 $('#roomModel').textContent=(r.model||'Авто')+' ⌄';
 updateModePreview();
 $('#chatText').placeholder=canSteer?'Уточните задачу для работающих агентов…':'Напишите сообщение или / для команд';
 const send=canSteer?'Уточнить':r.held||S.paused?'В очередь':'Отправить';
 $('#chatSend').title=send+' · Enter';
 $('#chatSend').setAttribute('aria-label',send);
 $('#chatSend').innerHTML=(canSteer||r.held||S.paused?send:'')+i('send');
 $('#chatSend').disabled=(r.running && !canSteer && !$('#chatText').value.trim().startsWith('/'))||roomSending;
 $('#chatFoot').innerHTML=(r.origin?.kind==='codex'&&!r.running?button('cmd-sync',i('refresh')+'История Codex','','','Подгрузить новые сообщения из Codex'):'')+
   button('cmd-status',lead?esc(availability(lead)):'Профиль недоступен','','','Статус и лимиты')+
   (lead?.blocked?button('room-leader','Сменить',r.id,'switchQuick'):'');
 sizeComposer();
 drawConversation(r);
}

function selectLeader() {
 const current = room.jobs.find(j => active(j) || j.status === 'queued');
 const needsPersistent = current?.persistent || room.persistent;
 const profiles = [...S.accounts].sort(preferCapacity);
 const choices = profiles.map(a => {
  const unsupported = needsPersistent && !a.persistentModels?.length;
  const wrongAccess = !room.auto && room.mode==='workspace-write' && a.canWrite===false;
  const disabled = !availableProfile(a) || unsupported || wrongAccess ||
    (!room.auto && current && active(current));
   const confirmLogin = a.desktop && room.desktopMismatch;
  const selected = a.id === room.lead && !confirmLogin;
  const load = profileBusy(a);
   const balance = a.state==='online' && !a.pendingSwitch ? quotaText(a) : '';
  const info = unsupported ? 'Нет Persistent' : a.blocked ? 'Лимит исчерпан' : wrongAccess ? 'Только чтение' :
    a.state !== 'online' ? states[a.state] : a.ready===false ? 'Проверяем' : load ? 'Занят' : 'Свободен';
  return '<button type="button" class="leaderOption border '+(a.desktop?'desktopOption ':'')+(selected?'chosen':'')+'" data-act="room-set-leader" data-id="'+
    esc(a.id)+'" '+(disabled || selected ? 'disabled' : '')+'>'+dot(disabled?'offline':load?'running':'online')+
    '<span>'+(a.desktop?i('screen')+' ':'')+esc(profileLabel(a))+(selected?(room.auto?' · ведущий':' · выбран'):confirmLogin?' · Выбрать этот вход':'')+
    '<small>'+esc([planName(a),info,quotaPeers(a)].filter(Boolean).join(' · '))+'</small></span><b>'+esc(balance)+'</b></button>';
 }).join('');
 const hint = !current ? '' : room.auto ? 'Текущий шаг завершится у своего исполнителя. Следующие этапы и итоги перейдут новому ведущему.' :
  active(current) ? 'Дождитесь ответа или остановите текущее задание перед сменой аккаунта.' :
  'После выбора доступного аккаунта этот же запрос продолжится с сохранённого места, если очередь и чат не на паузе.';
 const pending = hint ? '<p class="sub">'+hint+'</p>' : '';
 modal(room.auto?'Сменить ведущего':'Сменить аккаунт','<p class="sub">Остаток указан для каждого периода Codex. Выбранный профиль получит недавнюю историю, инструкции и результаты этого чата. Переписка останется в Orbit.</p>'+
  '<input type="search" id="profileLookup" placeholder="Найти профиль" aria-label="Поиск профиля для продолжения"><div class="leaderChoices">'+choices+'</div><p class="sub" id="noProfiles" hidden>По этому запросу профилей нет</p>'+pending);
 $('#profileLookup').oninput=e=>{
  const term=e.target.value.trim().toLowerCase();
  const buttons=[...dialog.querySelectorAll('.leaderOption')];
  for(const node of buttons)node.hidden=!profileLabel(account(node.dataset.id)).toLowerCase().includes(term);
  $('#noProfiles').hidden=buttons.some(node=>!node.hidden);
 };
 dialog.dataset.room = room.id;
  watchLogin(account('Default'));
 dialog.dataset.revision = String(room.revision);
}

function showActivity(id) {
 const jobs=room.jobs.filter(j=>j.round===id);
 const names={lead:'Планирование',work:'Задание',review:'Проверка',solo:'Ответ',report:'Общий ответ'};
 modal('Ход работы',roundStats(jobs)+jobs.map(j=>{
   const note=j.routing||j.alert;
   return '<section class="activityBlock"><div class="row">'+dot(j.status)+'<b>'+esc(names[j.role])+' · '+who(j.account)+'</b><small>'+esc(states[j.status])+'</small></div>'+
     (j.role==='work'?'<p class="sub">'+esc(j.prompt)+'</p>':'')+
     (j.questions||[]).filter(q=>!q.reply && !active(j)).map(q=>'<p class="sub">Вопрос завершённого этапа · '+esc(q.items.map(x=>x.title).join(' · '))+'</p>').join('')+
     (j.model?'<div class="sub">'+esc(j.model)+(j.persistent?' · Persistent':'')+'</div>':'')+
     (j.role==='work'&&j.publicText?'<details><summary>Результат</summary>'+rich(j.publicText)+'</details>':'')+
     (note?'<div class="route">'+esc(note)+'</div>':'')+
     (j.waiting?'<div class="waitingReason">'+esc(j.waiting)+'</div>':'')+
     (j.error?'<div class="notice">'+esc(j.error)+'</div>':'')+
     (j.reviewNotice||j.reviewWarning?'<div class="notice">'+esc(j.reviewNotice||j.reviewWarning)+'</div>':'')+
     workStats(j)+button('room-log','Журнал действий',j.id,'border')+'</section>';
 }).join(''));
}
async function roomAction(k,id,el){
 if(k==='room-list'){
   document.body.classList.toggle(matchMedia('(max-width:740px)').matches?'drawerOpen':'hideRooms');
   sizeComposer();return;
 }
 if(k==='room-bottom'){$('#conversation').scrollTop=$('#conversation').scrollHeight;return}
 if(k==='room-earlier'){
   el.disabled=true;
   try{
    const box=$('#conversation'),start=box.scrollTop,previous=box.scrollHeight,current=room;
    if(new Set(room.jobs.map(j=>j.round)).size>visibleRounds)visibleRounds+=32;
    else if(archive.before){
      const old=archive;
      const data=await api('archivePage',{id:room.id,before:old.before});
      if(old!==archive || room.id!==current.id || data.version!==old.version)return;
      archive={...old,before:data.before,rows:[...data.rows,...old.rows]};
    }
    drawConversation(room);
    box.scrollTop=start+box.scrollHeight-previous;
   }finally{el.disabled=false}
   return;
 }
 if(k==='room-activity')return showActivity(id);
 if(k==='room-copy-archive'){
   const text=(archive.rows.length?archive.rows:room.seed||[])[+id]?.text;
   if(text){await navigator.clipboard.writeText(text);toast('Скопировано')}
   return;
 }
 if(k==='room-preset-save'||k==='room-preset-delete'){
   const remove=k==='room-preset-delete',name=$('#presetName').value.trim(),preset=$('#teamPreset').value;
   if(remove && el.dataset.check!==preset){el.dataset.check=preset;$('#presetFeedback').textContent='Нажмите ещё раз, чтобы удалить сохранённый состав. Открытые чаты сохранят настройки.';return}
   el.disabled=true;
   try {
    const data={...teamInput(),name,id:preset,remove};
    S.teams=await api('saveTeam',data);
    const selected=remove?'':S.teams.find(t=>t.name===name)?.id;
    $('#teamPreset').innerHTML=presetOptions(selected);
    $('#presetRemove').hidden=!selected;
    delete $('#presetRemove').dataset.check;
    if(remove)$('#presetName').value='';
    $('#presetFeedback').textContent=remove?'Состав удалён':'Состав и роли сохранены. Выберите эту команду в другом чате.';
    $('#err').hidden=true;
   }finally{el.disabled=false}
   return;
 }
 if(k==='room-none'||k==='room-all'){
   dialog.querySelectorAll('.member').forEach(x=>{const a=account(x.value);x.checked=k==='room-all'&&a.state==='online'&&!a.blocked});
   syncConfig();return;
 }

 if(k==='room-hold' && room?.id === id){
  el.disabled = true;
  try {
   const held = await api('holdRoom', {id, revision:room.revision, value:!room.held});
   await poll(true);
   toast(held ? 'Новые шаги чата на паузе. Текущие выполняются.' :
    S.paused ? 'Пауза чата снята. Общая очередь ещё на паузе.' : 'Пауза чата снята');
  } finally {el.disabled = false}
  return;
 }
 if(k==='room-leader')return selectLeader();
 if(k==='room-set-leader'){
  el.disabled=true;
  try{
   await api('leader',{id:dialog.dataset.room,revision:Number(dialog.dataset.revision),lead:id,loginVersion:id==='Default'?dialog.dataset.watchVersion:undefined});
   dialog.close();
   await poll(true);
   toast((room?.auto?'Ведущий · ':'Аккаунт · ')+(account(id)?.name||id));
  }finally{el.disabled=false}
  return;
 }
 if(k==='room-open')return openRoom(id);
 if(k==='room-import'){
  const j=job(id);
  if(j.thread && !j.ephemeral && /^[a-f0-9-]{36}$/i.test(j.thread)){
    el.disabled=true;
    try {
      const match=S.rooms.find(r=>r.anchor?.thread===j.thread && r.anchor.account===j.account);
      if(match)return await openRoom(match.id);
      const source={account:j.account,id:j.thread};
      const {info}=await api('libraryPreview',source);
      if(info.room)return await openRoom(info.room);
      if(!info.linkable) return await openLibrary(j.account);
      const rid=await api('libraryOpen',{...source,linked:true,lead:j.account});
      return await openRoom(rid);
    }finally{el.disabled=false}
  }
  roomConfig(null);$('#roomName').value=j.prompt.slice(0,54).replace(/\s+/g,' ');$('#leader').value=j.account;
  $('#leader').disabled=true;$('#roomCwd').value=j.cwd;$('#roomCwd').disabled=true;$('#roomCwd').dataset.source=id;
  $('#modal [data-act=room-pick]').hidden=true;
  document.querySelectorAll('.member').forEach(x=>x.checked=x.value===j.account);
  syncConfig();
  $('#roomName').insertAdjacentHTML('beforebegin','<p class="sub">Скопируются до 12 последних пар «вопрос — ответ» этой цепочки. Источник останется без изменений.</p>');
  return
 }
 if(k==='room-new')return roomConfig(null);
 if(k==='room-edit')return room.running?statusModal():roomConfig(room);
 if(k==='room-pick'){const p=await api('pick');if(p)$('#roomCwd').value=p;return}
 if(k==='room-save'){
  el.disabled=true;
  try{
   const rid=await api('configure',{id,source:$('#roomCwd').dataset.source,name:$('#roomName').value,rule:$('#rule').value,cwd:$('#roomCwd').value.trim(),
    revision:id?Number(dialog.dataset.revision):undefined,autoReview:$('#roomReview').checked,persistent:$('#roomPersistent').checked,mode:$('#access').value,
    desktopVersion:dialog.dataset.desktopVersion,model:$('#chatModelChoice').value,localOnly:!!$('#onlyLocal')?.checked,...teamInput()});
   dialog.close();await openRoom(rid);$('#chatText').focus()

  }finally{el.disabled=false}
  return
 }
 if(k==='room-copy'){await navigator.clipboard.writeText(room.jobs.find(x=>x.id===id).publicText);toast('Скопировано');return}
 if(k==='room-log'){
  const j=await api('job',{id});
  const names={cmd:'Команда',tool:'Инструмент',file:'Изменения',approval:'Автопроверка',manualReview:'Ручное решение',sleep:'Ожидание'};
  const logs=j.log.filter(l=>Object.hasOwn(names,l.kind));
  modal('Журнал · '+(account(j.account)?.name||j.account),button('room-activity','← Все шаги',j.round,'border')+
    '<p class="sub">'+esc(j.cwd)+' · '+states[j.status]+'</p>'+workStats(room.jobs.find(x=>x.id===id)||{})+
    (logs.map(l=>'<details class="actionLog"><summary>'+names[l.kind]+' · '+esc(l.text.slice(0,82))+'</summary><pre>'+
     esc(l.text+'\n'+(l.receipt||l.output||''))+'</pre></details>').join('') || '<p class="sub">Действий с инструментами не было.</p>'));return
 }

 if(k==='room-stop'){await api('stopRound',{id});await poll(true);return}
 if (k === 'room-review-mode' && room) {
  el.disabled = true;
  try {
   const current=room;
   const enabled=await api('autoReview',{id:current.id,revision:current.revision,value:!current.autoReview});
   await poll(true);
   const scope=current.auto ? ' для всей команды' : ' для этого диалога';
   toast((enabled ? 'Автопроверка Codex' : 'Ручное подтверждение') + scope +
     (current.jobs.some(active) ? '. Уже запущенные шаги сохранят свой режим.' : ''));
  } finally {el.disabled=false}
  return;
 }
 if (k === 'room-persistent' && room) {
  el.disabled = true;
  try {
   await api('persistent', {id:room.id, revision:room.revision, value:!room.persistent});
   await poll(true);
  } finally { el.disabled = false; }
  return;
 }
 if (k === 'room-send' && room && !roomSending) {
  const prompt = $('#chatText').value.trim();
  if (!prompt) return;
  if(prompt==='/'){suggestCommands(true);$('#chatText').focus();return}
  const current = room;
  if(prompt.startsWith('/') && await handleSlash(prompt))return;
  if(!prompt.startsWith('/'))await commandTail;
  if(roomSending || room?.id!==current.id || $('#chatText').value.trim()!==prompt)return;
  const activeJob = room.jobs.find(j => j.status === 'running');
  if (room.running && !activeJob) return;
  roomSending = true;
  $('#conversation').scrollTop=$('#conversation').scrollHeight;
  $('#chatSend').disabled = true;
  try {
   if (activeJob) {
    const result = await api('steer', {id:current.id, round:activeJob.round, prompt});
    if (result.missed) toast('Уточнение приняли ' + result.received + ' исполнителей. Часть шагов уже завершилась.');
   } else {
    await api('speak', {id:current.id, prompt, revision:room.revision, loginVersion:account(current.lead)?.loginVersion});
   }
   if (room?.id === current.id && $('#chatText').value.trim() === prompt) {
     $('#chatText').value='';hidePalette();sizeComposer();
   }
   if(drafts.get(current.id)?.trim()===prompt || !drafts.has(current.id))await cacheDraft(current.id,'',0);
   await poll(true);
  } finally {
   roomSending = false;
   $('#chatSend').disabled = !!room?.running && !room.jobs.some(j => j.status === 'running');
  }
 }
}
