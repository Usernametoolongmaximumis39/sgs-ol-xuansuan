// Stateless subset of the V4.2 public-count and retained-bomb experiments.
// Never store a deal in the worker. The next hand has to be a direct exit.
import {secure,rankLimits,upperRate} from './tight.mjs'
import {valid} from './guard.mjs'
import {legalMoves} from './src/moves.js'

const teams=[[36,35,6],[49,48,9],[49,35,9],[49,48,6],[49,35,6],[36,48,9]]
export function finish43(s,list,original){
  const i=s.seat,l=s.landlord
  if(i===l||list.length<2||s.hand.length>16||s.hand.length<2||!s.memory||s.turn%3!==(i-l+3)%3)return null
  const target=teams.findIndex(h=>h.every((k,j)=>s.heroes[(l+j)%3]===k))
  if(target<0||!valid(s,list,original,target))return null
  const known=secure(s,list,original,target,false)
  if(known)return {move:known.move,lo:known.guaranteed,kind:1}
  if(![1,3].includes(target)||i!==(l+1)%3||s.previous||s.rate>=32||
     ![31,32,4100].includes(original.type)||original.cards.length!==s.hand.length)return null
  const q=rankLimits(s,target)
  if(!q)return null
  const lo=Math.min(32,s.rate*2)
  if(lo<=upperRate(s,original,q))return null
  for(const v of list){
    if(![1,2].includes(v.type))continue
    const gone=new Set(v.cards.map(c=>c.id))
    const rest=s.hand.filter(c=>!gone.has(c.id))
    if(rest.length<3||rest[0].rank>=16||!rest.every(c=>c.rank===rest[0].rank))continue
    const draw=s.memory.plays[i]%2===1&&s.memory.uses[i]<5
    if(draw)rest.push({rank:rest[0].rank,suit:1,id:990000+rest[0].rank})
    const bomb=legalMoves(rest).find(m=>m.type===9000&&m.cards.length===rest.length)
    if(!bomb)continue
    // No other seat can finish on the lead or produce a bomb at least as high.
    // A single copy triggered by a pass cannot act again before our turn.
    if(q.others.every(({possible:a,n})=>n!==v.cards.length&&!(n>=2&&a[16]&&a[17])&&
       !a.slice(3,16).some((x,j)=>x>=n&&n>=4||x>rest.length||x===rest.length&&j+3>=bomb.rank)))
      return {move:v,lo,kind:2}
  }
  return null
}
