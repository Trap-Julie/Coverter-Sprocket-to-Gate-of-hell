'use strict';
// DXT1 for opaque colour/specular, DXT5 for GEM tangent normals and cutouts.
// No per-pixel allocation in the compressor. Use the actual far endpoints of
// each block, so mixed colours do not turn into a black-to-white ramp.
function image(w,h=w) { return {width:w,height:h,rgba:Buffer.alloc(w*h*4)}; }
function half(src,normal) {
  const dst=image(Math.max(1,src.width>>1),Math.max(1,src.height>>1));
  const s=src.rgba,d=dst.rgba;
  for(let y=0;y<dst.height;y++) for(let x=0;x<dst.width;x++) {
    const a=8*(y*src.width+x),b=a+(src.width>1?4:0),c=a+(src.height>1?4*src.width:0),e=c+b-a;
    const i=4*(y*dst.width+x);
    for(let k=0;k<4;k++) d[i+k]=(s[a+k]+s[b+k]+s[c+k]+s[e+k]+2)>>2;
    if(normal) {
      const u=d[i+3]-127.5,v=d[i+1]-127.5,z=d[i+2]-127.5;
      const scale=127.5/Math.max(1,Math.sqrt(u*u+v*v+z*z));
      d[i+3]=Math.round(127.5+u*scale);d[i+1]=Math.round(127.5+v*scale);d[i+2]=Math.round(127.5+z*scale);
    }
  }
  return dst;
}
function rgb(s,i) {return ((s[i]>>3)<<11)|((s[i+1]>>2)<<5)|(s[i+2]>>3);}
function level(src,alpha) {
  const {width:w,height:h,rgba:s}=src;
  const buf=Buffer.alloc(Math.ceil(w/4)*Math.ceil(h/4)*(alpha?16:8));
  const idx=new Uint32Array(16),p=new Int32Array(12);
  let o=0;
  for(let y=0;y<h;y+=4) for(let x=0;x<w;x+=4) {
    let lo=255,hi=0,r0=255,r1=0,g0=255,g1=0,b0=255,b1=0;
    for(let j=0;j<16;j++) {
      const i=idx[j]=4*(Math.min(h-1,y+(j>>2))*w+Math.min(w-1,x+(j&3)));
      lo=Math.min(lo,s[i+3]);hi=Math.max(hi,s[i+3]);
      r0=Math.min(r0,s[i]);r1=Math.max(r1,s[i]);
      g0=Math.min(g0,s[i+1]);g1=Math.max(g1,s[i+1]);
      b0=Math.min(b0,s[i+2]);b1=Math.max(b1,s[i+2]);
    }
    if(alpha){
      buf[o++]=hi;buf[o++]=lo;
      for(let j=0;j<16;j+=8){
        let bits=0;
        if(hi>lo) for(let k=0;k<8;k++){
          const a=Math.round((hi-s[idx[j+k]+3])*7/(hi-lo));
          bits|=(a===0?0:a===7?1:a+1)<<(k*3);
        }
        buf.writeUIntLE(bits,o,3);o+=3;
      }
    }
    const ch=g1-g0>=Math.max(r1-r0,b1-b0)?1:b1-b0>r1-r0?2:0;
    let a=idx[0],b=a;
    for(let j=1;j<16;j++){
      if(s[idx[j]+ch]<s[a+ch])a=idx[j];
      if(s[idx[j]+ch]>s[b+ch])b=idx[j];
    }
    const ca=rgb(s,a),cb=rgb(s,b);
    let u=Math.max(ca,cb),v=Math.min(ca,cb);
    if(u===v){if(u===65535)v--;else u++;}
    buf.writeUInt16LE(u,o);buf.writeUInt16LE(v,o+2);
    for(let k=0;k<2;k++){
      const c=k?v:u;
      p[k*3]=Math.round((c>>11)*255/31);p[k*3+1]=Math.round(((c>>5)&63)*255/63);p[k*3+2]=Math.round((c&31)*255/31);
    }
    for(let k=0;k<3;k++){
      p[6+k]=(2*p[k]+p[k+3]+1)/3;p[9+k]=(p[k]+2*p[k+3]+1)/3;
    }
    let bits=0;
    for(let j=0;j<16;j++){
      let best=1e9,code=0;
      const i=idx[j];
      for(let k=0;k<4;k++){
        const r=s[i]-p[k*3],g=s[i+1]-p[k*3+1],b=s[i+2]-p[k*3+2];
        const e=r*r+g*g+b*b;
        if(e<best){best=e;code=k;}
      }
      bits|=code<<(j*2);
    }
    buf.writeUInt32LE(bits>>>0,o+4);o+=8;
  }
  return buf;
}
function encodeDDS(src,kind='opaque'){
  if(!src.width||!src.height||src.rgba.length!==4*src.width*src.height)throw Error('Invalid DDS dimensions');
  const normal=kind==='normal',alpha=normal||kind==='alpha';
  const levels=[],header=Buffer.alloc(128);
  for(let m=src;;m=half(m,normal)){
    levels.push(level(m,alpha));if(m.width===1&&m.height===1)break;
  }
  header.write('DDS ');header.write(alpha?'DXT5':'DXT1',84);
  for(const [k,v] of [[4,124],[8,0xa1007],[12,src.height],[16,src.width],[20,levels[0].length],[28,levels.length],[76,32],[80,4],[108,0x401008]])header.writeUInt32LE(v,k);
  return Buffer.concat([header,...levels]);
}
function normalAt(d,i,u,v) {
  const f=1/Math.sqrt(Math.max(1,u*u+v*v)); u*=f; v*=f;
  d[i]=0;d[i+1]=Math.round(127.5*(1+v));d[i+2]=Math.round(127.5*(1+Math.sqrt(Math.max(0,1-u*u-v*v))));
  d[i+3]=Math.round(127.5*(1+u));
}
function toGemNormal(src) {
  const d=image(src.width,src.height),s=src.rgba;
  let red=0,alpha=0,n=0;
  for(let i=0;i<s.length;i+=4*Math.max(1,Math.floor(s.length/16384))){red+=s[i];alpha+=s[i+3];n++;}
  // AssetStudio's packed Unity textures store X in A. Ordinary RGB normals use R.
  const x=red/n>240&&alpha/n<240?3:0;
  for(let i=0;i<s.length;i+=4)normalAt(d.rgba,i,s[i+x]/127.5-1,s[i+1]/127.5-1);
  return d;
}
module.exports={image,encodeDDS,toGemNormal,normalAt,half};
