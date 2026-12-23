'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseEply}=require('../src/s2g/goh/eply');
function load(dir) {
  const visual=JSON.parse(fs.readFileSync(path.join(dir,'s2g-vehicle-visual.json'),'utf8'));
  const all=fs.readdirSync(dir,{recursive:true});
  const folder=path.dirname(path.join(dir,all.find(f=>f.endsWith('s2g_track_left_0.ply'))));
  const read=f=>fs.readFileSync(path.join(folder,f));
  const mdl=read(fs.readdirSync(folder).find(f=>/\.mdl$/i.test(f)&&!/_xx?\.mdl$/.test(f))).toString();
  return {g:visual.sprocketRunningGear,read,mdl};
}
function test(dir,reference) {
  const {g,read,mdl}=load(dir),prev=reference&&load(reference);
  const {level,mode,family,batches}=g.suspension.mechanics;
  assert.equal(level,2);
  let fixed=0,mixed=0,moving=0,triangles=0,checked=0;
  const nodes=new Set(g.suspension.groups.map(g=>g.name));
  const driven=new Set();
  for(const g1 of g.suspension.groups){
    assert(mdl.includes('{bone prizmatic "' + g1.name + '"'));
    for(const w of g1.wheelBones)assert(mdl.includes('{bone revolute "'+w+'"'));
  }
  for(const batch of batches){
    const index=batch.file.match(/_(\d+)\.ply$/)[1];
    const bone='susp'+batch.side[0]+(index==='0'?'':'_part'+index);
    const expected=['{bone "'+bone+'"','{parameters "id=body;"}','{Position 0 0 0}',
      '{VolumeView "'+batch.file+'"}','}'].join(' ');
    assert(mdl.replace(/\s+/g,' ').includes(expected),'missing dedicated volume for '+batch.file);
    const mesh=parseEply(read(batch.file)),bones=mesh.skin.bones;
    assert.equal(bones[0],'body');
    assert.equal(mesh.materials[0].materialFlags,0xf14);
    assert(bones.slice(1).every(b=>nodes.has(b)&&b.startsWith('suspension_'+batch.side[0])));
    triangles+=mesh.indexCount/3;
    let offset=0;
    for(const r of batch.ranges) {
      assert.equal(r.start,offset);offset+=r.count;
      if (family==='torsionBarSuspension' && r.role==='fixed') {
        const sign=batch.side==='left'?1:-1;
        const arm=batches.filter(b=>b.side===batch.side).flatMap(b=>b.ranges)
          .find(a=>a.station===r.station && a.role==='arm');
        const lateral=mesh.vertices.slice(r.start,offset).map(v=>sign*v.position[1]);
        assert(Math.min(...lateral)>=-1e-4,'torsion support crossed the centre plane');
        assert(Math.max(...lateral)<=sign*arm.from[1]+1e-4,'torsion support faces outward');
        assert(sign*arm.from[1]<sign*arm.to[1],'arm pivot must lie inside the hub');
      }
      const weights=new Set();
      for(const v of mesh.vertices.slice(r.start,offset)){
        const [a,b]=v.boneIndices;
        const w=v.skinWeight;
        const weight=(a===1?0:w)+(b>1?1-w:0);
        const delta=bone=>(a===bone?w:0)+(b===bone?1-w:0);
        assert(weight>=0&&weight<=1);
        weights.add(weight);
        if(weight===0)fixed++;else if(weight===1)moving++;else mixed++;
        if(r.role==='fixed')assert.equal(weight,0);
        if(r.role==='axle'){assert.equal(weight,1);driven.add(bones[a-1]);}
        for(let i=2;i<=bones.length;i++){
          const d=delta(i);
          for(const displacement of [-1,0,1]){
            const z=v.position[2]+d*displacement;
            if(r.role==='fixed')assert.equal(z,v.position[2]);
            if(r.role==='axle')assert.equal(z,v.position[2]+(i===a?displacement:0));
          }
        }
      }
      if(['arm','coil'].includes(r.role)){
        assert(Math.min(...weights)<.05&&Math.max(...weights)>.95,r.model+' missing endpoint');
        assert(weights.size>2,r.model+' rigid');
      }
    }
    assert.equal(offset,mesh.vertexCount);
  }
  assert(fixed>0&&mixed>0&&moving>0);
  assert.deepEqual(driven,nodes);
  if(prev) {
    for(const side of ['left','right'])for(const f of g.track.files[side]){
      const a=parseEply(read(f)),b=parseEply(prev.read(f));
      assert.deepEqual(a.indices,b.indices);
      a.vertices.forEach((v,i)=>{
        assert.deepEqual(v.position,b.vertices[i].position);
        assert.deepEqual(v.uv,b.vertices[i].uv);
        checked++;
      });
    }
  }
  console.log(JSON.stringify({family,mode,level,fixed,mixed,moving,triangles,checked,sliders:nodes.size}));
}
if(require.main===module)test(process.argv[2],process.argv[3]);
module.exports={test};
