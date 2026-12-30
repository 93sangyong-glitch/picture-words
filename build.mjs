// Run from the private workspace, never the public output directory:
// node build.mjs DIST PRIVATE_KEY ART_DIRECTORY [REVIEWED_TIPS_JSON]
// ART_DIRECTORY contains the authenticated image packs and a private map.json.
// Publish only index.html, book.bin and artNN.bin. Keep the key out of Git.
import {readFileSync,writeFileSync,statSync,renameSync} from "node:fs";
import {resolve,join} from "node:path";
import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
const args=process.argv.slice(2);
assert(args.length===3||args.length===4,"Expected DIST PRIVATE_KEY ART_DIRECTORY [REVIEWED_TIPS_JSON]");
const [dist,keyPath,artDir,tips]=args.map(a=>resolve(a));
const read=(d,f)=>readFileSync(join(d,f),"utf8").replace(/^\uFEFF/,"").trim();
const key=readFileSync(keyPath);
assert.equal(key.byteLength,32);
// Data scripts may define several window properties. Parse each JSON assignment
// separately so the packer never needs to execute application code.
const data=Object.create(null);
for(const file of ["lexicon.js","guide.js"]){
  for(const line of read(dist,file).split(/\r?\n(?=\s*window\.)/)){
    const match=/^\s*window\.(\w+)\s*=\s*/.exec(line);
    assert(match&&!Object.hasOwn(data,match[1]),"Unexpected or duplicate assignment in "+file);
    data[match[1]]=JSON.parse(line.slice(match[0].length).replace(/;\s*$/,""));
  }
}
assert.deepEqual(Object.keys(data).sort(),["combos","guide","items","lex"]);
const {lex,guide,items,combos}=data;
const map=JSON.parse(read(artDir,"map.json"));
const css=read(dist,"app.css");
const source=read(dist,"app.js");
const attr='src="\'+picSrc(x)+\'"';
assert.equal(source.split(attr).length,2,"Check the picture renderer before rebuilding");
const js=source.replace(attr,'data-pic="\'+esc(x.pic)+\'"');
const icon="data:image/png;base64,"+readFileSync(join(dist,"rabbit180.png")).toString("base64");
const keys=lex.map(([deck,word])=>deck+"/"+word);
assert(keys.length>0&&new Set(keys).size===keys.length,"Duplicate or missing card IDs");
for(const name of ["guide","items","combos"]){
  assert.equal(Object.keys(data[name]).length,keys.length,"Wrong card count in "+name);
  for(const id of keys)assert(Object.hasOwn(data[name],id),"Missing "+name+" entry for "+id);
}
const pictures=new Set(lex.map(row=>row[6]).filter(Boolean));
assert.equal(pictures.size,Object.keys(map).length,"Image manifest count mismatch");
for(const pic of pictures)assert(Object.hasOwn(map,pic),"Missing image "+pic);
const updates=tips?JSON.parse(readFileSync(tips,"utf8").replace(/^\uFEFF/,"")):{};
for(const [id,tip] of Object.entries(updates)){
  assert(Object.hasOwn(guide,id)&&Array.isArray(guide[id])&&guide[id].length>=2,"Unknown card "+id);
  assert(typeof tip==="string"&&tip.trim()&&tip.trim()!==guide[id][0],"Invalid recall clue "+id);
  guide[id][1]=tip.trim();
}
const open=bytes=>{
  const cipher=createDecipheriv("aes-256-gcm",key,bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
};
const files=new Map();
for(const [file,offset,length] of Object.values(map)){
  assert(/^art\d{2}\.bin$/.test(file));
  if(!files.has(file))files.set(file,[]);
  files.get(file).push([offset,length]);
}
assert(files.size>0);
for(const [file,spans] of files){
  const pack=readFileSync(join(artDir,file));
  let pos=0;
  for(const [offset,length] of spans.sort((a,b)=>a[0]-b[0])){
    assert(Number.isSafeInteger(length)&&length>40);
    assert.equal(offset,pos);
    const webp=open(pack.subarray(offset,offset+length));
    assert.equal(webp.toString("ascii",0,4),"RIFF");
    assert.equal(webp.toString("ascii",8,12),"WEBP");
    pos+=length;
  }
  assert.equal(pos,pack.length);
}
const body=Buffer.from(JSON.stringify({lex,guide,items,combos,css,js,icon,map}),"utf8");
const iv=randomBytes(12);
const cipher=createCipheriv("aes-256-gcm",key,iv);
const record=Buffer.concat([iv,cipher.update(gzipSync(body,{level:9})),cipher.final(),cipher.getAuthTag()]);
assert.deepEqual(gunzipSync(open(record)),body);
const target=join(artDir,"book.bin");
const temp=target+"."+randomBytes(5).toString("hex")+".tmp";
writeFileSync(temp,record,{flag:"wx"});
renameSync(temp,target);
console.log({cards:lex.length,updated:Object.keys(updates).length,questions:Object.keys(items).length,expressions:Object.values(combos).reduce((sum,row)=>sum+row.length,0),images:pictures.size,packs:files.size,size:statSync(target).size});

