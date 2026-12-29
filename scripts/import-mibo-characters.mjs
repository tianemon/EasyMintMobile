// node scripts/import-mibo-characters.mjs <R7 通用模型>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [models] = process.argv.slice(2);
for (const name of ['Maid','Energy','Overtime','Builder','Teacher','Catgirl']) {
  const id = name.toLowerCase();
  const file = readFileSync(join(models,name+'.glb'));
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.subarray(20,end));
  const data = file.subarray(end+8);
  // The phone poses the skeleton directly. Keep only expressions used by pose.mjs.
  delete doc.animations;
  const face = doc.meshes.find(m=>m.extras?.targetNames);
  const expressions = {happy:'欢笑', blink:'双眼闭合', winkL:'左眼闭合', winkR:'右眼闭合',
    lookRight:'视线左右', lookUp:'视线上下', browL:'左眉升降'};
  const slots = Object.values(expressions).map(label=>face.extras.targetNames.findIndex(n=>n.endsWith('· '+label)));
  assert(slots.every(i=>i>=0) && doc.skins[0].joints.length===112);
  face.extras.targetNames = Object.keys(expressions);
  face.weights = slots.map(()=>0);
  for (const p of face.primitives) p.targets = slots.map(i=>p.targets[i]);
  const chunks = [];
  let bytes = 0;
  function remap(key, visit) {
    const src = doc[key], ids = new Map();
    doc[key] = [];
    return i=>{
      if (!ids.has(i)) {
        const entry = src[i];
        visit(entry);
        ids.set(i,doc[key].push(entry)-1);
      }
      return ids.get(i);
    };
  }
  const view = remap('bufferViews',v=>{
    const start=v.byteOffset??0;
    const piece=data.subarray(start,start+v.byteLength);
    const pad=Buffer.alloc((4-piece.length%4)%4);
    chunks.push(piece,pad);
    v.byteOffset=bytes;
    bytes+=piece.length+pad.length;
  });
  const accessor = remap('accessors',a=>{
    if(a.bufferView!==undefined) a.bufferView=view(a.bufferView);
    if(a.sparse) for(const part of [a.sparse.indices,a.sparse.values]) part.bufferView=view(part.bufferView);
  });
  for(const skin of doc.skins) skin.inverseBindMatrices=accessor(skin.inverseBindMatrices);
  for(const image of doc.images) image.bufferView=view(image.bufferView);
  for(const mesh of doc.meshes) for(const p of mesh.primitives) {
    if(p.indices!==undefined)p.indices=accessor(p.indices);
    for(const group of [p.attributes,...p.targets??[]]) for(const k in group)group[k]=accessor(group[k]);
  }
  doc.buffers=[{byteLength:bytes}];
  const json = Buffer.from(JSON.stringify(doc));
  const padded = Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
  function words(...numbers) {
    const b=Buffer.alloc(numbers.length*4);
    numbers.forEach((n,i)=>b.writeUInt32LE(n,i*4));
    return b;
  }
  writeFileSync('modules/mibo-pet/android/src/main/assets/em-pet/'+id+'.glb', Buffer.concat([
    words(0x46546c67,2,28+padded.length+bytes,padded.length,0x4e4f534a),padded,words(bytes,0x004e4942),...chunks]));
}
