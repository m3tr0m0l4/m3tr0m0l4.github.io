(function(){
'use strict';
const P=window.MovieProviders, A=window.AnimeSearch, el=id=>document.getElementById(id);
const form=el('movieForm'),type=el('movieType'),id=el('movieId'),season=el('movieSeason'),episode=el('movieEpisode'),source=el('movieSource');
const animeIdType=el('movieAnimeIdType'), animeTrack=el('movieAnimeTrack');
const stage=el('movieStage'),placeholder=el('moviePlaceholder'),status=el('movieStatus'),selectedText=el('movieSelected'),stop=el('movieStop'),next=el('movieNext');
const query=el('movieQuery'),filter=el('movieFilter'),results=el('movieResults'),catalogStatus=el('movieCatalogStatus'),more=el('movieMore');
let frame=null,active=null,selected=null,sequence=0,searchSequence=0,started=false,busy=false,pendingSearch=false;
let catalog=[], cache=new Map(), displayed=[], shown=100, lastQuery='', loadedAt=0, fallback=false;
let animePage=0,animeProvider='',animeHasNext=false;
try { localStorage.removeItem('movieTmdbToken'); } catch(e){}
function cleanId(v){v=String(v||'').trim();return P.validId(v)?v:'';}
function media(){
 const v=cleanId(id.value);if(!v)return null;
 if(type.value==='anime'){
  if(!/^[1-9][0-9]{0,9}$/.test(v))return null;
  const m={type:'anime',[animeIdType.value]:v,episode:episode.value,track:animeTrack.value};
  if(selected?.type==='anime'&&selected[animeIdType.value]===v){m.mal=selected.mal;m.anilist=selected.anilist;m.title=selected.title;}
  return m;
 }
 let m={type:type.value,tmdb:v.startsWith('tt')?'':v,imdb:v.startsWith('tt')?v:'',season:season.value,episode:episode.value};
 if(selected&&selected.type===m.type&&(selected.tmdb===v||selected.imdb===v)){m.tmdb=selected.tmdb;m.imdb=selected.imdb;m.title=selected.title;}
 return m;
}
function sources(){
 const m=media(),old=source.value;
 source.replaceChildren(new Option('automatic','auto'));
 P.all.forEach(p=>{const blank={type:type.value,track:animeTrack.value};if(m?P.idFor(p,m):P.supports(p,blank)&&(type.value!=='anime'||p.anime.id===animeIdType.value))source.add(new Option(p.name,p.id));});
 if(Array.from(source.options).some(o=>o.value===old))source.value=old;
}
function fields(){
 const tv=type.value==='tv', anime=type.value==='anime';
 el('movieSeasonField').hidden=!tv;el('movieEpisodeField').hidden=!(tv||anime);
 el('movieAnimeIdField').hidden=el('movieAnimeTrackField').hidden=!anime;
 animeIdType.disabled=animeTrack.disabled=!anime;
 season.disabled=!tv;episode.disabled=!(tv||anime);
 el('movieIdLabel').textContent=anime?'anime id':'TMDB or IMDb id';
 id.pattern=anime?'[1-9][0-9]{0,9}':'([1-9][0-9]{0,9}|tt[0-9]{5,12})';sources();
}
function clear(){
 sequence++;
 if(frame){frame.remove();frame=null;}
 active=null;placeholder.hidden=false;stop.disabled=next.disabled=true;status.textContent='';
}
function reset(){selected=null;selectedText.textContent='';el('movieOfficialLinks').replaceChildren();episode.max='9999';clear();sources();}
type.addEventListener('change',()=>{id.value='';reset();fields();});
animeIdType.addEventListener('change',()=>{if(selected?.type==='anime'&&selected[animeIdType.value]){id.value=selected[animeIdType.value];clear();sources();}else{id.value='';reset();}});
animeTrack.addEventListener('change',()=>{clear();sources();});
id.addEventListener('input',reset);
[season,episode].forEach(i=>i.addEventListener('change',clear));
async function json(url,options={},timeout=8000){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{const r=await fetch(url,{credentials:'omit',...options,signal:controller.signal});
 if(!r.ok){let e=Error('HTTP '+r.status);e.httpStatus=r.status;throw e;}
 return await r.json();}finally{clearTimeout(timer);}
}
function key(m,ep){return m.type+':'+(m.tmdb||m.imdb)+(ep&&m.type==='tv'?':'+m.season+':'+m.episode:'');}
async function availability(m,ep){
 const k=key(m,ep),cached=cache.get(k);
 if(cached&&Date.now()-cached.at<300000)return cached.value;
 let path=m.type+'/'+(m.tmdb||m.imdb);
 if(ep&&m.type==='tv')path+='/'+m.season+'/'+m.episode;
 const [vs,sc]=await Promise.all([
 json('https://vidsrc.sh/info/'+path+'.json').then(()=>true).catch(e=>e.httpStatus===404?false:null),
 json('https://api.vidscene.app/v1/'+path).then(d=>typeof d.available==='boolean'?d.available:null).catch(()=>null)]);
 const value={vidsrc:vs,vidscene:sc};cache.set(k,{at:Date.now(),value});
 if(cache.size>300)cache.delete(cache.keys().next().value);return value;
}
function show(index){
 if(!active||index>=active.queue.length)return;
 if(frame)frame.remove();
 const p=active.queue[index];active.index=index;
 const color=document.body.classList.contains('dark')?'8ab4ff':'1d4ed8';
 frame=document.createElement('iframe');frame.title=p.name+' player';
 frame.allow='fullscreen; autoplay; encrypted-media; picture-in-picture';frame.setAttribute('allowfullscreen','');
 frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
 frame.referrerPolicy='strict-origin-when-cross-origin';frame.src=P.build(p,active.media,color);
 placeholder.hidden=true;stage.appendChild(frame);
 status.textContent=p.name+' ('+(index+1)+'/'+active.queue.length+')';
 stop.disabled=false;next.disabled=index+1>=active.queue.length;
}
async function start(){
 if(!form.reportValidity())return;
 const m=media();if(!m||((m.type==='tv'||m.type==='anime')&&!P.validEpisode(m.episode))||(m.type==='tv'&&!P.validEpisode(m.season)))return;
 clear();const generation=sequence,choice=source.value;stop.disabled=false;
 let av={};
 if(choice==='auto'&&m.type!=='anime'){status.textContent='checking sources...';av=await availability(m,true);if(generation!==sequence)return;}
 let queue=P.candidates(m,av);
 if(choice!=='auto'){const p=P.all.find(p=>p.id===choice);if(p&&P.idFor(p,m))queue=[p,...queue.filter(x=>x.id!==choice)];}
 if(!queue.length){status.textContent='no compatible source';stop.disabled=true;return;}
 active={media:m,queue,index:0};show(0);
}
form.addEventListener('submit',e=>{e.preventDefault();start();});
next.onclick=()=>{if(active)show(active.index+1);};stop.onclick=clear;
source.addEventListener('change',()=>{if(active||!stop.disabled)start();});
function normalize(v){
 return String(v||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function fromCatalog(item,t){
 const tmdb=cleanId(item.tmdb_id),imdb=cleanId(item.imdb_id);
 if((!tmdb&&!imdb)||!item.title)return null;
 return {type:t,tmdb,imdb,title:String(item.title).slice(0,220),year:'',quality:String(item.quality||'').slice(0,16),available:['VidSrc'],popularity:0};
}
function showOfficial(m,links){
 if(selected!==m)return;
 const box=el('movieOfficialLinks');box.replaceChildren();
 if(!links?.length)return;
 box.append(document.createTextNode('official streaming: '));
 links.forEach((link,i)=>{
 if(i)box.append(document.createTextNode(' · '));
 const a=document.createElement('a');a.href=link.url;a.textContent=link.site;a.target='_blank';a.rel='noopener noreferrer';box.append(a);
 });
}
function pick(m){
 selected=m;type.value=m.type;season.value=episode.value='1';episode.max='9999';
 el('movieOfficialLinks').replaceChildren();
 if(m.type==='anime'){
  animeIdType.value=m.anilist?'anilist':'mal';id.value=m.anilist||m.mal;
  if(m.episodes)episode.max=String(m.episodes);
 }else{id.value=m.tmdb||m.imdb;}
 clear();fields();source.value='auto';selectedText.textContent=m.title+(m.year?' ('+m.year+')':'');
 if(m.type==='anime'){
  showOfficial(m,m.official);
  if(!m.official?.length&&m.mal)A.officialForMal(json,m.mal).then(links=>showOfficial(m,links)).catch(()=>{});
 }
}
function render(items){
 results.replaceChildren();
 const fragment=document.createDocumentFragment();
 items.slice(0,shown).forEach(m=>{
 const b=document.createElement('button');b.type='button';b.className='movie-result';
 b.append(document.createTextNode(m.title+(m.year?' ('+m.year+')':'')+' '));
 const small=document.createElement('small');
 if(m.type==='anime'){
  const detail=[m.romaji&&m.romaji!==m.title?m.romaji:'',m.format,m.episodes?m.episodes+' episodes':'',m.metadata].filter(Boolean);
  small.textContent=' · '+detail.join(' · ');
 }else{small.textContent=(m.type==='tv'?'tv show':'movie')+(m.quality?' · '+m.quality:'')+' · '+m.available.join(', ');}
 b.append(small);b.onclick=()=>pick(m);fragment.append(b);
 });
 results.append(fragment);
}
const CATALOG_URL='https://raw.githubusercontent.com/m3tr0m0l4/m3tr0m0l4.github.io/movie-catalog/catalog.json';
function prepare(rows){
 return rows.filter(m=>['movie','tv'].includes(m.type)&&cleanId(m.tmdb||m.imdb)&&typeof m.title==='string'&&Array.isArray(m.available)&&m.available.length).map(m=>{
  m.title=String(m.title).slice(0,220);m.year=String(m.year||'').slice(0,4);
  m.normalTitle=normalize(m.title);m.searchText=normalize([m.title,m.original,m.year,m.tmdb,m.imdb].join(' '));return m;
 });
}
async function loadCatalog(){
 if(catalog.length&&Date.now()-loadedAt<(fallback?60000:300000))return;
 try{
  const d=await json(CATALOG_URL,{},30000);
  if(d.version!==1||!Array.isArray(d.rows)||!d.rows.length)throw Error('invalid catalog');
  const rows=prepare(d.rows);if(!rows.length)throw Error('empty catalog');
  catalog=rows;loadedAt=Date.now();fallback=false;
 }catch(e){
  if(catalog.length&&!fallback)return; // retain last complete catalog on transient failure
  const types=['movie','tv'];
  const settled=await Promise.allSettled(types.map(async t=>{
   const d=await json('https://vidsrc.sh/'+(t==='movie'?'movies':'tvshows')+'/latest/page-1.json');
   if(!Array.isArray(d.result))throw Error('invalid recent list');
   return d.result.map(i=>fromCatalog(i,t)).filter(Boolean);
  }));
  const rows=settled.flatMap(r=>r.status==='fulfilled'?r.value:[]);
  if(!rows.length)throw Error('library unavailable');
  catalog=prepare(rows);loadedAt=Date.now();fallback=true;
 }
}
function searchRank(m,q){
 if(!q)return 0;
 if(m.normalTitle===q)return 3;
 if(m.normalTitle.startsWith(q))return 2;
 if(m.normalTitle.includes(q))return 1;
 return 0;
}
async function search(add){
 if(busy){if(!add){pendingSearch=true;searchSequence++;}return;}
 const t=filter.value,raw=query.value.trim(),q=t==='anime'?raw:normalize(raw),queryKey=q+'|'+t;
 if(t!=='anime'&&add&&lastQuery===queryKey){shown+=100;render(displayed);more.disabled=shown>=displayed.length;return;}
 busy=true;const gen=++searchSequence;
 more.disabled=true;catalogStatus.textContent='loading library...';
 try{
 if(t==='anime'){
  const append=add&&lastQuery===queryKey&&animeHasNext;
  const page=append?animePage+1:1;
  const data=await A.search(json,q,page,append?animeProvider:'');
  if(gen!==searchSequence)return;
  const rows=append&&!data.restart?displayed.concat(data.rows):data.rows;
  displayed=Array.from(new Map(rows.map(m=>[(m.mal?'mal:'+m.mal:'anilist:'+m.anilist),m])).values());
  animePage=data.restart?1:page;animeProvider=data.provider;animeHasNext=data.next;
  shown=displayed.length;lastQuery=queryKey;render(displayed);
  catalogStatus.textContent=displayed.length+' results · '+animeProvider+' metadata';more.disabled=!animeHasNext;return;
 }
 await loadCatalog();
 if(gen!==searchSequence)return;
 const words=q?q.split(' '):[];
 displayed=catalog.filter(m=>(t==='all'||m.type===t)&&words.every(w=>m.searchText.includes(w)));
 displayed.sort((a,b)=>searchRank(b,q)-searchRank(a,q)||Number(b.popularity||0)-Number(a.popularity||0)||a.title.localeCompare(b.title));
 shown=100;lastQuery=queryKey;render(displayed);
 catalogStatus.textContent=displayed.length.toLocaleString()+' results · '+catalog.length.toLocaleString()+' '+(fallback?'recent titles (index unavailable)':'indexed titles');
 more.disabled=shown>=displayed.length;
 }catch(e){if(gen===searchSequence){catalogStatus.textContent='library unavailable; try again or enter an id';more.disabled=false;lastQuery='';}}
 finally{busy=false;if(pendingSearch){pendingSearch=false;search(false);}}
}
el('movieSearchForm').addEventListener('submit',e=>{e.preventDefault();search(false);});
more.onclick=()=>search(true);filter.addEventListener('change',()=>{query.placeholder=filter.value==='anime'?'anime title':'title or year';results.replaceChildren();lastQuery='';search(false);});
document.querySelectorAll('.tabs button').forEach(b=>b.addEventListener('click',()=>{
 if(b.dataset.tab!=='prototype'){if(active||frame||!stop.disabled)clear();}
 else if(!started){started=true;search(false);}
}));
fields();
})();
