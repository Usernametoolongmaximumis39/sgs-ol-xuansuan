// Condition independent rank likelihood corrections on the exact number of
// unseen cards in the next seat. k-of-m has multiplicity choose(m,k).
// A zero residual recovers an ordinary uniform deal, including pair/bomb odds.
import { mix } from './mix.js'
import { evidence } from './observation.js'
const comb=[[1],[1,1],[1,2,1],[1,3,3,1],[1,4,6,4,1]]
const restrict=x=>Math.max(-8,Math.min(8,x))
function addRank(tail,weight){
  const result=new Float64Array(tail.length+weight.length-1)
  for(let j=0;j<tail.length;j++)for(let k=0;k<weight.length;k++)result[j+k]+=tail[j]*weight[k]
  return result
}
const term=(row,index)=>index>=0&&index<row.length?row[index]:0
export function posterior(counts,slots,corrections,scale=1){
  if(counts.length!==15||!Number.isInteger(slots)||slots<0||!Number.isFinite(scale))throw Error('分牌参数无效')
  const weights=Array(15),suffix=Array(16),flat=Array(16)
  suffix[15]=flat[15]=Float64Array.of(1)
  for(let j=14;j>=0;j--){
    const m=counts[j]
    if(!comb[m])throw Error('未知牌超过标准牌堆')
    const scores=Array.from(comb[m],(_,k)=>corrections[j*5+k])
    const max=Math.max(...scores)
    const w=comb[m].map((v,k)=>v*Math.exp(restrict(scale*(scores[k]-max))))
    weights[j]=w
    suffix[j]=addRank(suffix[j+1],w)
    flat[j]=addRank(flat[j+1],comb[m])
  }
  const z=suffix[0][slots]
  if(!(z>0&&Number.isFinite(z)))throw Error('无法按余牌数分配')
  function marginals(){
    const result=new Float64Array(75)
    let prev=Float64Array.of(1)
    for(let j=0;j<15;j++){
      const w=weights[j],tail=suffix[j+1]
      for(let k=0;k<w.length;k++){
        let sum=0
        for(let a=0;a<prev.length;a++)sum+=prev[a]*term(tail,slots-a-k)
        result[j*5+k]=sum*w[k]/z
      }
      prev=addRank(prev,w)
    }
    return result
  }
  function nll(target){
    let loss=Math.log(z),sum=0
    for(let j=0;j<15;j++){
      const k=target[j]
      if(!weights[j][k])throw Error('标签超出该点数总张数')
      sum+=k;loss-=Math.log(weights[j][k])
    }
    if(sum!==slots)throw Error('标签张数不符')
    return loss
  }
  // Couple to an existing uniformly dealt world. Its randomized conditional
  // CDF is uniform even when the next rank has only one possible split.
  function sample(before,seed){
    const result=new Uint8Array(15)
    let a=slots,b=slots
    for(let j=0;j<15;j++){
      const m=counts[j],w=weights[j],k=before[j]
      if(!m)continue
      const source=flat[j+1],tail=suffix[j+1]
      let quantile=0
      for(let i=0;i<k;i++)quantile+=comb[m][i]*term(source,a-i)
      const interval=comb[m][k]*term(source,a-k)
      if(!(interval>0))throw Error('原分配张数超出范围')
      quantile+=interval*((mix(seed^Math.imul(0x40171ca3,j+1))+.5)/4294967296)
      let x=quantile/flat[j][a]*suffix[j][b]
      a-=k
      let i=Math.max(0,b-tail.length+1)
      for(;i<Math.min(b,m);i++){
        x-=w[i]*term(tail,b-i)
        if(x<0)break
      }
      result[j]=i
      b-=i
    }
    if(a||b)throw Error('抽样遗漏余牌')
    return result
  }
  return {marginals,nll,sample}
}

export function condition(obs,model,scale=1){
  const v=evidence(obs)
  if(!model||!scale||!v||v.total!==v.missing[0]+v.missing[1]||v.missing.some(k=>!k))return
  const {others,missing,unseen}=v
  const law=posterior(unseen.subarray(3),missing[0],model(v.feats),scale)
  return (world,seed)=>{
    const bag=Array.from({length:15},()=>[[],[]]),base=new Uint8Array(15)
    const hands=world.live.map(h=>h.slice())
    for(let j=0;j<2;j++){
      const i=others[j],known=obs.memory.visible[i].slice(),row=[]
      for(const c of world.live[i]){
        if(known[c.rank]>0){known[c.rank]--;row.push(c)}
        else{
          if(j===0)base[c.rank-3]++
          bag[c.rank-3][j].push(c)
        }
      }
      if(known.some(Boolean))return world
      hands[i]=row
    }
    if(bag.some(([a,b],j)=>a.length+b.length!==unseen[j+3]))return world
    const after=law.sample(base,seed)
    if(base.every((k,j)=>k===after[j]))return world
    for(let j=0;j<15;j++){
      const [a,b]=bag[j]
      // The base shuffle is uniform within each rank. Preserve overlap.
      const cards=a.concat(b)
      hands[others[0]].push(...cards.slice(0,after[j]))
      hands[others[1]].push(...cards.slice(after[j]))
    }
    for(const i of others)hands[i].sort(sortCards)
    return {...world,live:hands}
  }
}
import { sortCards } from './generals.js'
