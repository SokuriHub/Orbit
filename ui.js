'use strict';
const $=q=>document.querySelector(q),dialog=$('#modal');
const token=location.hash.slice(1)||sessionStorage.orbit;sessionStorage.orbit=token;history.replaceState(null,'','/');
const paths={terminal:'M4 5l7 7-7 7M13 19h8',people:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M22 21v-2a4 4 0 0 0-3-4M17 3a4 4 0 0 1 0 8',down:'M12 5v14M5 12l7 7 7-7',panel:'M3 4h18v16H3zM9 4v16',check:'M4 12l5 5L20 6',chats:'M4 4h16v13H9l-5 4zM8 9h8M8 13h5',plus:'M12 5v14M5 12h14',refresh:'M20 5v5h-5M4 19v-5h5M5 9a7.5 7.5 0 0 1 14-1l1 2M4 14l1 2a7.5 7.5 0 0 0 14-1',search:'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',queue:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',history:'M4 5v5h5M4 10a8 8 0 1 1 1 7M12 8v5l3 2',settings:'M4 6h6m4 0h6M4 12h11m4 0h1M4 18h3m4 0h9M10 4v4h4V4zM15 10v4h4v-4zM7 16v4h4v-4z',screen:'M3 4h18v13H3zM12 17v4M8 21h8',folder:'M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10H3zM3 10h18',expand:'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5',send:'M12 19V5M5 12l7-7 7 7',play:'M6 4v16l14-8z',pause:'M8 5v14M16 5v14',close:'M6 6l12 12M6 18 18 6',stop:'M5 5h14v14H5z',next:'M5 12h14M13 6l6 6-6 6',copy:'M9 9h12v12H9zM5 15H3V3h12v2',inbox:'M3 13l4-9h10l4 9v7H3zM3 13h5l2 3h4l2-3h5',more:'M5 12h.2M12 12h.2M19 12h.2'};
const i=k=>'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+(k==='more'?3.5:1.75)+'"><path d="'+paths[k]+'"/></svg>';
document.querySelectorAll('[data-i]').forEach(x=>{
 x.insertAdjacentHTML('afterbegin',i(x.dataset.i));
 if(!x.title && x.textContent.trim()) x.title=x.textContent.trim();
 if(x.title)x.setAttribute('aria-label',x.title);
});
const esc=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const button=(act,txt,id='',cls='',tip='')=>'<button type="button" class="'+cls+'" data-act="'+act+'" data-id="'+esc(id)+'" title="'+esc(tip)+'"'+(tip?' aria-label="'+esc(tip)+'"':'')+'>'+txt+'</button>';
const opt=(v,t,b)=>'<option value="'+esc(v)+'" '+(b?'selected':'')+'>'+esc(t)+'</option>';
const dot=k=>'<i class="dot '+k+'"></i>',short=p=>p?.split(/[\\/]/).filter(Boolean).at(-1)||'Папка проекта';
const time=t=>new Date(t).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}),date=t=>new Date(t).toLocaleDateString('ru',{day:'numeric',month:'short'})+' · '+time(t);
const titles={grid:'Обзор',chats:'Чаты',queue:'Очередь',history:'Локальные чаты'},states={online:'Подключён',login:'Войти',offline:'Нет связи',connecting:'Подключение',running:'В работе',queued:'В очереди',starting:'Запуск',done:'Готово',interrupted:'Обрыв связи',cancelled:'Остановлено',failed:'Ошибка',stopping:'Остановка'};
const colors=['#b8f57f','#b09bff','#74cefa','#ffb47f','#f3a5db','#6ae4cc'];
const tone=n=>colors[n%colors.length];
function orb(n){
 const c=tone(n),k=n%4;
 return '<svg class="orb" viewBox="0 0 42 42" aria-hidden="true"><rect width="42" height="42" rx="13" fill="'+c+'" fill-opacity=".12"/><g stroke="'+c+'" fill="none" stroke-width="1.55" transform="rotate('+(-32+n*18)+' 21 21)">'+[
 '<circle cx="21" cy="21" r="10"/><ellipse cx="21" cy="21" rx="16" ry="4"/>',
 '<ellipse cx="21" cy="21" rx="14" ry="6"/><ellipse cx="21" cy="21" rx="6" ry="14"/><circle cx="21" cy="21" r="3" fill="'+c+'"/>',
 '<circle cx="21" cy="21" r="12"/><ellipse cx="21" cy="21" rx="6" ry="12"/><path d="M9 21h24M12 14h18M12 28h18"/>',
 '<path d="M21 6q1 14 15 15-14 1-15 15Q20 22 6 21 20 20 21 6Z" fill="'+c+'" fill-opacity=".3"/><circle cx="31" cy="11" r="2"/>'][k]+'</g></svg>'
}
const art='<svg class="orbit-art" viewBox="0 0 220 110"><defs><radialGradient id="g" cx=".28" cy=".1" r=".82"><stop stop-color="currentColor"/><stop offset="1" stop-color="currentColor" stop-opacity=".04"/></radialGradient></defs><g fill="currentColor"><circle cx="33" cy="60" r="1.7"/><circle cx="170" cy="16" r="1.6"/><circle cx="77" cy="93" r="1.2"/><path d="M53 15l1.5 5 5 1-5 1-1.5 5-1-5-5-1 5-1zm122 58 2 6 6 2-6 1-2 6-1-6-6-1 6-2z"/></g><g transform="rotate(-20 110 55)" stroke="currentColor" fill="none"><ellipse cx="110" cy="55" rx="90" ry="23" stroke-dasharray="2 5" opacity=".36"/><ellipse cx="110" cy="55" rx="70" ry="15" opacity=".5"/><circle cx="110" cy="55" r="31" fill="var(--panel)" stroke-opacity=".4"/><circle cx="110" cy="55" r="30" fill="url(#g)" stroke="none"/><path d="M40 55a70 15 0 0 0 140 0"/><circle cx="53" cy="64" r="4" fill="currentColor"/></g></svg>';
let S={accounts:[],jobs:[],seq:-1},pref={},page='grid',filter='',pill='all',selected='',detail=null,parent='',toastTimer,working=false,fetching=false,draft='',sending=false;
const active=j=>['running','starting','stopping'].includes(j.status),account=id=>S.accounts.find(x=>x.id===id),job=id=>S.jobs.find(x=>x.id===id);
function toast(t){const el=$('#toast');el.textContent=t;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,3100)}
async function api(action,p={}){
 const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,...p})});
 if(!r.ok)throw Error('Соединение закрыто. Запустите Orbit с ярлыка.');
 const a=await r.json();if(a.error)throw Error(a.error);return a.result
}
async function poll(force=false){
 if(fetching&&!force)return;fetching=true;
 try{
  const v=await api('state',{seq:force?-1:S.seq});
  if(v&&v.seq>=S.seq){
   const oldLogin=S.accounts?.find(a=>a.desktop);
   S=v;
   const desktop=v.accounts.find(a=>a.desktop);
   if(desktop?.changedAt && desktop.changedAt!==oldLogin?.changedAt)
    toast('Вход изменился · '+desktop.name);
   if (dialog.open && dialog.dataset.watchLogin && account(dialog.dataset.watchLogin)?.loginVersion!==dialog.dataset.watchVersion) {
    dialog.close();
    toast('Вход изменился. Откройте список аккаунтов заново.');
   }
   if(parent&&['failed','interrupted'].includes(job(parent)?.status))parent='';
   if(!selected&&S.jobs.length)selected=[...S.jobs].reverse().find(x=>!x.room&&active(x))?.id||S.jobs.filter(x=>!x.room).at(-1)?.id||'';
   if(page==='chats'){await loadRoom()}else if(selected){const d=await api('job',{id:selected});if(selected===d.id)detail=d}
   render()
  }
  $('#sync').textContent='Локально · '+time(Date.now())
 }catch(e){$('#sync').textContent='Нет связи';$('#warning').textContent=e.message}
 finally{fetching=false}
}
function quotaRows(a) {
 if (a.pendingSwitch) return [];
 return [a.limits?.primary,a.limits?.secondary].filter(Boolean).map(r=>{
  const m=r.windowDurationMins;
  const label=!Number.isSafeInteger(m)||m<=0?'Период не указан':
    m===10080?'Неделя':m%1440===0?m/1440+' дн.':m%60===0?m/60+' ч':m+' мин';
  const left=Number.isFinite(r.usedPercent)&&r.usedPercent>=0 ? Math.max(0,100-r.usedPercent) : null;
  const amount=left===null?'—':Number(left.toFixed(2))+'%';
  return {label,left,amount,reset:r.resetsAt?'Сброс '+date(r.resetsAt*1000):'Время сброса неизвестно'};
 });
}
function planName(a) {
 if (a.pendingSwitch) return 'Проверяем вход';
 if (a.state!=='online') return states[a.state] || 'Нет связи';
 const plan=a.plan?.toLowerCase();
 const names={free:'Free',plus:'Plus',pro:'Pro',go:'Go',team:'Team',business:'Business',enterprise:'Enterprise',edu:'Edu',apikey:'API'};
 return (Object.hasOwn(names,plan)?names[plan]:plan?plan.toUpperCase():'Тариф неизвестен')+
  (plan && a.planSource==='login'?' · по входу':'');
}
function quotaText(a){
 const text=quotaRows(a).map(r=>r.label+' '+r.amount).join(' / ');
 return text?(a.limitError?'Было · ':'')+text : a.limitError?'Лимиты недоступны':'Нет данных о лимитах';
}
function quotaMeters(a,detail=false) {
 const rows=quotaRows(a);
 if (!rows.length) return '<div class="noQuota">'+esc(a.pendingSwitch?'Проверяем вход…':a.state==='online'?quotaText(a):states[a.state])+'</div>';
 return rows.map(({label,left,amount,reset})=>
  '<div class="meter" title="'+esc(reset)+'"><div class="limits"><span>'+label+'</span><b>'+amount+'</b></div>'+
  (left===null?'':'<div class="track"><i class="'+(left<=15?'low':'')+'" style="width:'+left+'%"></i></div>')+
  (detail?'<div class="sub resetAt">'+esc(reset)+'</div>':'')+'</div>').join('');
}
const quotaPeers=a=>a?.peers?.length?'Общий лимит с '+a.peers.map(id=>id==='Default'?'Codex Desktop':id).join(', '):'';
const distinctProfiles=accounts=>new Set(accounts.map(a=>[a.id,...(a.peers||[])].sort()[0])).size;
const profileBusy=a=>!!a?.occupiedBy || S.jobs.some(j=>j.account===a.id&&active(j));
const availableProfile=a=>a.state==='online'&&a.ready!==false&&!a.pendingSwitch&&!a.blocked;
function preferCapacity(a,b){
 const paid=a=>Number(a.planSource==='limits'&&a.plan!=='free'&&!a.limitError&&a.balance>10);
 return Number(availableProfile(b))-Number(availableProfile(a)) || paid(b)-paid(a) ||
  Number(!!a.limitError)-Number(!!b.limitError) || (b.balance??-1)-(a.balance??-1);
}
function watchLogin(a){
 if(!a?.loginVersion)return;
 dialog.dataset.watchLogin=a.id;
 dialog.dataset.watchVersion=a.loginVersion;
}
function card(a,n){
 const j=S.jobs.find(j=>j.account===a.id&&active(j)),r=a.requests[0],online=a.state==='online';
 const status=r?'Нужен ответ':j?states[j.status]:a.blocked?'Лимит':a.occupiedBy?'Занят':
  online?(a.ready===false?'Проверяем':'Свободен'):states[a.state];
 const caption=a.desktop?'Codex Desktop':a.name;
 const identity=a.desktop?[a.alias,a.user].filter(Boolean).join(' · ') || (a.pendingSwitch?'Проверяем вход…':'Default'):a.alias?a.id:'';
 const meta=[a.canWrite===false?'Чтение':'',a.limitError?'нет обновления':a.limitAt?time(a.limitAt):''].filter(Boolean).join(' · ');
 const cls='card '+(filter===a.id?'selected ':'')+(a.desktop?'desktopProfile ':'')+(a.limitError?'staleQuota':'');
 const action=r?'select':availableProfile(a)?'assign':a.state==='login'?'login':'refresh';
 const text=r?'Открыть':action==='assign'?'Задача':action==='login'?'Вход':'Обновить';
 return '<article class="'+cls+'" style="--tone:'+tone(n)+'" data-act="profile" data-id="'+esc(a.id)+'">'+
  '<div class="who">'+(a.desktop?i('screen'):orb(n))+'<div><h3 title="'+esc(a.name)+'"><span class="cut">'+esc(caption)+'</span>'+dot(a.state)+'</h3>'+
  '<div class="sub cut"><span class="planName '+(a.plan==='free'?'freePlan':'')+'">'+esc(planName(a))+'</span>'+esc(meta?' · '+meta:'')+'</div></div>'+
  button('info',i('more'),a.id,'square','Профиль и сброс лимитов')+'</div>'+
  (identity?'<div class="loginLine" title="'+esc(identity)+'">'+esc(identity)+'</div>':'')+
  (a.desktop&&a.changedAt?'<div class="sharedLimit">Вход изменён · '+date(a.changedAt)+'</div>':'')+
  (a.peers?.length?'<div class="sharedLimit">'+esc(quotaPeers(a))+'</div>':'')+
  '<div class="quotaStack">'+quotaMeters(a)+'</div><div class="foot"><span>'+dot(r?'waiting':j?.status||a.state)+' '+status+'</span>'+
  button(action,text+i('next'),r?r.job:a.id)+'</div></article>';
}
function profileFilters() {
 const current=$('#profileFind').value.trim().toLowerCase();
 const section=$('#profileKind').value;
 const matched=(id)=>profileBusy(account(id));
 const free=a=>a.state==='online'&&a.ready!==false&&!a.blocked&&!matched(a.id);
 const options=S.accounts.map((a,n)=>({a,n})).filter(({a})=>{
   if(current&&![a.id,a.name,a.plan,a.user].join(' ').toLowerCase().includes(current))return false;
   switch(section){
    case 'free':return free(a);
    case 'blocked':return a.blocked;
    case 'free-plan':return a.plan==='free';
    case 'desktop':return !!a.desktop;
    case 'busy':return matched(a.id);
    case 'write':return free(a)&&a.canWrite===true;
    case 'persistent':return free(a)&&a.persistentModels?.length;
    default:return true;
   }
 });
 if($('#byBalance').checked)options.sort((x,y)=>Number(free(y.a))-Number(free(x.a))||Number(!!x.a.blocked)-Number(!!y.a.blocked)||(y.a.balance??-1)-(x.a.balance??-1));
 $('#cards').innerHTML=options.map(({a,n})=>card(a,n)).join('') || '<p class="sub">Нет подходящих профилей</p>';
 $('#profileCount').textContent=options.length+' / '+S.accounts.length;
}
$('#profileFind').oninput=profileFilters;
$('#profileKind').onchange=profileFilters;
$('#byBalance').onchange=profileFilters;
function render(){
 const acc=S.accounts,jobs=S.jobs,online=acc.filter(a=>a.state==='online').length,busy=jobs.filter(active).length,queued=jobs.filter(j=>j.status==='queued').length;
 $('#title').textContent=titles[page];$('#crumb').textContent=filter?'ПРОФИЛЬ  /  '+account(filter)?.name:'РАБОЧЕЕ ПРОСТРАНСТВО';
 $('#nav').innerHTML=Object.entries(titles).map(([k,t])=>button('page',i(k)+t+(k==='queue'?'<small>'+(busy+queued)+'</small>':''),k,page===k?'chosen':'',t)).join('')+button('planner',i('expand')+'Планировщик','','','Планировщик')+button('devices',i('screen')+'Устройства','','','Устройства');
 $('#num').textContent=acc.length;$('#rail').innerHTML=acc.map((a,n)=>button('profile',(a.desktop?i('screen'):orb(n))+'<span class="cut">'+esc(a.desktop?'Codex Desktop':a.name)+'</span>'+dot(a.state),a.id,(a.id===filter?'chosen ':'')+(a.desktop?'desktopRail':''),a.name+' · '+planName(a))).join('');
 $('#machine').innerHTML=i('screen')+'<div class="cut"><div class="cut">'+esc(S.host)+'</div><small>Этот компьютер</small></div>';
 $('#pause').innerHTML=i(S.paused?'play':'pause')+(S.paused?'Продолжить':'Пауза');
 $('#pause').title='Управление запуском новых задач';
 $('#metrics').innerHTML='<span>'+dot('online')+' Подключено <b>'+online+' / '+acc.length+'</b></span><span>Аккаунтов <b>'+distinctProfiles(acc.filter(a=>a.state==='online'))+'</b></span><span>'+dot('running')+' В работе <b>'+busy+'</b></span><span>'+dot('queued')+' В очереди <b>'+queued+'</b></span><span class="sub">Остаток лимитов · наведи для времени сброса</span>';
 $('#cards').hidden=page!=='grid';$('#profileFilters').hidden=page!=='grid';if(page==='grid')profileFilters();
 $('#warning').innerHTML=[esc(S.issue),S.paused?'Запуск очереди приостановлен. Текущие задачи продолжаются.':'',...acc.flatMap(a=>a.requests.map(r=>button('review',esc(a.name)+' ждёт ответа →',r.job)))].filter(Boolean).join(' ');
 const t=$('#target'),old=t.value||pref.target;t.innerHTML=acc.map(a=>opt(a.id,a.name,a.id===old)).join('');
 $('#folder').innerHTML=i('folder')+'<span class="cut">'+esc(short(pref.cwd))+'</span>';$('#folder').title=pref.cwd||'Выберите рабочую папку';
 const prior = job(parent);
 $('#context').innerHTML=(prior?'Продолжение чата '+button('reset','Новый чат')+' · ':'')+
   (pref.write?'Изменение файлов':'Только чтение')+(prior?.persistent?' · ∞ Persistent':'')+
   ' · '+button('quick-review', (pref.quickReview ?? prior?.autoReview ?? true) ? 'Автопроверка' : 'Подтверждаю сам','','','Переключить подтверждения в быстром вводе');
 document.body.classList.toggle('chatmode',page==='chats');$('#rooms').hidden=page!=='chats';
 if(page==='chats'){renderRoom();return}
 $('#target').disabled=!!parent;renderList();renderDetails()
}
function renderList(){
 const q=$('#query').value.toLowerCase(),hist=page==='history';
 $('#listtitle').textContent=hist?'Недавние чаты':filter?account(filter).name:'Задачи';
 $('#pills').hidden=hist;
 $('#pills').innerHTML=Object.entries({all:'Все',active:'В работе',queued:'Ожидают',done:'Завершены'}).map(([key,title])=>button('pill',title,key,pill===key?'chosen':'')).join('');
 const rows=hist?S.accounts.flatMap(a=>a.recent.map(t=>({...t,account:a.id,prompt:t.title,created:t.updated*1000}))).sort((a,b)=>b.created-a.created):[...S.jobs].reverse();
 const list=rows.filter(j=>(!filter||j.account===filter)&&(!q||(j.prompt+' '+j.cwd).toLowerCase().includes(q))&&(hist||((page!=='queue'||active(j)||j.status==='queued'||pill==='done')&&(pill==='all'||(pill==='active'?active(j):pill==='done'?!active(j)&&j.status!=='queued':j.status===pill)))));
 $('#list').innerHTML=list.map(j=>'<div class="job '+(selected===j.id?'focus':'')+'" data-act="'+(hist?'recent':'select')+'" data-id="'+esc(j.id)+'" data-account="'+esc(j.account)+'" role="button" tabindex="0"><div class="jobtop"><span>'+dot(j.status||'')+esc(hist?account(j.account)?.name+' · '+phase(j.activity):states[j.status])+'</span><small>'+date(j.activity?.at||j.created)+'</small></div><p>'+esc(j.prompt.slice(0,220))+'</p><div class="meta">'+i('folder')+'<span class="cut">'+esc(short(j.cwd))+'</span>'+(hist?'':' · '+esc(account(j.account)?.name||j.account))+'</div>'+(j.waiting?'<div class="waitingReason">'+esc(j.waiting)+'</div>':'')+'</div>').join('')||'<div class="empty">'+i('inbox')+'<h3>'+(q||pill!=='all'?'Ничего не найдено':'Здесь пока пусто')+'</h3><p class="sub">'+(hist?'Доступные сессии появятся после подключения.':'Задачи из Orbit появятся здесь.')+'</p>'+button(hist?'refresh':'page',hist?'Обновить':'Открыть историю CLI →','history')+'</div>'
}

