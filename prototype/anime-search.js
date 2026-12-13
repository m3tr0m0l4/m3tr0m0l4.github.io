(function(root){
'use strict';
const numeric=v=>/^[1-9][0-9]{0,9}$/.test(String(v))?String(v):'';
const clean=(v,n=220)=>typeof v==='string'?v.trim().slice(0,n):'';
const count=v=>Number.isSafeInteger(v)&&v>0?v:null;
const queryText=String.raw`query ($q: String, $page: Int, $sort: [MediaSort]) {
 Page(page: $page, perPage: 20) {
  pageInfo { hasNextPage }
  media(search: $q, type: ANIME, isAdult: false, sort: $sort) {
   id idMal title { english romaji native }
   format episodes seasonYear startDate { year }
   streamingEpisodes { title site url }
  }
 }
}`;
function legalLinks(items){
 const seen=new Set(),out=[];
 for(const i of Array.isArray(items)?items:[]){
  const site=clean(i?.site,60),url=clean(i?.url,1500);
  if(!site||!/^https:\/\/[^/\s]+(?:\/|$)/i.test(url)||seen.has(site.toLowerCase()))continue;
  seen.add(site.toLowerCase());out.push({site,url});
  if(out.length===5)break;
 }
 return out;
}
function fromAniList(m){
 if(!m||!numeric(m.id))return null;
 const title=clean(m.title?.english)||clean(m.title?.romaji)||clean(m.title?.native);
 if(!title)return null;
 return {type:'anime',anilist:numeric(m.id),mal:numeric(m.idMal),title,romaji:clean(m.title?.romaji),native:clean(m.title?.native),year:count(m.seasonYear)||count(m.startDate?.year),episodes:count(m.episodes),format:clean(m.format,30).replace(/_/g,' '),official:legalLinks(m.streamingEpisodes),metadata:'AniList'};
}
function fromJikan(m){
 if(!m||!numeric(m.mal_id)||m.rating==='Rx - Hentai'||m.explicit_genres?.length)return null;
 const title=clean(m.title_english)||clean(m.title)||clean(m.title_japanese);
 if(!title)return null;
 return {type:'anime',anilist:'',mal:numeric(m.mal_id),title,romaji:clean(m.title),native:clean(m.title_japanese),year:count(m.year)||count(m.aired?.prop?.from?.year),episodes:count(m.episodes),format:clean(m.type,30),official:[],metadata:'Jikan'};
}
async function searchAniList(json,q,page){
 const response=await json('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query:queryText,variables:{q:q||null,page,sort:q?['SEARCH_MATCH']:['POPULARITY_DESC']}})});
 const p=response?.data?.Page;
 if(response?.errors?.length||!Array.isArray(p?.media))throw Error('AniList unavailable');
 return {rows:p.media.map(fromAniList).filter(Boolean),next:p.pageInfo?.hasNextPage===true,provider:'AniList'};
}
async function searchJikan(json,q,page){
 const url='https://api.jikan.moe/v4/'+(q?'anime':'top/anime')+'?sfw=true&limit=20&page='+page+(q?'&q='+encodeURIComponent(q):'&filter=bypopularity');
 const response=await json(url);
 if(!Array.isArray(response?.data))throw Error('Jikan unavailable');
 return {rows:response.data.map(fromJikan).filter(Boolean),next:response.pagination?.has_next_page===true,provider:'Jikan'};
}
async function search(json,q,page=1,provider=''){
 if(provider==='Jikan')return searchJikan(json,q,page);
 try{return await searchAniList(json,q,page);}
 catch(e){
  // A fallback starts at page 1; never mix pagination orders.
  const result=await searchJikan(json,q,1);
  return {...result,restart:true};
 }
}
async function officialForMal(json,mal){
 if(!numeric(mal))return [];
 const response=await json('https://api.jikan.moe/v4/anime/'+mal+'/streaming');
 return legalLinks((Array.isArray(response?.data)?response.data:[]).map(i=>({site:i.name,url:i.url})));
}
root.AnimeSearch={fromAniList,fromJikan,search,officialForMal,legalLinks};
})(typeof window==='undefined'?globalThis:window);
