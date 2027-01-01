'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const {edgePath,codexPath}=require('./runtime');

function start() {
  if (process.platform !== 'win32') throw Error('Эта версия Orbit предназначена для Windows.');
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Установите Node.js 22 или новее с https://nodejs.org/');
  if (!edgePath()) throw Error('Не найден Microsoft Edge. Установите его, затем повторите запуск.');
  if (!codexPath()) throw Error('Не найден Codex CLI. В PowerShell выполните npm.cmd install -g @openai/codex или задайте ORBIT_CODEX_BIN для codex.exe.');
  const root=path.join(process.env.LOCALAPPDATA,'OrbitDesk');
  if (process.argv.includes('--check')) {
    console.log('Orbit · Windows, Node.js, Edge, Codex CLI — OK');
    return;
  }
  fs.mkdirSync(root,{recursive:true});
  const log=fs.openSync(path.join(root,'start.log'),'a');
  const child=cp.spawn(process.execPath,[path.join(__dirname,'server.js')],{
    cwd:__dirname,windowsHide:true,detached:true,stdio:['ignore','ignore',log]
  });
  fs.closeSync(log);
  child.once('error',error=>{console.error(error.message);process.exitCode=1});
  child.once('exit',code=>{
    if(code!==0){
      console.error('Ошибка запуска. Подробности в %LOCALAPPDATA%\\OrbitDesk\\start.log');
      process.exitCode=1;
    }
  });
  setTimeout(()=>child.unref(),1600);
}
try {start()} catch(error) {console.error(error.message);process.exitCode=1}
