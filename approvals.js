'use strict';

// Choose the Codex reviewer, keeping the same set of sandbox permissions.
// An explicit human prompt is never answered by this module.
function reviewOptions(job) {
  return {approvalPolicy: 'on-request', approvalsReviewer: job.autoReview ? 'auto_review' : 'user'};
}

function syncReviewMode(engine, job) {
  if (job.room) job.autoReview = engine.room(job.room).autoReview === true;
  return reviewOptions(job);
}

function isApprovalSuccess(message) {
  return typeof message==='string' && /^Automatic approval review approved(?:\s*\(|\s*:|\s*\.|$)/i.test(message.trim());
}

// Some Codex releases emit both a structured review and a guardianWarning
// on success. Keep the receipt in the log and reserve warnings for problems.
function guardianMessage(job, message) {
  const value = String(message || '').slice(0,2000);
  if (!isApprovalSuccess(value)) {
    job.reviewNotice = value;
    return;
  }
  const last = job.log.findLast(l => l.kind==='approval' && l.state==='approved' && !l.receipt);
  if (last) last.receipt = value;
  else if (!job.log.some(l => l.receipt === value)) job.log.push({
    kind:'receipt', at:Date.now(), text:'Автопроверка Codex · разрешено', receipt:value, output:value
  });
  if (isApprovalSuccess(job.reviewNotice)) delete job.reviewNotice;
}

function appliedMode(job, response) {
  const value = response.approvalsReviewer;
  job.reviewer = value || 'unknown';
  const matches = job.autoReview ? ['auto_review','guardian_subagent'].includes(value) : value === 'user';
  if (matches) delete job.reviewNotice;
  else job.reviewNotice = job.autoReview
    ? 'Codex не подтвердил автопроверку. Некоторые действия могут потребовать вашего решения.'
    : 'Codex не подтвердил ручной режим. Проверьте правила профиля.';
}

const reviewNames = {
  inProgress: 'проверяется', approved: 'разрешено', denied: 'отклонено',
  timedOut: 'время истекло', aborted: 'прервано'
};
const actionNames = {
  command: 'команда', execve: 'процесс', writeStdin: 'ввод', applyPatch: 'правка файлов',
  networkAccess: 'сеть', mcpToolCall: 'вызов инструмента', requestPermissions: 'доступ'
};

function reviewEvent(job, params, completed) {
  if (!params.reviewId || !params.review?.status) return;
  const id = 'review-' + params.reviewId;
  let entry = job.log.find(l => l.id === id);
  if (!entry) {
    entry = {kind: 'approval', id, at: params.startedAtMs || Date.now()};
    job.log.push(entry);
  } else if (entry.closed) return;
  entry.state = params.review.status;
  entry.closed = completed;
  const type = actionNames[params.action?.type] || 'действие';
  const verdict = reviewNames[entry.state] || 'проверка';
  entry.text = 'Автопроверка Codex · ' + type + ' · ' + verdict;
  if (completed) {
    entry.elapsed = Math.max(0, (params.completedAtMs || Date.now()) - entry.at);
    entry.output = String(params.review.rationale || '').slice(0, 1200);
    if (entry.state !== 'approved') job.reviewWarning = entry.text +
      (entry.output ? ' — ' + entry.output : '');
  }
}

// Totals are cumulative for a Codex thread. Never charge old turns twice.
function recordUsage(engine, job, usage) {
  const total = usage?.total;
  if (!Number.isFinite(total?.totalTokens)) return;
  const prior = engine.data.jobs.findLast(old => old !== job && old.account === job.account &&
    old.thread === job.thread && old.end && old.end <= job.start && Number.isFinite(old.tokens));
  const baseline = prior?.tokens || 0;
  job.tokens = total.totalTokens;
  job.cachedTokens = total.cachedInputTokens;
  if (job.tokens < baseline || job.fork || !job.ephemeral && job.resumed && !prior) {
    delete job.turnTokens;
    delete job.turnCached;
    return;
  }
  job.turnTokens = job.tokens - baseline;
  if ((!prior || Number.isFinite(prior.cachedTokens)) && Number.isFinite(job.cachedTokens)) {
    const cached = job.cachedTokens - (prior?.cachedTokens || 0);
    if (cached >= 0 && cached <= job.turnTokens) job.turnCached = cached;
    else delete job.turnCached;
  }
}

function jobStats(job) {
  const checks = job.log.filter(l => l.kind === 'approval');
  const manual = job.log.filter(l => l.kind === 'manualReview');
  const waiting = manual.filter(l => !l.closed && l.state === 'pending').map(l => l.at);
  const reviewMs = checks.reduce((n, l) => n + (l.elapsed || 0), 0);
  const manualMs = manual.reduce((n, l) => n + (l.elapsed || 0), 0);
  const attempt = job.attempts || [];
  const source = job.ephemeral && !job.resumed && job.turnTokens == null && Number.isFinite(job.tokens)
    ? {...job,turnTokens:job.tokens} : job;
  const tokens = [source, ...attempt].filter(j => Number.isFinite(j.turnTokens));
  return {
    auto: checks.length, approved: checks.filter(l => l.state === 'approved').length,
    rejected: checks.filter(l => ['denied','timedOut','aborted'].includes(l.state)).length,
    checking: checks.some(l => !l.closed), manual: manual.length,
    reviewMs, manualMs, waitingSince: waiting.length ? Math.min(...waiting) : undefined,
    tokens: tokens.length ? tokens.reduce((n,j) => n+j.turnTokens,0) : undefined,
    cached: tokens.length && tokens.every(j=>Number.isFinite(j.turnCached))
      ? tokens.reduce((n,j) => n+j.turnCached,0) : undefined
  };
}

function manualStart(job, request) {
  if (!['command','file'].includes(request.kind)) return;
  request.at = Date.now();
  request.reviewKey = 'manual-' + (job.turn || job.start) + '-' + request.id;
  job.log.push({
    kind:'manualReview', id:request.reviewKey, at:request.at, state:'pending',
    text:'Ручное подтверждение · требуется решение'
  });
}

function manualEnd(job, request, status) {
  if (!request?.reviewKey) return;
  const line = job.log.findLast(l => l.id === request.reviewKey);
  if (!line || line.closed) return;
  line.closed = true;
  line.state = status;
  line.elapsed = Math.max(0, Date.now() - line.at);
  line.text = 'Ручное подтверждение · ' + (reviewNames[status] || 'закрыто');
}

module.exports={isApprovalSuccess,guardianMessage,reviewOptions,syncReviewMode,appliedMode,reviewEvent,recordUsage,jobStats,manualStart,manualEnd};
