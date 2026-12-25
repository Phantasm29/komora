'use strict';
const $=i=>document.getElementById(i), all=s=>document.querySelectorAll(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const num=x=>Number.isFinite(x)?Math.trunc(x):0;
const pl=n=>{n=Math.abs(n);const a=n%10,b=n%100;return a==1&&b!=11?'банка':a>1&&a<5&&(b<12||b>14)?'банки':'банок'};
const PAL=[['Томат','#d8321f'],['Огірок','#7d9a2b'],['Перець','#ee7a1a'],['Абрикос','#f5b02e'],['Вишня','#8e1230'],['Слива','#5a2a6b'],['Буряк','#b01e5f'],['Чорниця','#3a3f8f'],['Гриби','#8a6a4a'],['Капуста','#e0d59a']];
const GUESS=[[/огір|кабач|горош/i,1],[/помід|томат|кетчуп|лечо|аджик|полуни|малин/i,0],[/перец|перц|морк|ікра/i,2],[/абрик|персик|мед|яблу|груш/i,3],[/вишн|черешн|смород/i,4],[/слив|виноград|баклаж/i,5],[/буряк|борщ/i,6],[/чорниц|ожин/i,7],[/гриб|печериц|тушк|м.яс/i,8],[/капуст|сало/i,9]];
const jar=(c,bars)=>`<svg viewBox="0 0 80 108" aria-hidden="true"><path d="M16 22h48c8 6 10 12 10 20v52q0 12-12 12H18Q6 106 6 94V42c0-8 2-14 10-20z" fill="#dfeee6"/><path d="M8 38h64q2 2 2 6v50q0 12-12 12H18Q6 106 6 94V44q0-4 2-6z" fill="${(PAL[num(c)]||PAL[0])[1]}"/><path d="M62 38h10q2 2 2 6v50q0 12-12 12h-6q8-2 8-12z" fill="#0003"/><path d="M12 46q0-3 3-3t3 3v40q0 3-3 3t-3-3z" fill="#fff7"/><rect x="13" y="3" width="54" height="19" rx="4" fill="#ffc72e"/><path d="M57 3h6q4 0 4 4v11q0 4-4 4h-6zM13 15h54v2H13z" fill="#0002"/><rect x="21" y="54" width="38" height="32" rx="3" fill="#fff"/>${bars===0?'':'<path d="M26 60v20M30 60v20M35 60v20M43 60v20M47 60v20M54 60v20" stroke="#16200f" stroke-width="2"/><path d="M39 60v20M51 60v20" stroke="#16200f" stroke-width="3"/>'}</svg>`;

/* ---------- state ---------- */
const me=Date.now().toString(36)+Math.random().toString(36).slice(2,5);
let types=new Map(),items=[],ready=false,last=null;
let S={tab:'scan',mode:'add',draft:null,lab:{},q:'',vol:'',yr:'',all:false,kind:'',yy:'',sort:'n'};
const IOS=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const APP=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const store=(k,v)=>{try{return v===undefined?localStorage.getItem(k):localStorage.setItem(k,v)}catch{return null}};
const toId=c=>c.replace(/[^A-Za-z0-9_-]/g,x=>'~'+x.charCodeAt(0).toString(16));
const qty=id=>num(types.get(id)?.qty);
const live=()=>[...types.values()].filter(t=>!t.hidden); // hidden: deleted from stock, kept for the yearly statistics
const sorted=()=>[...types].filter(([,t])=>!t.hidden).sort((a,b)=>String(a[1].name).localeCompare(String(b[1].name),'uk'));
let noteT;
function say(t,ms){clearTimeout(noteT);$('note').textContent=t;$('note').hidden=!t;if(ms)noteT=setTimeout(()=>say(''),ms)}

/* ---------- database (IndexedDB on this device) ---------- */
let idb=null,chain=Promise.resolve();
const openDb=()=>new Promise((ok,no)=>{
  const r=indexedDB.open('komora',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('types',{keyPath:'id'});r.result.createObjectStore('log',{keyPath:'k'}).createIndex('t','t')};
  r.onsuccess=()=>{const d=r.result;d.onclose=()=>{idb=null};d.onversionchange=()=>{d.close();idb=null};ok(d)};
  r.onerror=()=>no(r.error);
});
// Runs one transaction at a time, in call order. All of it is saved or none. iOS can drop the connection in background, so it reopens once.
function tx(mode,fn){
  const job=async()=>{for(let i=0;;i++)try{
    idb??=await openDb();
    return await new Promise((ok,no)=>{const t=idb.transaction(['types','log'],mode,{durability:'strict'});let out;
      t.oncomplete=()=>ok(out);t.onabort=()=>no(t.error||new Error('abort'));out=fn(t.objectStore('types'),t.objectStore('log'))});
  }catch(e){idb=null;if(i)throw e}};
  const p=chain.then(job);chain=p.catch(()=>{});return p;
}
const tabs='BroadcastChannel' in window?new BroadcastChannel('komora'):null;
if(tabs)tabs.onmessage=()=>load().catch(()=>{});
async function load(){
  const r=await tx('readonly',(T,L)=>{const log=[];L.index('t').openCursor(null,'prev').onsuccess=e=>{const c=e.target.result;if(c&&log.length<500){log.push(c.value);c.continue()}};return{all:T.getAll(),log}});
  if(r.all.result.some(t=>!t.made||t.vol===undefined||t.out===undefined)){await fillMade();return load()}
  types=new Map(r.all.result.map(t=>[t.id,t]));items=r.log.reverse();ready=true;draw();
}
/* made: {year: jars canned}. Kept on each type apart from qty, so taking jars out never changes it. */
const nowYear=()=>new Date().getFullYear();
const okYear=y=>Number.isInteger(y)&&y>=1950&&y<=nowYear();
const labelYear=t=>(String(t?.name)+' '+(t?.note||'')).match(/\d+/g)?.filter(x=>x.length===4).map(Number).find(okYear);
const addMade=(t,y,n)=>{if(!y||!n)return t;const m={...t.made},v=num(m[y])+n;if(v>0)m[y]=v;else delete m[y];t.made=m;return t};
let year=null; // chosen on the scanner: null = automatic, 0 = do not count (a jar put back)
const autoYear=t=>okYear(t.year)?t.year:nowYear();
const scanYear=t=>S.mode==='take'||year===0?0:okYear(t.year)?t.year:year??nowYear(); // the year of the kind itself wins over the scanner's
/* vol: litres, 0 = not given. year: 0 = not given, then the scanner's year is used. */
const okVol=v=>typeof v==='number'&&v>0&&v<=100;
const litres=v=>v.toLocaleString('uk',{maximumFractionDigits:3})+' л';
const readVol=s=>{s=s.trim().replace(/\s*л$/i,'').replace(',','.');return s===''?0:/^\d*\.?\d+$/.test(s)&&okVol(+s)?Math.round(s*1000)/1000:NaN};
const about=(t,y=true)=>[okVol(t.vol)&&litres(t.vol),y&&okYear(t.year)&&t.year,t.note].filter(Boolean);
const title=t=>t.name+(okVol(t.vol)?', '+litres(t.vol):'');
// Before these fields existed, people wrote "1 л, 2026 рік" in the note: move such parts out, leave the rest as it was.
function splitNote(t){
  t.year=labelYear(t)??0;t.vol=0;
  const V=/(\d+(?:[.,]\d+)?)\s*(мл|л)(?:ітр[а-яіїє]*)?\.?(?![а-яіїєґ])/i,m=(t.note||'').match(V)||String(t.name).match(V);
  if(m){const v=m[1].replace(',','.')/(m[2].toLowerCase()==='мл'?1000:1);if(okVol(v))t.vol=v}
  t.note=(t.note||'').split(/\s*[,;·]\s+/).map(p=>{
    if(t.vol)p=p.replace(new RegExp('^'+V.source+'\\s*','i'),'');
    return t.year?p.replace(new RegExp('^'+t.year+'\\s*(року|рік|р\\.?)?$','i'),''):p}).map(p=>p.trim()).filter(Boolean).join(', ');
}
// Brings records of older versions up to date. Yearly counts come from what the journal says was added.
const fillMade=()=>tx('readwrite',(T,L)=>{const a=T.getAll(),b=L.getAll();b.onsuccess=()=>{for(const t of a.result)if(!t.made||t.vol===undefined||t.out===undefined){if(!t.made){t.made={};
  for(const x of b.result)if(x.c===t.id&&num(x.d)>0)addMade(t,x.y??labelYear(t)??new Date(x.t).getFullYear(),num(x.d))}
  if(t.vol===undefined)splitNote(t);if(t.out===undefined)t.out=!num(t.qty)&&Object.keys(t.made).length>0;T.put(t)}}});
let asked=false;
function write(fn){
  return tx('readwrite',fn).then(()=>{tabs?.postMessage(1);if(!asked){asked=true;navigator.storage?.persist?.().catch(()=>{})}return true},async e=>{
    say(e?.name==='QuotaExceededError'?'На телефоні немає місця, останню зміну не збережено.':'Останню зміну не збережено. Повторіть її.',7000);
    await load().catch(()=>{});return false});
}
let seg=0,serial=0; // a mode switch starts a new journal entry
function jot(id,name,d,y=0,src=''){ // returns the journal record to save; m: change of the canned count, only while the record is a net addition
  const l=items.at(-1),t=Date.now(),s=me+seg+src;
  if(l&&l.c===id&&l.s===s&&l.y===y&&t-l.t<18e4){const m=Math.max(0,l.d+d)-Math.max(0,l.d);l.d+=d;l.t=t;if(!l.d)items.pop();return{rec:{...l},m}}
  const x={k:me+'-'+(++serial),c:id,name:String(name||''),d,t,s,y};items.push(x);return{rec:{...x},m:Math.max(0,d)};
}
const putLog=(L,x)=>x.d?L.put(x):L.delete(x.k);
// out: the last jar was taken. Such kinds leave the lists until a jar is added. A new kind with 0 jars is not out.
const kept=new Set(); // ran out during this visit to the stock tab: stay in view, so that a slip can be undone
const seen=([id,t])=>S.all||!t.out||kept.has(id);
const labList=()=>sorted().filter(([,t])=>S.all||!t.out);
function bump(id,d,src=''){
  const t=types.get(id);if(!ready||!t||t.hidden||qty(id)+d<0)return false;
  const y=src?autoYear(t):scanYear(t),{rec:x,m}=jot(id,t.name,d,y,src);
  const apply=r=>{r.qty=Math.max(0,num(r.qty)+d);if(d>0)r.out=false;else if(!r.qty&&x.d<0)r.out=true;return addMade(r,y,m)};
  apply(t);if(src&&t.out)kept.add(id);
  write((T,L)=>{const g=T.get(id);g.onsuccess=()=>{const r=g.result;if(r)T.put(apply(r))};putLog(L,x)});
  draw();return true;
}

/* ---------- drawing ---------- */
const step=(id,n,a='')=>`<div class="step"><button data-d="-1" data-id="${esc(id)}" aria-label="Мінус одна">−</button><output>${n}</output><button data-d="1" data-id="${esc(id)}" aria-label="Плюс одна">+</button></div>`;
function draw(){
  document.body.classList.toggle('take',S.mode==='take');
  document.querySelector('meta[name=theme-color]').content=S.mode==='take'?'#c22d1a':'#1d6a36';
  for(const b of all('#mode button'))b.setAttribute('aria-pressed',b.dataset.mode===S.mode);
  for(const b of all('nav button'))b.dataset.tab===S.tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
  for(const s of all('main>section'))s.hidden=s.id!==S.tab;
  drawCard();if(S.tab==='stock')drawStock();if(S.tab==='print')drawLabels();if(S.tab==='log')drawLog();if(S.tab==='years')drawYears();
  $('yearL').hidden=S.mode==='take';drawYearPick();
}
function html(el,h){ // keeps keyboard focus on the same button after a redraw
  if(el._h===h)return;const f=el.contains(document.activeElement)&&document.activeElement,k=f&&[f.dataset.id,f.dataset.d];
  el.innerHTML=el._h=h;if(k?.[0])[...el.querySelectorAll('button')].find(b=>b.dataset.id===k[0]&&b.dataset.d===k[1])?.focus()}
let bad='';
function drawCard(){
  const t=types.get(last);
  if(bad){html($('card'),`<div><b>${esc(bad)}</b></div>`);return}
  if(!t){html($('card'),`<div><b>${S.mode==='add'?'Ставимо в комору':'Беремо з комори'}</b><small>${S.mode==='add'?'Кожна зісканована банка додається до бази.':'Кожна зісканована банка віднімається від бази.'}</small></div>`);return}
  const l=items.at(-1),mineL=l?.c===last&&l.s===me+seg,d=mineL?l.d:0,n=qty(last);
  html($('card'),`${jar(t.col)}<div><b>${esc(title(t))}</b><small>${d>0?'Додано '+d+(l.y?` за ${l.y} рік`:', без статистики'):d<0?'Забрано '+-d:'Без змін'}. У коморі ${n} ${pl(n)}</small></div>${step(last,n)}`);
}
function outs(id,n){$(id).hidden=!n&&!S.all;$(id).textContent=S.all?'Сховати закінчені':'Показати закінчені: '+n}
// Fills one filter of a list. Values are strings: '' = all, '0' = not given. Hidden while there is nothing to choose from.
function filt(id,key,vals,any,none,show){
  const u=[...new Set(vals)];if(u.length<2||!u.includes(+S[key]))S[key]='';
  html($(id),`<option value="">${any}</option>`+u.filter(Boolean).concat(u.includes(0)?0:[]).map(v=>`<option value="${v}">${v?show(v):none}</option>`).join(''));
  $(id).value=S[key];$(id).classList.toggle('on',!!S[key]);return !($(id).parentElement.hidden=u.length<2);
}
function clearFilt(){S.q=S.vol=S.yr='';$('q').value=''}
const saved=()=>num(+store('komora-backup'));
function drawStock(){
  const old=!saved()?'Копії бази ще немає.':Date.now()-saved()>30*864e5&&items.some(x=>x.t>saved())?'Копії бази вже понад місяць.':'';
  $('warn').hidden=!live().length||!old;$('warn').firstElementChild.textContent=old;
  const L=sorted(),sum=L.reduce((s,[id])=>s+qty(id),0),q=S.q.trim().toLowerCase();
  $('q').hidden=L.length<2;
  const A=L.filter(seen);
  const volOf=t=>okVol(t.vol)?t.vol:0,yOf=t=>okYear(t.year)?t.year:0;
  const V=filt('fVol','vol',A.map(([,t])=>volOf(t)).sort((a,b)=>a-b),'Усі об’єми','Без об’єму',litres),
    Y=filt('fYear','yr',A.map(([,t])=>yOf(t)).sort((a,b)=>b-a),'Усі роки','Без року',String);
  $('filt').hidden=!V&&!Y;
  const fits=([,t])=>(!S.vol||volOf(t)===+S.vol)&&(!S.yr||yOf(t)===+S.yr)&&[t.name,...about(t),t.code].join(' ').toLowerCase().includes(q),R=A.filter(fits);
  outs('oStock',L.filter(x=>x[1].out&&!kept.has(x[0])&&fits(x)).length);
  const on=!!(q||S.vol||S.yr),part=R.reduce((s,[id])=>s+qty(id),0);$('fOff').hidden=!on;
  html($('total'),on?`${part} <small>${pl(part)} із ${sum}</small>`:`${sum} <small>${pl(sum)} у коморі</small>`);
  html($('list'),!L.length?(ready?`<div class="empty">${jar(1)}<h2>Тут поки порожньо</h2><p>Зіскануйте першу банку або створіть вид консервації та надрукуйте для нього наліпки.</p></div>`:''):
    R.map(([id,t])=>`<li class="${qty(id)>0?'':'zero'}">${jar(t.col)}<button class="nm" data-edit="${esc(id)}">${esc(t.name)}${about(t).length?`<small>${esc(about(t).join(' · '))}</small>`:''}</button>${step(id,qty(id))}</li>`).join('')||`<p class="empty">${A.length?'Нічого не знайдено':'Усі банки закінчилися'}</p>`);
}
function enc(code){const o={};window.JsBarcode(o,String(code),{format:'CODE128'});return o.encodings.map(e=>e.data).join('')}
const runs=b=>[...b.matchAll(/1+/g)].map(m=>[m.index,m[0].length]);
function drawLabels(){
  if($('labels').contains(document.activeElement))return pages();
  outs('oPrint',sorted().length-sorted().filter(([,t])=>!t.out).length);
  html($('labels'),labList().map(([id,t])=>{let bars='';try{const b=enc(t.code);bars=`<svg class="bars" viewBox="0 0 ${b.length} 20" preserveAspectRatio="none" aria-hidden="true"><path d="${runs(b).map(([x,w])=>`M${x} 0h${w}v20h-${w}z`).join('')}"/></svg>`}catch{}
    return `<li><div style="flex:1"><div class="nm">${esc(t.name)}<small>${esc([...about(t),t.code].join(' · '))}</small></div>${bars}</div><input type="number" inputmode="numeric" min="0" max="500" id="lab-${esc(id)}" data-lab="${esc(id)}" value="${num(S.lab[id])}" aria-label="Кількість наліпок: ${esc(t.name)}"></li>`}).join('')||(live().length?'<p class="empty">Усі банки закінчилися</p>':ready?`<div class="empty">${jar(0)}<h2>Спершу створіть вид</h2><p>Наприклад «Огірки мариновані». Штрих-код для нього з’явиться автоматично.</p></div>`:''));
  pages();
}
const grid=()=>$('size').value.split('x').map(Number);
const count=()=>labList().reduce((s,[id])=>s+num(S.lab[id]),0);
function pages(){const n=count(),[c,r]=grid();$('sheet').hidden=!live().length;$('pdf').textContent=n?`Завантажити PDF: наліпок ${n}, аркушів ${Math.ceil(n/c/r)}`:'Завантажити PDF'}
const bar=(n,max)=>`<span class="bar">${n?`<i style="width:calc((100% - 56px)*${(n/max).toFixed(4)})"></i>`:''}<b>${n}</b></span>`;
const abc=(a,b)=>String(a.t.name).localeCompare(String(b.t.name),'uk')||num(a.t.vol*1000)-num(b.t.vol*1000)||String(a.t.note||'').localeCompare(String(b.t.note||''),'uk');
const kindOf=t=>String(t.name).trim().toLowerCase();
function drawYears(){
  const all=[...types].filter(([,t])=>Object.keys(t.made||{}).length),kinds=new Map();
  for(const [,t] of all)if(!kinds.has(kindOf(t)))kinds.set(kindOf(t),t.name);
  if(S.kind&&!kinds.has(S.kind))S.kind='';
  html($('yKind'),'<option value="">Усі види</option>'+[...kinds].sort((a,b)=>a[1].localeCompare(b[1],'uk')).map(([k,n])=>`<option value="${esc(k)}">${esc(n)}</option>`).join(''));
  $('yKind').value=S.kind||'';$('yKindL').hidden=kinds.size<2;$('yNew').hidden=!live().length;
  const every=[...new Set(all.flatMap(([,t])=>Object.keys(t.made)))].map(Number).sort((a,b)=>b-a),many=filt('yOne','yy',every,'Усі роки','',String);
  $('yKind').classList.toggle('on',!!S.kind);$('yFilt').hidden=kinds.size<2&&!many;$('yOff').hidden=!S.kind&&!S.yy;$('ySort').value=S.sort;$('ySortL').hidden=all.length<2;
  const rows=every.filter(y=>!S.yy||y===+S.yy).map(y=>{
    const r=all.filter(([,t])=>num(t.made[y])&&(!S.kind||kindOf(t)===S.kind)).map(([id,t])=>({id,t,n:num(t.made[y])})).sort((a,b)=>S.sort==='a'?abc(a,b)||b.n-a.n:b.n-a.n||abc(a,b));
    return{y,r,sum:r.reduce((s,x)=>s+x.n,0)}}),L=rows.filter(x=>x.sum); // a year without the chosen kind stays in the overview as 0
  if(!every.length)return html($('yBody'),ready?`<div class="empty">${jar(0)}<h2>Статистики ще немає</h2><p>Вона збирається сама, коли ви додаєте банки. Минулі роки можна вписати вручну, щойно з’явиться хоча б один вид.</p></div>`:'');
  if(!L.length)return html($('yBody'),`<p class="empty">${esc(kinds.get(S.kind))}: у ${S.yy} році не консервували</p>`);
  const total=L.reduce((s,x)=>s+x.sum,0),amount=r=>r.every(x=>okVol(x.t.vol))?', '+litres(r.reduce((s,x)=>s+x.n*x.t.vol,0)):'';
  const top=Math.max(...L.map(x=>x.sum)),max=Math.max(...L.flatMap(x=>x.r.map(r=>r.n)));
  html($('yBody'),(rows.length>1?`<p class="sum"><b>${total}</b> ${pl(total)}${amount(L.flatMap(x=>x.r))} за всі роки</p><div>${rows.map(x=>`<div class="yr"><span>${x.y}</span>${bar(x.sum,top)}</div>`).join('')}</div>`:'')+
    L.map(x=>`<h3>${x.y}<span>${x.sum} ${pl(x.sum)}${amount(x.r)}</span></h3>`+x.r.map(({id,t,n})=>`<button class="kr" data-made="${esc(id)}" data-y="${x.y}" aria-label="${esc(t.name)}, ${x.y}: ${n}. Змінити">${esc(t.name)}${about(t,false).length?` <small>${esc(about(t,false).join(' · '))}</small>`:''}${bar(n,max)}</button>`).join('')).join('')+
    '<p class="muted" style="margin-top:14px">Натисніть на рядок, щоб виправити кількість.</p>');
}
function drawYearPick(){
  const y=nowYear();html($('year'),`<option value="">${y}, цей рік</option>`+Array.from({length:8},(_,i)=>`<option>${y-1-i}</option>`).join('')+'<option value="0">Не рахувати</option>');
  $('year').value=year===null?'':String(year);
}
/* yearly statistics: manual entry */
function madeFill(){$('yQty').value=num(types.get($('yType').value)?.made?.[$('yYear').value])||''}
function madeEdit(id,y){
  const L=sorted();if(id&&types.get(id)?.hidden)L.push([id,types.get(id)]);if(!L.length)return;
  $('yType').innerHTML=L.map(([i,t])=>`<option value="${esc(i)}">${esc([t.name,...about(t)].join(', '))}</option>`).join('');
  $('yType').value=id||L[0][0];$('yYear').max=nowYear();$('yYear').value=y||nowYear()-1;madeFill();$('yd').showModal();
}
$('yType').onchange=$('yYear').oninput=madeFill;
$('yCancel').onclick=()=>$('yd').close();$('yNew').onclick=()=>madeEdit();
$('yKind').onchange=()=>{S.kind=$('yKind').value;drawYears()};
$('yOne').onchange=()=>{S.yy=$('yOne').value;drawYears()};
$('ySort').onchange=()=>{S.sort=$('ySort').value;store('komora-sort',S.sort);drawYears()};
$('yOff').onclick=()=>{S.kind=S.yy='';drawYears()};
$('year').onchange=()=>{const v=$('year').value;year=v===''?null:+v;draw()};
$('yForm').onsubmit=e=>{
  e.preventDefault();const id=$('yType').value,y=+$('yYear').value,n=Math.min(9999,Math.max(0,num(+$('yQty').value))),t=types.get(id);if(!t||!okYear(y))return;
  const set=r=>{const m={...r.made};if(n)m[y]=n;else delete m[y];r.made=m;return r};
  set(t);const gone=t.hidden&&!Object.keys(t.made).length;if(gone)types.delete(id);
  write(T=>{if(gone)return T.delete(id);const g=T.get(id);g.onsuccess=()=>{if(g.result)T.put(set(g.result))}});
  $('yd').close();draw();
};
function drawLog(){
  const A=[...items].filter(x=>x&&num(x.d)&&num(x.t)).sort((a,b)=>b.t-a.t).slice(0,300);let day='',h='';
  for(const x of A){const D=new Date(x.t),k=D.toLocaleDateString('uk',{weekday:'long',day:'numeric',month:'long'});
    if(k!==day){h+=(day?'</ul>':'')+`<p class="day">${esc(k)}</p><ul>`;day=k}
    const d=num(x.d);h+=`<li><span class="d ${d>0?'plus':'minus'}">${d>0?'+':'−'}${Math.abs(d)}</span><span style="flex:1;overflow-wrap:anywhere">${esc(types.get(x.c)?.name||x.name)}</span><span class="muted">${D.toLocaleTimeString('uk',{hour:'2-digit',minute:'2-digit'})}</span></li>`}
  html($('days'),h?h+'</ul>':'<p class="empty">Тут з’являтиметься, що й коли додали чи забрали.</p>');
}

/* ---------- scan result ---------- */
let audio,badT;
function beep(ok){
  navigator.vibrate?.(ok?60:[90,60,90]);
  try{if(!audio)return;const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=ok?(S.mode==='add'?1050:700):220;g.gain.value=.15;o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+(ok?.12:.35))}catch{}
}
function wrong(t){beep(false);bad=t;drawCard();clearTimeout(badT);badT=setTimeout(()=>{bad='';drawCard()},4000)}
function handle(code){
  if(!ready)return wrong('База ще відкривається. Спробуйте за мить.');
  bad='';const id=toId(code),t=types.get(id);
  if(!t||t.hidden){if(S.mode==='take')return wrong('Такого коду ще немає в базі: '+code);beep(true);return edit({code,qty:1,scan:true})}
  if(S.mode==='take'&&qty(id)<1)return wrong(`«${title(t)}»: у базі вже 0 банок`);
  last=id;bump(id,S.mode==='add'?1:-1);beep(true);
  $('aim').classList.add('hit');setTimeout(()=>$('aim').classList.remove('hit'),350);
}

