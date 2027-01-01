'use strict';

const quotaCodes = new Set([
  'usageLimitExceeded', 'rateLimitExceeded', 'usage_limit_reached',
  'rate_limit_exceeded', 'rate_limit_reached', 'usage_limit_exceeded'
]);

function isQuotaFailure(error) {
  const code = error?.codexErrorInfo ?? error?.code;
  if (quotaCodes.has(code) || (code && typeof code === 'object' &&
      Object.keys(code).some(key => quotaCodes.has(key)))) return true;
  if (typeof code === 'string' && !['other', 'internalServerError'].includes(code)) return false;
  const message = String(error?.message ?? error ?? '');
  return /(?:hit|reached|exceeded|out of) (?:your |the )?(?:codex )?(?:usage |rate )?limit\b|(?:usage|rate)[ _-]limit[ _-](?:exceeded|reached)|лимит(?:ы)? (?:использования )?(?:исчерпан|законч|достиг)|исчерпан.{0,15}лимит/i.test(message);
}

function knownPlan(value) {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return name && name !== 'unknown' && /^[a-z0-9_-]{1,60}$/.test(name) ? name : '';
}

// Use the main Codex quota. A notification about a model-specific bucket
// must not overwrite the account's plan or mark the entire account as blocked.
function codexSnapshot(result) {
  const main = result?.rateLimitsByLimitId?.codex;
  const legacy = result?.rateLimits;
  if (main) {
    const planType = knownPlan(main.planType) ||
      (!legacy?.limitId || legacy.limitId === 'codex' ? knownPlan(legacy?.planType) : '');
    return {...main, planType};
  }
  return legacy && (!legacy.limitId || legacy.limitId === 'codex') ? legacy : null;
}

function remaining(window) {
  const used = window?.usedPercent;
  return Number.isFinite(used) && used >= 0 ? Math.max(0, 100 - used) : null;
}
function cleanWindow(value, previous) {
  if (value == null) return previous || null;
  const duration = Number.isSafeInteger(value.windowDurationMins) && value.windowDurationMins > 0
    ? value.windowDurationMins : null;
  const prior = duration && previous?.windowDurationMins !== duration ? null : previous;
  const reset = value.resetsAt;
  const result = {
    usedPercent: remaining(value) == null ? prior?.usedPercent ?? null : value.usedPercent,
    windowDurationMins: duration || prior?.windowDurationMins || null,
    resetsAt: Number.isSafeInteger(reset) && reset > 0 && reset < 8e12 ? reset : prior?.resetsAt ?? null
  };
  return Object.values(result).some(v => v !== null) ? result : null;
}

function periods(view) {
  return [view.limits?.primary, view.limits?.secondary].filter(Boolean).map(w => ({
    minutes: w.windowDurationMins || null, remainingPct: remaining(w)
  }));
}
function availableBalance(view) {
  const values = periods(view).map(w => w.remainingPct).filter(n => n !== null);
  if (!values.length) return -1;
  return Math.min(...values) * 0.75 + values[0] * 0.25;
}

function updateLimits(account, snapshot, allowed, full, sampledAt = Date.now()) {
  const view = account.v;
  if (snapshot?.limitId && snapshot.limitId !== 'codex') return;
  const plan = knownPlan(snapshot?.planType);
  // account/read can keep the previous subscription after a downgrade.
  const changed = plan && plan !== view.plan;
  if (plan) {
    view.plan = plan;
    view.planSource = 'limits';
  } else if (full || !view.plan) {
    view.plan = account.loginPlan || '';
    view.planSource = view.plan ? 'login' : '';
  }
  if (snapshot || full) {
    const duration = snapshot?.primary?.windowDurationMins;
    const replaced = duration && view.limits?.primary?.windowDurationMins &&
      duration !== view.limits.primary.windowDurationMins;
    const previous = full || changed || replaced ? null : view.limits;
    view.limits = {
      primary: cleanWindow(snapshot?.primary, previous?.primary),
      secondary: cleanWindow(snapshot?.secondary, previous?.secondary)
    };
    view.limitAt = Date.now();
    if (full) view.limitError = snapshot ? '' : 'Codex не вернул общий лимит';
  }
  const exhausted = periods(view).some(w => w.remainingPct === 0);
  if (allowed === false || snapshot?.rateLimitReachedType || snapshot?.spendControlReached || exhausted) {
    view.blocked = true;
    view.limitReason = snapshot?.spendControlReached ? 'Лимит расходов' : 'Лимит исчерпан';
  } else if (full && allowed === true && sampledAt >= (account.checkAfter || 0)) {
    // A sparse event, a reset time or an old request must never clear a confirmed failure.
    view.blocked = false;
    view.limitReason = '';
    account.checkAfter = 0;
  }
  view.balance = availableBalance(view);
}