function renderDetails(){
 const el=$('#details'),j=detail;
 if(!j||selected!==j.id){el.innerHTML='<div class="empty">'+art+'<h2>Что поручим Codex?</h2><p class="sub">Выберите профиль и папку. Здесь появятся ход работы и ответ исполнителя.</p>'+button('new','Создать задачу '+i('next'))+'</div>';return}
 const a=account(j.account),req=a?.requests.find(r=>r.job===j.id),old=$('#details .scroll'),atEnd=!old||old.scrollHeight-old.scrollTop-old.clientHeight<60,top=old?.scrollTop||0;
 const opened=new Set([...el.querySelectorAll('details[open]')].map(x=>x.dataset.key));
 if(old?.dataset.id===j.id&&getSelection().toString()&&el.contains(getSelection().anchorNode))return;
 let html='<div class="bar"><div class="cut"><h2 class="cut">'+esc(a?.name||j.account)+' · '+states[j.status]+'</h2><div class="meta cut" title="'+esc(j.cwd)+'">'+esc(short(j.cwd))+' · '+esc(j.model||'Авто')+' · '+(j.mode==='read-only'?'Чтение':'Запись')+(j.turnTokens!=null?' · '+Number(j.turnTokens).toLocaleString('ru')+' ток. за шаг':j.tokens?' · '+Number(j.tokens).toLocaleString('ru')+' ток. в сессии':'')+'</div></div><div class="row">'+(active(j)||j.status==='queued'?button('stop',i('stop'),j.id,'border',j.room?'Остановить все шаги сообщения':'Остановить'):j.room?'':button('retry','Повторить',j.id,'border'))+button('closejob',i('close'),'','square','Снять выбор')+'</div></div><div class="scroll" data-id="'+j.id+'"><div class="entry user"><div class="entryhead">Вы · '+date(j.created)+'</div>'+esc(j.prompt)+'</div>';
 if(j.after)html+='<p class="sub">После задачи '+button('select',esc(job(j.after)?.prompt.slice(0,35)),j.after)+(j.forward?' · с ответом':'')+'</p>';
 if(j.status==='queued')html+='<div class="notice">'+esc(j.waiting||job(j.id)?.waiting||'Ожидает запуска')+'</div>';
 if(j.reviewNotice || j.reviewWarning)html+='<div class="notice">'+esc(j.reviewNotice || j.reviewWarning)+'</div>';
 if(j.routing)html+='<div class="route">'+esc(j.routing)+'</div>';
 const endIndex=j.log.findLastIndex(l=>l.kind==='answer' && l.text && !l.questions?.length && l.delivery!=='async' && l.phase==='final_answer' && !String(l.id).startsWith('call_'));
 const publicIndex=endIndex>=0?endIndex:j.log.findLastIndex(l=>l.kind==='answer' && l.text && !l.questions?.length && l.delivery!=='async' && l.phase==null);
 const response=j.log[publicIndex];
 const liveUpdate=active(j)?j.log.findLast(l=>l.kind==='answer' && l.phase==='commentary'&&!l.questions?.length):null;
 if(!j.plan && response)html+='<div class="entry">'+rich(response.text)+'<div class="answerFooter">'+button('copy',i('copy'),publicIndex,'square','Скопировать')+'<small>Codex · '+time(response.at)+'</small></div></div>';
 else if(liveUpdate&&!j.plan)html+='<div class="publicUpdate">'+esc(liveUpdate.text.slice(-900))+'</div>';
 const names={cmd:'Команда',file:'Изменение',tool:'Инструмент',approval:'Автопроверка',manualReview:'Ручное решение',sleep:'Ожидание'};
 const logs=j.log.map((l,n)=>Object.hasOwn(names,l.kind)?'<details data-key="'+n+'" '+(opened.has(String(n))?'open':'')+'><summary>'+names[l.kind]+' · '+esc(l.text.slice(0,75))+'</summary><pre>'+esc(l.text+'\n'+(l.receipt||l.output||''))+'</pre></details>':'').join('');
 if(logs)html+='<details class="actionLog" data-key="steps" '+(opened.has('steps')?'open':'')+'><summary>Ход работы</summary>'+logs+'</details>';
 if(active(j))html+='<p class="sub">● '+states[j.status]+'…</p>';
 if(j.error)html+='<div class="notice">'+esc(j.error)+'</div>';
 if(req)html+='<div class="notice">Требуется ваше решение<br>'+button('review','Посмотреть запрос',j.id,'border')+'</div>';
 if(j.room)html+=button('room-open','Перейти в чат',j.room,'primary');
 if(!j.room&&j.status==='done'&&j.plan&&!j.children)html+='<p>'+button('reviewplan','Проверить назначения '+i('next'),j.id,'primary')+'</p><br>';
 if(j.children)html+='<p class="sub">Распределено задач · '+j.children.length+'</p>';
 if(!j.room&&j.status==='done')html+='<div class="row" style="flex-wrap:wrap">'+button('room-import','Открыть в чате',j.id,'primary')+button('continue','Продолжить',j.id,'border')+button('handoff','Передать '+i('next'),j.id,'border')+'</div>';
 el.innerHTML=html+'</div>';const scroll=$('#details .scroll');scroll.scrollTop=atEnd||old?.dataset.id!==j.id?scroll.scrollHeight:top
}
function modal(title,body){
 if (dialog.classList.contains('libraryModal'))closeLibrary();
 dialog.removeAttribute('class');
 delete dialog.dataset.watchLogin;
 delete dialog.dataset.watchVersion;
 dialog.scrollTop=0;
 dialog.innerHTML='<div class="bar"><h2>'+esc(title)+'</h2>'+button('close',i('close'),'','square')+'</div>'+body+'<p class="notice" id="err" hidden></p>';
 if(!dialog.open)dialog.showModal()
}
function problem(e){const t=e.message||String(e);if(dialog.open&&$('#err')){$('#err').textContent=t;$('#err').hidden=false}else toast(t)}
function models(chosen){
 const a=account($('#executor').value);
 $('#model').innerHTML=opt('','По умолчанию',!chosen)+(a?.modelList||[]).map(x=>opt(x,x,x===chosen)).join('')
}
function compose(id='',base=null,after='',plan=false){
 const previous=parent?job(parent):null;
 const target=previous?.account||id||$('#target').value;
 const cwd=previous?.cwd||base?.cwd||pref.cwd||'';
 const dirs=[...new Set([cwd,...(pref.folders||[]),...S.jobs.map(j=>j.cwd),...S.accounts.flatMap(a=>a.recent.map(r=>r.cwd))].filter(Boolean))];
 modal(plan?'Составить план':previous?'Продолжение чата':'Новая задача','<div class="row"><div><label>Исполнитель</label><select id="executor" '+(previous?'disabled':'')+'>'+S.accounts.map(a=>opt(a.id,a.name+' · '+states[a.state],a.id===target)).join('')+'</select></div><div><label>Модель</label><select id="model"></select></div></div><label>Рабочая папка</label><div class="row"><input id="cwd" list="folders" placeholder="C:\\Projects\\…" value="'+esc(cwd)+'" '+(previous?'disabled':'')+'><datalist id="folders">'+dirs.map(p=>opt(p,p)).join('')+'</datalist>'+(previous?'':button('browse',i('folder'),'','border'))+'</div><label>Задача</label><textarea class="field" id="text" placeholder="Что нужно сделать?">'+esc(base?.prompt??$('#prompt').value)+'</textarea><div class="row"><div><label>Доступ</label><select id="mode">'+opt('read-only','Только чтение',false)+opt('workspace-write','Правка проекта',base?base.mode==='workspace-write':pref.write)+'</select></div><div><label>Запустить после</label><select id="after">'+opt('','Сразу или по очереди',!after)+[...S.jobs].reverse().filter(j=>active(j)||['done','queued'].includes(j.status)).map(j=>opt(j.id,(account(j.account)?.name||j.account)+' · '+j.prompt.slice(0,52),after===j.id)).join('')+'</select></div></div><label id="share" '+(after?'':'hidden')+'><input type="checkbox" id="forward"> Передать до 40 000 знаков последнего ответа этому аккаунту</label><div class="row right">'+button('close','Отмена')+button('submit','Отправить '+i('send'),'','primary')+'</div>');
 const review = base?.autoReview ?? previous?.autoReview ?? pref.quickReview ?? true;
 $('#modal .right').insertAdjacentHTML('beforebegin','<label class="modeField"><input id="taskReview" type="checkbox" '+
   (review?'checked':'')+'> Автопроверка Codex'+(plan?' для всей команды':'')+'</label>');
 if(!plan){
  const persistent = base?.persistent ?? previous?.persistent ?? false;
  $('#modal .right').insertAdjacentHTML('beforebegin','<label class="modeField"><input id="taskPersistent" type="checkbox" '+
   (persistent?'checked':'')+'> ∞ Persistent · работать над задачей до результата</label>');
 }
 if(plan){
 $('#mode').value='read-only';$('#mode').disabled=true;$('#after').disabled=true;
 $('#text').placeholder='Укажите общую цель для распределения по профилям';
 $('#text').insertAdjacentHTML('beforebegin','<p class="sub">Выбранный профиль предложит план. Вы проверите исполнителей и доступ перед запуском. На составление плана расходуется лимит Codex.</p>');
 $('#modal [data-act=submit]').textContent='Составить план';$('#modal [data-act=submit]').dataset.plan='yes'
 }
 dialog.dataset.desktopVersion=account('Default')?.loginVersion||'';
 models(base?.model);$('#executor').onchange=()=>models();$('#after').onchange=()=>{$('#share').hidden=!$('#after').value;$('#forward').checked=false};$('#text').focus()
}
async function send(full){
 if(sending)return;
 if(parent && !['done','cancelled'].includes(job(parent)?.status)){
  throw Error('Дождитесь ответа или нажмите «Новый чат».');
 }
 const p={account:full?$('#executor').value:$('#target').value,prompt:full?$('#text').value:$('#prompt').value,cwd:full?$('#cwd').value.trim():pref.cwd,mode:full?$('#mode').value:pref.write?'workspace-write':'read-only',model:full?$('#model').value:'',after:full?$('#after').value:'',forward:full&&$('#forward').checked,parent};
 p.loginVersion=full&&p.account==='Default'?dialog.dataset.desktopVersion:account(p.account)?.loginVersion;
 p.autoReview=full?$('#taskReview').checked:(pref.quickReview ?? job(parent)?.autoReview ?? true);
 p.fork=full?$('#text').dataset.fork:undefined;p.plan=!!(full&&$('#modal [data-plan]'));
 if(!full&&(!p.cwd||!p.prompt.trim()))return compose();
 if(!p.plan){
  const mode=persistentIntent(p.prompt,full?$('#taskPersistent')?.checked:job(parent)?.persistent);
  p.persistent=mode.persistent;
  p.prompt=mode.prompt;
  if(!p.prompt)throw Error('Добавьте описание задачи или переключите режим в чате.');
 }
 sending=true;
 try{
  selected=await api('queue',p);parent=!full&& !p.plan?selected:'';pref.target=p.account;pref.cwd=p.cwd;if(!p.plan)pref.write=p.mode==='workspace-write';pref.folders=[...new Set([p.cwd,...(pref.folders||[])])].slice(0,20);
  dialog.close();$('#prompt').value='';filter='';pill='all';page='grid';$('#target').value=p.account;$('#query').value='';await persist();await poll(true)
 }finally{sending=false}
}
function persist(){return api('preferences',{value:pref})}
function paint(){
 const css=document.documentElement.style,valid=x=>/^#[a-fA-F0-9]{6}$/.test(x);
 css.setProperty('--accent',valid(pref.accent)?pref.accent:'#b8f57f');
 css.setProperty('--bg',valid(pref.bg)?pref.bg:'#090a0c');
 css.setProperty('--panel',valid(pref.panel)?pref.panel:'#121316');
 css.setProperty('--font',Math.max(13,Math.min(19,+pref.size||14))+'px');
 css.setProperty('--radius',pref.square?'7px':'18px');
 $('#wall').style.backgroundImage=pref.wall?.startsWith('data:image/jpeg;base64,')?'url('+pref.wall+')':'none';
 $('#wall').style.opacity=String((pref.opacity??25)/100)
}
function settings(){
 modal('Оформление','<p class="sub">Настройки хранятся на этом компьютере.</p><label>Акцент</label><div class="switches">'+colors.map(c=>'<button class="swatch" style="--c:'+c+'" data-act="color" data-id="'+c+'"></button>').join('')+'<input type="color" id="accent" value="'+(pref.accent||colors[0])+'"></div><div class="row"><div><label>Фон окна</label><input id="bg" type="color" value="'+(pref.bg||'#090a0c')+'"></div><div><label>Карточки</label><input id="panel" type="color" value="'+(pref.panel||'#121316')+'"></div><div><label>Текст</label><input type="range" min="13" max="19" id="size" value="'+(pref.size||14)+'"></div></div><label>Свои обои · JPG, PNG или WebP</label><input id="image" type="file" accept="image/jpeg,image/png,image/webp"><div class="row"><label>Яркость</label><input type="range" min="0" max="75" id="opacity" value="'+(pref.opacity??25)+'">'+button('clearwall','Убрать')+'</div><label><input id="square" type="checkbox" '+(pref.square?'checked':'')+'> Уменьшить скругление</label><div class="row right">'+button('resettheme','По умолчанию')+button('close','Готово','','primary')+'</div>');
 for(const key of ['accent','bg','panel','size','opacity','square'])$('#'+key).oninput=e=>{pref[key]=key==='square'?e.target.checked:e.target.value;paint()};
 $('#image').onchange=async e=>{try{
  const f=e.target.files[0];if(!f)return;if(f.size>20000000)throw Error('Максимальный размер 20 МБ');
  const img=await createImageBitmap(f),ratio=Math.min(1,1800/img.width,1100/img.height),c=document.createElement('canvas');
  c.width=img.width*ratio;c.height=img.height*ratio;c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();pref.wall=c.toDataURL('image/jpeg',.8);paint();await persist()
 }catch(err){problem(err)}}
}