/* ---------- barcode reading ---------- */
let det,zx;
async function native(){
  if(det!==undefined)return det;det=null;
  try{const f=await BarcodeDetector.getSupportedFormats(),want=['code_128','ean_13','ean_8','upc_a','upc_e','code_39'].filter(x=>f.includes(x));
    if(want.includes('code_128')&&want.includes('ean_13'))det=new BarcodeDetector({formats:want})}catch{}
  return det;
}
const norm=(s,upc)=>{s=String(s).trim();return !s||s.length>48||!/^[\x20-\x7e]+$/.test(s)?null:upc&&s.length===12?'0'+s:s};
function zread(cv,glob){
  const Z=window.ZXing;if(!Z)return null;
  if(!zx){const F=Z.BarcodeFormat;zx=new Z.MultiFormatReader();zx.setHints(new Map([[Z.DecodeHintType.POSSIBLE_FORMATS,[F.CODE_128,F.EAN_13,F.EAN_8,F.UPC_A,F.UPC_E,F.CODE_39]],[Z.DecodeHintType.TRY_HARDER,true]]))}
  try{const l=new Z.HTMLCanvasElementLuminanceSource(cv),r=zx.decodeWithState(new Z.BinaryBitmap(glob?new Z.GlobalHistogramBinarizer(l):new Z.HybridBinarizer(l)));return norm(r.getText(),r.getBarcodeFormat()===Z.BarcodeFormat.UPC_A)}catch{return null}
}
async function nread(src,w,h){
  const d=await native();if(!d)return null;
  try{const r=await d.detect(src);if(!r.length)return null;
    const far=x=>Math.hypot(x.boundingBox.x+x.boundingBox.width/2-w/2,x.boundingBox.y+x.boundingBox.height/2-h/2);
    r.sort((a,b)=>far(a)-far(b));return norm(r[0].rawValue,r[0].format==='upc_a')}catch{det=null;return null}
}
const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
let flip=0;
async function frame(v){
  const w=v.videoWidth,h=v.videoHeight;
  if(await native()){const r=await nread(v,w,h);if(r||det)return r}
  const b=v.getBoundingClientRect(),k=Math.max(b.width/w,b.height/h),sw=Math.min(w,b.width/k),sh=Math.min(h,b.height/k);
  cv.width=Math.min(900,Math.round(sw));cv.height=Math.round(cv.width*sh/sw);
  cx.drawImage(v,(w-sw)/2,(h-sh)/2,sw,sh,0,0,cv.width,cv.height);
  return zread(cv,flip^=1);
}
async function photo(f){
  const url=URL.createObjectURL(f),im=new Image();
  try{im.src=url;await im.decode();const W=im.naturalWidth,H=im.naturalHeight;
    const r=await nread(im,W,H);if(r)return r;
    for(const [crop,max] of [[1,1400],[1,800],[.6,1200],[.6,700],[1,2200],[.35,900]]){
      const k=Math.min(1,max/(Math.max(W,H)*crop));cv.width=W*crop*k;cv.height=H*crop*k;
      cx.drawImage(im,W*(1-crop)/2,H*(1-crop)/2,W*crop,H*crop,0,0,cv.width,cv.height);
      const r=zread(cv,0)||zread(cv,1);if(r)return r;await new Promise(r=>setTimeout(r))}
    return null;
  }finally{URL.revokeObjectURL(url)}
}

