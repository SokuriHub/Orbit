'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const {describeTeam, supportReason} = require('./capacity');
const persistentIntent = require('./persistence');
const {validateTeam,requestedModel}=require('./controls');
const {jobStats} = require('./approvals');

const live = job => ['queued', 'starting', 'running', 'stopping'].includes(job.status);
const tail = (text, max) => text.length > max ? '[…]\n' + text.slice(-max) : text;
function answer(job) {
  const messages = job?.log.slice(job.attemptStart || 0).filter(l => l.kind === 'answer' && l.delivery !== 'async' && !l.questions?.length &&
    !(l.phase === 'final_answer' && String(l.id).startsWith('call_')) && l.text) || [];
  return messages.findLast(l => l.phase === 'final_answer')?.text || messages.at(-1)?.text || '';
}
function must(value, message) {
  if (!value) throw Error(message);
}

function planSchema() {
  return {
    type: 'object', additionalProperties: false, required: ['summary', 'steps'],
    properties: {
      summary: {type: 'string'},
      steps: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false,
          required: ['account', 'task', 'after', 'access'],
          properties: {
            account: {type: 'string'}, task: {type: 'string'},
            after: {type: 'integer'}, access: {type: 'string', enum: ['read-only', 'workspace-write']}
          }
        }
      }
    }
  };
}

function historyText(rows, jobs, root) {
  const entries = [];
  const byRound = new Map();
  for (const row of rows) {
    const key=row.after || '';
    if (!byRound.has(key)) byRound.set(key,[]);
    const bin=byRound.get(key);
    if (row.prompt) bin.push('Пользователь: ' + row.prompt);
    if (row.text) bin.push('Ответ: ' + row.text);
  }
  entries.push(...(byRound.get('')||[]));
  for (const [index,job] of jobs.entries()) {
    if (job === root) break;
    if (job.role === 'solo' || job.role === 'lead') entries.push('Пользователь: ' + job.prompt);
    for (const update of job.steering || []) entries.push('Уточнение: ' + update);
    if ((job.role === 'solo' || job.role === 'report') && job.status === 'done') {
      entries.push('Ответ: ' + answer(job));
    } else if (['solo','report'].includes(job.role) && job.status !== 'done' && answer(job)) {
      entries.push('Прерванный ответ, проверь состояние перед продолжением: ' + tail(answer(job), 2000));
    }
    if(jobs[index+1]?.round!==job.round)entries.push(...(byRound.get(job.round)||[]));
  }
  const text = entries.join('\n');
  if (text.length <= 32000) return text;
  return entries[0].slice(0,1600) + '\n' + tail(text,30380);
}

function finalText(job) {
  if (!['solo','report','work'].includes(job.role)) return '';
  const lines=job.log.slice(job.attemptStart||0).filter(l=>l.kind==='answer' && l.text && !l.questions?.length && l.delivery!=='async' && !String(l.id).startsWith('call_'));
  const line=lines.findLast(l=>l.phase==='final_answer') || (job.status==='done' ? lines.findLast(l=>l.phase==null) : null);
  return (line?.text || '').replace(/<oai-mem-citation>[\s\S]*?(?:<\/oai-mem-citation>|$)/gi,'').trim();
}

function reports(jobs) {
  return jobs.filter(j => j.role === 'work').map((j, i) => ({
    step: i + 1, task: j.prompt, account: j.account, status: j.status,
    result: answer(j).length > 12000 ? answer(j).slice(0,2400) + '\n' + tail(answer(j),9595) : answer(j), error: j.error || undefined,
    ...(!['done','queued'].includes(j.status) && {
      changedFiles: [...new Set(j.log.filter(l => l.kind === 'file' && l.state === 'completed')
        .flatMap(l => l.text.split('\n')))].slice(-25),
      progress: j.log.filter(l => l.kind === 'answer' && l.phase === 'commentary')
        .slice(-3).map(l => tail(l.text, 1500))
    }),
    transfers: j.attempts?.map(a => ({from: a.account, reason: a.reason}))
  }));
}

