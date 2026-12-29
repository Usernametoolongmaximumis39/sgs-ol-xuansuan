// Optional public tightening. Retain the original upper bounds whenever the
// original-only retirement counts are unavailable. No identity or suit input.
export function inventory(s,bounds){
  if(!bounds)return null
  const i=s.seat,l=s.landlord,m=s.memory,g=s.heroes,n=s.counts
  if(m.dead?.length!==18)return bounds
  const sum=v=>v.reduce((a,b)=>a+b,0)
  const ranks=Array.from({length:15},(_,i)=>3+i)
  const printed=r=>r<16?4:1
  if(ranks.some(r=>!Number.isInteger(m.dead[r])||m.dead[r]<0||m.dead[r]>printed(r)))return bounds
  const original=r=>printed(r)-m.dead[r]
  const added=[0,1,2].map(k=>g[k]===49?n[l]+sum(m.played[l])-20:
    [9,48].includes(g[k])?m.uses[k]:0)
  const outstanding=sum(n)-sum(ranks.map(original))
  if(outstanding<0||outstanding>sum(added))return bounds
  const own=Array(18).fill(0)
  for(const c of s.hand)own[c.rank]++
  const visible=m.visible.map(h=>Array.from(h))
  if(g[l]===49)visible[l][15]=Math.max(visible[l][15],added[l]-m.played[l][15])
  const available=added.map((u,k)=>Math.min(u,outstanding))
  const minimum=(k,r)=>Math.max(0,(k===i?own[r]:visible[k][r])-
    (r>=16||g[k]===49&&r!==15?0:available[k]))
  const others=bounds.others.map(({seat:k,n,possible})=>{
    const j=3-i-k,free=n-sum(visible[k]),max=possible.slice()
    for(const r of ranks){
      const base=original(r),capacity=base-minimum(j,r)-minimum(i,r)
      const copies=r>=16||g[k]===49&&r!==15?0:available[k]
      const canCopy=g[k]===49||m.played[k][r]>0||capacity>0
      const pool=base+(r<16?outstanding:0)-own[r]-visible[j][r]
      max[r]=Math.min(max[r],free+visible[k][r],pool,capacity+(canCopy?copies:0))
    }
    return {seat:k,n,possible:max}
  })
  // Further tighten by the minimum each other seat must retain to accommodate
  // all physical cards. Distribute no speculative copies in that lower bound.
  if(others.some(({seat:k,n,possible:p})=>sum(p)<n||ranks.some(r=>p[r]<visible[k][r])))return bounds
  for(const v of others){
    const j=others.find(q=>q.seat!==v.seat)
    const floor=ranks.map(r=>Math.max(visible[v.seat][r],original(r)-own[r]-j.possible[r]))
    const free=v.n-sum(floor)
    if(free<0)return bounds
    for(const [z,r] of ranks.entries())v.possible[r]=Math.min(v.possible[r],free+floor[z])
  }
  if(others.some(({seat:k,n,possible:p})=>sum(p)<n||ranks.some(r=>p[r]<visible[k][r])))return bounds
  return {others,plus:bounds.plus}
}