function info(a){
 const note=a.desktop?'<p class="desktopNote">'+i('screen')+' <b>Codex Desktop · Default</b><br>Текущий вход в стандартном профиле .codex на этом ПК. После смены входа Orbit заново проверит имя и лимиты. Локальные файлы истории остаются в этой папке.</p>':'';
 const source=a.planSource==='limits'?'Тариф получен из лимитов Codex.':a.planSource==='login'?'Пока доступен только тариф из данных входа. Он может быть устаревшим.':'';
 modal(a.desktop?'Codex Desktop':a.name,note+
  '<div class="meta">'+dot(a.state)+esc([planName(a),a.user].filter(Boolean).join(' · '))+'</div>'+
  (source?'<p class="sub">'+esc(source)+'</p>':'')+
  (quotaPeers(a)?'<p class="sharedLimit">'+esc(quotaPeers(a))+'. Локальные чаты и права профилей хранятся отдельно.</p>':'')+
  '<label for="name">Имя аккаунта · '+esc(a.id)+'</label><div class="row"><input id="name" value="'+esc(a.alias||'')+'" placeholder="Не задано" maxlength="32">'+
  button('rename','Сохранить',a.id,'border')+'</div>'+
  '<p class="sub">Имя сохраняется на этом ПК и следует за аккаунтом при смене входа.</p>'+
  '<label>Остаток и сброс лимитов</label><div style="--tone:'+tone(S.accounts.indexOf(a))+'">'+quotaMeters(a,true)+'</div>'+
  (a.limitAt?'<p class="sub">Последние данные · '+date(a.limitAt)+'</p>':'')+
  '<p class="sub">'+esc(a.limitError||a.error||a.limitReason||'')+'</p>'+
  '<p class="sub">'+esc(a.canWrite===false?'Только чтение. В этом профиле не настроена среда Windows для записи.':'')+'</p>'+
  '<p class="sub">'+esc(a.persistentModels?.length?'Persistent · '+a.persistentModels.join(', '):'')+'</p>'+
  '<div class="row right">'+button('history','Локальные чаты',a.id,'border')+
  (a.state==='login'?button('login','Войти через OpenAI',a.id,'primary'):availableProfile(a)?button('assign','Новая задача',a.id,'primary'):button('refresh','Обновить',a.id,'border'))+'</div>');
 watchLogin(a);
}
function review(j) {
 const request = account(j.account)?.requests.find(item => item.job === j.id);
 if (!request) return;
 let content;
 if (request.kind === 'question' || request.kind === 'async-question') {
  content = request.questions.map((question,index) => {
   const choices = (question.options || []).map((option,optionIndex) =>
    '<button type="button" class="answerChoice border" data-act="choice" data-id="' + index +
    '" data-index="' + optionIndex + '"><span>' + esc(option.label) + '</span>' +
    (option.description ? '<small>' + esc(option.description) + '</small>' : '') + '</button>'
   ).join('');
   return '<div class="replyGroup"><label for="reply' + index + '">' + esc(question.question) +
    '</label>' + choices + '<input id="reply' + index + '" type="' + (question.isSecret ? 'password' : 'text') +
    '" placeholder="Ваш ответ" autocomplete="off"></div>';
  }).join('') + '<div class="row right">' + button('answer','Ответить',j.id,'primary') + '</div>';
 } else {
  content = '<p class="sub">' + esc(request.cwd) + '</p><pre class="approvalPreview">' +
   esc(request.command || request.changes.join('\\n') ||
    (request.kind === 'command' ? 'Запрос доступа' : 'Изменение файлов')) +
   '</pre><p>' + esc(request.reason) + '</p><p>' + esc(request.scope) + '</p><div class="row right">' +
   button('deny','Отклонить',j.id,'border') + button('approve','Разрешить один раз',j.id,'primary') + '</div>';
 }
 modal('Запрос Codex · ' + (account(j.account)?.name || j.account), content);
 dialog.dataset.request = JSON.stringify(request.id);
}
async function action(el){
 const {act:k,id,account:aid}=el.dataset;
 if(k.startsWith('room-'))return roomAction(k,id,el);
 if(k.startsWith('cmd-'))return commandAction(k,id,el);
 if(k.startsWith('lib-'))return libraryAction(k,id,el);
 if(k==='copy-path'||k==='copy-code'){
  await navigator.clipboard.writeText(k==='copy-path'?id:el.closest('.snippet').querySelector('code').textContent);
  const old=el.innerHTML;el.textContent='Скопировано';setTimeout(()=>{if(el.isConnected)el.innerHTML=old},1400);
  return;
 }
 switch(k){
 case 'close':dialog.close();return;
 case 'page':if(id==='history')return openLibrary();page=id;pref.startPage=page;if(id==='chats'){filter='';await persist();await poll(true);return}filter='';pill='all';$('#query').value='';break;
 case 'profile':if(page==='chats')page='grid';filter=filter===id?'':id;$('#target').value=id;parent='';pill='all';selected=S.jobs.filter(j=>!filter||j.account===filter).at(-1)?.id||'';detail=null;await poll(true);return;
 case 'settings':settings();return;
 case 'planner':parent='';compose('','', '',true);return;
 case 'devices':devices();return;
 case 'reviewplan':reviewPlan(id);return;
 case 'launchplan':await launchPlan(id,el);return;
 case 'color':pref.accent=id;$('#accent').value=id;paint();return;
 case 'clearwall':pref.wall='';paint();return;
 case 'resettheme':for(const k of ['wall','opacity','accent','panel','bg','square','size'])delete pref[k];paint();settings();return;
 case 'refresh':await api('refresh');toast('Запрошены свежие данные Codex');break;
 case 'pause':await api('pause',{value:!S.paused});await poll(true);return;
 case 'info':info(account(id));return;
 case 'rename':await api('rename',{name:$('#name').value,account:id,loginVersion:dialog.dataset.watchVersion});dialog.close();await poll(true);return;
 case 'add':modal('Подключить Codex','<p>Orbit создаст отдельный профиль на этом компьютере. Вход откроется на сайте OpenAI. Пароль в Orbit вводить не нужно.</p><div class="row right">'+button('close','Отмена')+button('create','Подключить профиль','','primary')+'</div>');return;
 case 'create':case 'login':{
  el.disabled=true;try{const acc=k==='create'?await api('add'):id;await api('login',{account:acc});dialog.close();toast('Завершите вход в браузере');await poll(true)}finally{el.disabled=false}return}
 case 'assign':parent='';compose(id);return;
 case 'new':if(el.dataset.i==='plus')parent='';compose();return;
 case 'submit':return send(true);
 case 'send':return send(false);
 case 'folder':case 'browse':{const x=await api('pick');if(x){if(k==='browse')$('#cwd').value=x;else{parent='';pref.cwd=x;await persist()}}break}
 case 'history':return openLibrary(id);
 case 'search':$('#query').hidden=!$('#query').hidden;$('#query').value='';$('#query').focus();break;
 case 'pill':pill=id;break;
 case 'select':if(job(id)?.room)return openRoom(job(id).room);if(page==='chats')page='grid';selected=id;await poll(true);return;
 case 'closejob':selected='';detail=null;break;
 case 'stop':await api('stop',{id});await poll(true);return;
 case 'continue':parent=id;pref.cwd=job(id).cwd;pref.write=job(id).mode==='workspace-write';$('#target').value=job(id).account;$('#prompt').focus();break;
 case 'quick-review':pref.quickReview=!(pref.quickReview ?? job(parent)?.autoReview ?? true);await persist();break;
 case 'reset':parent='';break;
 case 'retry':parent='';compose(job(id).account,job(id),'',job(id).plan);return;
 case 'handoff':parent='';compose(S.accounts.find(a=>a.state==='online'&&a.id!==job(id).account)?.id||job(id).account,{cwd:job(id).cwd,prompt:'',mode:'read-only'},id);return;
 case 'copy':await navigator.clipboard.writeText(detail.log[+id].text);toast('Скопировано');return;
 case 'review':review(job(id));return;
 case 'choice':{
  const group=el.closest('.replyGroup');
  const field=group.querySelector('input');
  field.value=el.querySelector('span').textContent;
  group.querySelectorAll('.answerChoice').forEach(button=>button.classList.toggle('chosen',button===el));
  return;
 }
 case 'approve':case 'deny':case 'answer':{
  const acc=job(id).account,r=account(acc).requests.find(x=>x.job===id&&JSON.stringify(x.id)===dialog.dataset.request);if(!r)throw Error('Запрос уже закрыт');
  const answers={};if(k==='answer')r.questions.forEach((q,n)=>answers[q.id]={answers:[$('#reply'+n).value]});
  el.disabled=true;
  try {
   await api('reply',{account:acc,job:id,id:r.id,allow:k==='approve',answers});
   dialog.close();await poll(true)
  } finally {el.disabled=false}
  return}
 }
 render()
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-act]');if(el)action(el).catch(problem)});
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented || e.isComposing)return;
 if(e.ctrlKey&&!dialog.open&&e.code==='KeyO'){e.preventDefault();openLibrary().catch(problem);return}
 if(page==='chats'&&!dialog.open&&e.ctrlKey&&e.code==='KeyN'){e.preventDefault();roomConfig(null);return}
 if(page==='chats'&&!dialog.open&&e.ctrlKey&&e.code==='Enter'){e.preventDefault();roomAction('room-send').catch(problem);return}
 if(e.ctrlKey&&e.code==='KeyK'){e.preventDefault();if(!dialog.open){parent='';compose()}}
 if(e.ctrlKey&&e.code==='Enter'&&(!dialog.open||$('#text'))){e.preventDefault();send(dialog.open).catch(problem)}
 if(e.code==='Enter'&&e.target.classList.contains('job'))e.target.click()
});
$('#query').oninput=renderList;
dialog.onclose=()=>{if(dialog.open)return;closeLibrary();dialog.removeAttribute('class');persist().catch(problem)};
$('#target').onchange=()=>{pref.target=$('#target').value;persist().catch(problem)};
(async()=>{pref=await api('preferences');if(!pref.startPage||pref.startPage==='chats')page='chats';paint();await poll(true);setInterval(()=>poll(),1250)})().catch(e=>{$('#warning').textContent=e.message})

