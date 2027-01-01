'use strict';
// A small Markdown subset for untrusted replies. Never interpret HTML or fetch embedded media.
function inlineMarkup(raw,depth=0) {
  const part=String(raw || '');
  if (depth>2 || part.length>80000)return esc(part);
  const re=/\x60([^\x60\n]+)\x60|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|\[([^\]\n]{1,600})\]\(([^)\n]{1,4096})\)|(^|[\s(])\*([^*\n]+)\*(?=\s|[.,)!?]|$)/gu;
  let str='',index=0;
  for (const match of part.matchAll(re)) {
    str+=esc(part.slice(index,match.index));
    const [all,code,bold,emph,strike,label,href,left,italic]=match;
    if(code)str+='<code>'+esc(code)+'</code>';
    else if(bold||emph)str+='<strong>'+inlineMarkup(bold||emph,depth+1)+'</strong>';
    else if(strike)str+='<s>'+esc(strike)+'</s>';
    else if(italic)str+=esc(left)+'<em>'+esc(italic)+'</em>';
    else if(label){
      let link='';
      try {const url=new URL(href);if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password)link=url.href}catch{}
      if(link)str+='<a rel="noopener noreferrer" target="_blank" title="'+esc(link)+'" href="'+esc(link)+'">'+esc(label)+'</a>';
      else if(/^\/?[a-z]:[\\/]/i.test(href))str+='<button type="button" class="fileRef" data-act="copy-path" data-id="'+esc(href.replace(/^\/(?=[a-z]:)/i,''))+'" title="Копировать путь · '+esc(href)+'">'+esc(label)+'</button>';
      else str+=esc(all);
    }
    index=match.index+all.length;
  }
  return str+esc(part.slice(index));
}
function rich(text){
  const src=String(text ?? '').replace(/\r\n?/g,'\n').replace(/<oai-mem-citation>[\s\S]*?(?:<\/oai-mem-citation>|$)/gi,'');
  if(!src.trim())return '';
  const lines=src.split('\n'), out=[];
  const tableParts=line=>line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'));
  const tableStart=n=>lines[n]?.includes('|') && lines[n+1]?.includes('|') &&
    tableParts(lines[n+1]).every(x=>/^:?-{2,}:?$/.test(x));
  const begins=n=>/^\s*(?:\x60{3}|~{3}|#{1,6}\s|[>]\s?|[-+*]\s|\d+[.)]\s|---+\s*$)/.test(lines[n])||tableStart(n);
  const row=(cells,tag)=>'<tr>'+cells.map(c=>'<'+tag+'>'+inlineMarkup(c)+'</'+tag+'>').join('')+'</tr>';
  for (let n=0;n<lines.length;) {
    const current=lines[n++];
    if (!current.trim())continue;
    const fence=current.match(/^\s*(\x60{3,}|~{3,})(.*)$/);
    if(fence) {
      const language=fence[2].trim().split(/\s+/)[0].slice(0,40);
      let code=[];
      while(n<lines.length && !lines[n].trimStart().startsWith(fence[1])) code.push(lines[n++]);
      n++;
      out.push('<section class="snippet"><div><span>'+esc(language||'Код')+'</span>'+
        button('copy-code',i('copy')+'Копировать','','','Скопировать код')+'</div><pre><code>'+esc(code.join('\n'))+'</code></pre></section>');
      continue;
    }
    const heading=current.match(/^\s*(#{1,6})\s+(.+)$/);
    if(heading){
      const size=Math.min(heading[1].length+1,5);
      out.push('<h'+size+'>'+inlineMarkup(heading[2])+'</h'+size+'>');
      continue;
    }
    if(/^\s*(---+|\*\*\*+)\s*$/.test(current)){out.push('<hr>');continue}
    if(tableStart(n-1)){
      const head=tableParts(current);
      const rows=[];n++;
      while(n<lines.length && lines[n].includes('|') && lines[n].trim())rows.push(row(tableParts(lines[n++]),'td'));
      out.push('<div class="tableScroll"><table><thead>'+row(head,'th')+'</thead><tbody>'+rows.join('')+'</tbody></table></div>');
      continue;
    }
    const list=current.match(/^\s*(?:(\d+)[.)]|[-+*])\s+(.+)$/);
    if(list) {
      const tag=list[1]?'ol':'ul', items=[list[2]],rule=list[1]?/^\s*\d+[.)]\s+(.+)$/:/^\s*[-+*]\s+(.+)$/;
      while(n<lines.length) {
        const next=lines[n].match(rule);
        if(next){items.push(next[1]);n++}
        else if(/^\s{2,}\S/.test(lines[n])&&!begins(n))items[items.length-1]+='\n'+lines[n++].trim();
        else break;
      }
      out.push('<'+tag+(list[1]?' start="'+Number(list[1])+'"':'')+'>'+items.map(x=>'<li>'+inlineMarkup(x)+'</li>').join('')+'</'+tag+'>');
      continue;
    }
    if(/^\s*>/.test(current)) {
      let quote=[current.replace(/^\s*>\s?/,'')];
      while(n<lines.length && /^\s*>/.test(lines[n]))quote.push(lines[n++].replace(/^\s*>\s?/,''));
      out.push('<blockquote>'+inlineMarkup(quote.join('\n'))+'</blockquote>');continue;
    }
    let para=[current];
    while(n<lines.length && lines[n].trim() && !begins(n))para.push(lines[n++]);
    out.push('<p>'+inlineMarkup(para.join('\n'))+'</p>');
  }
  return '<div class="markdown">'+out.join('')+'</div>';
}