/* ---------- camera ---------- */
let stream=null,gen=0,lock=null,lockAt=0,cand=null,candAt=0;
function hint(){$('hint').textContent=lock?'Є! Приберіть банку й піднесіть наступну':'Наведіть рамку на штрих-код'}
function saw(c){
  const t=Date.now();
  if(!c){if(lock&&t-lockAt>1500){lock=null;hint()}return}
  if(c===lock){lockAt=t;return}
  if(c!==cand||t-candAt>1200){cand=c;candAt=t;return} // two matching reads are needed
  cand=null;lock=c;lockAt=t;hint();handle(c);
}
async function camOn(){
  try{audio??=new AudioContext();audio.resume()}catch{}
  $('on').disabled=true;
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw{name:'NotAllowedError'};
    const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
    camOff();stream=s;const v=$('vid');v.srcObject=s;v.hidden=false;await v.play();
    $('idle').hidden=true;$('live').hidden=false;lock=cand=null;hint();
    const tr=s.getVideoTracks()[0],cap=tr.getCapabilities?.()||{};tr.onended=camOff;
    $('torch').hidden=!cap.torch;$('torch')._on=false;
    if(cap.focusMode?.includes('continuous'))tr.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
    loop(++gen);
  }catch(e){camOff();
    $('msg').textContent=e?.name==='NotFoundError'?'Камеру не знайдено. Сфотографуйте код або змініть кількість у «Запасах».':e?.name==='NotReadableError'?'Камера зайнята іншим застосунком. Закрийте його і спробуйте ще раз.':'Немає доступу до камери. Дозвольте її для цього сайту в налаштуваннях браузера або сфотографуйте код.';
  }
  $('on').disabled=false;
}
function camOff(){gen++;stream?.getTracks().forEach(t=>{t.onended=null;t.stop()});stream=null;$('vid').srcObject=null;$('vid').hidden=true;$('live').hidden=true;$('idle').hidden=false}
async function loop(g){
  while(g===gen){
    if(document.querySelector('dialog[open]'))lockAt=Date.now();
    else if($('vid').readyState>1){const c=await frame($('vid'));if(g===gen&&!$('dlg').open)saw(c)}
    await new Promise(r=>setTimeout(r,90));
  }
}

