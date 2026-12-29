import binary from './mat-code.js'

let compiled
function kernel(){
  if(compiled===undefined){
    try {
      const bytes=Uint8Array.from(atob(binary),c=>c.charCodeAt(0))
      compiled=new WebAssembly.Module(bytes)
    }catch{compiled=null}
  }
  return compiled
}

// Input-major sparse matvec. Scalar and SIMD both use round-to-f32 after
// the product, then again after each addition. No GPU or external library.
export function matrixEngine(weights,simd=true){
  if(simd&&kernel()){
    const {mem,mat}=new WebAssembly.Instance(compiled).exports
    const p=weights.length,q=p+1024
    mem.grow(Math.max(0,Math.ceil((q+512)/16384)-1))
    const raw=new Float32Array(mem.buffer)
    raw.set(weights)
    // Memory is fixed after initialization. Layers share a result area.
    const views=[]
    return function layer(out,x,{m,n,w,base},bias=base,rectify=true){
      raw.set(x,p)
      raw.set(bias,q)
      mat(p*4,w*4,q*4,m,n*4,+rectify)
      out.set(views[n]??=raw.subarray(q,q+n))
    }
  }
  return function layer(out,x,{m,n,w,base},bias=base,rectify=true){
    out.set(bias)
    for(let i=0,k=w;i<m;i++,k+=n){
      const f=x[i]
      if(f===0)continue
      for(let j=0;j<n;j++)out[j]+=Math.fround(f*weights[k+j])
    }
    if(rectify)for(let j=0;j<n;j++)if(out[j]<0)out[j]=0
  }
}
