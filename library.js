'use strict';
// Imported history contains only dialogue. No JSONL copying, tool activity or credentials.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const idPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const sources = ['cli', 'vscode', 'appServer', 'exec', 'unknown'];
const assert = (ok, message) => {if (!ok) throw Error(message)};
const live = job => ['queued','starting','running','stopping'].includes(job.status);
const stamp = x => Number.isFinite(x) && x > 0 && x < 8e15 ? Math.trunc(x < 1e11 ? x*1000 : x) : 0;
const normalPath = file => path.resolve(file.replace(/^\\\\\?\\(?=[a-z]:\\)/i,'')).toLowerCase();
function activity(t, home, deep=false) {
  try {
    if (!t.path || !home || !normalPath(t.path).startsWith(normalPath(path.join(home,'sessions')) + path.sep)) return null;
    const file = fs.realpathSync.native(t.path);
    if (!normalPath(file).startsWith(normalPath(fs.realpathSync.native(path.join(home,'sessions'))) + path.sep)) return null;
    const fd = fs.openSync(file,'r');
    try {
      const stat = fs.fstatSync(fd);
      const size = Math.min(98304,stat.size);
      let offset = stat.size;
      const bytes = Buffer.alloc(size);
      // The desktop client may have an independent process. Look only for turn boundaries.
      while (offset && stat.size-offset < (deep ? 8388608 : size)) {
        const block = Math.min(offset,size);
        fs.readSync(fd,bytes,0,block,offset-block);
        for (const line of bytes.toString('utf8',0,block).split('\n').reverse()) {
          const m = line.slice(0,240).match(/"type"\s*:\s*"(task_started|task_complete|turn_aborted|turn_completed|turn_started)"/);
          if (m) return {at:stat.mtimeMs,phase:m[1].endsWith('started')?'started':m[1]==='turn_aborted'?'stopped':'finished'};
        }
        offset = offset <= size ? 0 : offset - size + 260;
      }
      return {at:stat.mtimeMs,phase:'unknown'};
    } finally { fs.closeSync(fd) }
  } catch { return null }
}
function clean(text) {
  return typeof text === 'string' ? text.replace(/<oai-mem-citation>[\s\S]*?(?:<\/oai-mem-citation>|$)/gi,'').trim() : '';
}
function userText(text) {
  let value = clean(text);
  // Only strip recognized product envelopes. Leave literal markup in normal questions intact.
  if (/^<send_user_message_question_reply>/.test(value)) {
    try {
      const items = JSON.parse(value.replace(/^<send_user_message_question_reply>|<\/send_user_message_question_reply>$/g,''));
      return items.map(x=>clean(x.answer)).filter(Boolean).join('\n');
    } catch { return '' }
  }
  value = value.replace(/^(?:<(environment_context|app-context|permissions instructions|collaboration_mode|instructions|user_instructions|skills_instructions)>[\s\S]*?<\/\1>\s*)+/i,'');
  if (/^# AGENTS\.md instructions for |^<(?:turn_aborted|system-reminder|subagent_notification|environment_context|INSTRUCTIONS)(?:>|\s)/i.test(value)) return '';
  return value;
}
function dialogue(turn) {
  const prompt = [], final = [], old = [];
  for (const item of turn.items || []) {
    if (item.type === 'userMessage') {
      const value = (item.content || []).filter(c=>c.type==='text').map(c=>userText(c.text)).filter(Boolean).join('\n');
      if (value) prompt.push(value);
      else if ((item.content || []).some(c=>['image','localImage'].includes(c.type))) prompt.push('[Изображение в исходном чате]');
    } else if (item.type === 'agentMessage' && !item.delivery && !item.questions?.length && !String(item.id).startsWith('call_')) {
      const value = clean(item.text);
      if (value && item.phase === 'final_answer') final.push(value);
      else if (value && item.phase == null) old.push(value);
    }
  }
  const text = final.join('\n\n') || (turn.status === 'completed' ? old.at(-1) : '') || '';
  if (!prompt.length && !text) return null;
  return {turn:turn.id,prompt:prompt.join('\n\n'),text,created:stamp(turn.startedAt || turn.completedAt)};
}
function titleOf(t) {
  return (clean(t.name) || userText(t.preview) || 'Без названия').replace(/\s+/g,' ').slice(0,150);
}
function roomFor(engine, account, thread) {
  return engine.data.rooms.find(r => (r.origin?.kind==='codex' && r.origin.account===account && r.origin.thread===thread)
    || (r.anchor?.thread===thread && r.anchor.account===account))?.id ||
    engine.data.jobs.find(j=>j.room && j.account===account && j.thread===thread && !j.ephemeral)?.room;
}
function eligible(t) {
  return t && !t.ephemeral && !t.parentThreadId && !t.attachedToThreadId && idPattern.test(t.id) &&
    (t.source == null || sources.includes(t.source));
}
function summary(engine, a, t, archived, detail=false) {
  const check = detail ? activity(t,a.home,true) : null;
  const active = t.status?.type==='active' || check?.phase==='started' ||
    Boolean(engine.data.jobs.some(j=>j.thread===t.id && j.account===a.id && live(j)));
  const cwd = typeof t.cwd === 'string' ? t.cwd.replace(/^\\\\\?\\(?=[a-z]:\\)/i,'') : '';
  return {id:t.id, account:a.id, title:titleOf(t), cwd, updated:stamp(t.updatedAt||t.createdAt),
    archived, active, room:roomFor(engine,a.id,t.id), source:t.source,
    linkable:!archived && !active && t.canAcceptDirectInput!==false &&
      (!detail || /^[a-z]:[\\/]/i.test(cwd) && fs.existsSync(cwd))};
}
async function metadata(engine,a,id,archived) {
  assert(idPattern.test(id),'Некорректный идентификатор чата Codex');
  const r = await a.link.request('thread/list',{includedThreadIds:[id],archived,limit:1,sourceKinds:sources,modelProviders:[]});
  const t = r.data.find(t=>t.id===id);
  assert(eligible(t),'Чат отсутствует в выбранном профиле. Обновите список.');
  return t;
}
async function readPage(a,id,cursor=null,limit=40) {
  assert(cursor==null || typeof cursor==='string' && cursor.length<=4096,'Некорректная страница истории');
  const result = await a.link.request('thread/turns/list',{threadId:id,limit,cursor,itemsView:'summary',deferImages:true},90000);
  const rows = result.data.map(dialogue).filter(Boolean).reverse();
  return {rows, cursor:result.nextCursor || null, active:result.data.some(t=>t.status==='inProgress')};
}
function location(engine,room) {
  assert(idPattern.test(room.id),'Неверный ID диалога');
  return path.join(engine.root,'library',room.id+'.json');
}
function readLocal(engine,room) {
  if (!room.origin) return [];
  let rows;
  try { rows = JSON.parse(fs.readFileSync(location(engine,room),'utf8')) } catch {}
  assert(Array.isArray(rows),'Не удалось прочитать локальную историю. Восстановите файл переписки из резервной копии.');
  return rows;
}
function storeLocal(engine,room,rows) {
  const file = location(engine,room);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const json = JSON.stringify(rows);
  assert(json.length <= 16000000,'Переписка слишком большая для импорта в Orbit (до 16 млн знаков).');
  fs.writeFileSync(file+'.tmp',json,{flush:true});
  fs.renameSync(file+'.tmp',file);
  room.origin.count = rows.length;
  room.origin.version = (room.origin.version||0)+1;
}
async function allRows(a,id,known=null) {
  let cursor = null, active = false, size = 0;
  const seen = new Set(), pages = [];
  do {
    assert(!seen.has(cursor) && seen.size<500,'Невозможно прочитать все страницы диалога. Импорт остановлен.');
    seen.add(cursor);
    const page = await readPage(a,id,cursor,64);
    if (page.active) active=true;
    const index = known ? page.rows.findLastIndex(row=>known.has(row.turn)) : -1;
    const rows = page.rows.slice(index+1);
    size += JSON.stringify(rows).length;
    assert(size<=16000000,'Слишком большой диалог. Допустимо до 16 млн знаков.');
    pages.push(rows);
    cursor = index<0 ? page.cursor : null;
  } while (cursor);
  const unique = new Map(pages.reverse().flat().map(x=>[x.turn,x]));
  return {rows:[...unique.values()],active};
}

const operations = {
  async libraryList(p) {
    const a=this.profile(p.account);
    assert(a.link && !a.link.dead, 'Нет связи с Codex');
    assert(p.cursor==null || typeof p.cursor==='string' && p.cursor.length<=4096,'Некорректная страница');
    const archived = p.archived === true;
    const excludedThreadIds = [...new Set(this.data.jobs.filter(j=>j.room && j.account===a.id &&
      !j.ephemeral && idPattern.test(j.thread) && this.room(j.room).anchor?.thread!==j.thread).map(j=>j.thread))].slice(-100);
    const result = await a.link.request('thread/list',{sourceKinds:sources,modelProviders:[],sortKey:'updated_at',
      archived,cursor:p.cursor || null,limit:80,excludedThreadIds});
    return {cursor:result.nextCursor || null, rows:result.data.filter(eligible).map(t=>summary(this,a,t,archived))};
  },
  async libraryPreview(p) {
    const a=this.profile(p.account);
    const t=await metadata(this,a,p.id,p.archived===true);
    const info=summary(this,a,t,p.archived===true,true);
    const history=await readPage(a,t.id,p.cursor,24);
    if(history.active) {info.linkable=false; info.active=true}
    return {...history,info};
  },
  async libraryOpen(p) {
    const a=this.profile(p.account);
    this.checkLoginVersion(a,p.loginVersion);
    const version=a.v.loginVersion;
    const existing=roomFor(this,a.id,p.id);
    if(existing)return existing;
    const archived = p.archived === true;
    const t=await metadata(this,a,p.id,archived);
    const {rows,active}=await allRows(a,t.id);
    assert(rows.length,'В диалоге нет текстовых сообщений.');
    const info=summary(this,a,t,archived,true);
    if(info.room)return info.room;
    const linked=p.linked===true;
    assert(!linked || info.linkable && !active,'Прямое продолжение недоступно. Дождитесь окончания работы Codex или выберите локальный режим.');
    this.checkLoginVersion(a,version);
    const folder=linked ? info.cwd : (p.cwd || info.cwd);
    return this.configure({desktopVersion:p.desktopVersion,name:info.title.slice(0,90),lead:p.lead || a.id,cwd:folder,
      mode:'read-only',auto:false,localOnly:!linked,persistent:false},room=>{
        room.origin={kind:'codex',account:a.id,thread:t.id,archived,linked};
        if(linked)room.anchor={thread:t.id,account:a.id,model:t.model,persistent:t.reasoningEffort==='persistent'};
        storeLocal(this,room,rows);
      });
  },
  chatgptOpen(p) {
    const name=clean(p.name).slice(0,90) || 'Чат ChatGPT';
    assert(Array.isArray(p.rows) && p.rows.length && p.rows.length<=25000,'В экспорте нет доступных текстовых сообщений или выбран слишком большой чат.');
    const rows=p.rows.map(x=>({prompt:userText(x?.prompt),text:clean(x?.text),created:stamp(x?.created)})).filter(x=>x.prompt||x.text);
    assert(rows.length,'Выберите чат с текстовыми сообщениями.');
    const key=crypto.createHash('sha256').update(idPattern.test(p.sourceId) ? 'id:'+p.sourceId : JSON.stringify(rows)).digest('hex');
    const existing=this.data.rooms.find(r=>r.origin?.kind==='chatgpt' && r.origin.key===key);
    if(existing)return existing.id;
    return this.configure({desktopVersion:p.desktopVersion,name,lead:p.lead,cwd:p.cwd,mode:'read-only',auto:false,localOnly:true},room=>{
      room.origin={kind:'chatgpt',key,linked:false};
      storeLocal(this,room,rows);
    });
  },
  archivePage(p) {
    const room=this.room(p.id), rows=readLocal(this,room);
    const end=Number.isInteger(p.before) && p.before>=0 ? Math.min(rows.length,p.before) : rows.length;
    const before=Math.max(0,end-32);
    return {version:room.origin?.version,before,rows:rows.slice(before,end)};
  },
  historyRows(room) {
    return room.origin ? readLocal(this,room) : room.seed || [];
  },
  async syncHistory(p) {
    const room=this.room(p.id), src=room.origin;
    assert(src?.kind==='codex','У диалога нет источника Codex');
    const a=this.profile(src.account);
    assert(!a.v.desktop || !room.anchor?.desktopOwner || room.anchor.desktopOwner===a.binding,
      'Эта история связана с другим входом Codex Desktop. Вернитесь к предыдущему аккаунту для синхронизации.');
    assert(!this.turns(room.id).some(live),'Дождитесь завершения текущего запроса');
    this.checkLoginVersion(a);
    const loginVersion=a.v.loginVersion;
    const before=src.version;
    const t=await metadata(this,a,src.thread,src.archived);
    const info=summary(this,a,t,src.archived,true);
    if(p.forSend && src.linked && !info.linkable)
      throw Error('Исходный чат сейчас недоступен для записи. Завершите работу в Codex или выберите другого исполнителя.');
    const rows=readLocal(this,room);
    const known=new Set(rows.map(x=>x.turn));
    for (const j of this.turns(room.id)) {
      if(j.thread===src.thread && j.turn)known.add(j.turn);
      for(const previous of j.attempts || [])if(previous.thread===src.thread && previous.turn)known.add(previous.turn);
    }
    const more=await allRows(a,t.id,known);
    assert(!more.active && !info.active,'Исходный чат ещё работает в Codex. Дождитесь ответа перед обновлением.');
    this.checkLoginVersion(a,loginVersion);
    const additions=more.rows.filter(x=>!known.has(x.turn));
    assert(!this.turns(room.id).some(live) && src.version===before,'Состояние изменилось. Повторите обновление.');
    if (additions.length) {
      const after=this.turns(room.id).at(-1)?.round;
      for(const row of additions)if(after)row.after=after;
      storeLocal(this,room,rows.concat(additions));
      room.updated=Date.now();
      this.save();
    }
    return additions.length;
  },
  async prepareSpeak(p) {
    const room=this.room(p.id);
    const otherDesktop = room.anchor?.desktopOwner && room.anchor.desktopOwner!==this.accounts.find(a=>a.v.desktop)?.binding;
    if (!otherDesktop && room.origin?.linked && room.lead===room.origin.account && !(room.fallback && this.profile(room.lead).v.blocked) &&
        !room.held && !this.data.paused && !this.turns(room.id).some(live)) {
      await this.syncHistory({id:room.id,forSend:true});
    }
    return this.speak(p);
  },
  async assertLinkedFree(job,account) {
    const room=job.room && this.room(job.room);
    if(!room?.origin?.linked || job.ephemeral || room.origin.account!==account.id)return;
    const t=await metadata(this,account,room.origin.thread,false);
    const info=summary(this,account,t,false,true);
    assert(info.linkable,'Чат занят в Codex или недоступен. Отправка остановлена.');
  }
};
module.exports={operations,activity,dialogue,titleOf};
