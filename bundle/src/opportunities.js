// All interventions are nominated from the public R24 ranking before seeing any continuation.
import {playSlot} from './slot.js'
import {canExit} from './think.js'
import {handTerms} from './observable.js'
export function nominations(s,prior,baseRate){
  const slot=playSlot(s),r=prior.ranked
  if(!slot||r.length<2||r.length>512||canExit(r.map(v=>v.move),s.hand.length))return []
  const {seat:i,landlord:l,next:j,counts:n,heroes:h,previous:p,rate}=s
  const k=3-i-j
  const mate=slot==='M14'
  const bombs=r.filter(a=>a.move.type>=9000&&!a.move.bluff)
  const pass=r.find(a=>!a.move.type),plain=r.find(a=>a.move.type&&a.move.type<9000&&!a.move.bluff)
  const out=[]
  function add(group,choice){
    if(!choice||choice.index===r[0].index||out.some(e=>e.choice.index===choice.index&&e.group===group))return
    const top=r[0]
    const clean=m=>[+!m.type,+(m.type>=9000),+(m.type===9999),+(m.type===1),+(m.type===2),
      m.cards.length,m.rank||0,+(m.skill>0),+(n[i]-m.cards.length<=2),+(n[i]-m.cards.length===1)]
    const row=[+(i===l),+(j===l),+mate,+!!p,n[i],n[j],n[k],n[l],n.reduce((a,b)=>a+b),
      p?.size||0,p?.rank||0,+(p?.type>=9000),rate,baseRate,Math.log2(rate),+(rate>=8),+(rate>=16),+(rate===32),
      Math.min(s.turn,200),prior.value,Math.min(r.length,200),Math.min(30,top.score-choice.score),
      top.probability,choice.probability,+!!bombs.length,+!!pass,+!!plain,
      ...clean(top.move),...clean(choice.move),...handTerms(s.hand),
      ...[6,9,14,18,27,37,48].map(x=>+(h[i]===x)),+(h[l]===6),+(h[l]===9),+(h[l]===37)]
    if(!row.every(Number.isFinite)||row.length!==67)throw Error('public features')
    out.push({group,choice,row:row.map(x=>Math.round(x*1e5)/1e5)})
  }
  // Risk cases include a voluntary bomb, a non-bomb response, a pass or a high-rate close.
  if(bombs.length||rate>=8){
    add(0,bombs[0]);add(0,plain);add(0,pass)
    if(!out.length&&rate>=8&&n[i]<=8)add(0,r[1])
  }
  if(mate&&pass&&plain)add(1,r[0].move.type?pass:plain)
  return out
}