/* ---------- dialog ---------- */
$('cols').innerHTML=PAL.map(([n,c],i)=>`<label style="background:${c}"><input type="radio" name="col" value="${i}" aria-label="${n}"></label>`).join('');
let picked=false;
const setCol=i=>{const r=all('#cols input');(r[i]||r[0]).checked=true};
const newCode=()=>{let c;do c=String(100000+Math.floor(Math.random()*9e5));while(types.has(c));return c};
function edit(d){ // d: {id} to edit, {code,qty,scan} to create
  const t=d.id?types.get(d.id):null;if(d.id&&!t)return;S.draft=d;
  $('dt').textContent=d.id?'Змінити вид':d.scan?'Новий код. Що в банці?':'Новий вид консервації';
  $('dcode').textContent='Штрих-код '+(t?.code||d.code);
  const old=t||types.get(toId(d.code));
  $('name').value=d.name??old?.name??'';$('info').value=d.info??old?.note??'';
  const n=nowYear(),oy=old?num(old.year):d.scan&&year||n,ys=Array.from({length:16},(_,i)=>n-i);if(oy&&!ys.includes(oy))ys.push(oy);
  $('made').innerHTML='<option value="0">Не вказано</option>'+ys.map(y=>`<option>${y}</option>`).join('');$('made').value=oy;$('mNote').hidden=true;
  $('vol').value=okVol(old?.vol)?String(old.vol).replace('.',','):'';volMark();$('qty').value=d.qty??0;
  $('qtyL').hidden=!!d.id;picked=!!d.id;setCol(num(d.col??old?.col));
  $('del').hidden=!d.id;$('del').textContent='Видалити';
  if(!$('dlg').open)$('dlg').showModal();$('name').focus();
}
$('name').oninput=()=>{if(!picked)setCol(GUESS.find(([r])=>r.test($('name').value))?.[1]??0)};
$('cols').onchange=()=>picked=true;
$('vols').innerHTML=[.5,.7,.75,1,1.5,2,3].map(v=>`<button type="button" data-vol="${v}">${String(v).replace('.',',')}</button>`).join('');
function volMark(){const v=readVol($('vol').value);$('vol').setCustomValidity(Number.isNaN(v)?'Впишіть число літрів, наприклад 0,5':'');for(const b of all('#vols button'))b.setAttribute('aria-pressed',+b.dataset.vol===v)}
$('vol').oninput=volMark;
$('vols').onclick=e=>{const v=e.target.dataset.vol;if(v){$('vol').value=readVol($('vol').value)===+v?'':v.replace('.',',');volMark()}};
// Setting another year on a kind moves its yearly count too: from the year it had, or from the only year counted so far.
function moved(t,y){const k=Object.keys(t.made||{}),from=okYear(t.year)?t.year:k.length===1?+k[0]:0;return y&&from&&from!==y&&num(t.made?.[from])?from:0}
$('made').onchange=()=>{const t=types.get(S.draft?.id),y=+$('made').value,f=t?moved(t,y):0;$('mNote').hidden=!f;if(f)$('mNote').textContent=`Статистика цього виду за ${f} рік (${num(t.made[f])}) перейде на ${y}.`};
$('cancel').onclick=()=>$('dlg').close();
$('dlg').onclose=()=>{S.draft=null;lockAt=Date.now()};
$('form').onsubmit=e=>{
  e.preventDefault();const d=S.draft,name=$('name').value.trim();if(!d||!name)return;
  if(!ready)return;
  const v={name,vol:readVol($('vol').value)||0,year:+$('made').value,note:$('info').value.trim(),col:+document.querySelector('#cols input:checked').value};
  if(d.id){const t=types.get(d.id);if(t){const f=moved(t,v.year),apply=r=>{const n=f?num(r.made?.[f]):0;if(n){addMade(r,f,-n);addMade(r,v.year,n)}return Object.assign(r,v)};
    apply(t);seg++;write(T=>{const g=T.get(d.id);g.onsuccess=()=>{if(g.result)T.put(apply(g.result))}})}}
  else{const id=toId(d.code),q=Math.min(9999,Math.max(0,num(+$('qty').value)));
    const was=types.get(id);if(!was||was.hidden){const t={id,code:d.code,...v,at:Date.now(),qty:q,out:false,made:{...was?.made}},y=d.scan?scanYear(t):autoYear(t),j=q?jot(id,name,q,y):null,x=j?.rec;if(j)addMade(t,y,j.m);types.set(id,t);const rec={...t};
      write((T,L)=>{T.put(rec);if(x)putLog(L,x)});if(d.scan)last=id;else{S.lab[id]=q||24;clearFilt()}}}
  $('dlg').close();draw();
};
$('del').onclick=()=>{
  if($('del').textContent==='Видалити'){$('del').textContent='Точно видалити? Статистика за роки залишиться';return}
  const id=S.draft.id,t=types.get(id),n=qty(id);if(!t)return $('dlg').close();
  seg++;const x=n?jot(id,t.name,-n).rec:null,keep=Object.keys(t.made||{}).length>0;delete S.lab[id];
  if(keep){t.hidden=true;t.qty=0}else types.delete(id);if(last===id)last=null;write((T,L)=>{if(keep){const g=T.get(id);g.onsuccess=()=>{if(g.result)T.put({...g.result,hidden:true,qty:0})}}else T.delete(id);if(x)putLog(L,x)});$('dlg').close();draw();
};

