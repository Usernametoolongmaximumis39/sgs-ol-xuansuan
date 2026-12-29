// These functions take only the acting player's hand, public state and legal menu.
export function handTerms(hand){
  const a=Array(18).fill(0)
  for(const c of hand)a[c.rank]++
  const bins=[1,2,3,4].map(k=>a.filter(x=>x===k).length)
  const rocket=+(a[16]>0&&a[17]>0)
  return [...bins,rocket,a[15],a[16],a[17],a[14],a.slice(3,11).filter(x=>x===1).length]
}
