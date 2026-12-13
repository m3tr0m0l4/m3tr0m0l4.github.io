(function(root){
'use strict';
const all=[
{id:'vidora',name:'Vidora',base:'https://vidora.ac',prefix:'',tmdbOnly:true,anime:{id:'mal',track:'path'},params:{primaryColor:'$color',autoplay:'false',poster:'true',nextbutton:'false'}},
{id:'vidsrc',name:'VidSrc',base:'https://vidsrc.sh',prefix:'/embed',params:{autoplay:'0',autonext:'0'}},
{id:'vidscene',name:'VidScene',base:'https://player.vidscene.app',prefix:''},
{id:'vidrock',name:'VidRock',base:'https://vidrock.net',prefix:''},
{id:'vidfast',name:'VidFast',base:'https://vidfast.vc',prefix:'',params:{theme:'$color',autoPlay:'false',autoNext:'false'}},
{id:'vidnest',name:'VidNest',base:'https://vidnest.fun',prefix:'',tmdbOnly:true,anime:{id:'anilist',track:'path'}},
{id:'vixsrc',name:'VixSrc',base:'https://vixsrc.to',prefix:''},
{id:'vidy',name:'Vidy',base:'https://vidy.st',prefix:'',tmdbOnly:true,anime:{id:'anilist',track:'none'},params:{color:'$color',autoplay:'false',autoplayNextEpisode:'false'}},
{id:'vidzen',name:'VidZen',base:'https://vidzen.fun',prefix:'',params:{theme:'$color',autoPlay:'false'}}
];
const validId=id=>/^(?:[1-9][0-9]{0,9}|tt[0-9]{5,12})$/.test(String(id));
const validEpisode=id=>/^[1-9][0-9]{0,3}$/.test(String(id));
function supports(p,m){return m.type==='anime'?!!p.anime&&(!m.track||m.track!=='dub'||p.anime.track!=='none'):!p.animeOnly;}
function idFor(p,m){if(!supports(p,m))return '';if(m.type==='anime'){const id=m[p.anime.id];return /^[1-9][0-9]{0,9}$/.test(String(id))?String(id):'';}const id=m.tmdb||(!p.tmdbOnly&&m.imdb);return validId(id)?String(id):'';}
function build(p,m,color){
 const id=idFor(p,m);
 if(!id||!['movie','tv','anime'].includes(m.type))throw Error('unsupported title');
 if(m.type==='anime'){
  if(!validEpisode(m.episode)||!['sub','dub'].includes(m.track))throw Error('invalid anime episode or audio');
  const spec=p.anime;
  let url=p.base+'/anime/'+id+'/'+m.episode;
  if(spec.track==='path')url+='/'+m.track;
  return url;
 }
 let url=p.base+p.prefix+'/'+m.type+'/'+id;
 if(m.type==='tv'){
  if(!validEpisode(m.season)||!validEpisode(m.episode))throw Error('invalid episode');
  url+='/'+m.season+'/'+m.episode;
 }
 const q=Object.entries(p.params||{}).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v==='$color'?color:v)).join('&');
 return url+(q?'?'+q:'');
}
function candidates(m,av={}){return all.filter(p=>idFor(p,m)&&av[p.id]!==false).sort((a,b)=>Number(av[b.id]===true)-Number(av[a.id]===true));}
root.MovieProviders={all,validId,validEpisode,supports,idFor,build,candidates};
})(typeof window==='undefined'?globalThis:window);
