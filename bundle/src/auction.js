import { bidFeatures,auctionWidth } from './bid-features.js'
import { roster } from './generals.js'

const valid=p=>Number.isFinite(p)&&p>=0&&p<=1
function decode(spec) {
  if(spec?.format!=='sgddz-opening-1'||spec?.activation!=='silu'||spec.shape?.join()!=='128,160,64,3')throw Error('开局模型格式错误')
  const bytes=Uint8Array.from(atob(spec.parameters),c=>c.charCodeAt(0))
  if(bytes.length!==4*(129*160+161*64+65*3))throw Error('开局网络长度有误')
  const view=new DataView(bytes.buffer)
  const params=Float32Array.from({length:bytes.length/4},(_,i)=>view.getFloat32(i*4,true))
  if(!params.every(Number.isFinite))throw Error('开局网络参数异常')
  const layers=[]
  let k=0
  for(let l=1;l<spec.shape.length;l++){
    const input=spec.shape[l-1],out=spec.shape[l]
    const w=params.subarray(k,k+=input*out),b=params.subarray(k,k+=out)
    layers.push({input,out,w,b})
  }
  return layers
}
export function createOpening(spec,settings=spec?.settings??{}){
  const layers=decode(spec)
  const {lordWeight=1/3,call=0,grab=0}=settings
  if(!valid(lordWeight)||!Number.isFinite(call)||!Number.isFinite(grab))throw Error('开局配置无效')
  const scores=new Map()
  for(const g of roster){
    const entry=spec.generals?.[g.skill],p=entry?.p
    if(!(entry?.n>0)||!Array.isArray(p)||p.length!==3||!p.every(valid))throw Error('武将估计缺失')
    scores.set(g.id,p[0]*lordWeight+(p[1]+p[2])*(1-lordWeight)/2)
  }
  function rank({candidates}){
    if(!Array.isArray(candidates)||!candidates.length||new Set(candidates).size!==candidates.length||
      candidates.some(id=>!scores.has(id)))throw Error('武将候选有误')
    return candidates.map(id=>({id,score:scores.get(id)})).sort((a,b)=>b.score-a.score)
  }
  function assess({general,hand}){
    const x=bidFeatures({general,hand})
    let h=Float64Array.from(x,v=>v/32)
    if(h.length!==auctionWidth)throw Error('开局输入长度有误')
    for(const {input,out,w,b} of layers){
      const next=new Float64Array(out)
      for(let i=0,k=0;i<out;i++){
        let v=b[i]
        for(let j=0;j<input;j++)v+=w[k++]*h[j]
        next[i]=(out===3?1:v)/(1+Math.exp(-v))
      }
      h=next
    }
    const [lord,after,before]=h
    const farmer=(after+before)/2,gap=lord-farmer
    return {lord,after,before,farmer,gap}
  }
  function decide(prompt){
    const p=assess(prompt),threshold=prompt.grab?grab:call
    return {...p,threshold,yes:p.gap>threshold}
  }
  return {rank,assess,decide,pickGeneral:q=>rank(q)[0].id,bid:q=>decide(q).yes}
}