function quotaHint(account) {
  const view = account.v;
  const reset = [view.limits?.primary, view.limits?.secondary]
    .filter(r => remaining(r) === 0 && Number.isFinite(r?.resetsAt))
    .map(r => r.resetsAt * 1000).sort((a, b) => b - a)[0];
  const time = reset && reset > Date.now()
    ? ' · сброс ' + new Date(reset).toLocaleString('ru-RU', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    }) : '';
  return (view.limitReason || 'Лимит исчерпан') + time;
}

function sameAccount(a, b) {
  if (a.id === b.id) return true;
  if (a.pendingSwitch || b.pendingSwitch) return false;
  if (a.identity && b.identity) return a.identity === b.identity;
  return Boolean(a.owner && a.owner === b.owner && a.workspace === b.workspace);
}

function busyAccount(accounts, account) {
  return accounts.find(other => other.run && sameAccount(account, other));
}

function supportReason(account, job) {
  if (!account) return 'Профиль не найден';
  const view = account.v;
  if (account.pendingSwitch) return 'Проверяем вход в Codex Desktop';
  if (view.desktop && account.owner && job.desktopOwner && job.desktopOwner !== account.binding)
    return 'В Codex Desktop другой аккаунт. Выберите его в меню «Аккаунт» или вернитесь к предыдущему входу';
  if (view.state === 'login') return 'Требуется вход';
  if (view.state === 'offline') return 'Нет связи с Codex';
  if (view.state !== 'online' || !account.ready) return 'Проверяем профиль';
  if (view.blocked) return quotaHint(account);
  if (job.mode==='workspace-write' && job.readOnlyMembers?.includes(account.id)) return 'В команде разрешено только чтение';
  if (job.mode === 'workspace-write' && view.canWrite === false) return 'Доступно только чтение';
  if (job.persistent && !view.persistentModels?.length) return 'Модель Persistent недоступна';
  return '';
}

function describeTeam(accounts, ids, persistent) {
  return ids.map(id => {
    const account = accounts.find(a => a.id === id);
    if (!account) return { id, unavailable: 'Профиль не найден' };
    const view = account.v;
    return {
      id,
      unavailable: supportReason(account, {persistent}) || null,
      busy: Boolean(busyAccount(accounts, account)),
      sharedLimitWith: accounts.filter(a=>a!==account && ids.includes(a.id) && sameAccount(a,account)).map(a=>a.id),
      write: view.canWrite !== false,
      plan: view.plan || null,
      limits: periods(view),
      stale: Boolean(view.limitError),
      persistent: Boolean(view.persistentModels?.length)
    };
  });
}

// The coordinator owns the plan. The scheduler only resolves availability and capacity.
function candidateIds(engine, job) {
  if (!job.room) return [job.account];
  // Reserves get the conversation only when a quota failure is confirmed.
  if(job.role==='solo' && (!engine.room(job.room).fallback || !engine.accounts.find(a=>a.id===job.account)?.v.blocked))return [job.account];
  const root = engine.job(job.round);
  const room = engine.room(job.room);
  const team = (root.team || room.team).filter(id => room.team.includes(id));
  return job.role === 'work' ? team : [...new Set([room.lead, ...team])];
}

function selectProfile(engine, job) {
  const ids = candidateIds(engine, job);
  const binding = job.room && engine.room(job.room).desktopOwner;
  if (binding) job.desktopOwner = binding;
  const ready = ids.map(id => engine.accounts.find(a => a.id === id))
    .filter(a => !supportReason(a, job));
  const preferred = ready.find(a => a.id === (job.preferred || job.account));
  const idle = ready.filter(a => !busyAccount(engine.accounts, a));
  if (job.role !== 'work' && preferred) return busyAccount(engine.accounts, preferred) ? null : preferred;
  if (!idle.length) return null;
  // Respect an explicit assignment with enough room in each reported window.
  // Leave very low balances, outdated measurements and busy accounts to the scheduler.
  if (job.role === 'work' && preferred && idle.includes(preferred) && !preferred.v.limitError &&
      [preferred.v.limits?.primary, preferred.v.limits?.secondary].filter(Boolean).length &&
      [preferred.v.limits?.primary, preferred.v.limits?.secondary].filter(Boolean).every(w => remaining(w) > 10)) {
    return preferred;
  }
  const score = account => {
    const balance = availableBalance(account.v);
    const stale = account.v.limitError ? 25 : 0;
    const tighter = [account.v.limits?.primary, account.v.limits?.secondary]
      .map(remaining).filter(value=>value!==null);
    const low = tighter.length && Math.min(...tighter) <= 10 ? 25 : 0;
    return balance - stale - low;
  };
  // A full Free period is not directly comparable to a full paid period.
  const funded = idle.filter(a => a.v.planSource === 'limits' && a.v.plan !== 'free' && !a.v.limitError && score(a) > 10);
  return (funded.length ? funded : idle).sort((a, b) => score(b) - score(a))[0];
}

module.exports = {
  isQuotaFailure, updateLimits, supportReason, sameAccount, busyAccount, knownPlan, codexSnapshot, periods,
  candidateIds, selectProfile, describeTeam, availableBalance
};
