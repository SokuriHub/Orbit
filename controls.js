'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function requireValue(value,message) { if (!value) throw Error(message) }
function validateTeam(engine,input) {
  const lead=engine.profile(input.lead).id, auto=input.auto===true;
  const ids=[...new Set(Array.isArray(input.team) ? input.team : [])];
  if (auto) requireValue(ids.length,'Выберите хотя бы одного исполнителя');
  const reserves=auto || input.fallback!==true ? [] : ids.filter(id=>id!==lead);
  const team=auto ? ids : [lead,...reserves];
  if (!auto && input.fallback===true) requireValue(reserves.length,'Выберите хотя бы один резервный профиль');
  const roles={};
  for (const id of team) {
    engine.profile(id);
    const value=input.roles?.[id];
    if(!value)continue;
    const role=String(value.role||'').trim();
    requireValue(role.length<=600,'Для роли доступно 600 символов');
    if(auto && (role || value.readOnly===true))roles[id]={role,readOnly:value.readOnly===true};
  }
  return {lead,team,auto,fallback:reserves.length>0,roles,
    max:Math.min(6,Math.max(1,parseInt(input.max,10)||3))};
}
function requestedModel(engine,lead,model,persistent) {
  if (!model) return '';
  const a=engine.profile(lead);
  requireValue(a.v.modelList.includes(model),'Выберите модель, доступную ведущему');
  if (persistent) requireValue(a.v.persistentModels?.includes(model),'Эта модель не поддерживает Persistent. Выберите «Авто».');
  return model;
}
const commandPattern=/^[\p{L}\d][\p{L}\d_-]{0,31}$/u;
const operations={
  setModel(p) {
    const room=this.room(p.id);
    requireValue(room.revision===p.revision,'Настройки изменились. Обновите чат');
    room.model=requestedModel(this,room.lead,p.model,room.persistent);
    room.revision++;
    this.save();
    return room.model;
  },
  updatePreset(p) {
    const teams=this.data.teams ||= [];
    const old=p.id && teams.find(t=>t.id===p.id);
    requireValue(!p.id || old,'Команда не найдена');
    if(p.remove) {
      requireValue(old,'Команда не найдена');
      teams.splice(teams.indexOf(old),1);
    } else {
      const name=String(p.name||'').trim();
      requireValue(name && name.length<=60,'Укажите название команды до 60 символов');
      requireValue(!teams.some(t=>t.id!==p.id && t.name.toLowerCase()===name.toLowerCase()),'Такая команда уже есть');
      requireValue(old || teams.length<100,'Можно сохранить до 100 команд');
      const value={id:old?.id||crypto.randomUUID(),name,...validateTeam(this,{...p,auto:true})};
      if(old)Object.assign(old,value);
      else teams.push(value);
    }
    this.save();
    return teams;
  },
  updateCommand(p) {
    const commands=this.data.commands ||= [];
    const old=p.id && commands.find(c=>c.id===p.id);
    requireValue(!p.id || old,'Команда не найдена');
    if(p.remove) {
      requireValue(old,'Команда не найдена');
      commands.splice(commands.indexOf(old),1);
    } else {
      const name=String(p.name||'').trim().replace(/^\//,'').toLowerCase();
      const text=String(p.text||'').trim(),description=String(p.description||'').trim();
      requireValue(commandPattern.test(name),'Название до 32 символов. Допустимы буквы, цифры, дефис и подчёркивание.');
      requireValue(!require('./catalog').some(c=>c.name===name || c.alias?.includes(name)),'Так называется встроенная команда');
      requireValue(!commands.some(c=>c.id!==p.id && c.name===name),'Такое имя уже занято');
      requireValue(text && text.length<=12000 && description.length<=90,'Текст до 12 000 знаков, описание до 90 знаков');
      requireValue(old || commands.length<100,'Можно сохранить до 100 команд');
      const value={id:old?.id||crypto.randomUUID(),name,text,description,enabled:p.enabled!==false};
      if(old)Object.assign(old,value);
      else commands.push(value);
    }
    this.save();
    return commands;
  },
  writeDraft(p) {
    const room=this.room(p.id);
    requireValue(typeof p.text==='string' && p.text.length<=60000,'Черновик слишком большой');
    const target=path.join(this.root,'drafts.json');
    if(!this.drafts) this.readDraft(room);
    if(p.text)this.drafts[room.id]=p.text;
    else delete this.drafts[room.id];
    fs.writeFileSync(target+'.tmp',JSON.stringify(this.drafts),'utf8');
    fs.renameSync(target+'.tmp',target);
    return true;
  },
  readDraft(room) {
    if(!this.drafts) {
      const file=path.join(this.root,'drafts.json');
      this.drafts=fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {};
    }
    return this.drafts[room.id] || '';
  }
};
module.exports={operations,validateTeam,requestedModel};
