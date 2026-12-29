'use strict';
const $=id=>document.getElementById(id),uid=()=>crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2),clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),clone=x=>JSON.parse(JSON.stringify(x));
let db,state={songs:[],folders:[]},song=null,editing=false,history=[],playing=false,raf=0,last=0,carry=0,wake=null,drag=null,toastTimer,queue=Promise.resolve();
async function offlineStatus(){
 const node=$('offline');
 if(!(await caches.keys()).includes('nemo-songbook-v0.1.9')){node.textContent='Офлайн-копия ещё не установлена. Откройте update.html при работающем сервере.';return}
 const cache=await caches.open('nemo-songbook-v0.1.9');
 const ok=(await Promise.all(['./index.html','./app.js?v=019','./style.css?v=019'].map(x=>cache.match(x)))).every(Boolean);
 node.textContent=ok?'Офлайн-копия 0.1.9 готова':'Офлайн-копия не готова. Обновите страницу при работающем сервере.'
}
function openDB(){return new Promise((ok,no)=>{const r=indexedDB.open('nemo-songbook',1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
function read(){return new Promise((ok,no)=>{const r=db.transaction('data').objectStore('data').get('library');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
function save(){const snapshot=clone(state);queue=queue.catch(()=>{}).then(()=>new Promise((ok,no)=>{const t=db.transaction('data','readwrite');t.objectStore('data').put(snapshot,'library');t.oncomplete=ok;t.onerror=()=>no(t.error);t.onabort=()=>no(t.error)}));queue.catch(()=>toast('Не удалось сохранить данные. Сделайте резервную копию.'));return queue}
function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function el(tag,txt,cls){const e=document.createElement(tag);if(txt!=null)e.textContent=txt;if(cls)e.className=cls;return e}
function button(txt,fn,cls){const b=el('button',txt,cls);b.type='button';b.onclick=fn;return b}
function field(label,type,value=''){const l=el('label',label),i=document.createElement(type==='textarea'?'textarea':type==='select'?'select':'input');if(type!=='textarea'&&type!=='select')i.type=type;if(type!=='select')i.value=value;l.append(i);return [l,i]}
function modal(title){$('modal').dataset.outside='';$('modalTitle').textContent=title;$('modalBody').replaceChildren();$('modalActions').replaceChildren();if(!$('modal').open)$('modal').showModal();return [$('modalBody'),$('modalActions')]}
function done(){if($('modal').open)$('modal').close()}
$('modalForm').addEventListener('submit',e=>{e.preventDefault();done()});
function folderOptions(select,all=false,selected=''){select.replaceChildren(new Option(all?'Все папки':'Без папки',all?'*':''));if(all)select.add(new Option('Без папки',''));for(const f of orderFolders())select.add(new Option(f,f));select.value=[...select.options].some(o=>o.value===selected)?selected:(all?'*':'')}
const sortModes=['az','za','manual'];
function listConfig(folder){
 state.lists??=[];
 let cfg=state.lists.find(c=>c.folder===folder);
 if(!cfg){cfg={folder,mode:'az',ids:[]};state.lists.push(cfg)}
 return cfg
}
function songsFor(folder,query=''){
 const cfg=listConfig(folder);
 const items=state.songs.filter(s=>folder==='*'||s.folder===folder);
 items.sort((a,b)=>a.title.localeCompare(b.title,'ru',{numeric:true,sensitivity:'base'}));
 if(cfg.mode==='za')items.reverse();
 if(cfg.mode==='manual'){
 const rank=new Map(cfg.ids.map((id,i)=>[id,i]));
 items.sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
 cfg.ids=items.map(s=>s.id)
 }
 return items.filter(s=>(s.title+' '+s.artist).toLocaleLowerCase().includes(query))
}
function moveVisible(cfg,items,i,j){
 const ids=items.map(s=>s.id),visible=new Set(ids);
 moveItem(ids,i,j);let k=0;
 cfg.ids=cfg.ids.map(id=>visible.has(id)?ids[k++]:id)
}
function songCard(s,i,items,cfg){
 const card=button('',()=>openSong(s.id),'song'),text=el('div');
 text.append(el('strong',s.title),el('small',[s.artist,s.folder].filter(Boolean).join(' · ')));
 card.append(text,el('span','›'));
 if(cfg.mode!=='manual')return card;
 const row=el('div',null,'songRow');row.dataset.index=i;
 grip(row,i,to=>{moveVisible(cfg,items,i,to);save();renderLibrary()});
 row.append(card);return row
}
$('songSort').onchange=()=>{
 const folder=$('folders').value;
 listConfig(folder).mode=$('songSort').value;renderLibrary();save()
};
function cleanExtras(data,songs){
 const ids=new Set(songs.map(s=>s.id)),lists=[],favorites=[];
 if(Array.isArray(data.lists))for(const c of data.lists){
 if(typeof c?.folder==='string'&&sortModes.includes(c.mode)&&Array.isArray(c.ids))
 lists.push({folder:c.folder,mode:c.mode,ids:[...new Set(c.ids.filter(id=>ids.has(id)))]})
 }
 if(Array.isArray(data.favorites))for(const x of data.favorites){
 if(typeof x?.key==='string'&&typeof x.shape==='string')favorites.push({key:x.key,shape:x.shape})
 }
 return {lists,favorites,grips:cleanGrips(data.grips)}
}

function renderLibrary(){const filter=$('folders'),old=filter.options.length?filter.value:'*';
 const names=orderFolders(),stamp=JSON.stringify(names);
 if(filter.dataset.stamp!==stamp){folderOptions(filter,true,old);filter.dataset.stamp=stamp}
 const q=$('filter').value.toLocaleLowerCase().trim(),f=$('folders').value;const cfg=listConfig(f),arr=songsFor(f,q);
 $('songSort').value=cfg.mode;$('songs').replaceChildren();
 $('status').textContent='Песен: '+arr.length+' из '+state.songs.length+' · хранятся на этом устройстве';
 arr.forEach((item,i)=>$('songs').append(songCard(item,i,arr,cfg)));
 if(!arr.length)$('songs').append(el('p',state.songs.length?'По выбранным условиям песен нет.':'Здесь пока нет песен. Проверьте адрес и профиль Chrome перед восстановлением.','muted'))}
function home(){stop();editing=false;song=null;history=[];$('reader').hidden=true;$('library').hidden=false;renderLibrary();window.scrollTo(0,0)}
function openSong(id){stop();song=state.songs.find(s=>s.id===id);if(!song)return;editing=false;history=[];$('library').hidden=true;$('reader').hidden=false;renderSong();window.scrollTo(0,0)}

function validChord(v){return v.length<=40&&/^[A-GH](?:[#b♯♭])?(?:m|maj|min|dim|aug|sus|add|alt|no|M|°|ø|[+0-9(),#b♯♭Δ-])*(?:\/[A-GH][#b♯♭]?)?$/.test(v)}
function chars(s){return Array.from(s)}
// Normalize only prospective chord tokens. Keep the original lyric verbatim.
function importedChord(token){
 const latin={'А':'A','В':'B','С':'C','Е':'E','Н':'H','М':'M','м':'m','а':'a','і':'i'};
 const name=token.replace(/[АВСЕНМмаі]/gu,c=>latin[c]);
 return validChord(name)?name:null;
}
function chordRow(source){
 const line=source.replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe0f]/gu,'')
   .replace(/&(?:nbsp|#(?:160|32|xa0|x20));/gi,' ')
   .replace(/\*\*([^*\s]+)\*\*/g,'$1').replace(/\t/g,'    ');
 const result=[];
 let evidence=false, last=0, col=0;
 for(const m of line.matchAll(/[^\s|‖¦;:]+/gu)){
   const token=m[0].replace(/,$/,'').replace(/^\((.+)\)$/,'$1');
   const name=importedChord(token);
   if(!name)return null;
   evidence ||= /[A-H0-9#♯♭]/.test(token)||name.length>1;
   col+=chars(line.slice(last,m.index)).length;
   result.push({name,at:col});
   last=m.index;
 }
 return result.length && (evidence||result.length>=3)?result:null;
}
// Treat six-string diagrams and repeat instructions as literal annotations.
const notePattern=/\/\*.*?\*\/|\[[xх0-9]{6}\]|\(\s*\*?\s*(?:[xх×]\s*\d+|\d+\s*(?:раз(?:а)?|[xх×]))\s*\*?\s*\)|(?<!\S)\*?[xх×]\s*\d+\*?(?!\S)|\([^()\n]*[а-яё][^()\n]*\)/giu;
function noteParts(line){
 const notes=[];
 const masked=line.replace(notePattern,(s,index)=>{
   notes.push({at:chars(line.slice(0,index)).length,value:s});
   return ' '.repeat(chars(s).length)
 });
 return {masked,notes}
}
function annotatedRow(line){
 const source=line.replace(/\t/g,'    ').replace(/\*\*([^*\s]+)\*\*/g,'$1').replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe0f]/gu,'');
 const {masked,notes}=noteParts(source);
 if(!notes.length)return null;
 const chords=chordRow(masked);
 if(!chords)return null;
 const a=chars(source).map(c=>/[|‖¦;:]/.test(c)?c:' ');
 for(const n of notes)chars(n.value).forEach((c,j)=>a[n.at+j]=c);
 return {text:a.join('').trimEnd(),chords:chords.map(c=>({...c,id:uid()}))};
}
function parse(text){const raw=text.replace(/\r\n?/g,'\n').replace(/&#x20;|&nbsp;/gi,' ').split('\n');let out=[],pending=[];for(let i=0;i<raw.length;i++){
 const line=raw[i],special=annotatedRow(line);
 const flush=()=>{if(pending.length){out.push({text:'',chords:pending.map(c=>({...c,id:uid()}))});pending=[]}};
 if(special){flush();out.push(special);continue}
 const row=chordRow(line);
 if(row){
   if(pending.length && (row.length>1||pending.some(c=>c.at>0)))flush();
   pending.push(...row);
   if(/^\s*\[?(?:вступление|проигрыш|соло|кода|intro|outro|instrumental)\]?\s*:?\s*$/i.test(raw[i-1]||'') && row.length>1)flush();
   continue
 }
 if(/^\s*\[[^[]+\]\s*:/.test(line))flush();
 let lyric='',cs=[];let p=0;for(const m of line.matchAll(/\/\*.*?\*\/|\[([^\]]+)\]/g)){if(!m[1])continue;const name=importedChord(m[1].replace(/[\u200b-\u200f\ufeff]/g,''));if(!name)continue;lyric+=line.slice(p,m.index);cs.push({name,at:chars(lyric).length});p=m.index+m[0].length}lyric+=line.slice(p);if(pending.length){if(pending.length>1&&pending.every(c=>c.at===0))pending.forEach((c,j)=>c.at=j*Math.max(5,Math.round((chars(lyric).length-1)/(pending.length-1))));cs.unshift(...pending);pending=[]}out.push({text:lyric,chords:cs.map(c=>({...c,id:uid(),at:c.at}))})}if(pending.length){let end=0;out.push({text:'',chords:pending.map(c=>{const at=Math.max(end,c.at);end=at+c.name.length+2;return {...c,id:uid(),at}})})};return out.length?out:[{text:'',chords:[]}]}
function format(lines){return lines.map(l=>{const a=l.text||l.chords.length?padded(l):[],map=new Map();for(const c of l.chords){if(!map.has(c.at))map.set(c.at,[]);map.get(c.at).push(`[${c.name}]`)}return a.length?a.map((x,i)=>(map.get(i)||[]).join('')+x).join(''):(map.get(0)||[]).join('')}).join('\n')}
function songForm(existing=null,metaOnly=false){const [b,a]=modal(existing?'Редактирование песни':'Добавить песню');const [lt,t]=field('Название','text',existing?.title||''),[la,artist]=field('Исполнитель','text',existing?.artist||''),[lf,f]=field('Папка','select');folderOptions(f,false,existing?.folder||'');b.append(lt,la,lf);let input;if(!metaOnly){const [ll,i]=field('Текст с аккордами','textarea',existing?format(existing.lines):'');input=i;i.placeholder='[Am]Первый [G]аккорд\nили аккорды отдельной строкой над текстом';b.append(ll,button('Распознать аккорды',()=>{
 const next=format(parse(i.value));
 if(next===i.value){toast('Новых аккордов не найдено');return}
 const y=i.scrollTop;i.value=next;i.scrollTop=y;
 toast('Проверьте аккорды в квадратных скобках и сохраните песню')
}),el('p','Можно вставить строки с аккордами над текстом или формат [Am]слово. При неточной вставке поправьте позиции в редакторе.','muted'))}a.append(button('Отмена',done),button('Сохранить',()=>{if(!t.value.trim()){t.focus();return}if(!metaOnly&&!input.value.trim()){input.focus();return}if(existing){mutate(()=>{existing.title=t.value.trim();existing.artist=artist.value.trim();existing.folder=f.value;if(!metaOnly)existing.lines=parse(input.value)});done();renderSong()}else{const s={id:uid(),title:t.value.trim(),artist:artist.value.trim(),folder:f.value,lines:parse(input.value),speed:30,font:22,key:0,updated:Date.now()};initNotation(s);state.songs.push(s);save();done();openSong(s.id);toast('Песня сохранена')}},'primary'))}
function mutate(fn,undoable=true){if(!song)return;if(undoable){history.push(clone(song));if(history.length>50)history.shift()}fn();song.updated=Date.now();save();if($('undo'))$('undo').disabled=!history.length}
function undo(){if(!history.length)return;const s=history.pop();Object.assign(song,s,{updated:Date.now()});save();renderSong()}
const NOTES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'],FLATS=['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
function rootNum(s){s=s.replace('♯','#').replace('♭','b');if(s==='H')s='B';if(s==='B#')return 0;if(s==='Cb')return 11;if(s==='E#')return 5;if(s==='Fb')return 4;let i=NOTES.indexOf(s);return i>=0?i:FLATS.indexOf(s)}
const labels={de:'Немецкая',us:'Англо-американская',unknown:'Не определено'};
const preferred=()=>state.preferred==='us'?'us':'de';
const known=v=>v==='de'||v==='us';
function roots(name,fn){
 return name.replace(/(^|\/)([A-GH])([#b♯♭]?)/g,(_,slash,n,z)=>slash+fn(n,z))
}
function detect(lines){
 let h=false,flat=false;
 for(const line of lines)for(const c of line.chords)roots(c.name,(n,z)=>{
 if(n==='H')h=true;
 if(n==='B'&&['b','♭'].includes(z))flat=true;
 return n+z
 });
 return h===flat?'unknown':h?'de':'us'
}
function initNotation(s){
 if(!known(s.system)&&s.system!=='unknown')s.system=detect(s.lines);
 if(!known(s.fallback))s.fallback=preferred();
 return s
}
function systemOf(s=song){
 if(!s)return preferred();
 initNotation(s);
 return known(s.system)?s.system:s.fallback
}
function canonical(name,sys){
 return roots(name,(n,z)=>{
 if(n==='H')return 'B'+z;
 if(sys==='de'&&n==='B'&&!z)return 'Bb';
 return n+z
 })
}
function displayName(name,sys){
 if(sys!=='de')return name;
 return roots(name,(n,z)=>n!=='B'?n+z:['b','♭'].includes(z)?'B':'H'+z)
}
function transpose(name,k,sys=systemOf()){
 if(!k)return name;
 const shifted=shift(canonical(name,sys),k);
 return displayName(sys==='de'?roots(shifted,(n,z)=>n==='A'&&z==='#'?'Bb':n+z):shifted,sys)
}
function assign(s,sys){s.system=sys;s.fallback=known(sys)?sys:preferred()}
function convert(s,target){
 if(!known(s.system)||!known(target)||target===s.system)return false;
 for(const l of s.lines)for(const c of l.chords)c.name=displayName(canonical(c.name,s.system),target);
 assign(s,target);return true
}
function picker(title,value,unknown=false){
 const [lab,sel]=field(title,'select');
 for(const k of unknown?['de','us','unknown']:['de','us'])sel.add(new Option(labels[k]+(k==='de'?' · H / B':k==='us'?' · B / B♭':''),k));
 sel.value=value;return [lab,sel]
}
function help(b){
 const box=el('details');box.append(el('summary','Справка · Чем отличаются H и B?'));
 const table=el('table');
 for(const [i,row] of [['Звучание','Немецкая','Англо-амер.'],['Си','H','B'],['Си минор','Hm','Bm'],['Си-бемоль','B','B♭'],['Си-бемоль минор','Bm','B♭m'],['Си септаккорд','H7','B7']].entries()){
 const tr=el('tr');for(const val of row)tr.append(el(i?'td':'th',val));table.append(tr)
 }
 box.append(table,el('p','Bb и B♭ обозначают одно и то же. Если встречается только B или Bm, систему по записи определить нельзя. Назначение задаёт смысл букв. Переключение меняет запись, сохраняя звучание, включая бас после дроби.','muted'));
 b.append(box)
}
function backdrop(d){
 let outside=false;
 d.addEventListener('pointerdown',e=>{
  const r=d.getBoundingClientRect();
  outside=e.button===0&&e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)
 },true);
 d.addEventListener('pointercancel',()=>{outside=false});
 d.addEventListener('click',e=>{
 const r=d.getBoundingClientRect();
 const started=outside;outside=false;
 if(started&&e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))d.close()
 })
}
backdrop($('modal'));
function ask(message,yes='Удалить',no='Отмена'){
 return new Promise(resolve=>{
 const d=el('dialog'),head=el('div',null,'head'),actions=el('div',null,'toolbar');
 head.append(el('h2','Подтверждение'),button('×',()=>d.close()));
 actions.append(button(no,()=>d.close()),button(yes,()=>d.close('yes'),'danger'));
 d.append(head,el('p',message),actions);document.body.append(d);backdrop(d);
 d.onclose=()=>{d.remove();resolve(d.returnValue==='yes')};d.showModal()
 })
}
function notice(title,msg){
 const [b,a]=modal(title);b.append(el('p',msg));a.append(button('ОК',done,'primary'))
}
function settings(){
 const [b]=modal('Настройки');
 for(const name of ['Система аккордов','Аппликатура аккордов','Тема','Управление клавишами','О программе'])
 b.append(button(name+'  ›',()=>section(name),'menuItem'))
}
function section(name){
 const [b,a]=modal(name),back=button('← Назад',settings,'back');a.append(back);
 if(name==='О программе'){
 b.append(el('h3','Nemo Songbook · 0.1.9'),el('p','Автор — Nemo'),el('p','Создано 13.12.2026'),el('p','Обновлено 29.12.2026'),el('p','Хранилище · '+location.origin,'muted'));return
 }
 if(name==='Управление клавишами'){
 for(const [k,v] of [['Пробел','Старт и пауза прокрутки'],['← / →','Медленнее / быстрее'],['↑ / ↓','Прокрутить страницу'],['⌘ ↑ / ⌘ ↓','В начало / в конец'],['Enter','Подтвердить аккорд или папку'],['Esc','Закрыть окно']]){
 const row=el('p',null,'keys');row.append(el('kbd',k),el('span',v));b.append(row)
 }return
 }
 if(name==='Аппликатура аккордов'){
 b.append(el('p','Слева направо — струны от шестой (толстой) до первой (тонкой). Слева от сетки — номер лада. ○ — открытая струна, × — не играть.'),
 el('p','1 — указательный палец, 2 — средний, 3 — безымянный, 4 — мизинец. Для расчётных позиций номера рекомендательные.'),
 el('p','Баррэ — один палец прижимает сразу несколько струн на одном ладу. Полоса соединяет их на схеме.'),
 el('h3','Полное баррэ · F'),diagram('F',shapes.F),el('p','Указательный палец перекрывает все шесть струн на первом ладу.'),
 el('h3','Малое баррэ · Dm7'),diagram('Dm7',shapes.Dm7),el('p','Указательный палец прижимает первую и вторую струны на первом ладу.'));return
 }
 const theme=name==='Тема',old=theme?state.theme||'auto':preferred();
 const [lab,sel]=theme?field('Оформление','select'):picker('Система по умолчанию',old);
 if(theme){for(const [v,t] of [['light','Светлая'],['dark','Тёмная'],['auto','Автоматическая']])sel.add(new Option(t,v));sel.value=old}
 b.append(lab);
 if(!theme){b.append(el('p','Для справочника и новых песен с неопределённой системой. Сохранённые песни не изменятся.','muted'));help(b)}
 sel.onchange=()=>{
 a.replaceChildren();if(sel.value===old){a.append(back);return}
 a.append(button('Отмена',settings),button('Сохранить',()=>{
 if(theme){state.theme=sel.value;applyTheme()}else state.preferred=sel.value;
 save();settings()
 },'primary'),back)
 }
}
function applyTheme(){document.documentElement.dataset.theme=state.theme||'auto'}
function orderFolders(){
 const arr=state.folders.slice();
 if(['az','za'].includes(state.order))arr.sort((a,b)=>a.localeCompare(b,'ru',{numeric:true,sensitivity:'base'})*(state.order==='az'?1:-1));
 return arr
}
function moveItem(arr,from,to){if(to>=0&&to<arr.length&&from!==to)arr.splice(to,0,arr.splice(from,1)[0])}
function grip(row,index,move){
 const handle=button('⠿',()=>{},'grip');handle.setAttribute('aria-label','Перетащить');row.append(handle);
 handle.onpointerdown=e=>{
 e.preventDefault();handle.setPointerCapture(e.pointerId);
 const rows=Array.from(row.parentElement.children).filter(x=>x.dataset.index!==undefined);
 let target=row;
 const reset=()=>{target.classList.remove('drop');handle.onpointermove=handle.onpointerup=handle.onpointercancel=null};
 handle.onpointermove=p=>{
 const box=row.closest('dialog'),r=box?.getBoundingClientRect();
 const delta=p.clientY<(r?.top||0)+55?-18:p.clientY>(r?.bottom||innerHeight)-55?18:0;
 if(delta)(box||window).scrollBy(0,delta);
 target.classList.remove('drop');
 const distance=x=>{const rect=x.getBoundingClientRect();return Math.abs(p.clientY-rect.top-rect.height/2)};
 target=rows.reduce((a,x)=>distance(x)<distance(a)?x:a,row);target.classList.add('drop')
 };
 handle.onpointercancel=reset;handle.onpointerup=()=>{reset();if(target!==row)move(Number(target.dataset.index))}
 }
}
function manage(){
 const [b,a]=modal('Управление папками'),[label,sort]=field('Порядок папок','select');
 for(const [v,t] of [['manual','Вручную'],['az','По имени · А → Я'],['za','По имени · Я → А']])sort.add(new Option(t,v));
 sort.value=state.order||'manual';sort.onchange=()=>{state.order=sort.value;save();renderLibrary();manage()};b.append(label);
 orderFolders().forEach((f,i)=>{
 const row=el('div',null,'toolbar');row.dataset.index=i;
 if(sort.value==='manual')grip(row,i,to=>{moveItem(state.folders,i,to);save();renderLibrary();manage()});
 row.append(el('strong',f),button('Переименовать',()=>folderForm(f)),button('Удалить',async()=>{
 if(!await ask('Удалить папку «'+f+'»? Её песни останутся в разделе «Без папки».'))return;
 state.folders=state.folders.filter(x=>x!==f);moveFolder(f,'');save();renderLibrary();manage()
 },'danger'));b.append(row)
 });
 if(!state.folders.length)b.append(el('p','Папок пока нет.'));
 a.append(button('Создать папку',()=>folderForm()))
}
function lineTools(row,i,l){
 row.dataset.index=i;
 const tools=el('div',null,'rowTools');tools.append(el('span',String(i+1),'lineNo'));row.append(tools);
 if(l.text.trim()&&(!l.chords.length||/[^\s|‖¦;:]/u.test(noteParts(l.text).masked)))return;
 row.classList.add('instrument');
 const move=to=>{
 if(to<0||to>=song.lines.length||to===i)return;
 mutate(()=>moveItem(song.lines,i,to));renderSheet();$('sheet').children[to].scrollIntoView({block:'nearest'})
 };
 grip(row,i,move);
 tools.append(button('↑',()=>move(i-1)),button('↓',()=>move(i+1)),button('×',async()=>{
 if(await ask('Удалить строку № '+(i+1)+' со всеми её аккордами?')){
 mutate(()=>song.lines.splice(i,1));renderSheet()
 }
 },'danger'))
}
function backupName(d){
 const pad=x=>String(x).padStart(2,'0');
 return 'Nemo-Songbook-'+[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')+'_'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join('-')+'.json'
}
async function backup(){
 const date=new Date(),name=backupName(date),where='Обычно файл сохраняется в папке «Загрузки». Если путь изменён, откройте список загрузок браузера и выберите «Показать в Finder» на Mac. Браузер может запросить место сохранения.';
 const [b,a]=modal('Создание резервной копии');
 const indicator=el('progress');b.append(indicator,el('p','Будет создан файл'),el('strong',name),el('p',where),el('p','Пожалуйста, подождите…'));
 await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,650)));
 if(!$('modal').open||indicator.parentElement!==b)return;
 try{
 const f=exportFile(date);download(f);
 const [body,actions]=modal('Резервная копия создана');
 body.append(el('strong',name),el('p','Песен — '+state.songs.length+' · Папок — '+state.folders.length+' · Аппликатур — '+(state.grips||[]).length+' · '+f.size.toLocaleString('ru')+' байт'),el('p','Файл передан браузеру для сохранения. '+where));
 actions.append(button('ОК',done,'primary'))
 }catch(e){notice('Не удалось создать копию',e.message)}
}

function songNotation(){
 initNotation(song);
 const [b,a]=modal('Система аккордов песни'),[lab,sel]=picker('Как записаны исходные аккорды?',song.system,true);
 b.append(lab,el('p','Назначение оставит все обозначения на месте. Может измениться звучание B.','muted'),
 button('Назначить без изменения записи',()=>{mutate(()=>assign(song,sel.value));done();renderSong()},'primary'));
 if(known(song.system)){
 const target=song.system==='de'?'us':'de';
 const switcher=button('Переключить → '+labels[target],()=>{
 mutate(()=>convert(song,target));done();renderSong()
 });
 sel.onchange=()=>switcher.disabled=sel.value!==song.system;
 b.append(el('h3','Переключить с сохранением звучания'),el('p',song.system==='de'?'H → B, B → B♭':'B → H, B♭ → B'),switcher)
 }else b.append(el('p','Для схем и транспонирования пока используется система «'+labels[systemOf()]+'». Чтобы переключить систему, сначала назначьте исходную систему.','muted'));
 help(b);a.append(button('Закрыть',done))
}
$('prefs').onclick=settings;$('notation').onclick=songNotation;

function shift(s,k){if(!k)return s;return s.replace(/(^|\/)([A-GH](?:[#b♯♭])?)/g,(m,sep,r)=>{const n=rootNum(r);return n<0?m:sep+(r.includes('b')||r.includes('♭')?FLATS:NOTES)[(n+k+120)%12]})}
function renderSong(){if(!song)return;initNotation(song);$('notation').textContent='Система · '+labels[song.system];$('songTitle').textContent=song.title;$('artist').textContent=[song.artist,song.folder,labels[song.system]].filter(Boolean).join(' · ');$('edit').textContent=editing?'Готово':'Редактировать';$('editControls').hidden=!editing;$('viewControls').hidden=editing;$('player').hidden=editing;$('fontSize').textContent=song.font;$('keyLabel').textContent=(song.key>0?'+':'')+song.key;$('speed').value=song.speed;$('speedLabel').textContent=song.speed+'%';$('undo').disabled=!history.length;renderSheet()}
function renderInstrumental(line,l){
 if(!l.chords.length)return false;
 const {masked,notes}=noteParts(l.text);
 if(/[^\s|‖¦;:]/u.test(masked))return false;
 const items=[...l.chords,...notes];
 for(const m of masked.matchAll(/[|‖¦;:]+/gu))items.push({at:chars(masked.slice(0,m.index)).length,value:m[0]});
 items.sort((a,b)=>a.at-b.at);
 Object.assign(line.style,{display:'flex',flexWrap:'wrap',alignItems:'center',columnGap:'0.4ch',rowGap:'.35em',paddingBlock:'.4em'});
 let end=0,group;
 for(const item of items){
   const gap=Math.min(24,Math.max(0,item.at-end));
   const diagram=item.value&&/^\[[xх0-9]{6}\]$/iu.test(item.value);
   if(!group||!diagram){
     group=el('span');group.style.display='inline-flex';group.style.alignItems='center';group.style.maxWidth='100%';
     group.style.marginLeft=Math.max(0,gap-(end ? .4 : 0))+'ch';line.append(group)
   }
   if(item.name){
     const name=transpose(item.name,song.key);
     const btn=button(name,()=>{stop();showChord(name)},'chord');
     Object.assign(btn.style,{position:'static',transform:'none',fontSize:'1em',padding:'0'});
     btn.setAttribute('aria-label','Аккорд '+name);group.append(btn)
   }else{
     const label=el('span',item.value,'muted');
     label.style.whiteSpace='pre-wrap';label.style.overflowWrap='anywhere';
     if(diagram){label.style.marginLeft=Math.max(1,gap)+'ch';label.title='Аппликатура автора в исходной тональности'}
     group.append(label)
   }
   end=item.at+chars(item.name||item.value).length
 }
 if(song.key && notes.some(n=>/^\[[xх0-9]{6}\]$/iu.test(n.value))){
   const hint=el('small','Аппликатуры автора указаны в исходной тональности','muted');
   hint.style.flexBasis='100%';line.append(hint)
 }
 return true
}
function renderSheet(){const sheet=$('sheet');sheet.replaceChildren();sheet.classList.toggle('editing',editing);sheet.style.setProperty('--songfont',song.font+'px');for(let li=0;li<song.lines.length;li++){const l=song.lines[li],tailStart=chars(l.text.trimEnd()).length,line=el('div',null,'lyricline');line.dataset.line=li;if(!editing&&renderInstrumental(line,l)){sheet.append(line);continue}if(editing)lineTools(line,li,l);let a=padded(l,editing?10:0);let word=null;for(let i=0;i<a.length;i++){const ch=a[i];if(!word||ch===' '||i>0&&a[i-1]===' '){word=el('span',null,'word');line.append(word)}const letter=el('span',ch,'letter');letter.dataset.at=i;if(i>=tailStart)letter.classList.add('tail');word.append(letter);if(editing)letter.onclick=e=>{if(e.target===letter)chordEdit(li,null,i)};let matches=l.chords.filter(c=>c.at===i);matches.forEach((c,j)=>{const btn=button(transpose(c.name,song.key),()=>{},'chord');btn.dataset.id=c.id;btn.dataset.line=li;btn.setAttribute('aria-label',`Аккорд ${btn.textContent}`);if(j)btn.style.bottom=(1.55+j*1.35)+'em';if(editing){btn.addEventListener('pointerdown',dragStart);btn.onclick=e=>{e.stopPropagation();if(e.detail===0)chordEdit(li,c.id)}}else btn.onclick=e=>{e.stopPropagation();stop();showChord(btn.textContent)};letter.append(btn)})}sheet.append(line)}}
function chordEdit(li,id,at){const l=song.lines[li],c=l.chords.find(x=>x.id===id),[b,a]=modal(c?'Изменить аккорд':'Добавить аккорд'),[lab,i]=field('Аккорд','text',c?transpose(c.name,song.key):'');b.append(lab,el('p','Изменяется только выбранное вхождение.','muted'));if(c)a.append(button('Удалить',()=>{mutate(()=>l.chords=l.chords.filter(x=>x.id!==id));done();renderSheet()},'danger'));a.append(button('Отмена',done),button('Сохранить',()=>{i.setCustomValidity('');const v=i.value.trim();if(!validChord(v)){i.setCustomValidity('Проверьте обозначение, например Am6');i.reportValidity();i.oninput=()=>i.setCustomValidity('');i.focus();return}mutate(()=>{if(c)c.name=transpose(v,-song.key);else l.chords.push({id:uid(),name:transpose(v,-song.key),at})});done();renderSheet()},'primary'));builder(i,a.lastChild,'Сохранить');i.focus()}
function nearest(line,x,y){let best=null,d=Infinity;for(const letter of line.querySelectorAll('.letter')){const r=letter.getBoundingClientRect();const dx=x-(r.left+r.right)/2,dy=y-(r.top+r.bottom)/2;const score=dx*dx+dy*dy*1.3;if(score<d){best=letter;d=score}}return best}
function dragStart(e){if(e.button!==0&&e.pointerType==='mouse')return;e.preventDefault();e.stopPropagation();const btn=e.currentTarget,li=Number(btn.dataset.line),line=btn.closest('.lyricline');drag={btn,li,line,id:btn.dataset.id,x:e.clientX,y:e.clientY,moved:false,target:null,ghost:null,pointer:e.pointerId};btn.setPointerCapture(e.pointerId);btn.addEventListener('pointermove',dragMove);btn.addEventListener('pointerup',dragEnd);btn.addEventListener('pointercancel',dragCancel)}
function dragMove(e){if(!drag)return;const d=drag;if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<5)return;if(!d.moved){d.moved=true;d.btn.classList.add('dragging');d.ghost=el('div',d.btn.textContent,'ghost');document.body.append(d.ghost)}d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';d.target?.classList.remove('target');d.target=nearest(d.line,e.clientX,e.clientY+18);d.target?.classList.add('target')}
function cleanDrag(){const d=drag;if(!d)return;d.btn.removeEventListener('pointermove',dragMove);d.btn.removeEventListener('pointerup',dragEnd);d.btn.removeEventListener('pointercancel',dragCancel);d.target?.classList.remove('target');d.ghost?.remove();d.btn.classList.remove('dragging');drag=null;return d}
function dragCancel(){cleanDrag()}
function dragEnd(e){const d=cleanDrag();if(!d)return;e.stopPropagation();if(d.moved&&d.target){const c=song.lines[d.li].chords.find(x=>x.id===d.id),at=Number(d.target.dataset.at);if(c&&c.at!==at){mutate(()=>c.at=at);renderSheet()}}else chordEdit(d.li,d.id)}
function adjustSpeed(n){mutate(()=>song.speed=clamp(n,5,100),false);$('speed').value=song.speed;$('speedLabel').textContent=song.speed+'%'}
async function lock(){try{if(navigator.wakeLock&&playing){const w=await navigator.wakeLock.request('screen');if(playing)wake=w;else await w.release()}}catch{}}
function stop(){playing=false;cancelAnimationFrame(raf);last=0;carry=0;$('play').textContent='▶';wake?.release().catch(()=>{});wake=null}
function tick(t){if(!playing||!song)return;if(last){carry+=(t-last)*song.speed*0.0012;if(carry>=1){const px=Math.floor(carry);window.scrollBy(0,px);carry-=px}}last=t;if(window.scrollY+innerHeight>=document.documentElement.scrollHeight-2){stop();return}raf=requestAnimationFrame(tick)}
function toggle(){if(playing){stop();return}playing=true;last=0;carry=0;$('play').textContent='Ⅱ';lock();raf=requestAnimationFrame(tick)}
const shapes={C:[-1,3,2,0,1,0],D:[-1,-1,0,2,3,2],E:[0,2,2,1,0,0],F:[1,3,3,2,1,1],G:[3,2,0,0,0,3],A:[-1,0,2,2,2,0],B:[-1,2,4,4,4,2],Am:[-1,0,2,2,1,0],Em:[0,2,2,0,0,0],Dm:[-1,-1,0,2,3,1],Bm:[-1,2,4,4,3,2],'F#':[2,4,4,3,2,2],Am6:[-1,0,2,2,1,2],B7:[-1,2,1,2,0,2],A7:[-1,0,2,0,2,0],E7:[0,2,0,1,0,0],D7:[-1,-1,0,2,1,2],G7:[3,2,0,0,0,1],C7:[-1,3,2,3,1,0],Am7:[-1,0,2,0,1,0],Em7:[0,2,2,0,3,0],Dm7:[-1,-1,0,2,1,1],Cmaj7:[-1,3,2,0,0,0],Dsus4:[-1,-1,0,2,3,3]};
const fingers={Em:[0,2,3,0,0,0],Am:[0,0,2,3,1,0],Am6:[0,0,2,3,1,4],Bm:[0,1,3,4,2,1],'F#':[1,3,4,2,1,1],B7:[0,2,1,3,0,4],C:[0,3,2,0,1,0],D:[0,0,0,1,3,2],E:[0,2,3,1,0,0],F:[1,3,4,2,1,1]};
Object.assign(fingers,{G:[2,1,0,0,0,3],A:[0,0,1,2,3,0],B:[0,1,2,3,4,1],Dm:[0,0,0,2,3,1],A7:[0,0,1,0,2,0],E7:[0,2,0,1,0,0],D7:[0,0,0,2,1,3],G7:[3,2,0,0,0,1],C7:[0,3,2,4,1,0],Am7:[0,0,2,0,1,0],Em7:[0,2,3,0,4,0],Dm7:[0,0,0,2,1,1],Cmaj7:[0,3,2,0,0,0],Dsus4:[0,0,0,1,3,4]});
function fingering(name,f){
 const preset=layouts(name).find(x=>x.f.join()===f.join());
 if(preset)return preset.d;
 if(shapes[name]?.join?.(',')===f.join(',')&&fingers[name])return fingers[name];
 const frets=[...new Set(f.filter(n=>n>0))].sort((a,b)=>a-b);
 const result=f.map(()=>0);let num=0;
 for(const n of frets){
 const first=f.indexOf(n),last=f.lastIndexOf(n);
 const barre=first!==last&&f.slice(first,last+1).every(x=>x>=n)&&(n===frets[0]||last-first<3);
 for(let j=first;j<=last;j++)if(f[j]===n)result[j]=barre&&j!==first?result[first]:++num
 }
 return num<=4?result:null
}
const tuning=[4,9,2,7,11,4];
// Standard tuning. Each entry is [root string pitch, fret offsets, fingers].
const forms={
 '':[[4,'022100','134211'],[9,'x02220','012341'],[2,'xx0232','001324']],
 m:[[4,'022000','134111'],[9,'x02210','013421'],[2,'xx0231','001342']],
 '7':[[4,'020100','131211'],[9,'x02020','013141'],[2,'xx0212','001324']],
 m7:[[4,'020000','131111'],[9,'x02010','013121'],[2,'xx0211','001322']],
 maj7:[[9,'x02120','013241'],[2,'xx0222','001234'],[4,'0x110x','103420']],
 '6':[[9,'x02222','013333'],[4,'0x212x','103240']],
 m6:[[4,'0x202x','103240'],[9,'x02212','013324']],
 sus4:[[4,'022200','123411'],[9,'x02230','012341']],
 sus2:[[9,'x02200','013411']],
 m7b5:[[9,'x0101x','012130']],
 dim7:[[2,'xx0101','001213']],
 '5':[[4,'022xxx','134000'],[9,'x022xx','013400']]
};
function normalizeShape(name){
 return roots(name,(n,z)=>NOTES[rootNum(n+z)]||n+z)
}
// Reference fingerings: pitch of the root, strings 6..1, left hand, caption.
// Transpose the whole grip, including strings open in the reference position.
const extraForms={
 '9':[[0,'x32333','021333','Джазовая позиция'],[4,'020102','131214','Форма E9']],
 m9:[[0,'x3133x','021330','Джазовая позиция'],[7,'3x3335','102224','Джазовая позиция'],[4,'020002','131114','Форма Em9']],
 maj9:[[0,'x3243x','021430','Джазовая позиция']],
 '13':[[7,'3x345x','102340','Джазовая позиция'],[0,'x32335','021334','Джазовая позиция']],
 add9:[[0,'x32033','032144','Форма Cadd9'],[9,'x02420','012431','Форма Aadd9']],
 '':[
 [0,'x32010','043121','Форма C'],
 [7,'32000x','431110','Форма G · без первой струны'],
 [5,'xx3211','003211','Малое баррэ'],
 [9,'x0222x','013330','Сокращённая форма A'],
 [7,'xxx433','000211','Обращение'], 
 [0,'xx2010','003121','Обращение'],
 [2,'xxx232','000132','Обращение']],
 m:[
 [5,'xx3111','003111','Малое баррэ'],
 [9,'x0221x','013420','Сокращённая форма Am'],
 [4,'02200x','134110','Форма Em · без первой струны'],
 [9,'xxx210','000321','Обращение'],
 [2,'xxx231','000231','Обращение'],
 [4,'xx2000','003111','Альтернативная позиция']],
 '7':[
 [0,'x3231x','032410','Форма C7'],
 [7,'3x343x','102430','Джазовая позиция'],
 [2,'x5453x','032410','Сокращённый септаккорд'],
 [4,'xx2434','001324','Альтернативная позиция'],
 [7,'xx0001','001112','Обращение']],
 m7:[
 [7,'3x333x','102220','Джазовая позиция'],
 [2,'x5353x','031410','Сокращённый септаккорд'],
 [4,'xx2433','001423','Альтернативная позиция'],
 [9,'xx2213','002314','Обращение']],
 maj7:[
 [0,'x32000','043111','Форма Cmaj7'],
 [7,'3x443x','103420','Джазовая позиция'],
 [2,'x5463x','032410','Сокращённый септаккорд'],
 [0,'x3200x','043110','Сокращённая форма Cmaj7']],
 '6':[
 [2,'xx0202','001213','Форма D6'],
 [0,'x3221x','042310','Альтернативная позиция'],
 [7,'3x243x','201430','Джазовая позиция'],
 [0,'xx2213','002314','Обращение']],
 m6:[
 [2,'xx0201','001312','Форма Dm6'],
 [2,'x5343x','041210','Джазовая позиция'],
 [7,'3x233x','201340','Джазовая позиция'],
 [9,'xx2212','002314','Обращение']],
 sus4:[[2,'xx0233','001234','Форма Dsus4']],
 sus2:[[2,'xx0230','001231','Форма Dsus2']],
 m7b5:[[2,'x5656x','013240','Джазовая позиция']],
 dim7:[[0,'x3424x','023140','Уменьшённый септаккорд']]
};
const openPositions={
 Dm6:['xx0201','000201'],D6:['xx0202','000102'],Em6:['022020','012030'],
 Am6:['x04210','004210'],G6:['320000','210000'],C6:['x32210','032410'],
 Amaj7:['x02120','002130'],Dmaj7:['xx0222','000111'],Emaj7:['021100','031200'],
 Gmaj7:['320002','320001'],Aadd9:['x02420','001320'],Dsus2:['xx0230','000130'],
 Asus2:['x02200','001200'],Asus4:['x02230','001230'],Esus4:['022200','012300'],
 Em9:['020002','010002'],Am9:['x02413','002314']
};
function layouts(name){
 const key=normalizeShape(name),m=key.match(/^([A-G]#?)(.*?)(?:\/([A-G]#?))?$/);
 if(!m)return [];
 const root=rootNum(m[1]),wanted=m[3]?rootNum(m[3]):null;
 const entries=[],seen=new Set();
 function put(f,d,label='',group=1){
 const id=f.join(),i=f.findIndex(x=>x>=0),bass=(tuning[i]+f[i])%12;
 if(seen.has(id)||wanted!==null&&bass!==wanted)return;
 const inversion=bass!==root;
 const fret=Math.min(...f.filter(n=>n>0),99);
 const open=f.includes(0);
 if(!label)label=open?'Классическая открытая позиция':'Классическая позиция';
 if(inversion){group=4;label='Обращение'}
 else if(open)group=0;
 const bars=[];
 for(let n=1;n<=4;n++)if(d.indexOf(n)!==d.lastIndexOf(n))bars.push(f[d.indexOf(n)]);
 if(open&&label.startsWith('Форма'))label='Открытая позиция';
 if(bars.length)label+=' · баррэ на '+bars.join(' и ')+'-м ладу';
 else if(!open)label+=' · с '+fret+'-го лада';
 seen.add(id);entries.push({f,d,label,group,fret,bass,inversion})
 }
 function addOpen(pattern,digits){put(Array.from(pattern,c=>c==='x'?-1:Number(c)),Array.from(digits,Number))}
 if(Object.hasOwn(openPositions,key))addOpen(...openPositions[key]);
 if(Object.hasOwn(shapes,key))put(shapes[key],fingers[key]);
 if(key==='G')addOpen('320033','210034');
 if(key==='Em7')addOpen('020000','020000');
 if(key==='Cadd9')addOpen('x32033','021034');
 if(key==='D/F#')addOpen('200232','100243');
 let type=m[2];if(type==='maj')type='';if(type==='min')type='m';if(type==='M7')type='maj7';
 if(!Object.hasOwn(forms,type)&&!Object.hasOwn(extraForms,type))return entries;
 const movable=[...(forms[type]||[]),...(extraForms[type]||[])];
 for(const [base,pattern,digits,caption] of movable){
 const shape=Array.from(pattern,c=>c==='x'?-1:Number(c));
 const min=Math.min(...shape.filter(x=>x>=0));
 const shift=(root-base+min+24)%12-min;
 for(let k=shift;k<=12;k+=12){
 const f=shape.map(x=>x<0?-1:x+k);
 if(Math.max(...f)>15)continue;
 const d=Array.from(digits,(x,i)=>f[i]>0?Number(x):0);
 const label=caption||'Форма '+NOTES[base]+type;
 put(f,d,label,label.startsWith('Форма')?1:label.startsWith('Джаз')?3:2)
 }
 }
 return entries.sort((a,b)=>a.group-b.group||(a.group===0?0:a.fret-b.fret))
}
function favoriteKey(name){return normalizeShape(name)}
function chooseShape(name,f){
 const key=favoriteKey(name),shape=f.join(',');
 const old=state.favorites||[],same=old.some(x=>x.key===key&&x.shape===shape);
 state.favorites=old.filter(x=>x.key!==key);
 if(!same)state.favorites.push({key,shape});
 save()
}
function voicings(name){
 const standard=layouts(name);
 const variants=standard.length?standard.map(x=>x.f):computed(name).filter(f=>{
 const used=f.filter(x=>x>0);
 return used.length<=4&&Math.max(...used)-Math.min(...used)<=3&&/^-*s+-*$/.test(f.map(x=>x===-1?'-':'s').join(''))
 });
 if(!standard.length){
 const positions=new Set();
 for(let i=0;i<variants.length;i++){
 const fret=Math.min(...variants[i].filter(n=>n>0));
 if(positions.has(fret))variants.splice(i--,1);else positions.add(fret)
 }
 }
 const selected=state.favorites?.find(x=>x.key===favoriteKey(name))?.shape;
 if(selected&&!selected.startsWith('@')&&!variants.some(f=>f.join(',')===selected)){
 const previous=computed(name).find(f=>f.join(',')===selected);
 if(previous)variants.push(previous)
 }
 const at=variants.findIndex(f=>f.join(',')===selected);
 if(at>0)moveItem(variants,at,0);
 return variants
}

function computed(name){name=name.replaceAll('♯','#').replaceAll('♭','b');const m=name.match(/^([A-GH](?:[#b♯♭])?)([^/]*)(?:\/([A-GH](?:[#b♯♭])?))?$/);let out=Object.hasOwn(shapes,name)?[{f:shapes[name],score:-100}]:[];if(!m)return out.map(x=>x.f);const root=rootNum(m[1]),s=m[2],table={'':[0,4,7],m:[0,3,7],min:[0,3,7],maj:[0,4,7],7:[0,4,7,10],m7:[0,3,7,10],maj7:[0,4,7,11],M7:[0,4,7,11],6:[0,4,7,9],m6:[0,3,7,9],sus2:[0,2,7],sus4:[0,5,7],sus:[0,5,7],dim:[0,3,6],'°':[0,3,6],dim7:[0,3,6,9],m7b5:[0,3,6,10],'ø':[0,3,6,10],aug:[0,4,8],'+':[0,4,8],add9:[0,4,7,2],madd9:[0,3,7,2],9:[0,4,7,10,2],m9:[0,3,7,10,2],maj9:[0,4,7,11,2],'7sus4':[0,5,7,10],'7b5':[0,4,6,10],'7#5':[0,4,8,10],5:[0,7]};table[s]=intervals(s,table);if(root<0||!table[s])return out.map(x=>x.f);const notes=table[s].map(n=>(n+root)%12),bass=m[3]?rootNum(m[3]):root;if(bass<0)return [];const allowed=new Set([...notes,bass]),seen=new Set(out.map(x=>x.f.join(',')));for(let start=1;start<=10;start++){const opts=tuning.map(n=>[-1,...[0,start,start+1,start+2,start+3].filter(f=>allowed.has((n+f)%12))]);function visit(a,i){if(i===6){let sound=a.map((f,j)=>f<0?-1:(tuning[j]+f)%12);if(sound.find(n=>n>=0)!==bass||sound.filter(n=>n>=0).length<3||!notes.every(n=>sound.includes(n)))return;let pressed=a.filter(f=>f>0),distinct=new Set(pressed).size;if(pressed.length>4&&distinct>2)return;const sig=a.join(',');if(seen.has(sig))return;seen.add(sig);out.push({f:a.slice(),score:Math.max(0,...pressed)*1.8+a.filter(f=>f<0).length*2+distinct*1.5+pressed.length*.5});return}for(const f of opts[i])visit([...a,f],i+1)}visit([],0)}return out.filter(x=>fingering(name,x.f)).sort((a,b)=>a.score-b.score).map(x=>x.f)}
function diagram(name,frets,digits){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 240 250');svg.classList.add('diagram');svg.setAttribute('role','img');svg.setAttribute('aria-label',`${name}: ${frets.join(', ')}`);function add(tag,attrs,t){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(t!=null)e.textContent=t;svg.append(e)}const pressed=frets.filter(f=>f>0),start=pressed.length&&Math.max(...pressed)>4?Math.min(...pressed):1;const count=Math.max(4,...pressed.map(f=>f-start+1));svg.setAttribute("viewBox","0 0 240 "+(82+count*42));for(let i=0;i<=count;i++)add('line',{x1:42,y1:42+i*42,x2:197,y2:42+i*42,stroke:'currentColor','stroke-width':i===0&&start===1?5:1});const known=digits||fingering(name,frets)||[];
 for(let finger=1;finger<=4;finger++){
 const left=known.indexOf(finger),right=known.lastIndexOf(finger);
 if(left>=0&&right>left)add('rect',{x:32+left*31,y:32+(frets[left]-start+.5)*42,width:20+(right-left)*31,height:20,rx:10,fill:'#165ca9'})
 }
 for(let i=0;i<6;i++){let x=42+i*31,f=frets[i];add('line',{x1:x,y1:42,x2:x,y2:42+count*42,stroke:'currentColor','stroke-width':1.8-i*.15});add('text',{x,y:65+count*42,'text-anchor':'middle',fill:'currentColor','font-size':12},['E','A','D','G','B','E'][i]);if(f===-1)add('text',{x,y:31,'text-anchor':'middle',fill:'currentColor','font-size':22},'×');else if(f===0)add('circle',{cx:x,cy:24,r:6,fill:'none',stroke:'currentColor','stroke-width':2});else {add('circle',{cx:x,cy:42+(f-start+.5)*42,r:10,fill:'#165ca9'});if(known?.[i])add('text',{x,y:46+(f-start+.5)*42,'text-anchor':'middle',fill:'white','font-size':12},known[i])}}for(let i=0;i<count;i++)add('text',{x:20,y:67+i*42,'text-anchor':'middle','font-size':12,fill:'currentColor'},start+i);return svg}
function six(a,min,max){return Array.isArray(a)&&a.length===6&&a.every(x=>Number.isInteger(x)&&x>=min&&x<=max)}
function gripText(f){return f.map(n=>n<0?'x':n).join(f.some(n=>n>9)?' ':'')}
function readGrip(raw){
 let s=raw.trim().replace(/[ХхX×]/g,'x');
 if(s.startsWith('[')&&s.endsWith(']'))s=s.slice(1,-1).trim();
 const parts=/^[x0-9]{6}$/.test(s)?[...s]:s.split(/\s*-\s*|\s+/);
 if(parts.length!==6||parts.some(v=>! /^(x|\d{1,2})$/.test(v)))return null;
 const f=parts.map(v=>v==='x'?-1:Number(v));
 return six(f,-1,24)?f:null
}
function gripError(g){
 if(!six(g.f,-1,24)||!six(g.d,0,4)||!g.f.some(v=>v>=0))return 'Укажите шесть струн и оставьте хотя бы одну звучащей';
 if(g.d.some((n,i)=>n&&g.f[i]<=0))return 'Палец можно указать только на зажатой струне';
 for(let n=1;n<=4;n++){
  const i=g.d.indexOf(n),j=g.d.lastIndexOf(n);
  if(i<0||i===j)continue;
  if(g.f.slice(i,j+1).some((v,k)=>v<g.f[i]||g.d[k+i]===n&&v!==g.f[i]))return 'Проверьте баррэ пальца '+n+' и струны между его краями'
 }
 return ''
}
function cleanGrips(list=[]){
 const ids=new Set();
 if(!Array.isArray(list))throw Error('Повреждён список аппликатур');
 return list.map(g=>{
  if(!g||typeof g.id!=='string'||!g.id||ids.has(g.id)||typeof g.key!=='string'||!validChord(g.key)||gripError(g))throw Error('Некорректная аппликатура в копии');
  ids.add(g.id);return {id:g.id,key:g.key,f:g.f.slice(),d:g.d.slice(),updated:Number(g.updated)||0}
 })
}
function gripVariants(std){
 const key=favoriteKey(std),fav=state.favorites?.find(x=>x.key===key)?.shape;
 const mine=(state.grips||[]).filter(g=>g.key===key);
 const builtin=voicings(std).map(f=>({f,d:fingering(std,f)||Array(6).fill(0)}));
 const all=[...mine,...builtin],idx=all.findIndex(g=>gripRef(g)===fav);
 if(idx>0)moveItem(all,idx,0);
 return all
}
function gripRef(g){return g.id?'@'+g.id:g.f.join(',')}
function gripEditor(n,std,source,edit,back){
 const [body,actions]=modal((edit?'Изменить аппликатуру · ':'Добавить аппликатуру · ')+n);
 const f=source?source.f.slice():Array(6).fill(-1),d=source?source.d.slice():Array(6).fill(0);
 const [lab,input]=field('Струны от 6-й к 1-й','text',gripText(f));
 input.autocomplete='off';input.spellcheck=false;
 const grid=el('div',null,'gripGrid'),tips=el('p','','muted'),err=el('p','','gripError');
 err.setAttribute('role','alert');
 const controls=el('div',null,'toolbar'),tools=el('div',null,'toolbar');
 let start=1,finger=0,bar=false,first=null;
 function fit(){const p=f.filter(v=>v>0);start=p.length?Math.min(20,Math.max(1,Math.min(...p))):1;if(Math.max(...p)<=5)start=1}
 fit();
 const saveBtn=button('Сохранить',()=>{
  if(!readGrip(input.value)){err.textContent='Проверьте запись ладов';return}
  const error=gripError({f,d});if(error){err.textContent=error;return}
  if(first){err.textContent='Укажите второй край баррэ';return}
  const g={id:edit?source.id:uid(),key:favoriteKey(std),f:f.slice(),d:d.slice(),updated:Date.now()};
  state.grips??=[];
  if(edit)state.grips=state.grips.map(x=>x.id===g.id?g:x);else state.grips.push(g);
  save();back(gripRef(g))
 },'primary');
 function refresh(sync=true){
  if(sync)input.value=gripText(f);
  err.textContent='';saveBtn.disabled=false;
  controls.replaceChildren();tools.replaceChildren();grid.replaceChildren();
  const prev=button('−',()=>{start--;first=null;refresh()}),next=button('+',()=>{start++;first=null;refresh()});
  prev.disabled=start===1;next.disabled=start===20;
  controls.append(prev,el('strong','Лады '+start+'–'+(start+4)),next);
  tools.append(el('span','Палец'));
  for(let k=0;k<=4;k++){
   const b=button(k?String(k):'—',()=>{finger=k;first=null;if(!k)bar=false;refresh()});
   b.setAttribute('aria-pressed',String(finger===k));tools.append(b)
  }
  const toggle=button('Баррэ',()=>{bar=!bar;first=null;if(bar&&!finger)finger=1;refresh()});
  toggle.setAttribute('aria-pressed',String(bar));tools.append(toggle);
  tips.textContent=bar?(first?'Нажмите вторую струну на том же ладу.':'Укажите два края баррэ на одном ладу.'):'Нажмите на лад ещё раз, чтобы снять палец. Вверху × — не играть, ○ — открытая.';
  grid.append(el('span','№'));
  for(let i=0;i<6;i++)grid.append(el('span',String(6-i)));
  grid.append(el('span',''));
  for(let i=0;i<6;i++){
   const top=button(f[i]<0?'×':f[i]===0?'○':String(f[i]),()=>{first=null;f[i]=f[i]===0?-1:0;d[i]=0;refresh()});
   top.setAttribute('aria-label','Струна '+(6-i)+' · открыть или заглушить');grid.append(top)
  }
  for(let fret=start;fret<start+5;fret++){
   grid.append(el('span',String(fret)));
   for(let i=0;i<6;i++){
    const active=f[i]===fret,begin=first&&first.i===i&&first.fret===fret;
    const b=button('',()=>{
     if(bar){
      if(!first||first.fret!==fret){first={i,fret};refresh();return}
      const lo=Math.min(first.i,i),hi=Math.max(first.i,i);first=null;
      if(lo!==hi){
       for(let j=lo;j<=hi;j++)if(j===lo||j===hi||f[j]<=fret){f[j]=fret;d[j]=finger}
       bar=false
      }
     }else if(active&&(!finger||d[i]===finger)){f[i]=-1;d[i]=0}
     else{f[i]=fret;d[i]=finger}
     refresh()
    },'gripCell');
    b.setAttribute('aria-label','Струна '+(6-i)+', лад '+fret);
    b.setAttribute('aria-pressed',String(active||!!begin));
    for(let k=1;k<=4;k++){
     const l=d.indexOf(k),r=d.lastIndexOf(k);
     if(l<r&&i>=l&&i<=r&&f[l]===fret){
      const strip=el('span',null,'barStrip');strip.style.left=i===l?'50%':'0';strip.style.right=i===r?'50%':'0';b.append(strip)
     }
    }
    if(active||begin)b.append(el('span',begin?'…':d[i]||'•'));
    grid.append(b)
   }
  }
 }
 input.oninput=()=>{
  const vals=readGrip(input.value);
  if(!vals){err.textContent='Нужно 6 струн. Лады 0–24, двузначные отделяйте пробелами.';saveBtn.disabled=true;return}
  vals.forEach((v,i)=>{if(v!==f[i])d[i]=0;f[i]=v});first=null;fit();refresh(false)
 };
 enter(input,saveBtn);
 body.append(lab,el('small','Примеры: [x21210] или x 10 12 12 11 10','muted'),controls,tools,grid,tips,err);
 actions.append(button('Отмена',()=>back()),saveBtn);refresh();$('modal').scrollTop=0
}
function showChord(name=''){
 const [b,a]=modal(name||'Справочник аккордов'),[label,input]=field('Название аккорда','text',name),area=el('div');
 if(name)b.append(area);else b.append(label,area);
 let current=0;
 function draw(){
  const n=input.value.trim(),std=canonical(n,systemOf());
  area.replaceChildren();
  if(!validChord(n)){area.append(el('p','Проверьте название аккорда'));return}
  const v=gripVariants(std),key=favoriteKey(std);
  current=clamp(current,0,Math.max(0,v.length-1));
  const g=v[current],tools=el('div',null,'toolbar');
  function openEditor(src,edit=false){
   const scroll=$('modal').scrollTop;
   gripEditor(n,std,src,edit,ref=>{
    const [body,actions]=modal(name||'Справочник аккордов');
    if(name)body.append(area);else body.append(label,panel,area);
    if(!name){actions.append(view,close);shortcuts()}
    if(ref)current=Math.max(0,gripVariants(std).findIndex(x=>gripRef(x)===ref));
    draw();$('modal').scrollTop=scroll
   })
  }
  if(!name)area.append(el('h2',n));
  if(!g)area.append(el('p','Пока нет схемы. Можно добавить аппликатуру вручную.','muted'));
  else{
   const pos=layouts(std).find(x=>x.f.join()===g.f.join());
   const caption=g.id?'Моя аппликатура':pos?(pos.inversion?n.split('/')[0]+'/'+displayName(FLATS[pos.bass],systemOf())+' · ':'')+pos.label:'Расчётная позиция · проверьте удобство постановки';
   area.append(diagram(std,g.f,g.d),el('p',caption,'positionInfo'),el('p','6 → 1 · '+gripText(g.f),'muted'));
   const chosen=state.favorites?.some(x=>x.key===key&&x.shape===gripRef(g));
   if(v.length>1){
    const nav=el('div',null,'chordnav');
    nav.append(button('‹',()=>{current=(current+v.length-1)%v.length;draw()}),el('span',(current+1)+' / '+v.length),button('›',()=>{current=(current+1)%v.length;draw()}));
    area.append(nav)
   }
   const mark=button(chosen?'★ Основная · снять':'☆ Сделать основной',()=>{
    state.favorites=(state.favorites||[]).filter(x=>x.key!==key);
    if(!chosen)state.favorites.push({key,shape:gripRef(g)});
    save();current=0;draw()
   },'favorite');
   mark.setAttribute('aria-pressed',String(!!chosen));area.append(mark);
   if(g.id){
    tools.append(button('Изменить',()=>openEditor(g,true)),button('Удалить',async()=>{
     if(!await ask('Удалить эту аппликатуру '+n+'?'))return;
     state.grips=state.grips.filter(x=>x.id!==g.id);if(!name){b.querySelector('details')?.remove();shortcuts()}
     state.favorites=(state.favorites||[]).filter(x=>x.shape!==gripRef(g));save();current=0;draw()
    },'danger'))
   }else tools.append(button('Копировать и изменить',()=>openEditor(g)))
  }
  tools.append(button('Добавить аппликатуру',()=>openEditor(null),'primary'));area.append(tools);
  if(!name)area.append(el('p','○ — открытая струна, × — не играть. Цифры в кружках обозначают пальцы.','muted'))
 }
 let panel,view,close;
 function shortcuts(){
  if(name)return;
  const keys=[...new Set((state.grips||[]).map(g=>g.key))];
  if(keys.length){
   const list=el('details'),row=el('div',null,'toolbar');
   list.append(el('summary','Мои аппликатуры · '+state.grips.length),row);
   for(const key of keys.sort()){
    const n=displayName(key.replace(/(^|\/)A#/g,'$1Bb'),systemOf());
    row.append(button(n,()=>{input.value=n;input.dispatchEvent(new CustomEvent('input',{detail:1}));view.click()}))
   }
   list.style.marginBottom='12px';list.style.cursor='pointer';b.prepend(list)
  }
 }
 if(!name){
  view=button('Просмотреть',()=>{current=0;draw();area.scrollIntoView({block:'nearest'})},'primary');
  close=button('Закрыть',done);a.append(view,close);panel=builder(input,view);shortcuts();input.addEventListener('input',()=>{current=0;area.replaceChildren()})
 }else draw()
}
function exportFile(date=new Date()){return new File([JSON.stringify({format:'nemo-songbook',version:1,exportedAt:date.toISOString(),...state},null,2)],backupName(date),{type:'application/json'})}
function download(file){const url=URL.createObjectURL(file),a=el('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function exchange(){const [b,a]=modal('Обмен между устройствами');b.append(el('p','Передайте файл библиотеки через AirDrop или другой способ, затем импортируйте его на принимающем устройстве.'),button('Поделиться через AirDrop',async()=>{const f=exportFile();try{if(navigator.canShare?.({files:[f]})){await navigator.share({files:[f]});return}}catch(e){if(e.name==='AbortError')return}download(f);toast('Файл подготовлен. Используйте Finder или «Файлы».')}),el('p','Если браузер не поддерживает передачу файлов через меню «Поделиться», будет предложено скачать файл.','muted'),button('Создать резервную копию',backup),el('p','Выберите файл, затем объедините библиотеки или полностью замените текущую.','muted'),button('Восстановить из резервной копии',()=>{$('fileInput').click()}));a.append(button('Закрыть',done))}
function cleanSong(s){if(!s||typeof s.id!=='string'||typeof s.title!=='string'||!s.title.trim()||!Array.isArray(s.lines))throw Error('Неверная запись песни');const lines=s.lines.map(l=>{if(typeof l.text!=='string'||!Array.isArray(l.chords))throw Error('Неверная строка');return {text:l.text,chords:l.chords.map(c=>{if(typeof c.name!=='string'||!validChord(c.name)||!Number.isInteger(c.at)||c.at<0||c.at>100000)throw Error('Неверный аккорд');return {id:typeof c.id==='string'?c.id:uid(),name:c.name,at:c.at}})}});return {system:known(s.system)||s.system==='unknown'?s.system:detect(lines),fallback:known(s.fallback)?s.fallback:preferred(),id:s.id,title:s.title,artist:typeof s.artist==='string'?s.artist:'',folder:typeof s.folder==='string'?s.folder:'',lines,speed:clamp(Number(s.speed)||30,5,100),font:clamp(Number(s.font)||22,14,42),key:clamp(Math.trunc(Number(s.key)||0),-12,12),updated:Number(s.updated)||0}}
function padded(l,extra=0){
 const a=chars(l.text), width=l.chords.reduce((n,c)=>Math.max(n,c.at+1),Math.max(1,a.length));
 while(a.length<width+extra)a.push(' ');
 return a
}
$('instrument').onclick=()=>{
 const [b,a]=modal('Строка аккордов'),[label,i]=field('Перед строкой № (последний номер — в конец)','number',song.lines.length+1);
 i.min=1;i.max=song.lines.length+1;b.append(label);
 a.append(button('Отмена',done),button('Добавить',()=>{
 if(!i.value||!i.reportValidity())return;
 const n=Number(i.value)-1;mutate(()=>song.lines.splice(n,0,{text:'',chords:[]}));done();renderSheet();
 $('sheet').children[n].scrollIntoView({block:'center'})
 },'primary'))
};
function enter(i,btn){
 i.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();btn.click()}})
}
document.addEventListener('keydown',e=>{
 if(!song||editing||$('modal').open||e.altKey||e.ctrlKey||e.shiftKey)return;
 const key=e.code;
 if(e.metaKey&&!['ArrowUp','ArrowDown'].includes(key))return;
 if(!['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key))return;
 e.preventDefault();
 if(key==='Space'){if(!e.repeat)toggle();return}
 if(key==='ArrowLeft'||key==='ArrowRight')adjustSpeed(song.speed+(key==='ArrowRight'?5:-5));
 else if(e.metaKey)window.scrollTo(0,key==='ArrowUp'?0:document.documentElement.scrollHeight);
 else window.scrollBy(0,key==='ArrowUp'?-40:40)
},true);
function folderForm(old=''){
 const [b,a]=modal(old?'Переименовать папку':'Новая папка'),[l,i]=field('Название','text',old);
 $('modal').dataset.outside='1';b.append(l);const msg=el('p','','danger');b.append(msg);
 const action=button(old?'Сохранить':'Создать',()=>{
 const v=i.value.trim();
 if(!v||v==='*'||(v!==old&&state.folders.includes(v))){msg.textContent='Укажите уникальное название';return}
 if(old){state.folders[state.folders.indexOf(old)]=v;moveFolder(old,v)}
 else state.folders.push(v);
 save();done();renderLibrary()
 },'primary');a.append(button('Отмена',done),action);enter(i,action);i.focus();i.select()
}
function moveFolder(old,v){
 if(state.lists){
 if(v){const c=state.lists.find(x=>x.folder===old);if(c)c.folder=v}
 else state.lists=state.lists.filter(x=>x.folder!==old)
 }
 for(const s of state.songs)if(s.folder===old){s.folder=v;s.updated=Date.now()}
 if($('folders').value===old)folderOptions($('folders'),true,v)
}
function builder(input,submit){
 $('modal').dataset.outside='1';enter(input,submit);
 const panel=el('div',null,'builder');input.parentElement.after(panel);
 const sys=systemOf();
 panel.append(el('p',labels[sys]+(sys==='de'?' · H = си, B = си-бемоль':' · B = си, Bb = си-бемоль'),'muted'));
 const match=canonical(input.value,sys).match(/^([A-G])([#b♯♭]?)(m(?!aj))?([^/]*)(?:\/(.*))?$/);
 let root=match?.[1]||'C',minor=!!match?.[3],sign=(match?.[2]||'').replace('♯','#').replace('♭','b'),suffix=match?.[4]||'';
 const mods=['b5','#5','b9','#9','#11','b13'];
 const active=new Set(mods.filter(x=>suffix.includes(x)));
 for(const x of active)suffix=suffix.replace(x,'');
 const notes='CDEFGAB'.split(''),choices=[],bass=el('select');bass.setAttribute('aria-label','Басовая нота');
 bass.add(new Option('Без баса после дроби',''));for(const n of notes)for(const z of ['','#','b'])bass.add(new Option('/'+displayName(n+z,sys),n+z));
 bass.value=match?.[5]||'';
 function refresh(){
 for(const [b,test] of choices)b.setAttribute('aria-pressed',String(test()))
 }
 function update(){
 input.value=displayName(root+sign+(minor?'m':'')+suffix+mods.filter(x=>active.has(x)).join('')+(bass.value?'/'+bass.value:''),sys);
 input.dispatchEvent(new Event('input'));refresh()
 }
 function group(values,label,choose,selected){
 const row=el('div',null,'choices');panel.append(row);
 for(const v of values){const b=button(label(v),()=>{choose(v);update()});choices.push([b,()=>selected(v)]);row.append(b)}
 }
 for(const m of [false,true])group(notes,n=>displayName(n,sys)+(m?'m':''),n=>{root=n;minor=m;if(m&&['dim','dim7','aug','sus2','sus4'].includes(suffix))suffix=''},n=>n===root&&m===minor);
 group(['','#','b'],v=>v==='#'?'♯':v?'♭':'♮',v=>sign=v,v=>v===sign);
 group(['','5','6','7','maj7','9','maj9','11','13','dim','dim7','aug','sus2','sus4','7sus4','add9'],v=>v||'—',v=>{suffix=v;if(['5','dim','dim7','aug','sus2','sus4','7sus4'].includes(v))minor=false},v=>v===suffix);
 group(mods,v=>v.replace('b','♭').replace('#','♯'),v=>{if(active.has(v))active.delete(v);else{active.delete((v[0]==='b'?'#':'b')+v.slice(1));active.add(v)}},v=>active.has(v));
 panel.append(bass);bass.onchange=update;refresh();
 input.addEventListener('input',e=>{
 if(!e.isTrusted&&!e.detail)return;
 const m=canonical(input.value,sys).match(/^([A-G])([#b♯♭]?)(m(?!aj))?([^/]*)(?:\/(.*))?$/);
 if(!m)return;
 root=m[1];sign=m[2].replace('♯','#').replace('♭','b');minor=!!m[3];suffix=m[4];bass.value=m[5]||'';
 active.clear();for(const x of mods)if(suffix.includes(x)){active.add(x);suffix=suffix.replace(x,'')}refresh()
 });
 return panel;
}
function intervals(s,table){
 if(Object.hasOwn(table,s))return table[s];
 const m=s.match(/^(m?)(maj)?(6|7|9|11|13)?((?:b5|#5|b9|#9|#11|b13)*)$/);
 if(!m)return null;
 const n=Number(m[3]||0),notes=[0,m[1]?3:4,7];
 if(n===6)notes.push(9);
 if(n>=7)notes.push(m[2]?11:10);
 if(n>=9)notes.push(2);
 if(n===11)notes.push(5);
 if(n===13)notes.push(9);
 for(const mod of m[4].match(/b5|#5|b9|#9|#11|b13/g)||[]){
 const step=({5:7,9:2,11:5,13:9})[mod.slice(1)],i=notes.indexOf(step);
 if(i>=0)notes.splice(i,1);notes.push(step+(mod[0]==='#'?1:-1))
 }
 return [...new Set(notes)]
}
function comparable(s){
 initNotation(s);return JSON.stringify([s.system,systemOf(s),s.title,s.artist,s.folder,s.font,s.key,s.speed,s.lines.map(l=>[l.text,l.chords.map(c=>[c.at,c.name]).sort()])])
}
function validate(data){
 if(data?.format!=='nemo-songbook'||data.version!==1||!Array.isArray(data.songs)||!Array.isArray(data.folders)||data.folders.some(f=>typeof f!=='string'||!f.trim()||f==='*'))throw Error('Неверный формат');
 for(const item of data.songs){
 if(!item||!Array.isArray(item.lines)||!item.lines.length||typeof item.folder!=='string'||typeof item.artist!=='string'||![item.speed,item.font,item.key].every(Number.isFinite))throw Error('Неполная запись песни');
 }
 const songs=data.songs.map(cleanSong);
 if(songs.some(s=>!s.id)||new Set(songs.map(s=>s.id)).size!==songs.length)throw Error('Ошибка идентификаторов');
 return {...cleanExtras(data,songs),theme:['dark','light'].includes(data.theme)?data.theme:'auto',order:['az','za'].includes(data.order)?data.order:'manual',preferred:known(data.preferred)?data.preferred:preferred(),songs,folders:[...new Set([...data.folders,...songs.map(s=>s.folder).filter(Boolean)])]}
}
async function merge(current,incoming){
 const next=clone(current);let added=0,replaced=0;
 next.folders=[...new Set([...next.folders,...incoming.folders])];
 for(const s of incoming.songs){
 const i=next.songs.findIndex(x=>x.id===s.id);
 if(i<0){if(!next.songs.some(x=>comparable(x)===comparable(s))){next.songs.push(s);added++}}
 else if(comparable(next.songs[i])!==comparable(s)&&await ask('«'+s.title+'» отличается. Заменить местную версию?','Из копии','Оставить свою')){next.songs[i]=s;replaced++}
 }
 next.grips??=[];
 for(const g of incoming.grips||[]){
   const i=next.grips.findIndex(x=>x.id===g.id);
   if(i<0)next.grips.push(g);
   else if(g.updated>next.grips[i].updated)next.grips[i]=g
 }
 for(const field of ['lists','favorites']){
 const key=field==='lists'?'folder':'key';next[field]??=[];
 for(const x of incoming[field]||[]){
   const i=next[field].findIndex(y=>y[key]===x[key]);
   if(i<0)next[field].push(x);
   else if(field==='favorites'&&x.shape!==next[field][i].shape&&await ask('Заменить основную аппликатуру '+displayName(x.key,preferred())+'?','Из копии','Оставить свою'))next[field][i]=x
 }
 }
 return {next,added,replaced}
}
async function importFile(file){
 try{
 const incoming=validate(JSON.parse(await file.text()));
 const [b,a]=modal('Восстановить из резервной копии');
 b.append(el('p','В копии песен: '+incoming.songs.length+', папок: '+incoming.folders.length+', своих аппликатур: '+incoming.grips.length+'. Сейчас в библиотеке песен: '+state.songs.length+'.'));
 const msg=el('p','','danger');
 async function apply(full){
 if(full&&!await ask('Заменить всю библиотеку? Песни, аппликатуры и папки, которых нет в копии, будут удалены.','Заменить'))return;
 const {next,added,replaced}=full?{next:incoming}:await merge(state,incoming);
 const old=state;state=next;
 try{const writing=save();done();await writing;$('filter').value='';$('folders').value='*';applyTheme();home();toast(full?'Библиотека восстановлена':'Добавлено: '+added+', обновлено: '+replaced)}
 catch{state=old;home();toast('Ошибка записи. Восстановление отменено.')}
 }
 b.append(button('Объединить библиотеки',()=>apply(false),'primary'),el('p','Сохранить местные песни и добавить недостающие.','muted'),button('Полностью заменить библиотеку',()=>apply(true),'danger'),el('p','Останутся только данные из файла.','muted'),msg);
 a.append(button('Отмена',done))
 }catch(e){notice('Не удалось прочитать копию',e.message)}
}

$('home').onclick=e=>{e.preventDefault();home()};$('back').onclick=home;$('filter').oninput=renderLibrary;$('folders').onchange=renderLibrary;$('newSong').onclick=()=>songForm();$('manage').onclick=manage;$('external').onclick=()=>{const q=$('filter').value.trim();window.open(q?'https://amdm.ru/search/?q='+encodeURIComponent(q):'https://amdm.ru/','_blank','noopener,noreferrer')};$('reference').onclick=()=>showChord();$('exchange').onclick=exchange;$('fileInput').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)importFile(f)};$('edit').onclick=()=>{stop();editing=!editing;if(!editing)history=[];renderSong()};$('metaEdit').onclick=()=>songForm(song,true);$('textEdit').onclick=()=>songForm(song);$('undo').onclick=undo;$('removeSong').onclick=async()=>{if(await ask('Удалить песню с этого устройства?')){state.songs=state.songs.filter(s=>s.id!==song.id);save();home()}};$('fontDown').onclick=()=>{mutate(()=>song.font=clamp(song.font-2,14,42),false);renderSong()};$('fontUp').onclick=()=>{mutate(()=>song.font=clamp(song.font+2,14,42),false);renderSong()};$('keyDown').onclick=()=>{mutate(()=>song.key=clamp(song.key-1,-12,12),false);renderSong()};$('keyUp').onclick=()=>{mutate(()=>song.key=clamp(song.key+1,-12,12),false);renderSong()};$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast('Добавьте приложение на экран «Домой» для полноэкранного режима.')}catch{toast('Полноэкранный режим недоступен')}};$('play').onclick=toggle;$('top').onclick=()=>{stop();window.scrollTo({top:0,behavior:'smooth'})};$('slower').onclick=()=>adjustSpeed(song.speed-5);$('faster').onclick=()=>adjustSpeed(song.speed+5);$('speed').oninput=e=>adjustSpeed(Number(e.target.value));document.addEventListener('visibilitychange',()=>{last=0;if(document.visibilityState==='visible'&&playing)lock()});
(async()=>{try{db=await openDB();state=(await read())||state;state.songs.forEach(initNotation);applyTheme();renderLibrary();if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).then(offlineStatus).catch(()=>toast('Офлайн-кэш не установлен. Проверьте HTTPS.'))}catch(e){$('status').textContent='Локальное хранилище недоступно: '+e.message;$('newSong').disabled=true}})();
