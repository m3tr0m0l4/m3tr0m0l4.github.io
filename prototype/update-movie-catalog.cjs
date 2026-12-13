'use strict';
// Catalog metadata only. Availability means provider-listed, not verified playback.
const fs = require('node:fs');
const {Readable} = require('node:stream');
const {createGunzip} = require('node:zlib');
const readline = require('node:readline');
const token = process.env.TMDB_TOKEN;
const input = process.argv[2], output = process.argv[3];
const kinds = ['movie','tv'];
const validId = v => /^[1-9][0-9]{0,9}$/.test(String(v));
const validImdb = v => /^tt[0-9]{5,12}$/.test(String(v));
const clean = (v,n=220) => String(v||'').trim().slice(0,n);
const idKey = (type,id) => type+':'+id;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const utcDate = d => d.toISOString().slice(0,10);
function dateString(day){const [y,m,d]=day.split('-');return m+'_'+d+'_'+y;}
function exportDay(now){
 const d=new Date(now);
 if(d.getUTCHours()<8 || (d.getUTCHours()===8&&d.getUTCMinutes()<10))d.setUTCDate(d.getUTCDate()-1);
 return utcDate(d);
}
function previousDay(day){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-1);return utcDate(d);}
async function request(url,{auth=false,timeout=60000}={}){
 for(let i=0;i<3;i++){
  let r;
  try{
   r=await fetch(url,{signal:AbortSignal.timeout(timeout),redirect:auth?'error':'follow',headers:auth?{Authorization:'Bearer '+token,Accept:'application/json'}:{Accept:'*/*'}});
  }catch(e){if(i===2)throw Error('Network error for '+new URL(url).hostname);await sleep(1000*(i+1));continue;}
  if(r.ok||r.status===404)return r;
  if(r.status===429||r.status>=500){
   if(i===2)throw Error('HTTP '+r.status+' from '+new URL(url).hostname);
   const wait=Math.max(1000,Math.min(30000,(Number(r.headers.get('retry-after'))||i+1)*1000));
   if(r.body)await r.body.cancel();await sleep(wait);continue;
  }
  throw Error('HTTP '+r.status+' from '+new URL(url).hostname);
 }
}
async function json(url,opts){const r=await request(url,opts);if(r.status===404)return null;return r.json();}
async function providerIds(type){
 const r=await request('https://vidsrc.sh/ids/'+type+'_tmdb.txt');
 if(!r.ok)throw Error('Provider ID export missing for '+type);
 const ids=new Set((await r.text()).split(/\s+/).filter(validId));
 if(ids.size<100)throw Error('Provider ID export unexpectedly small for '+type);
 return ids;
}
async function exportRows(type,day,ids,old){
 const file=type==='movie'?'movie_ids':'tv_series_ids';
 const r=await request('https://files.tmdb.org/p/exports/'+file+'_'+dateString(day)+'.json.gz',{timeout:120000});
 if(r.status===404)return null;
 // gzip archive, newline-delimited JSON. Only keep matching provider IDs.
 const stream=Readable.fromWeb(r.body).pipe(createGunzip());
 const lines=readline.createInterface({input:stream,crlfDelay:Infinity});
 const rows=new Map();
 for await(const line of lines){
  if(!line.trim())continue;
  const item=JSON.parse(line),id=String(item.id);
  if(!ids.has(id)||item.adult||item.video)continue;
  const original=clean(item.original_title||item.original_name||item.title||item.name);
  const prior=old.get(idKey(type,id));
  if(!original&&!prior)continue;
  const row={type,tmdb:id,imdb:prior?.imdb||'',title:prior?.title||original,original:original||prior?.original||'',year:prior?.year||'',quality:prior?.quality||'',popularity:Number.isFinite(item.popularity)?Math.round(item.popularity*100)/100:0,available:['VidSrc'],metadataDay:prior?.metadataDay||''};
  rows.set(idKey(type,id),row);
 }
 if(rows.size<100||rows.size<ids.size*0.5)throw Error('TMDB export overlap unexpectedly low for '+type);
 return rows;
}
async function details(row,day){
 const d=await json('https://api.themoviedb.org/3/'+row.type+'/'+row.tmdb+'?language=en-US&append_to_response=external_ids',{auth:true,timeout:20000});
 if(!d)return null;
 if(d.adult)return false;
 if(String(d.id)!==row.tmdb)throw Error('TMDB returned a mismatched ID');
 const imdb=d.imdb_id||d.external_ids?.imdb_id;
 return {...row,title:clean(d.title||d.name)||row.title,original:clean(d.original_title||d.original_name)||row.original,year:clean(d.release_date||d.first_air_date,4)||row.year,imdb:validImdb(imdb)?imdb:row.imdb,popularity:Number.isFinite(d.popularity)?Math.round(d.popularity*100)/100:row.popularity,metadataDay:day};
}
async function recent(type){
 const d=await json('https://vidsrc.sh/'+(type==='movie'?'movies':'tvshows')+'/latest/page-1.json');
 if(!d||!Array.isArray(d.result))throw Error('Unexpected recent catalog response for '+type);
 return d.result.filter(i=>validId(i.tmdb_id));
}
function ordered(rows){return Array.from(rows.values()).sort((a,b)=>b.popularity-a.popularity||a.type.localeCompare(b.type)||Number(a.tmdb)-Number(b.tmdb));}
async function main(){
 if(!token)throw Error('TMDB_TOKEN is missing');
 if(!input||!output)throw Error('Usage: node update-movie-catalog.cjs previous.json output.json');
 // Validate the token against TMDB only, never send it to a playback provider.
 const config=await json('https://api.themoviedb.org/3/configuration',{auth:true,timeout:20000});
 if(!config?.images)throw Error('TMDB token validation failed');
 const now=new Date(),day=utcDate(now),target=exportDay(now);
 let previous={version:1,exportDay:'',rows:[]};
 if(fs.existsSync(input)&&fs.statSync(input).size){previous=JSON.parse(fs.readFileSync(input,'utf8'));if(previous.version!==1||!Array.isArray(previous.rows))throw Error('Previous catalog invalid');}
 let rows=new Map(previous.rows.map(r=>[idKey(r.type,r.tmdb),r]));
 let snapshot=previous.exportDay;
 if(snapshot!==target){
  const sets=await Promise.all(kinds.map(providerIds));
  for(const candidate of [target,previousDay(target)]){
   if(candidate===snapshot)break;
   const parts=await Promise.all(kinds.map((t,i)=>exportRows(t,candidate,sets[i],rows)));
   if(parts.some(p=>p===null))continue;
   const merged=new Map(parts.flatMap(p=>Array.from(p.entries())));
   if(rows.size&&merged.size<rows.size*0.7)throw Error('Refusing unexpectedly large catalog shrink');
   rows=merged;snapshot=candidate;break;
  }
  if(!snapshot||!rows.size)throw Error('No complete daily export available');
 }
 // Reconcile recent additions every run. Enrich new items first, then popular missing metadata.
 const newRows=new Map();
 const recentParts=await Promise.all(kinds.map(recent));
 kinds.forEach((type,i)=>recentParts[i].forEach(item=>{
  const tmdb=String(item.tmdb_id),key=idKey(type,tmdb),row=rows.get(key);
  const quality=clean(item.quality,16),imdb=validImdb(item.imdb_id)?item.imdb_id:'';
  if(row){if(quality)row.quality=quality;if(imdb)row.imdb=imdb;}
  else if(newRows.size<40)newRows.set(key,{type,tmdb,imdb,title:clean(item.title),original:'',year:'',quality,popularity:0,available:['VidSrc'],metadataDay:''});
 }));
 const priority=ordered(rows);
 const missing=priority.filter(r=>!r.metadataDay);
 const stale=priority.filter(r=>r.metadataDay&&r.metadataDay<previousDay(previousDay(previousDay(previousDay(previousDay(previousDay(previousDay(day))))))));
 const queue=[...newRows.values(),...missing.slice(0,Math.max(0,80-newRows.size)),...stale.slice(0,10)];
 for(let i=0;i<queue.length;i+=4){
  const batch=queue.slice(i,i+4);
  const enriched=await Promise.all(batch.map(r=>details(r,day)));
  batch.forEach((r,n)=>{
   const key=idKey(r.type,r.tmdb),updated=enriched[n];
   if(updated===false){rows.delete(key);return;}
   if(updated)rows.set(key,updated);
   else if(rows.has(key))rows.get(key).metadataDay=day; // retry next refresh cycle
  });
  if(i+4<queue.length)await sleep(300);
 }
 const result={version:1,exportDay:snapshot,rows:ordered(rows)};
 if(!result.rows.length)throw Error('Refusing to publish empty catalog');
 const text=JSON.stringify(result)+'\n';
 fs.writeFileSync(output,text);
 console.log('Catalog: '+result.rows.length+' provider-listed titles; '+queue.length+' metadata requests; export '+snapshot);
}
if(require.main===module)main().catch(e=>{console.error('Catalog update failed: '+e.message);process.exitCode=1;});
module.exports={validId,validImdb,exportDay,previousDay,dateString,ordered};
