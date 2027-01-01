'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),net=require('node:net'),cp=require('node:child_process'),crypto=require('node:crypto'),Engine=require('./engine');
const testing=process.argv.includes('--test-ui');
const {edgePath}=require('./runtime');
const edge=edgePath();
if(!testing && !edge) throw Error('Microsoft Edge не найден');
const root=testing?__dirname:path.join(process.env.LOCALAPPDATA,'OrbitDesk');
fs.mkdirSync(root,{recursive:true});
const key=crypto.randomBytes(32).toString('hex'),pipe='\\\\.\\pipe\\orbitdesk-'+crypto.createHash('sha256').update(root).digest('hex').slice(0,20)+(testing?'-test':'');
const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
const bases=[path.join(process.env.LOCALAPPDATA,'Codex-CMD'),path.join(root,'profiles')];
function homes(){
 const result=[];
 for(const base of bases)if(fs.existsSync(base))for(const d of fs.readdirSync(base,{withFileTypes:true})){
  if(d.isDirectory()&&/^(Account|Orbit)-[0-9]+$/i.test(d.name))result.push([d.name,path.join(base,d.name)])
 }
 const main=path.join(os.homedir(),'.codex');
 if(!result.length && !fs.existsSync(main))fs.mkdirSync(main,{recursive:true});
 if(fs.existsSync(main))result.push(['Default',main]);
 return result
}
function pick(){
 return new Promise((ok,fail)=>cp.execFile(ps,['-NoProfile','-STA','-Command',"[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $d=[System.Windows.Forms.OpenFileDialog]::new(); $d.ValidateNames=$false; $d.CheckFileExists=$false; $d.CheckPathExists=$true; $d.FileName='Выбрать эту папку'; $d.Title='Orbit — выберите папку проекта'; $w=[Windows.Forms.Form]::new(); $w.TopMost=$true; if($d.ShowDialog($w) -eq 'OK'){[IO.Path]::GetDirectoryName($d.FileName)}; $w.Dispose(); $d.Dispose()"],{windowsHide:true},(e,out)=>e?fail(e):ok(out.trim())))
}
let engine,origin,opened=Date.now(),closing=false;
const launch=()=>{
 if(!origin)return;
 opened=Date.now();
 if(testing){console.log(origin+'/#'+key);return}
 const proc=cp.spawn(edge,['--app='+origin+'/#'+key,'--window-size=1460,950','--no-first-run','--disable-extensions','--user-data-dir='+path.join(root,'browser')],{detached:true,windowsHide:false,stdio:'ignore'});proc.unref()
};
function shutdown(){
 if(closing)return;
 closing=true;for(const a of engine.accounts)a.link?.close();
 server.close();single.close();setTimeout(()=>process.exit(0),1000).unref()
}
async function api(p){
 const e=engine;
 switch(p.action){
 case 'room':return e.roomRead(p.id);
 case 'configure':return e.configure(p);
 case 'speak':return e.prepareSpeak(p);
 case 'model':return e.setModel(p);
 case 'draft':return e.writeDraft(p);
 case 'getDraft':return e.readDraft(e.room(p.id));
 case 'saveCommand':return e.updateCommand(p);
 case 'saveTeam':return e.updatePreset(p);
 case 'libraryList':return e.libraryList(p);
 case 'libraryPreview':return e.libraryPreview(p);
 case 'libraryOpen':return e.libraryOpen(p);
 case 'archivePage':return e.archivePage(p);
 case 'chatgptOpen':return e.chatgptOpen(p);
 case 'syncHistory':return e.syncHistory(p);
 case 'persistent':return e.setPersistent(p);
 case 'autoReview':return e.setAutoReview(p);
 case 'leader':return e.changeLeader(p);
 case 'holdRoom':return e.holdRoom(p);
 case 'steer':return e.steer(p);
 case 'stopRound':await e.stopRound(p.id);return true;
 case 'preferences':{
  const file=path.join(root,'preferences.json');
  if(p.value){
   fs.writeFileSync(file+'.tmp',JSON.stringify(p.value),{flush:true});fs.renameSync(file+'.tmp',file);
  }
  return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
 }
 case 'state':opened=Date.now();return p.seq===e.seq?null:e.view();
 case 'job':{const {desktopOwner,...job}=e.job(p.id);return job}
 case 'pick':return pick();
 case 'refresh':
  e.inspectDesktop();
  for(const [id,home] of homes())if(!e.accounts.some(a=>a.id===id))e.add(id,home);
  for(const a of e.accounts)if(!a.connecting)(!a.link || a.link.dead?e.connect(a):e.refresh(a));return true;
 case 'queue':return e.enqueue(p);
 case 'batch':return e.batch(p);
 case 'pause':e.data.paused=!!p.value;e.save();e.pump();return true;
 case 'stop':{
  const job=e.job(p.id);
  if(job.room)await e.stopRound(job.round);
  else await e.stop(job);
  return true;
 }
 case 'reply':await e.respond(p);return true;
 case 'rename':return e.renameProfile(p);
 case 'add':{
  let i=1;while(fs.existsSync(path.join(bases[1],'Orbit-'+i)))i++;
  const id='Orbit-'+i,home=path.join(bases[1],id);
  fs.mkdirSync(home,{recursive:true});const a=e.add(id,home);await a.connecting;return id}
 case 'login':{
  const a=e.profile(p.account);
  if(a.v.state!=='login')throw Error('Для смены аккаунта добавьте отдельный профиль.');
  const r=await a.link.request('account/login/start',{type:'chatgpt'});
  const url=new URL(r.authUrl);if(url.protocol!=='https:'||!['auth.openai.com','auth0.openai.com','chatgpt.com'].includes(url.hostname))throw Error('Неизвестный адрес входа');
  cp.spawn(edge,[url.href],{stdio:'ignore',detached:true}).unref();return true}
 case 'exit':if(e.accounts.some(a=>a.run))throw Error('Сначала завершите активные задачи');setTimeout(shutdown,250);return true;
 default:throw Error('Неизвестная операция')
 }
}
const files={'/catalog.js':['catalog.js','text/javascript'],'/commands.js':['commands.js','text/javascript'],'/shelf.js':['shelf.js','text/javascript'],'/export-reader.js':['export-reader.js','text/javascript'],'/markdown.js':['markdown.js','text/javascript'],'/persistence.js':['persistence.js','text/javascript'],'/':['index.html','text/html'],'/chats.js':['chats.js','text/javascript'],'/chats.css':['chats.css','text/css'],'/ui.js':['ui.js','text/javascript'],'/ui.css':['ui.css','text/css'],'/mark.svg':['mark.svg','image/svg+xml']};
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
 if('http://'+req.headers.host!==origin||!['same-origin','none',undefined].includes(req.headers['sec-fetch-site']))return res.writeHead(403).end();
 if(req.method==='GET'&&Object.hasOwn(files,req.url)){
  const [name,mime]=files[req.url];res.setHeader('Content-Type',mime+'; charset=utf-8');return res.end(fs.readFileSync(path.join(__dirname,name)))
 }
 if(req.method!=='POST'||req.url!=='/api'||req.headers.origin!==origin||req.headers.authorization!=='Bearer '+key||req.headers['content-type']!=='application/json')return res.writeHead(403).end();
 res.setHeader('Content-Type','application/json; charset=utf-8');
 try{
  let body='';req.setEncoding('utf8');for await(const s of req){body+=s;if(body.length>16500000)throw Error('Переписка слишком большая. Допустимо до 16 млн знаков.')}
  const request=JSON.parse(body);
  if(body.length>3500000 && request.action!=='chatgptOpen')throw Error('Запрос слишком длинный');
  const result=await api(request);res.end(JSON.stringify({result}))
 }catch(e){res.end(JSON.stringify({error:e.message.slice(0,1200)}))}
});
const single=net.createServer(s=>{s.end();launch()});
single.once('error',e=>{if(e.code!=='EADDRINUSE')throw e;net.connect(pipe).on('error',()=>process.exit(1)).on('close',()=>process.exit())});
single.listen(pipe,()=>{
 engine=new Engine(root,homes());
 if(testing)engine.testHost='Локальный ПК';
 let polls=0;
 setInterval(()=>engine.inspectDesktop(++polls%10===0),2500).unref();
 server.listen(0,'127.0.0.1',()=>{origin='http://127.0.0.1:'+server.address().port;launch()});
 setInterval(()=>{
  const waiting = !engine.data.paused && engine.data.jobs.some(j => j.status === 'queued' && (!j.room || !engine.room(j.room).held));
  if(!waiting && !engine.accounts.some(a=>a.run) && Date.now()-opened>180000)shutdown();
 },25000).unref();
 setInterval(()=>{if(Date.now()-opened<30000)for(const a of engine.accounts)engine.history(a).catch(()=>{})},20000).unref();
 setInterval(()=>{
  for(const a of engine.accounts){
   if(a.connecting)continue;
   if(a.link?.dead)engine.connect(a);
   else engine.refresh(a);
  }
 },180000).unref()
});
