(function(root){
'use strict';
const all=[
{id:'vidora',name:'Vidora',base:'https://vidora.ac',prefix:'',tmdbOnly:true,params:{primaryColor:'$color',autoplay:'false',poster:'true',nextbutton:'false'}},
{id:'vidsrc',name:'VidSrc',base:'https://vidsrc.sh',prefix:'/embed',params:{autoplay:'0',autonext:'0'}},
{id:'vidscene',name:'VidScene',base:'https://player.vidscene.app',prefix:''},
{id:'vidrock',name:'VidRock',base:'https://vidrock.net',prefix:''},
{id:'vidfast',name:'VidFast',base:'https://vidfast.vc',prefix:'',params:{theme:'$color',autoPlay:'false',autoNext:'false'}},
{id:'vidlink',name:'VidLink',base:'https://vidlink.pro',prefix:'',tmdbOnly:true,params:{primaryColor:'$color',autoplay:'false',nextbutton:'false'}},
{id:'vidnest',name:'VidNest',base:'https://vidnest.fun',prefix:'',tmdbOnly:true},
{id:'vixsrc',name:'VixSrc',base:'https://vixsrc.to',prefix:''},
{id:'videasy',name:'Videasy',base:'https://player.videasy.ws',prefix:'/embed',tmdbOnly:true,params:{autoplay:'0',autonext:'0'}},
{id:'vidy',name:'Vidy',base:'https://vidy.st',prefix:'',tmdbOnly:true,params:{color:'$color',autoplay:'false',autoplayNextEpisode:'false'}},
{id:'vidzen',name:'VidZen',base:'https://vidzen.fun',prefix:'',params:{theme:'$color',autoPlay:'false'}}
];
const validId=id=>/^(?:[1-9][0-9]{0,9}|tt[0-9]{5,12})$/.test(String(id));
const validEpisode=id=>/^[1-9][0-9]{0,3}$/.test(String(id));
function idFor(p,m){const id=m.tmdb||(!p.tmdbOnly&&m.imdb);return validId(id)?String(id):'';}
function build(p,m,color){
 const id=idFor(p,m);
 if(!id||!['movie','tv'].includes(m.type))throw Error('unsupported title');
 let url=p.base+p.prefix+'/'+m.type+'/'+id;
 if(m.type==='tv'){
  if(!validEpisode(m.season)||!validEpisode(m.episode))throw Error('invalid episode');
  url+='/'+m.season+'/'+m.episode;
 }
 const q=Object.entries(p.params||{}).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v==='$color'?color:v)).join('&');
 return url+(q?'?'+q:'');
}
function candidates(m,av={}){return all.filter(p=>idFor(p,m)&&av[p.id]!==false).sort((a,b)=>Number(av[b.id]===true)-Number(av[a.id]===true));}
root.MovieProviders={all,validId,validEpisode,idFor,build,candidates};
})(typeof window==='undefined'?globalThis:window);
