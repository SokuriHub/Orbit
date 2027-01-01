'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const app=[
  "Orbit.cmd",
  "README.md",
  "GUIDE.md",
  "MOBILE.md",
  "approvals.js",
  "bridge.js",
  "capacity.js",
  "catalog.js",
  "chats.css",
  "chats.js",
  "commands.js",
  "controls.js",
  "dispatch.js",
  "engine.js",
  "export-reader.js",
  "index.html",
  "launch.js",
  "library.js",
  "mark.svg",
  "markdown.js",
  "persistence.js",
  "profiles.js",
  "rooms.js",
  "runtime.js",
  "server.js",
  "shelf.js",
  "ui.css",
  "ui.js"
];
const git=(...args)=>execFileSync('git',args,{cwd:__dirname,windowsHide:true});
function build(){
 const root=path.join(__dirname,'dist');
 const name='Orbit-Windows.zip';
 const zip=path.join(root,name);
 const commit=git('rev-parse','--verify','HEAD').toString('utf8').trim();
 if (git('status','--porcelain','--untracked-files=normal').length) throw Error('Commit reviewed changes before packaging.');
 for (const f of app) {
   const row=git('ls-tree',commit,'--',f).toString('utf8');
   if (!row.startsWith('100644 blob ') && !row.startsWith('100755 blob ')) throw Error('Missing or unsafe entry: '+f);
 }
 fs.mkdirSync(root,{recursive:true});
 const bytes=git('archive','--format=zip','--prefix=Orbit/',commit,'--',...app);
 fs.writeFileSync(zip,bytes);
 const digest=crypto.createHash('sha256').update(bytes).digest('hex');
 fs.writeFileSync(zip+'.sha256',digest+'  '+name+'\n','ascii');
 console.log('Orbit · '+app.length+' files · '+bytes.length+' bytes · SHA-256 '+digest);
}
if(require.main===module)build();
module.exports=app;
