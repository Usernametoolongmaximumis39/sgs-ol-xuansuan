// Public context for P(rank multiplicity in the next seat | public evidence).
// The fields available here are exactly those in sight() or service.position().
// Integer features make synthetic data and CPU inference byte-identical.
export const GLOBAL=224,LOCAL=64,RANKS=15,FEATURES=GLOBAL+RANKS*LOCAL
export const WIDTH=48+FEATURES
const cap=n=>Math.max(0,Math.min(255,Math.round(n)))
const group=t=>t===1?0:t===2?1:t>=30&&t<=32?2:t>=9000?3:4
export function evidence(obs){
  const {seat,next,counts,landlord,previous,previousSeat,heroes,memory:m}=obs
  const others=[next,3-next-seat],order=[...others,seat]
  const own=new Uint8Array(18),unseen=new Uint8Array(18),missing=others.map(i=>counts[i])
  for(let r=3;r<=17;r++)unseen[r]=r>15?1:4
  for(const c of obs.hand){
    own[c.rank]++
    const rank=Math.floor(c.id/100)%100
    if(c.id%100===0&&rank>=3&&rank<=17&&unseen[rank])unseen[rank]--
  }
  let total=0
  for(let r=3;r<=17;r++){
    unseen[r]=Math.max(0,unseen[r]-Math.max(0,m.dead[r]))
    for(let j=0;j<2;j++){
      const k=m.visible[others[j]][r]
      missing[j]-=k;unseen[r]=Math.max(0,unseen[r]-k)
    }
    total+=unseen[r]
  }
  if(missing.some(k=>k<0))return
  const feats=new Uint8Array(FEATURES),slot=order.indexOf(landlord)
  feats[slot]=16
  feats[3]=cap(16*missing[0]/Math.max(1,missing[0]+missing[1]))
  feats[4]=cap(16*missing[1]/Math.max(1,missing[0]+missing[1]))
  feats[5]=cap(total*.5)
  feats[6]=cap(obs.turn*.5)
  feats[7]=cap(obs.round*2)
  feats[8]=cap(5*Math.log2(obs.rate||1))
  feats[9]=cap(8*(missing[0]+missing[1]-total))
  feats[10]=cap(8*(total-missing[0]-missing[1]))
  if(previous){
    feats[11+group(previous.type)]=16
    feats[16]=cap(previous.rank)
    feats[17+order.indexOf(previousSeat)]=16
  }
  for(let j=0;j<3;j++){
    const i=order[j],o=20+j*16
    feats[o]=cap(counts[i])
    feats[o+1]=cap(m.plays[i]*2)
    feats[o+2]=cap(m.beaten[i]*2)
    feats[o+3]=cap(m.uses[i]*4)
    feats[o+4]=cap(m.last[i]||0)
    feats[o+5]=cap(m.counters[i]*4)
    feats[o+6]=m.skipped[i]?16:0
    for(let k=1;k<=3;k++)feats[o+6+k]=cap(m.passes[i][k])
    feats[o+10]=counts[i]===1?16:0
    feats[o+11]=counts[i]===2?16:0
    feats[o+12]=counts[i]===3?16:0
    feats[o+13]=counts[i]===4?16:0
    feats[o+14]=cap((counts[i]-(missing[j]??counts[i]))*4)
    feats[70+j*50+heroes[i]]=16
  }
  for(let r=3;r<=17;r++){
    const o=GLOBAL+(r-3)*LOCAL
    feats[o+r-3]=16
    feats[o+15]=r
    feats[o+16]=cap(own[r]*8)
    feats[o+17]=cap(unseen[r]*8)
    feats[o+18]=cap(m.dead[r]*8)
    feats[o+19]=r===previous?.rank?16:0
    for(let j=0;j<2;j++){
      const a=o+20+j*22,i=others[j]
      feats[a]=cap(m.visible[i][r]*8)
      feats[a+1]=cap(m.played[i][r]*8)
      feats[a+2]=m.last[i]===r?16:0
      for(let k=1;k<=3;k++)feats[a+2+k]=m.passes[i][k]&&m.passes[i][k]<r?16:0
      feats[a+6]=cap((m.played[i][r-1]+(m.played[i][r+1]??0))*6)
      feats[a+7]=cap((m.visible[i][r-1]+(m.visible[i][r+1]??0))*6)
    }
  }
  const {log}=m
  let type=0,last=0,speaker=-1,passes=0
  for(let p=0;p<log.length;p+=4){
    const i=log[p],t=log[p+1],r=log[p+2],j=order.indexOf(i)
    const age=(log.length-p)/4,recency=cap(16/(1+age/8))
    if(!t){
      const k=group(type)
      if(j<2&&type&&k<3){
        const ally=speaker!==landlord&&i!==landlord
        for(let rank=last+1;rank<=17;rank++){
          const o=GLOBAL+(rank-3)*LOCAL+20+j*22+8+(ally?3:0)+k
          feats[o]=Math.max(feats[o],recency)
          if(!ally)feats[o+6]=16
        }
      }
      if(++passes>=2)type=0
      continue
    }
    const kind=group(t),open=!type||i===speaker||kind!==group(type)&&kind!==3
    if(j<2&&kind<3){
      for(let rank=3;rank<=17;rank++){
        const o=GLOBAL+(rank-3)*LOCAL+20+j*22
        if(rank<r&&(open||rank>last)){
          const a=o+(open?17:19)+(kind===0?0:1)
          feats[a]=Math.max(feats[a],recency)
        }
        if(rank===r)feats[o+21]=Math.max(feats[o+21],recency)
      }
    }
    type=t;last=r;passes=0;speaker=i
  }
  return {feats,others,unseen,missing,total}
}
