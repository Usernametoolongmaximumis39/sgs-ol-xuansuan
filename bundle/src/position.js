import {nominations} from './opportunities.js'
export function alternatives(s,p,base){
  const a=nominations(s,p,base)
  const opts=[]
  for(const e of a){
    if(opts.some(x=>x.choice.index===e.choice.index))continue
    const row=e.row.slice()
    const {memory:m,landlord:l,seat:i,counts:n,heroes:h}=s
    const j=i===l?s.next:3-i-l
    const desc=x=>{
      const hand=new Map()
      for(const c of s.hand)hand.set(c.rank,(hand.get(c.rank)||0)+1)
      const used=new Map()
      for(const c of x.cards)used.set(c.rank,(used.get(c.rank)||0)+1)
      let split=0,single=0,pair=0,triple=0,quad=0,low=18,high=0
      for(const [k,v] of hand){
        const r=v-(used.get(k)||0)
        if(r>0){
          split+=+(v===4&&v!==r)
          single+=+(r===1);pair+=+(r===2);triple+=+(r===3);quad+=+(r>=4)
          low=Math.min(low,k);high=Math.max(high,k)
        }
      }
      return [split,single,pair,triple,quad,low,high,+(x.type===4200),+(x.type===4100)]
    }
    row.push(...desc(p.ranked[0].move),...desc(e.choice.move))
    for(const k of [i,j,l])row.push(m.plays[k],m.beaten[k],m.last[k],m.passes[k][1],m.passes[k][2],m.uses[k])
    row.push(n[j],+(n[l]===1),+(n[j]===1),+(h[j]===6),+(h[j]===9),+(h[j]===37))
    if(row.length!==109||!row.every(Number.isFinite))throw Error('action features')
    opts.push({...e,row})
  }
  return opts
}
