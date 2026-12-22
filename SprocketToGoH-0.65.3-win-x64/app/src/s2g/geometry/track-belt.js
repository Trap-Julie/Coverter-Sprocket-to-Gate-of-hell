'use strict';
const fs=require('fs');
const path=require('path');
const {decodePng,applyPaintJob,blendWithPaintMask,specularFromArm,solidImage}=require('./raster');
const {encodeDDS,toGemNormal,image,normalAt}=require('./gem-dds');
const {normalize,ensureGemWinding}=require('./obj-mesh');
const {addMeshTangents}=require('./mesh-tangents');
// Every strip occupies a separate range in U. One source pitch repeats in V.
const bands=[[0,448,0,1,1],[448,896,0,1,-1],[896,960,1,0,1],[960,1024,1,0,-1]];
const W=1024,H=256,pad=4;
function boundsOf(mesh){
  return [0,1,2].map(k=>{
    let min=Infinity,max=-Infinity;
    for(const v of mesh.vertices){min=Math.min(min,v.position[k]);max=Math.max(max,v.position[k]);}
    return {min,max,span:max-min};
  });
}
function bakeLink(mesh,asset,entityDirectory){
  const files=asset.sourceTextures;
  const png=f=>decodePng(fs.readFileSync(f));
  const raw=png(files.base),painted=applyPaintJob(raw,asset.paintJob);
  const colour=files.mask?blendWithPaintMask(raw,painted,png(files.mask),1):painted;
  const spec=files.arm?specularFromArm(png(files.arm),asset.paintJob):solidImage(40,40,40);
  const n=files.normal?toGemNormal(png(files.normal)):null;
  const D=image(W,H),S=image(W,H),N=image(W,H);
  D.rgba.fill(Buffer.from([0,0,0,0]));S.rgba.fill(Buffer.from([32,32,32,255]));
  N.rgba.fill(Buffer.from([0,128,255,128]));
  const bounds=boundsOf(mesh);
  const depth=new Float32Array(W*H).fill(-Infinity);
  const coord=(img,u,v)=>4*((Math.floor((v-Math.floor(v))*img.height)%img.height)*img.width+
    Math.floor((u-Math.floor(u))*img.width)%img.width);
  for(const [start,end,axis,front,sign] of bands){
    const proj=mesh.vertices.map(({position:p,uv})=>[
      start+pad+(p[axis]-bounds[axis].min)/bounds[axis].span*(end-start-2*pad),
      H*(p[2]-bounds[2].min)/bounds[2].span,
      sign*p[front]/bounds[front].span,uv[0],uv[1]]);
    for(let i=0;i<mesh.indices.length;i+=3){
      const a=proj[mesh.indices[i]],b=proj[mesh.indices[i+1]],c=proj[mesh.indices[i+2]];
      const x1=b[0]-a[0],x2=c[0]-a[0],y1=b[1]-a[1],y2=c[1]-a[1];
      const det=x1*y2-x2*y1;
      if(Math.abs(det)<1e-8)continue;
      const xmax=Math.ceil(Math.max(a[0],b[0],c[0])),ymax=Math.ceil(Math.max(a[1],b[1],c[1]));
      for(let y=Math.floor(Math.min(a[1],b[1],c[1]));y<ymax;y++)
      for(let x=Math.floor(Math.min(a[0],b[0],c[0]));x<xmax;x++){
        const s=((x+.5-a[0])*y2-(y+.5-a[1])*x2)/det,t=(x1*(y+.5-a[1])-y1*(x+.5-a[0]))/det;
        if(s<0||t<0||s+t>1)continue;
        const id=y*W+x,j=4*id,z=a[2]*(1-s-t)+b[2]*s+c[2]*t;
        if(depth[id]>=z)continue;
        depth[id]=z;
        const u=a[3]*(1-s-t)+b[3]*s+c[3]*t,v=a[4]*(1-s-t)+b[4]*s+c[4]*t;
        D.rgba.writeUInt32LE(colour.rgba.readUInt32LE(coord(colour,u,v)),j);
        // Coverage comes from the projected link and its source opacity.
        // Leave the pixels that no triangle touched fully transparent.
        S.rgba.writeUInt32LE(spec.rgba.readUInt32LE(coord(spec,u,v)),j);
        if(n)N.rgba.writeUInt32LE(n.rgba.readUInt32LE(coord(n,u,v)),j);
      }
    }
    // Transfer cast detail from the high-poly depth field and retain micro-normal detail.
    for(let y=0;y<H;y++)for(let x=start+pad;x<end-pad;x++){
      const i=y*W+x,j=i*4;
      if(!Number.isFinite(depth[i]))continue;
      const h=k=>Number.isFinite(depth[k])?depth[k]:depth[i]-.07;
      const u=(h(i-1)-h(i+1))*6,v=(h(((y+H-1)%H)*W+x)-h(((y+1)%H)*W+x))*6;
      normalAt(N.rgba,j,u+(N.rgba[j+3]/127.5-1)*.5,v+(N.rgba[j+1]/127.5-1)*.5);
      const shade=.77+.23*Math.min(1,depth[i]*sign+.4)-Math.min(.27,Math.hypot(u,v)*.12);
      for(let c=0;c<3;c++)D.rgba[j+c]*=shade;
    }
    // Extend border RGB into empty pixels without filling alpha. Otherwise
    // filtering and BC compression reintroduce a coloured matte at seams.
    for(let y=0;y<H;y++) for(let x=start+pad;x<end-pad;x++){
      const i=y*W+x;
      if(D.rgba[4*i+3])continue;
      for(let radius=1;radius<=4;radius++){
        const donor=[i+radius,i-radius,((y+radius)%H)*W+x,((y+H-radius)%H)*W+x]
          .find(k=>D.rgba[k*4+3]>127);
        if(donor===undefined)continue;
        D.rgba.copy(D.rgba,4*i,4*donor,4*donor+3);break;
      }
    }
    for(const m of [D,S,N])for(let y=0;y<H;y++)for(let j=0;j<pad;j++){
      const o=y*W;
      m.rgba.writeUInt32LE(m.rgba.readUInt32LE(4*(o+start+pad)),4*(o+start+j));
      m.rgba.writeUInt32LE(m.rgba.readUInt32LE(4*(o+end-pad-1)),4*(o+end-1-j));
    }
  }
  for(const [file,m,kind] of [[asset.diffuseVfs,D,'alpha'],[asset.bumpVfs,N,'normal'],[asset.specularVfs,S,'opaque']]){
    if(file)fs.writeFileSync(path.join(entityDirectory,file+'.dds'),encodeDDS(m,kind));
  }
}
function sweep(source,scales,gemScale,material,linkCount,pitch,at,influence) {
  const box=boundsOf(source);
  const half=box[0].span*scales.width/2;
  const inner=box[1].min*scales.thickness,outer=box[1].max*scales.thickness;
  // Recover the exact old contact datum from the unexpanded link vertices.
  let bottom=Infinity,top=-Infinity,left=Infinity,right=-Infinity;
  const stats={bodyLinks:0,suspensionLinks:0,blendedLinks:0};
  for(let i=0;i<linkCount;i++){
    const {point,tangent,outward}=at(i*pitch);
    const kind=influence(point,tangent).kind;
    stats[kind==='blend'?'blendedLinks':kind+'Links']++;
    for(const v of source.vertices){
      const h=v.position[1]*scales.thickness,t=v.position[2]*scales.length;
      const x=point[0]+outward[0]*h+tangent[0]*t,z=point[1]+outward[1]*h+tangent[1]*t;
      left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,z);top=Math.max(top,z);
    }
  }
  const groundOffsetGem=-bottom*gemScale;
  const chunks=[];
  const maxSteps=8000;
  // Two rings per pitch retain a shallow tread notch. Shared ring weights avoid cracks.
  const steps=2*linkCount;
  for(let start=0;start<steps;start+=maxSteps){
    const vertices=[],indices=[];
    for(let i=start;i<=Math.min(start+maxSteps,steps);i++){
      const d=(i%steps)*pitch/2;
      const {point}=at(d),prev=at(d-pitch*.23).point,next=at(d+pitch*.23).point;
      const dir=normalize([next[0]-prev[0],next[1]-prev[1]]);
      const nx=dir[1],nz=-dir[0];
      const high=outer-(i%2?.13:0)*(outer-inner);
      const skin=influence(point,dir);
      // GEM scrolls both belts with V decreasing towards +X on the ground run.
      // Keep V continuous across chunks and the half-pitch seam at each end.
      const scrollV=linkCount+.5-i*.5;
      const row=vertices.length;
      const emit=(width,radius,normal,u)=>{
        vertices.push({position:[(point[0]+nx*radius)*gemScale,width*gemScale,
          Math.max(0,(point[1]+nz*radius)*gemScale+groundOffsetGem)],
          normal,uv:[u/W,scrollV],skinWeight:skin.skinWeight,boneIndices:[...skin.boneIndices]});
      };
      for(let k=0;k<4;k++){
        const [l,h,,,sign]=bands[k];
        if(k<2)for(const side of [1,-1])emit(side*half,k===0?high:inner,[nx*sign,0,nz*sign],side===1?l+pad:h-pad);
        else for(const side of [1,-1])emit(-sign*half,side===1?inner:high,[0,-sign,0],side===1?l+pad:h-pad);
        if(i>start){
          const a=row+2*k;
          indices.push(a-8,a-7,a,a,a-7,a+1);
        }
      }
    }
    chunks.push(addMeshTangents(ensureGemWinding({vertices,indices,material})));
  }
  // Fit deviations over 1 mm on long pitches, leaving all pivots untouched.
  const ranges=chunks.map(boundsOf);
  for(const [k,lo,hi] of [[0,left*gemScale,right*gemScale],[2,0,(top-bottom)*gemScale]]){
    const min=Math.min(...ranges.map(r=>r[k].min)),max=Math.max(...ranges.map(r=>r[k].max));
    if(max<=min||Math.max(Math.abs(min-lo),Math.abs(max-hi))<=gemScale*.001)continue;
    for(const chunk of chunks)for(const v of chunk.vertices)v.position[k]=lo+(v.position[k]-min)*(hi-lo)/(max-min);
  }
  for(const chunk of chunks)addMeshTangents(chunk);
  return {chunks,groundOffsetGem,skinStatistics:stats};
}
module.exports={bakeLink,sweep,boundsOf};