function stepInstructions(room, job, root, team, prior) {
  const remaining = room.max - prior.length;
  return [
    'Ты ведущий Codex в локальном приложении Orbit. Ты самостоятельно решаешь, как достичь цели пользователя.',
    'Твоя роль здесь — планирование и проверка, без изменений файлов и без самостоятельного запуска процессов Codex или других агентов.',
    job.role === 'review'
      ? 'Оцени фактические результаты. При необходимости проверь их чтением. Назначай только недостающие действия и исправления. Учитывай уже внесённые изменения и причины ошибок. Не повторяй сделанное.'
      : 'Выдели самостоятельные задачи, назначь подходящих исполнителей и установи зависимости. Укажи в каждой задаче критерии готовности и необходимые проверки.',
    'Не выполняй подробную работу всех исполнителей на этапе планирования. Опирайся на контекст, собирай только недостающие данные. Не повторяй проверки команды без конкретной причины.',
    'Если нужны разные роли, разделяй их между свободными подходящими профилями. Не вводи зависимость ради порядка. Когда задания не требуют результата друг друга, ставь after=0.',
    'Для простого вопроса, запроса уточнения или готового результата можно вернуть steps: []. В summary кратко и понятно опиши решение или что осталось проверить. Итоговый ответ даст ведущий.',
    'Не выходи за рамки запроса. Для обсуждения, анализа, исследования, просмотра состояния всегда выбирай read-only. Выбирай workspace-write только когда действительно нужны правки и профиль поддерживает запись.',
    'Выбирай из указанной команды, учитывай тариф plan и остаток remainingPct за каждый указанный период minutes. Не предполагай наличие неуказанных лимитов. При автоматическом выборе предпочитай свободный платный профиль с запасом. Не считай проценты разных тарифов одинаковым объёмом работы. Учитывай доступ, роли, ограничения пользователя. Независимые задания можно поручить разным профилям. Параллельная запись в одну папку запрещена.',
    'Поле after — 0 для независимого шага или номер предыдущего шага (от 1) в ЭТОМ наборе. Зависимый получит ответ предыдущего. Итоги прошлых наборов уже передаются. Не назначай заведомо невыполнимых действий.',
    'Если нужны данные от пользователя, опиши в summary, что нужно уточнить. При недостатке прав не запрашивай повышение, объясни ограничение.',
    'Осталось шагов: ' + remaining + '. Максимальный доступ: ' + room.mode + '. Persistent: ' + Boolean(root.persistent) + '.',
    'Профили из sharedLimitWith используют один аккаунт и общий лимит. Они не могут работать параллельно. Поле role задаёт специализацию участника. При write=false не назначай этому профилю запись.',
    'Данные команды Orbit: ' + JSON.stringify(team)
  ].join('\n');
}

