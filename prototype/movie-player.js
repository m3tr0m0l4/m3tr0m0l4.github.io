(function(){
'use strict';
const P=window.MovieProviders, el=id=>document.getElementById(id);
const form=el('movieForm'),type=el('movieType'),id=el('movieId'),season=el('movieSeason'),episode=el('movieEpisode'),source=el('movieSource');
const stage=el('movieStage'),placeholder=el('moviePlaceholder'),status=el('movieStatus'),selectedText=el('movieSelected'),stop=el('movieStop'),next=el('movieNext');
const query=el('movieQuery'),filter=el('movieFilter'),results=el('movieResults'),catalogStatus=el('movieCatalogStatus'),more=el('movieMore'),token=el('movieToken');
let frame=null,active=null,selected=null,sequence=0,searchSequence=0,started=false,busy=false,pendingSearch=false;
let catalog=[],pages={movie:1,tv:1},ends={movie:false,tv:false},cache=new Map(),savedToken='',displayed=[],tmdbPage=1,lastQuery='';
try{savedToken=localStorage.getItem('movieTmdbToken')||'';}catch(e){}
token.value=savedToken;
function setToken(v){savedToken=v;try{if(v)localStorage.setItem('movieTmdbToken',v);else localStorage.removeItem('movieTmdbToken');}catch(e){}}
el('movieSaveToken').onclick=()=>{setToken(token.value.trim());search(false);};
el('movieClearToken').onclick=()=>{token.value='';setToken('');search(false);};
function cleanId(v){v=String(v||'').trim();return P.validId(v)?v:'';}
function media(){
 const v=cleanId(id.value);if(!v)return null;
 let m={type:type.value,tmdb:v.startsWith('tt')?'':v,imdb:v.startsWith('tt')?v:'',season:season.value,episode:episode.value};
 if(selected&&selected.type===m.type&&(selected.tmdb===v||selected.imdb===v)){m.tmdb=selected.tmdb;m.imdb=selected.imdb;m.title=selected.title;}
 return m;
}
function sources(){
 const m=media(),old=source.value;
 source.replaceChildren(new Option('automatic','auto'));
 P.all.forEach(p=>{if(!m||P.idFor(p,m))source.add(new Option(p.name,p.id));});
 if(Array.from(source.options).some(o=>o.value===old))source.value=old;
}
function fields(){
 const tv=type.value==='tv';
 el('movieSeasonField').hidden=el('movieEpisodeField').hidden=!tv;
 season.disabled=episode.disabled=!tv;sources();
}
function clear(){
 sequence++;
 if(frame){frame.remove();frame=null;}
 active=null;placeholder.hidden=false;stop.disabled=next.disabled=true;status.textContent='';
}
function reset(){selected=null;selectedText.textContent='';clear();sources();}
type.addEventListener('change',()=>{reset();fields();});
id.addEventListener('input',reset);
[season,episode].forEach(i=>i.addEventListener('change',clear));
async function json(url,options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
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
 json('https://vidsrc.sh/info/'+path+'.json').then(d=>Number(d.status_code)===200?true:null).catch(e=>e.httpStatus===404?false:null),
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
 const m=media();if(!m||!form.reportValidity()||(m.type==='tv'&&(!P.validEpisode(m.season)||!P.validEpisode(m.episode))))return;
 clear();const generation=sequence,choice=source.value;stop.disabled=false;
 let av={};
 if(choice==='auto'){status.textContent='checking sources...';av=await availability(m,true);if(generation!==sequence)return;}
 let queue=P.candidates(m,av);
 if(choice!=='auto'){const p=P.all.find(p=>p.id===choice);if(p&&P.idFor(p,m))queue=[p,...queue.filter(x=>x.id!==choice)];}
 if(!queue.length){status.textContent='no compatible source';stop.disabled=true;return;}
 active={media:m,queue,index:0};show(0);
}
form.addEventListener('submit',e=>{e.preventDefault();start();});
next.onclick=()=>{if(active)show(active.index+1);};stop.onclick=clear;
source.addEventListener('change',()=>{if(active||!stop.disabled)start();});
function fromCatalog(item,t){
 let tmdb=cleanId(item.tmdb_id),imdb=cleanId(item.imdb_id);
 if(tmdb.startsWith('tt'))tmdb='';if(!imdb.startsWith('tt'))imdb='';
 if((!tmdb&&!imdb)||!item.title)return null;
 return {type:t,tmdb,imdb,title:String(item.title).slice(0,180),quality:String(item.quality||'').slice(0,16),available:['VidSrc']};
}
function merge(items){const seen=new Map();catalog.concat(items).forEach(m=>{if(!seen.has(key(m,false)))seen.set(key(m,false),m);});catalog=Array.from(seen.values());}
function pick(m){selected=m;type.value=m.type;id.value=m.tmdb||m.imdb;season.value=episode.value='1';clear();fields();source.value='auto';selectedText.textContent=m.title;}
function render(items){
 results.replaceChildren();
 items.slice(0,100).forEach(m=>{
 const b=document.createElement('button');b.type='button';b.className='movie-result';
 b.append(document.createTextNode(m.title+' '));
 const small=document.createElement('small');small.textContent=(m.type==='tv'?'tv show':'movie')+(m.quality?' · '+m.quality:'')+' · '+m.available.join(', ');b.append(small);b.onclick=()=>pick(m);results.append(b);
 });
}
function matches(m,q,t){return (!q||q.split(/\s+/).every(w=>m.title.toLowerCase().includes(w)))&&(t==='all'||m.type===t);}
async function loadCatalog(t){
 const types=t==='all'?['movie','tv']:[t];
 const settled=await Promise.allSettled(types.filter(t=>!ends[t]).map(async t=>{
 const page=pages[t],route=t==='movie'?'movies':'tvshows';
 const d=await json('https://vidsrc.sh/'+route+'/latest/page-'+page+'.json');
 if(!Array.isArray(d.result))throw Error('invalid catalog');
 pages[t]++;ends[t]=!d.result.length||page>=Number(d.pages||Infinity);
 return d.result.map(i=>fromCatalog(i,t)).filter(Boolean);
 }));
 settled.forEach(r=>{if(r.status==='fulfilled')merge(r.value);});
 if(settled.length&&settled.every(r=>r.status==='rejected'))throw Error('catalog unavailable');
}
async function searchTmdb(q,t,add,generation){
 const k=q+'|'+t;if(!add||k!==lastQuery){tmdbPage=1;lastQuery=k;}
 const endpoint=t==='all'?'multi':t;
 const url='https://api.themoviedb.org/3/search/'+endpoint+'?include_adult=false&page='+tmdbPage+'&query='+encodeURIComponent(q);
 const data=await json(url,{headers:{Authorization:'Bearer '+savedToken,Accept:'application/json'}});
 const found=(data.results||[]).map(i=>{const kind=i.media_type||endpoint;if(!['movie','tv'].includes(kind)||!cleanId(i.id))return null;return {type:kind,tmdb:String(i.id),imdb:'',title:String(i.title||i.name||'')+' '+String(i.release_date||i.first_air_date||'').slice(0,4),quality:'',available:[]};}).filter(Boolean);
 const confirmed=[];
 for(let n=0;n<found.length;n+=4){
 if(generation!==searchSequence)return [];
 const batch=await Promise.all(found.slice(n,n+4).map(async m=>{const av=await availability(m,false);m.available=Object.keys(av).filter(k=>av[k]===true).map(k=>P.all.find(p=>p.id===k).name);return m.available.length?m:null;}));
 confirmed.push(...batch.filter(Boolean));
 }
 if(generation===searchSequence){tmdbPage++;more.disabled=tmdbPage>Number(data.total_pages||1);}
 return confirmed;
}
async function search(add){
 if(busy){if(!add){pendingSearch=true;searchSequence++;}return;}
 busy=true;const gen=++searchSequence,q=query.value.trim().toLowerCase(),t=filter.value;
 more.disabled=true;catalogStatus.textContent='loading library...';
 try{
 if(savedToken&&q){
 const rows=await searchTmdb(q,t,add,gen);if(gen!==searchSequence)return;
 displayed=add?displayed.concat(rows):rows;render(displayed);catalogStatus.textContent=displayed.length+' confirmed results';
 }else{
 if(!catalog.length||add||!catalog.some(m=>matches(m,q,t)))await loadCatalog(t);
 if(gen!==searchSequence)return;
 displayed=catalog.filter(m=>matches(m,q,t));render(displayed);
 catalogStatus.textContent=displayed.length+' results · '+catalog.length+' indexed titles';
 more.disabled=t==='all'?ends.movie&&ends.tv:ends[t];
 }
 }catch(e){if(gen===searchSequence){catalogStatus.textContent='library unavailable; try again or enter an id';more.disabled=false;}}
 finally{busy=false;if(pendingSearch){pendingSearch=false;search(false);}}
}
el('movieSearchForm').addEventListener('submit',e=>{e.preventDefault();search(false);});
more.onclick=()=>search(true);filter.addEventListener('change',()=>search(false));
document.querySelectorAll('.tabs button').forEach(b=>b.addEventListener('click',()=>{
 if(b.dataset.tab!=='prototype'){if(active||frame||!stop.disabled)clear();}
 else if(!started){started=true;search(false);}
}));
fields();
})();
