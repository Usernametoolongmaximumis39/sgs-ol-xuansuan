import { matrixEngine } from './matrix.js'
import { GLOBAL,LOCAL,FEATURES,RANKS } from './observation.js'

export function beliefModel(spec,simd=true) {
  if(spec.format!=='rank-evidence-v1'||spec.sizes.join()!==[GLOBAL,LOCAL,96,64,5].join())
    throw Error('无效的点数估计模型')
  const weights=new Float32Array(Uint8Array.from(atob(spec.parameters),c=>c.charCodeAt(0)).buffer)
  let cursor=0
  function layer(m,n,bias=true){
    const w=cursor
    cursor+=n*m
    const base=bias?weights.subarray(cursor,cursor+n):null
    if(bias)cursor+=n
    return {m,n,w,base}
  }
  const shared=layer(GLOBAL,96),rank=layer(LOCAL,96,false),hidden=layer(96,64),pool=layer(96,64,false),out=layer(64,5)
  if(cursor!==weights.length||!weights.every(Number.isFinite))throw Error('点数估计模型的权重不完整')
  const mat=matrixEngine(weights,simd)
  const x=new Float32Array(FEATURES),ctx=new Float32Array(96)
  const rows=Array.from({length:RANKS},()=>new Float32Array(96))
  const mean=new Float32Array(96),bias=new Float32Array(64),y=new Float32Array(64)
  return function run(feats){
    if(feats.length!==FEATURES)throw Error('点数证据维度错误')
    for(let i=0;i<FEATURES;i++)x[i]=feats[i]/16
    mat(ctx,x.subarray(0,GLOBAL),shared,shared.base,false)
    mean.fill(0)
    for(let r=0;r<RANKS;r++){
      const offset=GLOBAL+LOCAL*r
      mat(rows[r],x.subarray(offset,offset+LOCAL),rank,ctx)
      for(let i=0;i<96;i++)mean[i]+=rows[r][i]
    }
    for(let i=0;i<96;i++)mean[i]/=RANKS
    mat(bias,mean,pool,hidden.base,false)
    const result=new Float32Array(RANKS*5)
    for(let r=0;r<RANKS;r++){
      mat(y,rows[r],hidden,bias)
      for(let k=0;k<5;k++){
        let score=out.base[k]
        for(let i=0;i<64;i++)score+=y[i]*weights[out.w+5*i+k]
        result[5*r+k]=score
      }
    }
    return result
  }
}
