// node split.mjs path/to/library.gz PRIVATE_KEY private-map.json OUTPUT OUTPUT/index.html
// Input files must stay private. The output contains encrypted content and a public loader.
// Rebuilds keep immutable pack URLs when content has not changed. Deploy assets first.
import {readFileSync as read,writeFileSync as write,mkdirSync,existsSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const [lib,secret,artIndex,dest,template,coversFile]=process.argv.slice(2);
const key=read(secret);assert.equal(key.length,32);
const {lex,css,js:source,guide,items,combos,icon}=JSON.parse(gunzipSync(read(lib)));
const map=JSON.parse(read(artIndex));
const attr='src="\'+picSrc(x)+\'"';
assert.equal(source.split(attr).length,2);
const js=source.replace(attr,'data-pic="\'+esc(x.pic)+\'"');
const decode=record=>{
 const d=createDecipheriv('aes-256-gcm',key,record.subarray(0,12));d.setAuthTag(record.subarray(-16));
 return gunzipSync(Buffer.concat([d.update(record.subarray(12,-16)),d.final()]))
};
const content=(label,obj)=>{
 const bytes=Buffer.from(JSON.stringify(obj));
 const iv=randomBytes(12),e=createCipheriv('aes-256-gcm',key,iv);
 const packed=Buffer.concat([iv,e.update(gzipSync(bytes,{level:9})),e.final(),e.getAuthTag()]);
 assert(decode(packed).equals(bytes));
 const digest=createHash('sha256').update(bytes).digest('hex').slice(0,20);
 const root='packs/'+label;mkdirSync(join(dest,root),{recursive:true});
 const url=root+'/'+digest+'.bin',p=join(dest,url);
 if(existsSync(p))assert(decode(read(p)).equals(bytes),'stale pack or different key');
 else write(p,packed,{flag:'wx'});
 console.log(url,read(p).length);return url
};
const files={},search={},index=[],initial=[],groups={};
const cards=new Set(),images=new Set();
const firsts=new Set(['gre/serene','toefl/glimpse','csat/explore','gre/luminous','csat/wander','toefl/vibrant','csat/flourish','toefl/soar','gre/meticulous','csat/sunset']);
for(const [i,row] of lex.entries()){
 const [d,w,ko,en,kr,h,pic]=row,k=d+'/'+w;
 assert(/^[a-z]+$/.test(d)&&d!=='search'&&d!=='catalog'&&!cards.has(k)&&en&&kr&&items[k]?.m&&combos[k]?.length&&guide[k]?.length===7,k);
 cards.add(k);if(pic)images.add(pic);
 index.push([d,w,ko,'','','',pic,!!items[k].c]);
 const detail=[i,k,en,kr,h,guide[k],items[k],combos[k]];
 (groups[d]??=[]).push(detail);
 search[k]=[combos[k],guide[k][3]];
 if(firsts.has(k))initial.push(detail)
}
assert.equal(Object.keys(map).length,images.size);
for(const pic of images){
 const [name,off,len]=map[pic];
 assert(/^art[0-9]{2,}\.bin$/.test(name)&&Number.isSafeInteger(off)&&off>=0&&Number.isSafeInteger(len)&&len>40,pic);
}
for(const [tag,entries] of Object.entries({...groups,search})){
 const url=content(tag,{tag,entries});
 files[tag]={url,count:tag==='search'?cards.size:entries.length}
}
const coverPics={};
if(coversFile){
 const covers=JSON.parse(read(coversFile)),buffers=[],spans={};let pos=0;
 for(const [pic,encoded] of Object.entries(covers)){
  const bytes=Buffer.from(encoded,'base64');assert(map[pic]&&bytes.toString('ascii',8,12)==='WEBP');
  const iv=randomBytes(12),e=createCipheriv("aes-256-gcm",key,iv);
  const packet=Buffer.concat([iv,e.update(bytes),e.final(),e.getAuthTag()]);
  buffers.push(packet);coverPics[pic]='cover-'+pic;spans['cover-'+pic]=[pos,packet.length];pos+=packet.length
 }
 const buf=Buffer.concat(buffers);mkdirSync(join(dest,"packs/covers"),{recursive:true});
 const file='packs/covers/'+createHash('sha256').update(read(coversFile)).digest('hex').slice(0,20)+'.bin';
 const target=join(dest,file);
 if(!existsSync(target))write(target,buf,{flag:'wx'});
 const test=read(target);
 for(const [id,[off,len]] of Object.entries(spans)){
  const record=test.subarray(off,off+len),d=createDecipheriv('aes-256-gcm',key,record.subarray(0,12));d.setAuthTag(record.subarray(-16));
  assert.equal(Buffer.concat([d.update(record.subarray(12,-16)),d.final()]).toString('base64'),covers[id.slice(6)]);
  map[id]=[file,off,len]
 }
}
const catalog=content('catalog',{lex:index,css,js,map,files,initial,icon,coverPics});
const html=read(template,'utf8'),expr=/packs\/(?:CATALOG|catalog\/[a-f0-9]+)\.bin/g;
assert.equal(html.match(expr)?.length,1);
write(join(dest,'.index.temp'),html.replace(expr,catalog));
renameSync(join(dest,'.index.temp'),join(dest,'index.html'));

