import {inventory} from './inventory.mjs'
// Conservative, offline-only terminal play for the whitelisted passive tables.
// No hidden cards, other agents' rankings, random draws, timestamps or outcomes.
import {legalMoves,classify} from './src/moves.js'
import {unbeatable} from './close.mjs'

const allowed=[[36,35,6],[49,48,9],[49,35,9],[49,48,6],[49,35,6],[36,48,9]]
const ids=[0,1,2]
const sum=a=>a.reduce((n,v)=>n+v,0)
const h=cards=>{
  const counts=Array(18).fill(0)
  for(const c of cards)counts[c.rank]++
  return counts
}
const boost=(t,g)=>t>=9000?g===6?4:2:1
const cap=x=>Math.min(x,32)

export function rankLimits(s,target){
  const {seat:i,landlord:l,heroes:g,memory:m,counts:n}=s,j=3-i-l
  if(!allowed[target]||!m||!m.played||!m.visible||i===l||s.turn>=395||s.forced||
      s.stashed||s.temporary?.length||s.hand.length!==n[i]||n.some(x=>x<1||x>32))return null
  const one=s.next===l?j:i
  if(!(s.next===l||s.next===j)||![l,one,3-one-l].every((k,r)=>g[k]===allowed[target][r]))return null
  if(s.hand.some(c=>c.rank<3||c.rank>17||c.virtual||c.wildSkill||c.as))return null
  const used=ids.map(k=>g[k]===48||g[k]===9?m.uses[k]:g[k]===49?n[l]+sum(m.played[l])-20:0)
  const maximum=ids.map(k=>g[k]===48?5:g[k]===9||g[k]===49?3:0)
  if(ids.some(k=>!Number.isInteger(used[k])||used[k]<0||used[k]>maximum[k]||
        g[k]===49&&used[k]%3!==0||sum(m.visible[k])>n[k]))return null
  const plus=ids.map(k=>maximum[k]-used[k])
  const own=h(s.hand)
  const pool=own.map((v,r)=>{
    if(r<3)return 0
    const added=ids.reduce((q,k)=>q+(r>=16||g[k]===49&&r!==15?0:used[k]),0)
    return (r>=16?1:4)+added-v-ids.reduce((q,k)=>q+m.played[k][r],0)
  })
  if(pool.some((v,r)=>v<m.visible[l][r]+m.visible[j][r]))return null
  const others=[l,j].map(k=>{
    const left=n[k]-sum(m.visible[k])
    const possible=pool.map((v,r)=>{
      const copies=r>=16||g[k]===49&&r!==15?0:used[k]
      const limit=(r>=16?1:4)+copies
      return Math.min(limit,left+m.visible[k][r],v-m.visible[3-i-k][r])
    })
    return {seat:k,n:n[k],possible}
  })
  if(others.some(({n,possible})=>sum(possible)<n))return null
  return inventory(s,{others,plus})
}

function possibleBombRate(rate,k,rankMax,extra,n){
  // Every non-rocket bomb consumes at least four cards of one rank.
  // A rocket consumes two cards which cannot be used in another bomb.
  const wild=+(rankMax[16]>0&&rankMax[17]>0&&n>=2)
  let groups=0
  for(let r=3;r<=15;r++){
    const additions=k===49&&r!==15?0:extra
    groups+=Math.floor((rankMax[r]+additions)/4)
  }
  const units=Math.min(wild+groups,Math.floor((n+extra+2*wild)/4))
  return cap(rate*boost(9000,k)**units)
}

export function upperRate(s,original,bounds){
  const {seat:i,landlord:l,memory:m,heroes:g}=s
  const direct=s.hand.length===original.cards.length
  const spring=m.plays[l]<=1?2:1
  let rate=cap(s.rate*boost(original.type,g[i])*spring)
  if(direct||rate===32)return rate
  const gone=new Set(original.cards.map(c=>c.id))
  const left=s.hand.filter(c=>!gone.has(c.id))
  if(left.length+gone.size!==s.hand.length)return 32
  rate=possibleBombRate(rate,g[i],h(left),bounds.plus[i],left.length)
  for(const {seat:k,n,possible} of bounds.others){
    rate=possibleBombRate(rate,g[k],possible,bounds.plus[k],n)
  }
  return rate
}

// Bound the weakest possible direct finish, even if several full-length
// combinations are legal. This uses the same move generator as the table.
function last(hand,g){
  if(!hand.length||!classify(hand))return 0
  const full=legalMoves(hand).filter(m=>m.type&&m.cards.length===hand.length)
  if(!full.length)return 0
  return Math.min(...full.map(m=>boost(m.type,g)))
}

function after(s,v){
  const gone=new Set(v.cards.map(c=>c.id))
  const left=s.hand.filter(c=>!gone.has(c.id))
  if(!left.length||left.length+v.cards.length!==s.hand.length)return 0
  const i=s.seat,g=s.heroes[i]
  if(g!==48||s.memory.plays[i]%2===0||s.memory.uses[i]>=5)return last(left,g)
  const options=[...new Set(left.map(c=>c.rank).filter(k=>k<16))]
  if(!options.length)return last(left,g)
  let min=4
  for(const rank of options){
    const drawn={id:90000+rank,rank,suit:1}
    min=Math.min(min,last([...left,drawn],g))
    if(!min)return 0
  }
  return min
}

// In direct-only mode insist on a strict gain over immediate settlement.
// In bounded mode we also admit a guaranteed win at the original public
// ceiling. An early return means that the unchanged policy keeps control.
export function secure(s,list,original,target,directOnly=true){
  if(!s||!list?.includes(original)||list.length<2||s.seat===s.landlord||s.hand.length>16||
     !Number.isInteger(s.rate)||s.rate<1||s.rate>32||!s.memory?.plays||!s.memory?.uses)return null
  const direct=original.cards.length===s.hand.length
  if(directOnly&&!direct)return null
  const bounds=rankLimits(s,target)
  if(!bounds)return null
  const old=upperRate(s,original,bounds)
  if(direct&&old===32)return null
  const hero=s.heroes[s.seat]
  const spring=s.memory.plays[s.landlord]===1?2:1
  let best=null
  for(const move of list){
    if(!move.type||move===original)continue
    const done=move.cards.length===s.hand.length
    if(!done&&!unbeatable(move,bounds.others))continue
    const lastStep=done?1:after(s,move)
    if(!lastStep)continue
    const guaranteed=cap(s.rate*boost(move.type,hero)*lastStep*spring)
    if(guaranteed<old||direct&&guaranteed===old)continue
    if(!best||guaranteed>best.guaranteed)best={move,guaranteed,old,direct}
  }
  return best
}
