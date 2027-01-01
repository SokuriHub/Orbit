'use strict';

// Used by the composer for the preview and by the server before starting the first turn.
function persistentIntent(raw, current = false) {
  const prompt = String(raw ?? '').trim();
  const command = prompt.match(/^\/(persistent|persistant|goal)(?:\s+([\s\S]*))?$/i);
  if (command) {
    const rest = (command[2] || '').trim();
    if (!rest) return { persistent: command[1].toLowerCase() === 'goal' || !current, prompt: '' };
    const flag = rest.match(/^(on|off|вкл|выкл|включить|выключить)(?:\s+([\s\S]*))?$/i);
    if (flag) return {persistent: /^(on|вкл|включить)$/i.test(flag[1]), prompt: (flag[2] || '').trim()};
    return {persistent: true, prompt: rest};
  }

  const text = prompt.toLowerCase().replace(/ё/g, 'е')
    .replace(/[\x60"«][^\x60"»]*[\x60"»]/g, ' ')
    .replace(/\b(?:persistent|persistant|persistend)\b|персист[еа]нт[\p{L}]*/gu, 'persistent');
  const off = /(?:без|отключи(?:ть)?|выключи(?:ть)?|убери|останови|не (?:используй|включай|в))\s+(?:(?:режим[ае]?|мод[ае]?|mode)\s+)?persistent|persistent(?: mode)?\s+(?:off|выкл)/u;
  const on = /(?:включи|задействуй|используй|активируй|запусти|выбери|примени|enable|use|activate)\s+(?:(?:режим|мод|mode)\s+)?persistent|persistent(?: mode)?\s+(?:on|вкл)|(?:^|\s)(?:в|in|с)\s+(?:(?:режиме|моде|mode)\s+persistent|persistent\s+(?:mode|режим[ае]?|мод[ае]?))/u;
  const question = /^(?:что|зачем|почему|объясни|расскажи|как (?:мне |его )?(?:включить|работает|отключить)|what |how )/u;
  let persistent = Boolean(current);
  if (!question.test(text)) {
    if (off.test(text)) persistent = false;
    else if (on.test(text)) persistent = true;
  }
  return {persistent, prompt};
}

if (typeof module !== 'undefined') module.exports = persistentIntent;
