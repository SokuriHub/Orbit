'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),rl=require('node:readline');
const {codexPath}=require('./runtime');
class Bridge {
 constructor(home,onEvent){
  const bin=codexPath();
  if(!bin)throw Error('Не найден Codex CLI. Установите @openai/codex или задайте ORBIT_CODEX_BIN.');
  this.n=0;this.pending=new Map();this.onEvent=onEvent;
  const env={...process.env,CODEX_HOME:home};
  for(const key of ['CODEX_THREAD_ID','CODEX_INTERNAL_ORIGINATOR_OVERRIDE','CODEX_SHELL','CODEX_SANDBOX','CODEX_SANDBOX_NETWORK_DISABLED']) delete env[key];
  this.p=cp.spawn(bin,['app-server','--listen','stdio://'],{windowsHide:true,env,stdio:['pipe','pipe','ignore'],cwd:__dirname});
  const end=()=>{if(this.dead)return;this.dead=true;for(const a of this.pending.values())a.reject(Error('Codex отключён'));this.pending.clear();onEvent({method:'offline'})};
  this.p.once('error',end);this.p.once('exit',end);this.p.stdin.on('error',end);
  rl.createInterface({input:this.p.stdout}).on('line',line=>{
   let m;try{m=JSON.parse(line)}catch{return}
   if(m.method){onEvent(m);return}
   const q=this.pending.get(m.id);if(!q)return;this.pending.delete(m.id);
   if(m.error){
    const error=new Error(m.error.message);
    error.code=m.error.code;
    error.codexErrorInfo=m.error.data?.codexErrorInfo;
    q.reject(error)
   }else q.resolve(m.result)
  })
 }
 send(o){if(!this.dead)this.p.stdin.write(JSON.stringify(o)+'\n')}
 request(method,params={},timeout=35000){
  if(this.dead)return Promise.reject(Error('Codex отключён'));
  const id=++this.n;
  return new Promise((ok,fail)=>{
   const timer=setTimeout(()=>{this.pending.delete(id);fail(Error(method+': нет ответа'))},timeout);
   this.pending.set(id,{resolve:x=>{clearTimeout(timer);ok(x)},reject:e=>{clearTimeout(timer);fail(e)}});
   this.send({method,id,params})
  })
 }
 async init(){
  await this.request('initialize',{
   clientInfo:{name:'orbit_desk',title:'Orbit',version:'7.0.0'},
   capabilities:{experimentalApi:true}
  });
  this.send({method:'initialized'})
 }
 close(){this.p.stdin.end()}
}
module.exports=Bridge;
