// One instance per deal. Fail closed on missing inputs, non-canonical seating,
// stale counters or any mismatch with the six supported simulation rosters.


const integer=(n,max=400)=>Number.isInteger(n)&&n>=0&&n<=max
const triplet=v=>Array.isArray(v)&&v.length===3
const sum=v=>v.reduce((a,b)=>a+b,0)
const row=v=>v?.length===18&&Array.from(v).every((x,r)=>integer(x,54)&&(r>=3||x===0))
const groups=[[36,35,6],[49,48,9],[49,35,9],[49,48,6],[49,35,6],[36,48,9]]
export function valid(s,list,base,target){
  if(!s||!groups[target]||!integer(target,5)||!integer(s.landlord,2)||!integer(s.seat,2)||
     !integer(s.turn,394)||!s.turn||s.seat===s.landlord||s.next!==(s.seat+1)%3||
     s.forced||s.stashed||s.temporary?.length||!integer(s.rate,32)||s.rate<1||
     !Array.isArray(list)||list.length<1||!base||!list.includes(base)||
     !Array.isArray(s.hand)||s.hand.length>16||!s.hand.length)return false
  const {heroes:g,counts:n,memory:m,seat:i,landlord:l,previous:p}=s
  if(!m||![g,n,m.played,m.visible,m.uses,m.plays].every(triplet)||!row(m.dead)||
     !n.every(c=>integer(c,32)&&c)||s.hand.length!==n[i]||
     ![0,1,2].every(k=>g[(k+l)%3]===groups[target][k]))return false
  if(p&&(!integer(s.previousSeat,2)||s.previousSeat===i||!integer(p.score,1000000)||!p.score||
        !integer(p.size??p.cards?.length,32)||!(p.size??p.cards?.length)))return false
  if(!m.played.every(row)||!m.visible.every(row)||!m.uses.every(v=>integer(v))||
     !m.plays.every(v=>integer(v))||sum(m.plays)>s.turn||!m.plays[l]||sum(m.visible[i]))return false
  if(!Array.from(m.dead).every((v,r)=>v<=(r>=16?1:4)))return false
  const hand=new Map()
  for(const c of s.hand){
    if(!Number.isSafeInteger(c?.id)||hand.has(c.id)||!integer(c.rank,17)||c.rank<3||
       c.virtual||c.wildSkill||c.wild||c.as||c.sourceRank)return false
    hand.set(c.id,c.rank)
  }
  for(let k=0;k<3;k++){
    const initial=k===l?(g[l]===49?20:21):(g[l]===49?17:15)
    const extra=n[k]+sum(m.played[k])-initial
    if(sum(m.visible[k])>n[k]||m.plays[k]>sum(m.played[k])||extra<0)return false
    if(g[k]===49?extra!==0&&extra!==3:
       g[k]===48||g[k]===9?extra!==m.uses[k]||extra>(g[k]===48?5:3):extra!==0)return false
  }
  return list.every(v=>v&&integer(v.type,9999)&&!v.skill&&Array.isArray(v.cards)&&
    (!!v.type===!!v.cards.length)&&(p||v.type)&&v.cards.every(c=>hand.has(c?.id)&&hand.get(c.id)===c.rank)&&
    new Set(v.cards.map(c=>c.id)).size===v.cards.length)
}
