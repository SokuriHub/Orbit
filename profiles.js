'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// An Orbit profile names a Codex home. Its current login can change independently.
function ownerKey(result) {
  const user = result?.account;
  if (!user) return '';
  const email = user.email?.trim().toLowerCase();
  const marker = result.userId ? 'user:' + result.userId : email ? 'mail:' + email : '';
  return marker ? crypto.createHash('sha256').update('orbit-owner-v1\0' + marker).digest('hex') : '';
}

// An account label can follow a person. Chat consent is scoped to the workspace as well.
function bindingKey(owner, workspace) {
  if (!owner || !workspace) return owner;
  return crypto.createHash('sha256').update(owner + '\0' + workspace).digest('hex');
}

function maskedAddress(user) {
  const email = user?.email || '';
  const pos = email.lastIndexOf('@');
  if (pos < 1) return '';
  return email.slice(0,1) + '•••' + (pos > 3 ? email[pos - 1] : '') + email.slice(pos);
}

// Observe file replacement without opening the credentials. The app-server owns authentication.
function authStamp(home) {
  try {
    const info = fs.statSync(path.join(home,'auth.json'), {bigint:true});
    return [info.ino,info.mtimeNs,info.ctimeNs,info.size].join('-');
  } catch (e) {
    return e.code === 'ENOENT' ? 'missing' : 'unavailable';
  }
}

class AccountNames {
  constructor(root) {
    this.file = path.join(root,'account-names.json');
    this.names = Object.create(null);
    if (!fs.existsSync(this.file)) return;
    const saved = JSON.parse(fs.readFileSync(this.file,'utf8'));
    for (const [key,label] of Object.entries(saved)) {
      if (/^[a-f0-9]{64}$/.test(key) && typeof label === 'string') this.names[key] = label.slice(0,32);
    }
  }
  set(key, label) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Вход ещё не подтверждён');
    const names = {...this.names, [key]:String(label || '').trim().slice(0,32)};
    fs.writeFileSync(this.file+'.tmp', JSON.stringify(names), {flush:true});
    fs.renameSync(this.file+'.tmp', this.file);
    this.names = names;
  }
}

function updateName(engine, account) {
  const view = account.v;
  const legacy = !view.desktop && !account.owner && engine.data.labels[account.id];
  const alias = account.owner && engine.accountNames.names[account.owner];
  view.alias = account.owner && alias !== undefined ? alias : legacy && legacy !== account.id ? legacy : '';
  view.name = view.desktop ? ['Codex Desktop', view.alias || view.user].filter(Boolean).join(' · ')
    : view.alias || account.id;
}

function clearQuota(a) {
  a.identity = null;
  a.snapshotAt = a.checkAfter = 0;
  Object.assign(a.v, {
    limits:null, limitAt:0, balance:-1, blocked:false, limitReason:'', limitError:'',
    plan:'', planSource:''
  });
}

function clearLogin(a) {
  clearQuota(a);
  a.owner = a.binding = '';
  a.loginPlan = '';
  a.ready = false;
  a.generation = (a.generation || 0) + 1;
  Object.assign(a.v, {
    state:'connecting', name:a.v.desktop ? 'Codex Desktop' : a.id,
    user:'', alias:'', recent:[], modelList:[], persistentModels:[],
    defaultModel:undefined, defaultEffort:{}, canWrite:undefined, sandbox:undefined,
    error:'', checked:0, changedAt:0, loginVersion:crypto.randomUUID()
  });
}

function rememberDesktop(engine, a) {
  if (!a.v.desktop || !a.binding) return;
  const data = engine.data;
  if (data.desktopOwner === a.binding) return;
  const old = data.desktopOwner;
  data.desktopOwner = a.binding;
  // A v6 chat did not record the Desktop login. Require an explicit selection
  // before passing its history or queue to the current Desktop user.
  const prior = old || 'unverified';
  if (old) a.v.changedAt = Date.now();
  // Pin queued work and existing chats to the verified login, across restarts.
  for (const room of data.rooms) {
    if (room.team.includes(a.id) || room.lead === a.id || room.anchor?.account === a.id) {
      room.desktopOwner ||= prior;
      if (room.anchor?.account === a.id) room.anchor.desktopOwner ||= room.desktopOwner;
      room.revision++;
    }
  }
  for (const job of data.jobs) {
    if (job.account === a.id || job.team?.includes(a.id)) job.desktopOwner ||= prior;
  }
  engine.save();
}

const operations = {
  checkLoginVersion(a, version) {
    if (a.v.desktop) this.inspectDesktop();
    if (a.pendingSwitch || version && version !== a.v.loginVersion)
      throw Error('Вход изменился. Откройте список аккаунтов ещё раз.');
  },
  renameProfile(p) {
    const account = this.profile(p.account);
    this.checkLoginVersion(account, p.loginVersion);
    const name = String(p.name || '').trim().slice(0,32);
    if (account.owner) {
      this.accountNames.set(account.owner,name);
      for (const other of this.accounts) {
        if (other.owner === account.owner) updateName(this,other);
      }
    } else {
      if (account.v.desktop) throw Error('Сначала войдите в Codex Desktop');
      this.data.labels[account.id] = name || account.id;
      updateName(this,account);
    }
    this.save();
    return true;
  },
  // A file replacement can also be a normal token refresh. Only change the
  // binding after Codex confirms a different user. Never interrupt a running turn.
  inspectDesktop(probe=false) {
    const a = this.accounts.find(x => x.v.desktop);
    if (!a) return;
    const stamp = authStamp(a.home);
    if (stamp !== a.stamp) {
      a.stamp = stamp;
      a.pendingSwitch = a.v.pendingSwitch = true;
      a.ready = false;
      this.dirty();
    }
    if (a.run || a.connecting || a.refreshing || a.probing) return;
    if (a.pendingSwitch) {
      a.pendingSwitch = a.v.pendingSwitch = false;
      clearLogin(a);
      return this.connect(a);
    }
    if (!probe || !a.link || a.link.dead) return;
    const link = a.link;
    a.probing = link.request('account/read',{refreshToken:false})
      .then(result => {
        if (link !== a.link) return;
        const login = result.account;
        if (ownerKey(result) !== a.owner || Boolean(login) !== (a.v.state === 'online') ||
            (login?.planType || '') !== (a.loginType || '') || (login?.workspaceName || '') !== a.workspace) {
          a.pendingSwitch = a.v.pendingSwitch = true;
          a.ready = false;
          this.dirty();
        }
      })
      .catch(() => {})
      .finally(() => { a.probing = null; if (a.pendingSwitch) this.inspectDesktop(); });
    return a.probing;
  },
  desktopMismatch(room) {
    const desktop = this.accounts.find(a => a.v.desktop);
    return Boolean(room.desktopOwner && desktop?.owner && room.desktopOwner !== desktop.binding &&
      (room.lead === desktop.id || room.team.includes(desktop.id)));
  }
};
module.exports = {bindingKey, AccountNames, ownerKey, maskedAddress, authStamp, updateName, clearLogin, clearQuota, rememberDesktop, operations};