/* ---------- files: backup, restore ---------- */
async function saveFile(blob,name){ // iPhone: share sheet ("Save to Files"); elsewhere: a download
  const f=new File([blob],name,{type:blob.type});
  if(IOS&&navigator.canShare?.({files:[f]}))try{await navigator.share({files:[f]});return true}catch(e){if(e?.name==='AbortError')return false}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);return true;
}
const sumOf=L=>{const n=L.reduce((s,t)=>s+num(t.qty),0);return `видів ${L.length}, ${n} ${pl(n)}`};
const when=t=>new Date(t).toLocaleDateString('uk',{day:'numeric',month:'long',year:'numeric'});
function dataInfo(){$('dinfo').textContent=`Зараз у базі: ${sumOf(live())}. ${saved()?'Остання копія: '+when(saved())+'.':'Копії ще немає.'}`;$('bRepl').hidden=true;incoming=null}
async function backup(){
  try{const r=await tx('readonly',(T,L)=>({t:T.getAll(),l:L.getAll()})),d=new Date(),p=n=>String(n).padStart(2,'0');
    const ok=await saveFile(new Blob([JSON.stringify({app:'komora',v:1,at:Date.now(),types:r.t.result,log:r.l.result})],{type:'application/json'}),`komora-${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}.json`);
    if(ok){store('komora-backup',Date.now());say('Копію передано на збереження. Перевірте, що файл з’явився.',6000)}
  }catch{say('Не вдалося зберегти копію. Спробуйте ще раз.',6000)}
  dataInfo();draw();
}
let incoming=null;
function parse(text){ // a file is outside data: take only known fields, in the expected form
  const j=JSON.parse(text);if(j?.app!=='komora'||!Array.isArray(j.types))throw 0;
  const s=(x,n)=>String(x??'').slice(0,n),T=new Map(),log=new Map();
  for(const t of j.types){const code=norm(s(t?.code,48)),name=s(t?.name,60).trim();if(!code||!name)continue;const id=toId(code);
    T.set(id,{id,code,name,note:s(t.note,60),col:PAL[num(t.col)]?num(t.col):0,qty:Math.min(99999,Math.max(0,num(t.qty))),at:num(t.at),...(t.vol!==undefined&&{vol:okVol(t.vol)?t.vol:0,year:okYear(t.year)?t.year:0}),...(t.hidden===true&&{hidden:true}),...(typeof t.out==='boolean'&&{out:t.out&&!num(t.qty)}),
      ...(t.made&&typeof t.made==='object'&&{made:Object.fromEntries(Object.entries(t.made).filter(([y,n])=>/^\d{4}$/.test(y)&&num(n)>0).map(([y,n])=>[y,Math.min(99999,num(n))]))})})}
  for(const x of Array.isArray(j.log)?j.log:[])if(x&&x.k&&num(x.d)&&num(x.t)>0&&num(x.t)<864e13)log.set(s(x.k,60),{k:s(x.k,60),c:s(x.c,200),name:s(x.name,60),d:num(x.d),t:num(x.t),s:s(x.s,40),...(Number.isInteger(x.y)&&{y:x.y})});
  if(j.types.length&&!T.size)throw 0;
  return{types:[...T.values()],log:[...log.values()],at:num(j.at)};
}
$('bData').onclick=()=>{dataInfo();$('data').showModal()};
$('bClose').onclick=()=>$('data').close();
$('bRest').onclick=()=>$('rest').click();
$('rest').onchange=async()=>{
  const f=$('rest').files[0];$('rest').value='';if(!f)return;dataInfo();
  try{incoming=parse(await f.text());$('dinfo').textContent=`У копії${incoming.at?' від '+when(incoming.at):''}: ${sumOf(incoming.types.filter(t=>!t.hidden))}. Зараз у базі: ${sumOf(live())}. Поточні дані буде замінено повністю.`;$('bRepl').hidden=false}
  catch{$('dinfo').textContent='Цей файл не схожий на копію «Комори». Поточні дані не змінено.'}
};
$('bRepl').onclick=async()=>{
  const r=incoming;if(!r)return;$('bRepl').hidden=true;last=null;seg++;
  if(await write((T,L)=>{T.clear();L.clear();r.types.forEach(t=>T.put(t));r.log.forEach(x=>L.put(x))})){await load();dataInfo();say('Дані відновлено з копії.',5000)}else dataInfo();
};

