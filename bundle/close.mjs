// Two-turn certificates for the two passive lineups only. Neither hidden hands
// nor wall-clock timing, RNG and future draws are inputs to this module.
import {classify} from './src/moves.js'

export function tableGroup(s){
  const l=s.landlord,i=s.seat,j=3-i-l
  if(i===l||s.forced||s.temporary?.length||s.stashed||!s.memory||!s.heroes)return -1
  const one=s.next===l?j:i,two=3-l-one
  if(!(s.next===l||s.next===j))return -1
  const k=s.heroes[l]+','+s.heroes[one]+','+s.heroes[two]
  return k==='36,35,6'?0:k==='49,48,9'?1:-1
}
const counts=cards=>{
  const h=Array(18).fill(0)
  for(const c of cards)h[c.rank]++
  return h
}
const bonus=(v,own)=>v.type<9000?1:own===6?4:2

export function ceilings(s,group){
  const own=counts(s.hand)
  const gone=own.map((k,r)=>s.memory.played.reduce((n,row)=>n+row[r],k))
  const others=[]
  for(let i=0;i<3;i++)if(i!==s.seat){
    const n=s.counts[i],skill=s.heroes[i]
    const possible=Array(18).fill(0)
    for(let r=3;r<=17;r++){
      // A has no rank copies. B can introduce at most 5+3 copies and
      // three additional twos. Bounds ignore allocation whenever uncertain.
      const base=r>=16?1:4
      const extra=r>=16||!group?0:8+(r===15?3:0)
      const limit=r>=16?1:4+(skill===48?5:skill===9?3:skill===49&&r===15?3:0)
      possible[r]=Math.max(0,Math.min(n,limit,base+extra-gone[r]))
    }
    others.push({n,possible})
  }
  return others
}

export function unbeatable(v,bounds){
  if(!v.type)return false
  if(v.type===9999)return true
  const size=v.cards.length,r=v.rank,t=v.type
  for(const {n,possible:p} of bounds){
    if(n>=2&&p[16]&&p[17])return false
    for(let k=3;k<=15;k++){
      if(t===9000){
        if(p[k]>size||p[k]===size&&k>r)return false
      }else if(p[k]>=4)return false
    }
    if(t===9000)continue
    // A longer four-of-a-kind can beat a four with attachments even
    // when its main rank is lower. Any four was already excluded above.
    if(n<size||t===4100||t===4200)continue
    if(t===1||t===2||t>=30&&t<=32){
      const width=t>=30?3:t
      for(let k=r+1;k<=17;k++)if(p[k]>=width)return false
    }else if(t<1000||t>=4000||r<14)return false
  }
  return true
}

function finishFactor(hand,own){
  if(!hand.length)return 0
  const last=classify(hand)
  if(!last)return 0
  // Reward a final bomb only if the entire rest is necessarily that bomb.
  if(last.type===9999||last.type===9000&&hand.length<=5&&hand.every(c=>c.rank===hand[0].rank))return bonus(last,own)
  return 1
}
function afterFactor(s,v){
  const gone=new Set(v.cards.map(c=>c.id))
  const left=s.hand.filter(c=>!gone.has(c.id)),seat=s.seat,own=s.heroes[seat]
  if(left.length+v.cards.length!==s.hand.length||!left.length)return 0
  const draw=own===48&&s.memory.plays[seat]%2===1&&s.memory.uses[seat]<5
  const ranks=draw?[...new Set(left.map(c=>c.rank).filter(k=>k<16))]:[]
  if(!ranks.length)return finishFactor(left,own)
  let factor=Infinity
  // Require a legal one-move finish for EVERY matching draw.
  for(const rank of ranks){
    const hypothetical={rank,id:Number.MAX_SAFE_INTEGER-rank,suit:1}
    factor=Math.min(factor,finishFactor([...left,hypothetical],own))
    if(!factor)break
  }
  return factor
}

// Returns a public lower bound assuming the next free lead always takes a
// direct finish. That property also holds in all three frozen rule profiles.
export function certificate(s,list,original){
  const group=tableGroup(s)
  if(group<0||list.length<2||!list.includes(original)||s.turn>=390)return null
  const own=s.heroes[s.seat],current=s.rate
  const direct=original.cards.length===s.hand.length
  const prior=direct?Math.min(32,current*bonus(original,own)):0
  if(prior>=32)return null
  if(direct&&prior>=16&&s.memory.plays[s.landlord]===1)return null
  const bounds=ceilings(s,group)
  function assured(v){
    if(!v.type)return 0
    const k=bonus(v,own)
    if(v.cards.length===s.hand.length)return Math.min(32,current*k)
    if(!unbeatable(v,bounds))return 0
    const last=afterFactor(s,v)
    return last?Math.min(32,current*k*last):0
  }
  const originalBound=direct?prior:assured(original)
  if(originalBound===32)return null
  let best=originalBound,move=null
  for(const v of list){
    if(v===original||v.type===0)continue
    const rate=assured(v)
    if(rate>best){move=v;best=rate}
  }
  if(!move)return null
  return {move,originalBound,minRate:best,direct,group}
}
