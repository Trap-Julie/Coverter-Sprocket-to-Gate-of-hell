'use strict';
const {image,normalAt}=require('./gem-dds');
const {applyWorldTransform}=require('./coordinate-system');
const {sprocketToGem}=require('./gem-mesh');
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>a.map(v=>v/(Math.hypot(...a)||1));
const gutter=4;
const clamp=v=>Math.min(255,Math.max(0,Math.round(v)));
const align=n=>Math.ceil(n/4)*4;

function unwrap(mesh) {
  const size=2048,scale=mesh.statistics.scale;
  const panels=mesh.panels;
  let area=0;
  for(const p of panels){
    // Use the longest edge in the plane. Long, slanted armour plates keep their aspect.
    let longest=0;
    for(let i=0;i<p.points.length;i++){
      const e=sub(p.points[(i+1)%p.points.length],p.points[i]);
      const dir=cross(e,p.normal),len=dot(dir,dir);
      if(len>longest){p.v=unit(dir);longest=len;}
    }
    p.u=unit(cross(p.normal,p.v));
    const a=p.points.map(x=>dot(x,p.u)),b=p.points.map(x=>dot(x,p.v));
    p.a=Math.min(...a);p.b=Math.min(...b);
    p.w=Math.max(1e-6,Math.max(...a)-p.a);p.h=Math.max(1e-6,Math.max(...b)-p.b);
    p.origin=p.points[0].map((x,i)=>x+p.u[i]*(p.a-a[0])+p.v[i]*(p.b-b[0]));
    area+=p.w*p.h;
  }
  const sorted=panels.slice().sort((a,b)=>b.h-a.h||b.w-a.w);
  let density=Math.sqrt(size*size/area)*0.93;
  for(let attempt=0;;attempt++,density*=0.95){
    let x=0,y=0,row=0;
    for(const p of sorted){
      const w=align(Math.ceil(p.w*density)+2*gutter+1),h=align(Math.ceil(p.h*density)+2*gutter+1);
      if(x+w>size){x=0;y+=row;row=0;}
      p.rect={x,y,w,h};x+=w;row=Math.max(row,h);
      if(w>size) y=size;
    }
    if(y+row<=size)break;
    if(attempt>160)throw Error('Too many plates for a 2048px texture');
  }
  for(const p of panels){
    const count=p.points.length*(p.back?2:1);
    p.x=p.rect.x+gutter;p.y=p.rect.y+gutter;
    p.dx=Math.max(1,p.w*density)/p.w;p.dy=Math.max(1,p.h*density)/p.h;
    for(let j=0;j<count;j++){
      const v=mesh.vertices[p.start+j];
      v.uv=[(p.x+.5+(dot(v.position,p.u)-p.a)*p.dx)/size,
        (p.y+.5+(dot(v.position,p.v)-p.b)*p.dy)/size];
    }
  }
  return {panels,size,scale,density};
}