/* ---------- labels PDF ---------- */
const lib=src=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=no;document.head.append(s)});
function fit(c,text,max,size,w){let s=size;do c.font=`${w} ${s}px Rubik, sans-serif`;while(c.measureText(text).width>max&&(s-=2)>size*.55);
  while(c.measureText(text).width>max&&text.length>2)text=text.slice(0,-2).trimEnd()+'…';return text}
async function makePdf(){
  if(!window.jspdf)await lib('lib/jspdf.min.js');
  await document.fonts.ready;
  const [C,R]=grid(),W=210/C,H=297/R,P=12,doc=new jspdf.jsPDF({unit:'mm',format:'a4'});
  const list=labList().flatMap(([id,t])=>Array(Math.min(500,num(S.lab[id]))).fill(t)),art=new Map();
  list.forEach((t,i)=>{
    const p=i%(C*R);if(i&&!p)doc.addPage();
    const x=p%C*W,y=Math.floor(p/C)*H;
    if(!art.has(t)){
      const c=document.createElement('canvas'),g=c.getContext('2d'),w=(W-8)*P;c.width=w;c.height=7*P*2;g.fillStyle='#fff';g.fillRect(0,0,w,c.height);g.fillStyle='#000';g.textAlign='center';g.textBaseline='middle';
      g.fillText(fit(g,String(t.name),w,5*P,700),w/2,3.5*P);const s=[...about(t),t.code].join(' · ');g.fillText(fit(g,s,w,3.2*P,400),w/2,10.5*P);
      art.set(t,{img:c.toDataURL('image/png'),bits:enc(t.code),k:'a'+art.size});
    }
    const a=art.get(t),top=y+(R>8?3:4);
    doc.addImage(a.img,'PNG',x+4,top,W-8,14,a.k,'FAST');
    const m=Math.min(.6,(W-12)/a.bits.length),x0=x+(W-m*a.bits.length)/2,by=top+14,bh=y+H-(R>8?3:4)-by;
    doc.setFillColor(0,0,0);for(const [s,n] of runs(a.bits))doc.rect(x0+s*m,by,n*m,bh,'F');
  });
  return doc.output('blob');
}
$('pdf').onclick=async()=>{
  const m=$('pmsg');if(!count()){m.textContent='Вкажіть кількість наліпок хоча б для одного виду.';return}
  $('pdf').disabled=true;m.textContent='Готую наліпки…';
  try{m.textContent=await saveFile(await makePdf(),'nalipky-komora.pdf')?'Готово. Друкуйте на А4 без масштабування.':'Збереження скасовано.'}
  catch{m.textContent='Не вдалося створити файл. Спробуйте ще раз.'}
  $('pdf').disabled=false;
};

