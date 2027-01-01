'use strict';
// A separate worker processes files selected by the user. It never unpacks a ZIP onto disk.
const maxFile = 192 * 1024 * 1024;
const maxBatch = 384 * 1024 * 1024;
const decoder = () => new TextDecoder('utf-8',{fatal:true});
function requireExport(ok,reason) { if(!ok)throw Error(reason) }
function normalTimestamp(t) {
  return typeof t==='number' && t>0 && t<8e15 ? Math.trunc(t<1e11?t*1000:t) : 0;
}
function exportedText(m) {
  const role=m?.author?.role;
  if (!['user','assistant'].includes(role) || m.recipient && m.recipient!=='all' ||
      m.channel && m.channel!=='final' || m.metadata?.is_visually_hidden_from_conversation ||
      m.metadata?.is_system_message || m.metadata?.is_user_system_message ||
      m.metadata?.is_hidden || m.metadata?.is_thought ||
      m.status && !['finished_successfully','completed'].includes(m.status))return '';
  const c=m.content;
  if(!['text','multimodal_text'].includes(c?.content_type) || !Array.isArray(c.parts))return '';
  return c.parts.map(p=>typeof p==='string' ? p : p?.content_type==='text' && typeof p.text==='string'?p.text:'')
    .filter(Boolean).join('\n').trim().replace(/<oai-mem-citation>[\s\S]*?(?:<\/oai-mem-citation>|$)/gi,'');
}
function selectedBranch(chat) {
  const map=chat?.mapping;
  if(!map || typeof map!=='object' || Array.isArray(map))return [];
  let id=chat.current_node;
  if(!id) {
    const leaves=Object.keys(map).filter(k=>map[k] && !map[k].children?.length);
    if(leaves.length!==1)return [];
    id=leaves[0];
  }
  const seen=new Set(),messages=[];
  while(id) {
    if(typeof id!=='string' || seen.has(id) || !Object.hasOwn(map,id))return [];
    seen.add(id);
    const node=map[id];
    if(!node)return [];
    const m=node.message, text=exportedText(m);
    if(text)messages.push({user:m.author.role==='user',text,created:normalTimestamp(m.create_time)});
    id=node.parent;
  }
  const rows=[];
  for(const item of messages.reverse()) {
    const last=rows.at(-1);
    if(item.user || !last || last.text) rows.push({prompt:item.user?item.text:'', text:item.user?'':item.text,created:item.created});
    else last.text=item.text;
  }
  return rows;
}
function parseChats(text) {
  let data;
  try { data=JSON.parse(text.replace(/^\uFEFF/,'')) }
  catch { throw Error('Не удалось прочитать JSON. Выберите файл conversations.json из экспорта ChatGPT.') }
  const list=Array.isArray(data) ? data : Array.isArray(data?.conversations) ? data.conversations : [data];
  const result=[];
  for(const c of list){
    const rows=selectedBranch(c);
    if(!rows.length)continue;
    const id=c.conversation_id || c.id;
    result.push({title:(typeof c.title==='string' && c.title.trim() || rows[0].prompt || 'Чат ChatGPT').slice(0,150),
      sourceId:typeof id==='string'?id.slice(0,80):'',updated:normalTimestamp(c.update_time)||rows.at(-1).created,rows});
  }
  return result;
}
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  let n=i;
  for(let bit=0;bit<8;bit++)n=n&1 ? (n>>>1)^0xedb88320 : n>>>1;
  return n;
});
function verifyCRC(bytes,crc) {
  let current=0xffffffff;
  for(let i=0;i<bytes.length;i++)current=(current>>>8)^crcTable[(current^bytes[i])&255];
  requireExport(((current^0xffffffff)>>>0)===crc,'Повреждён файл JSON в архиве. Скачайте экспорт заново.');
}
async function zipFiles(file) {
  const end=new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer());
  let offset=end.byteLength-22;
  for(;offset>=0;--offset) if(end.getUint32(offset,true)===0x06054b50 && offset+22+end.getUint16(offset+20,true)===end.byteLength)break;
  requireExport(offset>=0,'Неверный ZIP. Выберите экспорт ChatGPT или извлеките из него JSON.');
  const count=end.getUint16(offset+10,true), length=end.getUint32(offset+12,true), start=end.getUint32(offset+16,true);
  requireExport(count<65535 && length<=32000000 && start+length<=file.size,'Распакуйте большой ZIP и выберите файлы conversations*.json.');
  const dir=new DataView(await file.slice(start,start+length).arrayBuffer());
  const files=[];
  for(let n=0,pos=0;n<count;n++){
    requireExport(pos+46<=length && dir.getUint32(pos,true)===0x02014b50,'Не удалось прочитать каталог ZIP.');
    const nlen=dir.getUint16(pos+28,true),extra=dir.getUint16(pos+30,true),note=dir.getUint16(pos+32,true);
    const name=new TextDecoder().decode(new Uint8Array(dir.buffer,pos+46,nlen));
    if(/(?:^|\/)conversations?(?:[_. -]?\d+)?\.json$/i.test(name) && !name.includes('__MACOSX/')){
      const local=dir.getUint32(pos+42,true),size=dir.getUint32(pos+24,true),compressed=dir.getUint32(pos+20,true);
      const crc=dir.getUint32(pos+16,true), method=dir.getUint16(pos+10,true);
      requireExport(!(dir.getUint16(pos+8,true)&1) && [0,8].includes(method) && local+30<=start,
        'Формат сжатия не поддерживается. Извлеките файлы JSON и откройте их напрямую.');
      const head=new DataView(await file.slice(local,local+30).arrayBuffer());
      requireExport(head.getUint32(0,true)===0x04034b50,'Повреждён заголовок ZIP.');
      const data=local+30+head.getUint16(26,true)+head.getUint16(28,true);
      requireExport(data+compressed<=start && compressed<=maxFile && size<=maxFile,'В архиве слишком большой или повреждённый файл JSON.');
      files.push({blob:file.slice(data,data+compressed),size,method,crc});
    }
    pos+=46+nlen+extra+note;
  }
  requireExport(files.length,'В ZIP нет файла conversations.json или его пронумерованных частей.');
  return files;
}
async function unpack(part) {
  const {blob,size,method,crc}=part;
  requireExport(size>0 && size<=maxFile,'Один файл JSON может занимать до 192 МБ.');
  const bytes=new Uint8Array(size);
  const stream=method===8?blob.stream().pipeThrough(new DecompressionStream('deflate-raw')):blob.stream();
  const reader=stream.getReader();
  let position=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      requireExport(position+value.byteLength<=size,'Неверный размер JSON внутри ZIP.');
      bytes.set(value,position);
      position+=value.byteLength;
    }
  } finally { await reader.cancel().catch(()=>{}) }
  requireExport(position===size,'Не удалось распаковать всю переписку.');
  if(crc!==undefined)verifyCRC(bytes,crc);
  return parseChats(decoder().decode(bytes));
}
async function filesToChats(files) {
  let total=0;
  const chats=[];
  for(const file of files) {
    const parts=/\.zip$/i.test(file.name)?await zipFiles(file):[{blob:file,size:file.size}];
    for(const part of parts){
      total+=part.size;
      requireExport(total<=maxBatch,'Выберите меньше частей JSON за раз. Предел 384 МБ.');
      const values=await unpack(part);
      for(const value of values)chats.push(value);
    }
  }
  requireExport(chats.length,'Текстовые диалоги не найдены. Проверьте содержимое экспорта ChatGPT.');
  return chats;
}
if(typeof module!=='undefined')module.exports={filesToChats,parseChats,selectedBranch};
else {
  let entries=[];
  self.onmessage=async({data})=>{
    const {serial}=data;
    try {
      if(data.files) {
        entries=await filesToChats(data.files);
        self.postMessage({serial,list:entries.map(({title,updated,rows},index)=>({title,updated,count:rows.length,index}))});
      } else {
        const c=entries[data.index];
        requireExport(c,'Выберите переписку.');
        const end=data.all?c.rows.length:data.before??c.rows.length;
        const before=data.all?0:Math.max(0,end-24);
        self.postMessage({serial,before,sourceId:c.sourceId,rows:c.rows.slice(before,end)});
      }
    } catch(e) { self.postMessage({serial,error:e.message}) }
  };
}
