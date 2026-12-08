// Analysis only. Never execute or ship the stubbed module produced here.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import wabt from 'wabt';
const input = process.argv[2], out = process.argv[3];
if (!input || !out) throw Error('Usage: node inspect-wasm.mjs <runtime asset directory containing gd.wasm.part1..21> <analysis output directory>');
fs.mkdirSync(out, { recursive:true });
const b = Buffer.concat(Array.from({length:21},(_,i)=>fs.readFileSync(path.join(input,`gd.wasm.part${i+1}`))));
const hash = createHash('sha256').update(b).digest('hex');
if (hash !== '4e2101d873619d2ecea98b3ea7b0de3651e43bc4d6329de8458f682e16c7d50e') throw Error('Not the audited Wasm build');
let p=8;
function u() { let v=0,s=0,c; do {c=b[p++];v+=(c&127)*2**s;s+=7;} while(c&128); return v; }
function str() {const n=u(),s=b.toString('utf8',p,p+n);p+=n;return s;}
function enc(v) {const a=[];do {const c=v&127;v=Math.floor(v/128);a.push(c|(v?128:0));}while(v);return Buffer.from(a);}
const sections=[], names=new Map();
while(p<b.length) {
  const start=p,id=b[p++],len=u(),at=p,end=p+len; sections.push({start,id,at,end});
  if(id===0 && str()==='name') while(p<end) {
    const sub=b[p++],n=u(),e=p+n;
    if(sub===1) {const count=u();for(let i=0;i<count;i++)names.set(u(),str());}
    p=e;
  }
  p=end;
}
p=sections.find(s=>s.id===2).at;
const importCount=u();let functionsImported=0;
for(let i=0;i<importCount;i++) {str();str();const kind=b[p++];if(kind!==0)throw Error('Unexpected non-function import');u();functionsImported++;}
p=sections.find(s=>s.id===10).at;
const count=u(),parts=[enc(count)],kept=[];
for(let i=0;i<count;i++) {
  const len=u(),at=p,end=p+len,idx=i+functionsImported,name=names.get(idx)||'';
  if(name && !/^f_[0-9a-f]+/.test(name) && !/^rxc_split_/.test(name)) {parts.push(enc(len),b.subarray(at,end));kept.push({idx,name,len});}
  else parts.push(Buffer.from([3,0,0,11])); // local count 0; unreachable; end
  p=end;
}
const code=Buffer.concat(parts);
const slim=Buffer.concat([b.subarray(0,8),...sections.map(s=>s.id===10?Buffer.concat([Buffer.from([10]),enc(code.length),code]):b.subarray(s.start,s.end))]);
const w=await wabt(),module=w.readWasm(slim,{readDebugNames:true,exceptions:true});
module.generateNames();module.applyNames();
const text=module.toText({foldExprs:false,inlineExport:false});
fs.writeFileSync(path.join(out,'runtime-analysis.wat'),text);
fs.writeFileSync(path.join(out,'functions.json'),JSON.stringify(kept,null,2));
for(const name of ['rxc_ev_mouse','rxc_ev_key','host_flush_key_ups','user32_host_mouse','user32_raw_mouse','rt_preempt','thr_audio_checkpoint']) {
  const start=text.indexOf(`  (func $${name} `),end=text.indexOf('\n  (',start+6);
  if(start>=0)fs.writeFileSync(path.join(out,name+'.wat'),text.slice(start,end));
}
console.log(`SHA-256 ${hash}; retained ${kept.length} runtime functions. Analysis files: ${out}`);
