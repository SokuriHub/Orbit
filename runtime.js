'use strict';
const fs = require('node:fs');
const path = require('node:path');

function file(location) {
  try {return path.isAbsolute(location) && fs.statSync(location).isFile()}
  catch {return false}
}
function edgePath(env=process.env) {
  return [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean)
    .map(dir=>path.join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(file);
}
function codexPath(env=process.env, arch=process.arch) {
  if (env.ORBIT_CODEX_BIN) return file(env.ORBIT_CODEX_BIN) ? env.ORBIT_CODEX_BIN : undefined;
  const target=arch==='arm64'?'aarch64-pc-windows-msvc':'x86_64-pc-windows-msvc';
  const dirs=[env.APPDATA && path.join(env.APPDATA,'npm'),path.dirname(process.execPath),
    ...(env.PATH||env.Path||'').split(path.delimiter)].filter(d=>d && path.isAbsolute(d));
  for (const dir of new Set(dirs)) {
    const pkg=path.join(dir,'node_modules','@openai','codex');
    const platform=path.join('node_modules','@openai','codex-win32-'+(arch==='arm64'?'arm64':'x64'));
    const candidates=[path.join(dir,'codex.exe')];
    for (const base of [path.join(pkg,platform),path.join(dir,platform),pkg]) {
      for (const folder of ['bin','codex']) candidates.push(path.join(base,'vendor',target,folder,'codex.exe'));
    }
    const selected=candidates.find(file);
    if(selected)return selected;
  }
}
module.exports={edgePath,codexPath};