/* ---------- events ---------- */
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const D=b.dataset;
  if(D.tab){kept.clear();S.tab=D.tab;if(S.tab!=='scan')camOff();draw();document.querySelector('main').scrollTop=0}
  else if(D.mode){S.mode=D.mode;seg++;store('komora-mode',S.mode);last=null;bad='';draw()}
  else if(D.d){bump(D.id,+D.d,S.tab==='stock'?'s':'')}
  else if(D.made)madeEdit(D.made,D.y);
  else if(D.edit)edit({id:D.edit});
  else if('new' in D){if(ready)edit({code:newCode(),qty:0})}
  else if('backup' in D)backup();
});
$('on').onclick=camOn;$('off').onclick=camOff;
$('torch').onclick=()=>{const b=$('torch');b._on=!b._on;stream?.getVideoTracks()[0].applyConstraints({advanced:[{torch:b._on}]}).catch(()=>{b.hidden=true})};
$('shot').onclick=()=>$('file').click();
$('file').onchange=async()=>{const f=$('file').files[0];$('file').value='';if(!f)return;$('msg').textContent='Читаю штрих-код…';
  let c=null;try{c=await photo(f)}catch{}
  $('msg').textContent=c?'Код '+c+' зчитано. Можна фотографувати наступну банку.':'Коду на фото не видно. Сфотографуйте його ближче, рівно і без відблисків.';c?handle(c):beep(false)};