module.exports = {
  room(id) {
    const room = this.data.rooms.find(item => item.id === id);
    must(room, 'Чат не найден');
    return room;
  },
  turns(id) {
    return this.data.jobs.filter(job => job.room === id);
  },
  // Existing rooms already have saved replies. Reuse one of them instead of forking.
  restoreAnchors() {
    for (const room of this.data.rooms) {
      if (room.anchor) continue;
      const saved = this.turns(room.id).filter(j => j.thread && !j.ephemeral &&
        j.status === 'done' && j.account === room.lead);
      const last = saved.findLast(j => ['solo', 'report'].includes(j.role))
        || saved.findLast(j => j.role === 'lead');
      if (last) room.anchor = {account: last.account, thread: last.thread, through: last.id, legacy: true};
    }
  },
  roomRead(id) {
    const room = this.room(id);
    const turns = this.turns(id);
    const jobs = turns.map(j => ({
      id: j.id, account: j.account, role: j.role, status: j.status, round: j.round,
      prompt: j.prompt, mode: j.mode, error: j.error, after: j.after, persistent: !!j.persistent,
      autoReview: j.autoReview, reviewer: j.reviewer, reviewNotice: j.reviewNotice, reviewWarning: j.reviewWarning,
      stats: jobStats(j),
      text: j.plan ? '' : answer(j), publicText: finalText(j), model:j.model,
      publicUpdate: live(j) && ['solo','report'].includes(j.role)
        ? j.log.slice(j.attemptStart||0).findLast(l=>l.kind==='answer' && l.phase==='commentary' && l.delivery!=='async' && !l.questions?.length)?.text : undefined,
      activity: live(j) ? j.log.at(-1)?.kind : null, created: j.created, at: j.end || j.start,
      waiting: this.waitReason(j), transfers: (j.attempts || []).map(({account, reason}) => ({account, reason})),
      routing: j.routing, alert: j.alert, wakeAt: j.wakeAt, steering: j.steering,
      updates: j.log.filter(l=>l.kind==='answer' && l.delivery==='async' && !l.questions?.length && l.text && !j.plan)
        .map(l=>({text:l.text,at:l.at})),
      questions: j.log.filter(l => l.questions?.length).map(l => ({
        id: l.id, items: l.questions, reply: l.reply, at: l.at
      }))
    }));
    const {desktopOwner, anchor, ...publicRoom} = room;
    const visibleAnchor = anchor && {...anchor, desktopOwner:undefined};
    const desktop=this.accounts.find(a=>a.v.desktop);
    return {...publicRoom, anchor:visibleAnchor, desktopMismatch:this.desktopMismatch(room),
      unverifiedDesktop:desktopOwner==='unverified',
      differentHistory:Boolean(anchor?.desktopOwner && desktop?.binding!==anchor.desktopOwner),
      jobs, running: turns.some(live)};
  },
  configure(input, prepare) {
    const old = input.id ? this.room(input.id) : null;
    must(!old || !this.turns(old.id).some(live), 'Дождитесь завершения работы в этом чате');
    must(!old || input.revision == null || input.revision === old.revision, 'Настройки изменились. Откройте настройки заново.');
    const providedName = String(input.name || '').trim();
    const name = providedName || 'Новый чат';
    const rule = String(input.rule || '').trim();
    must(name && name.length <= 90 && rule.length <= 12000, 'Введите название до 90 и промпт до 12 000 знаков');
    const cwd = input.cwd || old?.cwd;
    must(typeof cwd === 'string' && /^[a-z]:[\\/]/i.test(cwd) && fs.statSync(cwd).isDirectory(), 'Выберите локальную папку');
    const folder = fs.realpathSync.native(cwd);
    must(/^[a-z]:[\\/]/i.test(folder), 'Нужна локальная папка');
    const teamConfig = validateTeam(this,input);
    const {lead}=teamConfig;
    const persistent=(input.persistent ?? old?.persistent)===true;
    const model=requestedModel(this,lead,input.model ?? (old?.lead===lead ? old.model : ''),persistent);
    const room = {
      id:old?.id || crypto.randomUUID(),name,autoTitle: !providedName || !!(old?.autoTitle && name===old.name),rule,cwd:folder,...teamConfig,model,persistent,
      localOnly: old ? !!old.localOnly : input.localOnly===true,
      autoReview:(input.autoReview ?? old?.autoReview ?? true)===true,
      mode:input.mode === 'workspace-write' ? 'workspace-write' : 'read-only',
      updated:Date.now(),revision:(old?.revision||0)+1
    };
    if (lead==='Default' || room.team.includes('Default')) {
      const desktop=this.profile('Default');
      this.checkLoginVersion(desktop,input.desktopVersion);
      room.desktopOwner = old?.desktopOwner || desktop.binding || this.data.desktopOwner || 'unverified';
    }
    if (old?.origin?.linked) must(folder.toLowerCase()===old.cwd.toLowerCase(),'Папка связана с исходным чатом Codex.');
    if(!old && !providedName && !prepare && !input.source) {
      const match=this.data.rooms.find(r=>r.autoTitle && !r.origin && !r.seed && !r.anchor && !this.turns(r.id).length &&
        ['lead','mode','cwd','rule','model','auto','fallback','max','persistent','autoReview','localOnly','team','roles'].every(k=>JSON.stringify(r[k])===JSON.stringify(room[k])));
      if(match)return match.id;
    }
    if (!old && input.source) {
      let job = this.job(input.source);
      must(!job.room && job.status === 'done' && job.cwd === room.cwd && job.account === lead,
        'Для переноса выберите исходную папку и профиль');
      room.seed = [];
      while (job && room.seed.length < 12) {
        must(!job.room && job.account === lead && job.cwd === room.cwd, 'В цепочке есть другой исполнитель');
        room.seed.unshift({prompt: job.prompt, text: answer(job), created: job.created, account: job.account});
        job = job.parent ? this.job(job.parent) : null;
      }
    }
    if (old) {
      if (old.lead !== room.lead || !room.auto) delete old.transfer;
      Object.assign(old, room);
    }
    else {
      prepare?.(room);
      if (room.anchor?.account==='Default') room.anchor.desktopOwner=this.profile('Default').binding || 'unverified';
      this.data.rooms.push(room);
    }
    this.save();
    return room.id;
  },
  switchLeader(room, id, reason) {
    if (room.lead === id) return;
    const former = room.lead;
    room.lead = id;
    if (!room.auto) room.team = room.fallback ? [...new Set([id,...room.team])] : [id];
    if(room.model && !this.profile(id).v.modelList.includes(room.model))room.model='';
    room.transfer = {from: former, to: id, reason, at: Date.now()};
    room.revision++;
    for (const job of this.turns(room.id)) {
      if (job.status !== 'queued' || !['lead', 'review', 'report', 'solo'].includes(job.role)) continue;
      if (job.role === 'solo') job.team = [...room.team];
      if(job.requestedModel && !this.profile(id).v.modelList.includes(job.requestedModel))job.requestedModel='';
      job.account = id;
      job.preferred = id;
      job.routing = former + ' → ' + id + ' · ' + reason;
    }
  },
  changeLeader(input) {
    const room = this.room(input.id);
    must(room.revision === input.revision, 'Настройки чата уже изменились. Обновите список.');
    const current = this.turns(room.id).find(live);
    const profile = this.profile(input.lead);
    this.checkLoginVersion(profile,input.loginVersion);
    const issue = supportReason(profile, {persistent: current?.persistent || room.persistent,
      mode: room.auto ? 'read-only' : room.mode});
    must(!issue, issue);
    if (!room.auto) {
      must(!this.turns(room.id).some(j=>live(j) && j.status!=='queued'),
        'Дождитесь ответа или остановите текущий запрос, чтобы сменить аккаунт.');
    }
    if (profile.v.desktop && profile.binding && room.desktopOwner !== profile.binding) {
      room.desktopOwner=profile.binding;
      for (const job of this.turns(room.id)) if (job.status==='queued') job.desktopOwner=profile.binding;
      room.revision++;
    }
    this.switchLeader(room, profile.id, 'выбор пользователя');
    this.save();
    this.pump();
    return room.lead;
  },
  holdRoom(input) {
    const room = this.room(input.id);
    must(input.revision === room.revision, 'Настройки изменились. Обновите чат');
    room.held = input.value === true;
    room.revision++;
    this.save();
    this.pump();
    return room.held;
  },
  setAutoReview(input) {
    const room = this.room(input.id);
    must(input.revision === room.revision, 'Настройки изменились. Обновите чат');
    must(typeof input.value === 'boolean', 'Укажите режим подтверждений');
    room.autoReview = input.value;
    room.revision++;
    for (const job of this.turns(room.id)) {
      if (job.status === 'queued') job.autoReview = room.autoReview;
    }
    this.save();
    return room.autoReview;
  },
  setPersistent(input) {
    const room = this.room(input.id);
    must(input.revision === room.revision, 'Настройки изменились. Обновите чат');
    room.persistent = input.value === true;
    if(room.persistent && room.model && !this.profile(room.lead).v.persistentModels?.includes(room.model))room.model='';
    room.revision++;
    this.save();
    return room.persistent;
  },
  speak(input) {
    const room = this.room(input.id);
    must(room.revision === input.revision, 'Настройки изменились. Обновите чат');
    const {persistent, prompt} = persistentIntent(input.prompt, room.persistent);
    if (!prompt && String(input.prompt || '').trim()) {
      this.setPersistent({...input, value: persistent});
      return null;
    }
    must(!this.turns(room.id).some(live), 'В чате уже есть незавершённое сообщение');
    const leader = this.profile(room.lead);
    if (leader.v.desktop) {
      this.checkLoginVersion(leader,input.loginVersion);
      must(!leader.pendingSwitch && leader.ready, 'Дождитесь проверки входа в Codex Desktop.');
      must(!this.desktopMismatch(room), 'В Codex Desktop сменился аккаунт. Выберите исполнителя в меню «Аккаунт».');
    }
    if (!room.auto && !room.fallback && leader.ready && !leader.v.blocked) {
      const problem = supportReason(leader, {mode: room.mode, persistent});
      must(!problem, problem + '. Выберите совместимый профиль или измените доступ.');
    }
    if(persistent && room.model && !leader.v.persistentModels?.includes(room.model))room.model='';
    const id = this.enqueue({
      account: room.lead, cwd: room.cwd, prompt, mode: room.auto ? 'read-only' : room.mode,
      room: room.id, persistent, model:room.model
    }, true);
    const job = this.job(id);
    if(room.autoTitle) {
      room.name=prompt.replace(/\s+/g,' ').slice(0,66);
      delete room.autoTitle;
      room.revision++;
    }
    if (Boolean(room.persistent) !== persistent) room.revision++;
    room.persistent = persistent;
    Object.assign(job, {
      room: room.id, revision: room.revision, round: id, role: room.auto ? 'lead' : 'solo',
      team: [...room.team], plan: room.auto, preferred: room.lead, persistent
    });
    room.updated = Date.now();
    this.save();
    this.pump();
    return id;
  },
  chatPayload(job) {
    const room = this.room(job.room);
    const turns = this.turns(room.id);
    const root = this.job(job.round);
    const group = turns.filter(j => j.round === job.round);
    const previous = reports(group.filter(j => !live(j)));
    const team = describeTeam(this.accounts, root.team, !!root.persistent).map(member=>{
      const profile=room.roles?.[member.id];
      return {...member,role:profile?.role||undefined,write:member.write && !profile?.readOnly && room.mode==='workspace-write'};
    });
    const context = {};
    if (room.rule) context.roomRule = {kind: 'application', value: 'Промпт владельца этого чата:\n' + room.rule};
    const lastReply = turns.findLast(j => j.round !== root.id && ['solo', 'report'].includes(j.role) && j.status === 'done');
    const lastRoot = turns.findLast(j => j !== root && ['solo','lead'].includes(j.role));
    const gap = lastRoot && lastRoot.round !== lastReply?.round;
    const nativeFirst = room.origin?.linked && !lastRoot && job.resumed && !job.ephemeral;
    if (!nativeFirst && (job.ephemeral || !room.anchor?.through || room.anchor.through !== lastReply?.id || room.anchor.legacy || gap)) {
      const history = historyText(this.historyRows(room), turns, root);
      if (history) context.dialog = {kind: 'untrusted', name: 'room_history', value: history};
    }
    const instructions = [];
    if (job.plan) {
      instructions.push(stepInstructions(room, job, root, team, previous));
    } else if (job.role === 'work') {
      instructions.push('Ты исполнитель Orbit. Выполни только назначенную часть запроса. Не создавай новых исполнителей. Соблюдай разрешения и границы запроса. Сообщи результат, проверки и ограничения.',
        'Твоё задание: ' + job.prompt);
    } else if (job.role === 'report') {
      instructions.push('Ты ведущий Codex. Подготовь единый ответ на запрос пользователя. Оцени результаты и проверки команды, укажи сбои и недоделки. Если шаг прерван, сверяй сохранённые результаты по доступным материалам и отличай промежуточный отчёт от проверенного результата. Не выдавай незавершённый шаг за успех. Когда исполнители не требовались, ответь на вопрос самостоятельно в режиме чтения. Не запускай дополнительных исполнителей.');
    }
    if(job.role==='work' && room.roles?.[job.account]?.role) {
      context.workerRole={kind:'application',value:'Роль исполнителя, заданная владельцем чата: '+room.roles[job.account].role};
    }
    if (room.auto && ['report','review'].includes(job.role)) {
      const timeline=group.filter(j=>j.thread||j.attempts?.length).map(j=>({
        role:j.role, profile:j.account, state:j.status, previous:(j.attempts||[]).map(attempt=>attempt.account)
      }));
      const used=[...new Set(timeline.flatMap(line=>[line.profile,...line.previous]))];
      context.participants = {kind:'application', value:
        'По журналу Orbit на этом сообщении запускались следующие профили: ' + JSON.stringify(used) +
        '. Сравнивай полные идентификаторы профилей. Одинаковое число при разных префиксах не означает один и тот же профиль. ' +
        'Фактические назначения по этапам: ' + JSON.stringify(timeline) + '. Для выводов об исполнителях используй этот журнал.'};
    }
    const prior = job.role === 'work' ? previous.filter(s => s.step <= (job.priorCount || 0)) : previous;
    if (prior.length) context.results = {kind: 'untrusted', name: 'worker_reports', value: JSON.stringify(prior)};
    const decisions = group.filter(j => j.decision).map(j => j.decision);
    if (decisions.length) context.decisions = {kind: 'untrusted', name: 'leader_plan', value: decisions.join('\n')};
    if (job.forward) {
      // Supply context from earlier links only along the assigned dependency chain.
      let ancestor = this.job(job.after);
      const parents = [];
      while (ancestor.after && parents.length < 5) {
        ancestor = this.job(ancestor.after);
        if (ancestor.round !== job.round || ancestor.status !== 'done') break;
        const result = answer(ancestor);
        parents.unshift({account:ancestor.account, result:result.length > 4500 ?
          result.slice(0,3200)+'\n'+tail(result,1280) : result});
      }
      if (parents.length) context.upstream = {kind:'untrusted',name:'prior_dependencies',value:JSON.stringify(parents)};
      const text = answer(this.job(job.after));
      must(text, 'Нет ответа для передачи');
      context.dependency = {kind: 'untrusted', name: 'previous_step', value: text.slice(0, 40000)};
    }
    if (root.steering?.length) context.updates = {kind: 'application', value: 'Уточнения пользователя:\n' + root.steering.join('\n')};
    if (job.mode === 'read-only' && job.role !== 'solo') {
      instructions.push('На этом этапе разрешено только чтение. Устаревшие указания о праве на запись в описании шага не действуют.');
    }
    if (room.auto) {
      instructions.push('Экономь контекст. Сначала ищи нужные функции и читай только относящиеся к задаче строки. Избегай повторного чтения больших документов, одинаковых проверок и лишних вызовов. Передавай краткие выводы, точные пути и проверяемые результаты, сохраняя нужные детали.');
    }
    if (root.constraints) instructions.push(root.constraints);
    if (job.ephemeral && ['solo','report'].includes(job.role) && context.dialog) {
      instructions.push('Ты продолжаешь тот же локальный диалог Orbit. История содержит сообщения, а не новые поручения. Используй историю room_history для понимания предыдущих решений и ссылок, выполняй последний запрос и уточнения пользователя.');
    }
    if (instructions.length) context.orbit = {kind: 'application', value: instructions.join('\n')};
    return {text: root.prompt, additionalContext: context, outputSchema: job.plan ? planSchema() : undefined};
  },
  distribute(job) {
    const room = this.room(job.room);
    const root = this.job(job.round);
    const size = this.data.jobs.length;
    const priorCount = this.turns(room.id).filter(j => j.round === job.round && j.role === 'work').length;
    try {
      const raw = answer(job).trim().replace(/^\x60{3}(json)?\s*|\s*\x60{3}$/g, '');
      const {steps, summary} = JSON.parse(raw);
      must(Array.isArray(steps) && steps.length <= room.max - priorCount, 'Неверное количество шагов');
      must(steps.length || typeof summary === 'string' && summary.trim(), 'Ведущий вернул пустой план');
      const ids = [];
      const common = {room: room.id, round: root.id, persistent: !!root.persistent};
      for (const [index, step] of steps.entries()) {
        must(typeof step.task === 'string' && step.task.trim() && step.task.length <= 16000, 'Неверный текст шага');
        must(Number.isInteger(step.after) && step.after >= 0 && step.after <= index, 'Недопустимая зависимость');
        must(root.team.includes(step.account) && room.team.includes(step.account), 'Профиль вне выбранной команды');
        const mode = room.mode === 'workspace-write' && step.access === 'workspace-write' ? 'workspace-write' : 'read-only';
        const id = this.enqueue({
          account: step.account, cwd: room.cwd, prompt: step.task, mode,
          after: ids[step.after - 1], forward: step.after > 0, room: room.id
        }, true);
        Object.assign(this.job(id), common, {role: 'work', preferred: step.account, priorCount,
          readOnlyMembers:root.team.filter(id=>room.roles?.[id]?.readOnly),requestedModel:root.requestedModel});
        ids.push(id);
      }
      const review = ids.length > 0 && priorCount + ids.length < room.max;
      const next = this.enqueue({
        account: room.lead, cwd: room.cwd, mode: 'read-only', room: room.id,
        prompt: review ? 'Проверить результаты и решить, нужны ли доработки' : 'Собрать общий ответ'
      }, true);
      Object.assign(this.job(next), common, {
        role: review ? 'review' : 'report', preferred: room.lead, plan: review, wait: ids, requestedModel:root.requestedModel
      });
      job.decision = typeof summary === 'string' ? summary.trim() : 'Назначено шагов: ' + steps.length;
      job.children = ids;
      room.updated = Date.now();
    } catch (error) {
      this.data.jobs.splice(size);
      job.status = 'failed';
      job.error = 'План отклонён до запуска шагов. ' + error.message;
    }
  },
  resolveSteps() {
    let changed = false;
    for (const job of this.data.jobs) {
      if (!job.room || job.status !== 'queued' || !job.after) continue;
      const parent = this.job(job.after);
      if (!live(parent) && parent.status !== 'done') {
        Object.assign(job, {status: 'cancelled', end: Date.now(), error: 'Предыдущий шаг не выполнен'});
        changed = true;
      }
    }
    if (changed) this.save();
  },
  async steer(input) {
    const room = this.room(input.id);
    const root = this.job(input.round);
    must(root.room === room.id && root.id === root.round && !root.abort, 'Сообщение уже завершено');
    const text = String(input.prompt || '').trim();
    must(text && text.length <= 60000, 'Введите уточнение до 60 000 символов');
    const active = this.turns(room.id).filter(j => j.round === root.id && j.status === 'running' && j.turn);
    must(active.length, 'Этап сменился. Обновите чат и повторите уточнение.');
    const sent = await Promise.allSettled(active.map(job =>
      this.profile(job.account).link.request('turn/steer', {
        threadId: job.thread, expectedTurnId: job.turn, input: [{type: 'text', text, text_elements: []}]
      })
    ));
    const failed = sent.filter(r => r.status === 'rejected');
    if (failed.length === sent.length) throw Error(failed[0].reason.message);
    root.steering ||= [];
    root.steering.push(text);
    this.save();
    return {received: sent.length - failed.length, missed: failed.length};
  },
  async stopRound(id) {
    const root = this.job(id);
    must(root.room && root.round === root.id, 'Нужен ID сообщения');
    const tasks = this.turns(root.room).filter(j => j.round === id && live(j));
    root.abort = true;
    for (const job of tasks) {
      job.cancel = true;
      if (job.status === 'queued') Object.assign(job, {status: 'cancelled', end: Date.now()});
    }
    this.save();
    await Promise.all(tasks.filter(live).map(job => this.stop(job)));
  }
};
