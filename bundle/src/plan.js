import { legalMoves } from './moves.js'

// Enumerate short plans on the acting hand. This considers plain melds only.
// A line assumes the player can retain the lead; a low score is not a proof
// that no tactic exists. Draws, responses and active skills are decided later.
// Base 11 leaves a gap between valid digits (0..5) and a borrowed digit (6..10)
// and 11^15 is within the integer precision of doubles.
const unit=Array.from({length:18},(_,r)=>r>=3?11**(r-3):0)
export function handKey(h){
  let id=0
  for(let i=3;i<=17;i++){
    if(h[i]>5||h[i]<0)return -1
    id+=h[i]*unit[i]
  }
  return id
}
function fits(key,pattern){
  if(pattern.id>key)return false
  for(let i=0;i<pattern.ranks.length;i++){
    const r=pattern.ranks[i]
    if(Math.floor(key/unit[r])%11<pattern.need[i])return false
  }
  return true
}
function make(m,safety){
  const ranks=[],need=[]
  let id=0
  for(const c of m.cards){
    const r=c.rank
    id+=unit[r]
    const i=ranks.indexOf(r)
    if(i<0){ranks.push(r);need.push(1)}
    else need[i]++
  }
  return {id,ranks,need,n:m.cards.length,type:m.type,rank:m.rank,score:m.score,safe:safety(m)}
}

export function shortPlans(hand,safety,precomputed=null){
  if(!hand.length||hand.length>20)return null
  const counts=new Uint8Array(18)
  for(const c of hand){
    if(c.wildSkill||c.wild||c.virtual||++counts[c.rank]>5)return null
  }
  const root=handKey(counts)
  const actions=precomputed??legalMoves(hand)
  if(actions.length>260)return null
  const one=new Map(),two=new Map(),three=new Map(),map=new Map(),bombs=[]
  let controls=0
  for(const m of actions){
    if(!m.type||m.skill)continue
    const node=make(m,safety)
    const other=one.get(node.id)
    if(other&&other.safe>=node.safe)continue
    one.set(node.id,node)
  }
  const bank=Array.from(one.values())
  for(const m of bank){
    if(m.safe>=.995)controls++
    if(m.type>=9000)bombs.push(m)
    else{
      let a=map.get(m.type)
      if(!a)map.set(m.type,a=[])
      a.push(m)
    }
  }
  function available(key){
    if(key<=0||key>root)return false
    for(let r=3;key&&r<=17;r++){
      if(key%11>counts[r])return false
      key=Math.floor(key/11)
    }
    return true
  }
  function pair(key){
    let x=two.get(key)
    if(x!==undefined)return x
    if(!available(key))return null
    let best=-1,count=0,cover=0
    for(const m of bank){
      if(m.id>=key)continue
      const z=one.get(key-m.id)
      if(!z)continue
      // No false matches by carrying. The two counts at each rank sum
      // to at most ten, which is strictly smaller than the radix.
      count++
      best=Math.max(best,m.safe)
      cover=Math.max(cover,m.safe*z.safe)
    }
    x=count?{best,count,cover}:null
    two.set(key,x)
    return x
  }
  function triple(key){
    // Keep work deterministic even in an unusually rich opening. No clocks
    // or load-dependent limits. Longer hands still receive two-play plans.
    if(bank.length>56||hand.length>14)return null
    let x=three.get(key)
    if(x!==undefined)return x
    if(!available(key))return null
    let best=-1,count=0,cover=0
    for(const m of bank){
      if(!fits(key,m)||m.id===key)continue
      const next=pair(key-m.id)
      if(!next)continue
      count+=next.count
      best=Math.max(best,m.safe*next.best)
      cover=Math.max(cover,m.safe*next.cover)
    }
    x=count?{best,count,cover}:null
    three.set(key,x)
    return x
  }
  function recapture(key,t,score){
    let high=null,bomb=null,closing=false,count=0
    const options=map.get(t)
    if(options)for(const m of options){
      if(m.score<=score||!fits(key,m))continue
      if(!high||high.score<m.score)high=m
      if(key===m.id||one.has(key-m.id))closing=true
      count++
    }
    for(const m of bombs){
      if(t>m.type||(t===m.type&&m.score<=score)||!fits(key,m))continue
      if(!bomb||bomb.safe<m.safe)bomb=m
      if(key===m.id||one.has(key-m.id))closing=true
    }
    return {count,high,bomb,closing}
  }
  return {root,one,pair,triple,recapture,count:bank.length,controls,bombs:bombs.length}
}