$('fVol').onchange=()=>{S.vol=$('fVol').value;drawStock()};
$('fYear').onchange=()=>{S.yr=$('fYear').value;drawStock()};
$('oStock').onclick=$('oPrint').onclick=()=>{S.all=!S.all;kept.clear();draw()};
$('fOff').onclick=()=>{clearFilt();drawStock()};
$('q').oninput=()=>{S.q=$('q').value;drawStock()};
$('labels').oninput=e=>{const i=e.target.dataset.lab;if(i){S.lab[i]=Math.min(500,Math.max(0,num(+e.target.value)));pages()}};
$('size').onchange=pages;
document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)camOff()});
addEventListener('load',()=>{if(S.tab==='print')drawLabels()});

$('art').innerHTML=jar(1);

/* ---------- start, install, offline ---------- */
let inst=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();inst=e;$('bInst').hidden=false});
$('bInst').onclick=async()=>{const e=inst;inst=null;$('bInst').hidden=true;await e?.prompt()};
if(store('komora-mode')==='take')S.mode='take';
if(store('komora-sort')==='a')S.sort='a';
draw();
load().then(()=>{if(IOS&&!APP)say('Спершу встановіть: «Поділитися», потім «На початковий екран». Далі відкривайте лише іконку, бо база в Safari окрема.')},
  ()=>say('База не відкривається. Вимкніть приватний режим браузера та відкрийте додаток знову.'));
navigator.serviceWorker?.register('sw.js').catch(()=>{});