// Sprocket mesh v0.3: signed offsets pick one of the two diagonals of a quad.
function anchor(p,n){
  const tri=p.original.length===3?[0,1,2]:({1:[0,1,2],2:[2,3,0],'-1':[0,1,3],'-2':[1,2,3]})[n.faceOffset];
  if(!tri||p.original.length>4)return null;
  const [a,b,c]=tri.map(i=>p.original[i]);
  if(![n.u,n.v,n.w].every(Number.isFinite)||Math.abs(n.u+n.v+n.w-1)>.01)return null;
  return a.map((v,i)=>v*n.u+b[i]*n.v+c[i]*n.w);
}
function rivets(atlas,maps,stats){
  const groups=new Map();
  for(const p of atlas.panels){
    if(!p.rivets?.nodes?.length)continue;
    const k=p.object+'_'+p.mirrored;
    if(!groups.has(k))groups.set(k,new Map());
    groups.get(k).set(p.faceIndex,p);
  }
  for(const faces of groups.values()){
    const {nodes,profiles}=faces.values().next().value.rivets;
    const pos=nodes.map(n=>faces.has(n.face)?anchor(faces.get(n.face),n):null);
    stats.nodes+=nodes.length;
    const dots=new Set();
    function stamp(p,point,profile){
      const x=p.x+(dot(point,p.u)-p.a)*p.dx,y=p.y+(dot(point,p.v)-p.b)*p.dy;
      if(x<p.x-1||x>p.x+p.w*p.dx+1||y<p.y-1||y>p.y+p.h*p.dy+1)return;
      const key=Math.round(x)+'_'+Math.round(y);
      if(dots.has(key))return;
      dots.add(key);stats.heads++;
      const radius=Math.max(1.05,Math.min(48,profile.diameter*atlas.scale*atlas.density*.5));
      const slope=Math.min(1.3,2*profile.height/profile.diameter);
      for(let j=Math.max(p.rect.y,Math.floor(y-radius-1));j<=Math.min(p.rect.y+p.rect.h-1,Math.ceil(y+radius+1));j++)
      for(let i=Math.max(p.rect.x,Math.floor(x-radius-1));i<=Math.min(p.rect.x+p.rect.w-1,Math.ceil(x+radius+1));i++){
        const a=(i-x)/radius,b=(j-y)/radius;
        const r=profile.model===2?Math.max(Math.abs(a),.5*Math.abs(a)+.866*Math.abs(b)):Math.sqrt(a*a+b*b);
        if(r>1.3)continue;
        const o=(j*atlas.size+i)*4;
        const bevel=r<=1?(profile.model===2&&r<.56?.12:.87)*slope:0;
        if(bevel)normalAt(maps.normal.rgba,o,a*bevel,b*bevel);
        const shade=r>.88?.54:1.18-.13*(a+b);
        for(let c=0;c<3;c++){
          maps.diffuse.rgba[o+c]=clamp(maps.diffuse.rgba[o+c]*shade+(r<.85?10:0));
          maps.specular.rgba[o+c]=clamp(maps.specular.rgba[o+c]*(r>.88?.55:1.55));
        }
      }
    }
    nodes.forEach((n,i)=>{
      const p=faces.get(n.face),a=pos[i],profile=profiles?.[n.profile];
      if(!p||!a||!(profile?.diameter>0)){stats.skippedNodes++;return;}
      stamp(p,a,profile);
      if(n.next<0||!pos[n.next]||!(profile.spacing>0))return;
      const b=pos[n.next],dist=Math.hypot(...sub(a,b))/atlas.scale;
      const steps=Math.min(2048,Math.round(dist/profile.spacing));
      for(let j=1;j<steps;j++){
        const pt=a.map((v,k)=>v+(b[k]-v)*j/steps);
        const other=faces.get(nodes[n.next].face);
        stamp(j*2>steps&&other?other:p,pt,profile);
      }
    });
  }
}
function projections(ir,atlas,read,stats){
  const scene=new Map(ir.scene.nodes.map(o=>[o.objectVuid,o]));
  const list=[];
  for(const d of ir.appearance.decals||[]){
    const img=read(d.imageUrl);
    if(!img)continue;
    const world=pt=>sprocketToGem(applyWorldTransform(pt,d.objectVuid,scene),atlas.scale);
    const center=world([0,0,0]);
    const axes=[[1,0,0],[0,1,0],[0,0,1]].map(v=>sub(world(v),center));
    const det=dot(axes[0],cross(axes[1],axes[2]));
    if(Math.abs(det)<1e-10)continue;
    const inv=axes.map((_,i)=>cross(axes[(i+1)%3],axes[(i+2)%3]).map(x=>x/det));
    const target={img,url:d.imageUrl,id:d.objectVuid,pixels:0};
    list.push(target);
    for(const p of atlas.panels){
      if(Math.abs(dot(p.normal,unit(axes[2])))<.15)continue;
      const corners=p.points.map(x=>sub(x,center));
      if(inv.some(a=>corners.every(x=>dot(a,x)>.501)||corners.every(x=>dot(a,x)<-.501)))continue;
      (p.decals ||= []).push({target,inv,center});
    }
  }
  return list;
}
function sample(map,u,v){
  return 4*((Math.floor((v-Math.floor(v))*map.height)%map.height)*map.width+Math.floor((u-Math.floor(u))*map.width)%map.width);
}
function bake(atlas,ir,src,read) {
  const {size,panels,scale,density}=atlas;
  const maps={diffuse:image(size),normal:image(size),specular:image(size)};
  const D=maps.diffuse.rgba,N=maps.normal.rgba,S=maps.specular.rgba;
  N.fill(Buffer.from([0,128,255,128]));D.fill(Buffer.from([50,50,48,255]));S.fill(Buffer.from([32,32,32,255]));
  const stats={size,texelsPerMeter:Math.round(density*scale),panels:panels.length,nodes:0,skippedNodes:0,heads:0,byStructure:{}};
  const decals=projections(ir,atlas,read,stats);
  const tiling=Math.max(.01,Number(ir.appearance.paintJobs[0]?.scale)||.5)/scale;
  for(const p of panels){
    const key=p.role+'_'+p.object;
    stats.byStructure[key]=(stats.byStructure[key]||0)+1;
    const abs=p.normal.map(Math.abs),axis=abs.indexOf(Math.max(...abs));
    const ax=axis===0?1:0,ay=axis===2?1:2;
    const r=p.rect;
    const poly=p.decals?p.points.map(pt=>[dot(pt,p.u)-p.a,dot(pt,p.v)-p.b]):null;
    for(let y=r.y;y<r.y+r.h;y++){
      const b=Math.max(0,Math.min(p.h,(y-p.y)/p.dy));
      for(let x=r.x;x<r.x+r.w;x++){
        const a=Math.max(0,Math.min(p.w,(x-p.x)/p.dx));
        const u=(p.origin[ax]+p.u[ax]*a+p.v[ax]*b)*tiling;
        const v=-(p.origin[ay]+p.u[ay]*a+p.v[ay]*b)*tiling;
        const i=4*(y*size+x);
        D.writeUInt32LE(src.diffuse.rgba.readUInt32LE(sample(src.diffuse,u,v)),i);D[i+3]=255;
        S.writeUInt32LE(src.specular.rgba.readUInt32LE(sample(src.specular,u,v)),i);
        const q=sample(src.normal,u,v),nu=src.normal.rgba[q+3]/127.5-1,nv=src.normal.rgba[q+1]/127.5-1;
        normalAt(N,i,p.u[ax]*nu-p.u[ay]*nv,p.v[ax]*nu-p.v[ay]*nv);
        if(!p.decals)continue;
        let inside=false;
        for(let l=0,k=poly.length-1;l<poly.length;k=l++){
          const [u0,v0]=poly[k],[u1,v1]=poly[l];
          if((v0>b)!==(v1>b)&&a<(u1-u0)*(b-v0)/(v1-v0)+u0)inside=!inside;
        }
        if(!inside)continue;
        for(const {target,inv,center} of p.decals){
          const pt=p.origin.map((o,k)=>o+p.u[k]*a+p.v[k]*b-center[k]);
          const tx=.5+dot(pt,inv[0]),ty=.5-dot(pt,inv[1]);
          if(tx<0||tx>=1||ty<0||ty>=1||Math.abs(dot(pt,inv[2]))>.501)continue;
          const j=sample(target.img,tx,ty),s=target.img.rgba,mix=s[j+3]/255;
          if(!mix)continue;
          target.pixels++;
          for(let c=0;c<3;c++)D[i+c]=clamp(D[i+c]*(1-mix)+s[j+c]*mix);
        }
      }
    }
  }
  rivets(atlas,maps,stats);
  stats.decals=decals.map(({url,id,pixels})=>({url,id,pixels}));
  return {maps,stats};
}
module.exports={unwrap,bake,anchor};