function phase(a){return ({finished:'Завершено',started:'Есть запуск',stopped:'Прервано'})[a?.phase]||'Сессия'}
function devices(){
 modal('Устройства','<div class="notice">'+esc(S.host)+' · локальный компьютер</div><p class="sub">Доступные профили Codex на этом ПК. По другим устройствам данные не собираются. Отметка CLI показывает последнее событие сессии, а не присутствие в терминале.</p>'+S.accounts.map((a,n)=>{
 const t=[...a.recent].sort((a,b)=>(b.activity?.at||0)-(a.activity?.at||0))[0];
 return '<div class="device row">'+orb(n)+'<div class="cut"><h3>'+esc(a.name)+' · '+states[a.state]+'</h3><div class="sub cut">'+esc(a.id)+' · '+esc(planName(a))+' · '+esc(a.user)+'</div><div class="sub">'+(t?'CLI · '+phase(t.activity)+' · '+date(t.activity?.at||t.updated*1000):'Нет истории')+'</div></div>'+button('history','Чаты',a.id,'border')+'</div>'}).join('')+'<p class="sub">Сервис доступен только на 127.0.0.1. История сессий обновляется раз в 20 секунд, лимиты — раз в три минуты.</p>')
}
function reviewPlan(id){
 const j=detail;if(j.id!==id)return;
 let rows;const raw=j.log.filter(x=>x.kind==='answer').at(-1)?.text||'';
 try{rows=JSON.parse(raw.slice(raw.indexOf('['),raw.lastIndexOf(']')+1));if(!Array.isArray(rows)||!rows.length||rows.length>6||rows.some(r=>typeof r.task!=='string'))throw Error()}
 catch{throw Error('Не удалось разобрать план. Продолжите чат и попросите вернуть JSON-массив с полями account, task, after.')}
 modal('Проверить назначения','<p class="sub">Папка · '+esc(j.cwd)+'<br>Проверьте тексты. Зависимости задают порядок, ответы между профилями не пересылаются.</p>'+rows.map((r,n)=>'<section class="planrow"><label>Задача '+(n+1)+'</label><textarea class="field">'+esc(r.task)+'</textarea><div class="row"><select class="whois">'+S.accounts.filter(a=>a.state==='online').map(a=>opt(a.id,a.name+(a.blocked?' · лимит':''),a.id===r.account)).join('')+'</select><select class="rights">'+opt('read-only','Чтение')+opt('workspace-write','Правка проекта')+'</select><select class="dependency">'+opt(0,'Сразу')+rows.slice(0,n).map((_,k)=>opt(k+1,'После №'+(k+1),Number(r.after)===k+1)).join('')+'</select></div></section>').join('')+'<div class="row right">'+button('close','Отмена')+button('launchplan','В очередь · '+rows.length,id,'primary')+'</div>')
}
async function launchPlan(id,el){
 const steps=[...dialog.querySelectorAll('.planrow')].map(r=>({prompt:r.querySelector('textarea').value.trim(),account:r.querySelector('.whois').value,mode:r.querySelector('.rights').value,after:Number(r.querySelector('.dependency').value)}));
 if(steps.some(x=>!x.prompt||!x.account))throw Error('Заполните все задачи');
 el.disabled=true;
 try{
  const ids=await api('batch',{id,steps});
  dialog.close();selected=ids[0];page='queue';pill='all';filter='';$('#query').value='';await poll(true)
 }finally{el.disabled=false}
}
