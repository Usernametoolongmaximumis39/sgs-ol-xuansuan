// Additional public tactical features for the wider actor. No rollouts or
// guesses using the other seats' private hands are performed at inference.
export const WIDE_STATE=640, WIDE_ACTION=192
const key=t=>t===1?1:t===2?2:t>=30&&t<=32?3:t>=1000&&t<2000?4:
  t>=2000&&t<3000?5:t>=3000&&t<9000?6:t>=9000?7:0

// Summarise which patterns each seat has led and yielded to. Pass evidence
// goes stale as cards are gained, and is never treated as a hard constraint.
function recall({s,mem,seat,first,second}) {
  const rows=[0,1,2].map(()=>({
    lead:new Uint8Array(8),pass:new Float32Array(8),low:new Uint8Array(8),
    high:new Uint8Array(8),age:new Uint8Array(8),follow:new Uint8Array(8),
    lastSize:0,lastRank:0,followRank:0,highSingles:0
  }))
  const log=mem?.log||[]
  let owner=-1,passes=0,k=0,r=0
  for(let p=0;p<log.length;p+=4){
    const i=log[p],next=key(log[p+1])
    const a=rows[i]
    // Forced new leads can occur without two passes after a skill.
    if(!next){
      if(k){
        a.pass[k]=r;a.age[k]=Math.min(255,(log.length-p)/4)
      }
      if(++passes>=2)k=0
      continue
    }
    const open=!k||owner===i||k!==next&&next!==7
    k=next;r=log[p+2]
    if(open)a.lead[k]++
    else {a.follow[k]++;a.followRank=r}
    if(!a.low[k]||r<a.low[k])a.low[k]=r
    if(r>a.high[k])a.high[k]=r
    a.lastSize=log[p+3];a.lastRank=r
    if(k===1&&r>=14)a.highSingles++
    owner=i;passes=0
  }
  return rows
}

function enemyRow(ctx,j,bag){
  const {risk,counts}=ctx
  const more=new Float32Array(90),exact=new Float32Array(90)
  let bomb=1,poss=0
  for(let k=1;k<=4;k++){
    let none=1
    for(let r=17;r>=3;r--){
      const index=k*18+r
      more[index]=1-none
      exact[index]=bag[index]
      none*=1-bag[index]
      if(k===4&&counts[j]>=4){
        bomb*=1-bag[index]
        if(risk.unknown[r]>=4)poss++
      }
    }
  }
  const pairOfJokers=bag[34]*bag[35]
  const explos=1-bomb*(1-pairOfJokers)
  return {j,more,exact,explos,poss,pairOfJokers}
}

export function relations(ctx,g) {
  const {s,h,first,second,seat,mem,counts,risk,solo,depth,ally,enemy,team}=ctx
  const history=recall(ctx)
  const one=enemyRow(ctx,first,risk.one),two=enemyRow(ctx,second,risk.two)
  for(const [z,b] of [one,two].entries()){
    const start=384+80*z
    for(let r=3;r<=17;r++){
      const i=start+r-3
      g[i]=b.exact[18+r];g[i+15]=b.exact[36+r]
      g[i+30]=b.more[18+r];g[i+45]=b.more[36+r]
    }
    const p=start+60,rec=history[b.j]
    g[p]=b.explos;g[p+1]=b.pairOfJokers;g[p+2]=b.poss/6
    g[p+3]=rec.lastSize/6;g[p+4]=rec.lastRank/15;g[p+5]=rec.followRank/15
    g[p+6]=rec.highSingles/3;g[p+7]=(mem?.counters[b.j]||0)/3
    for(let k=1;k<=3;k++){
      g[p+7+k]=rec.lead[k]/3;g[p+10+k]=rec.follow[k]/3
      g[p+13+k]=rec.pass[k]/15;g[p+16+k]=rec.age[k]?1/rec.age[k]:0
    }
  }
  for(const [z,j] of [seat,first,second].entries()){
    const r=history[j],p=544+z*17
    for(let k=1;k<=7;k++){g[p-1+k]=r.low[k]/15;g[p+6+k]=r.high[k]/15}
    g[p+14]=+(j===s.landlord);g[p+15]=+(s.previousSeat===j);g[p+16]=+(counts[j]===Math.min(...counts))
  }
  for(let r=3;r<=17;r++){
    const index=595+r-3
    g[index]=+(h[r]===1);g[index+15]=+(h[r]>=2)
  }
  g[625]=+(s.previousSeat===first&&team);g[626]=+(s.previousSeat===first&&!team)
  g[627]=+(s.previousSeat===second&&team);g[628]=+(s.previousSeat===second&&!team)
  g[629]=+(enemy===1);g[630]=+(enemy===2);g[631]=+(ally===1);g[632]=+(ally===2)
  g[633]=+(depth<=2&&enemy<=2);g[634]=+(depth>3&&enemy<=2)
  g[635]=+(ally>0&&ally<counts[seat]);g[636]=+(depth===1&&!s.previous)
  g[637]=+(solo&&counts[first]<=3&&counts[second]<=3)
  g[638]=+(solo&&counts[first]>8&&counts[second]>8)
  g[639]=+(depth<=2&&!solo&&ally<=2)
  return {one,two,history}
}

function possible(ctx,b,t,r,n,bombSize) {
  const count=ctx.counts[b.j]
  if(t===9999||!t||count<n&&t<9000)return 0
  if(t===9000&&bombSize>4)return b.pairOfJokers
  const k=key(t)
  if(k<=3)return b.more[k*18+r]
  if(k===7||t>=4000)return 1-(1-b.more[72+r])*(1-b.pairOfJokers)
  const w=Math.floor(t/1000),len=t%100
  let none=1
  for(let end=r+1;end<=14;end++){
    let p=1
    for(let a=end;a>end-len&&p;a--)p*=b.exact[18*w+a]
    none*=1-p
  }
  return 1-none
}

export function interaction(ctx,rel,x,m,option) {
  const {s,first,second,risk,solo,depth,team,lead,counts,heroes,own,mem}=ctx
  if(option){
    if(!m)return
    const {j,k,c,p,skill}=m
    const i=j??ctx.seat
    x[128]=+(i===ctx.seat);x[129]=+(i===first);x[130]=+(i===second)
    x[131]=+(counts[i]<=2);x[132]=+(counts[i]>6)
    x[133]=+(s.previousSeat===i);x[134]=+(s.previousSeat===i&&team)
    x[135]=+(ctx.enemy<4);x[136]=+(ctx.ally>0&&ctx.ally<4)
    x[137]=+(c&&ctx.h[c.rank]===1||false)
    x[138]=c?risk.beat[18+c.rank]:0;x[139]=p?risk.beat[18+p.rank]:0
    x[140]=+(skill===44&&counts[i]<=2);x[141]=+(skill===44&&counts[i]>=8)
    if(skill)x[142+skill]=1
    return
  }
  const pass=!m.type,t=pass?s.previous.type:m.type,r=pass?s.previous.rank:m.rank
  const n=pass?s.previous.size??s.previous.cards?.length??0:m.cards.length
  const k=key(t)
  let danger=0,help=0,unable=1,runOut=0
  for(let index=0;index<=1;index++){
    const b=index===0?rel.one:rel.two
    const j=b.j,e=solo||j===s.landlord,other=pass&&j===s.previousSeat
    const rec=rel.history[j],offset=128+index*14
    const chance=other?0:possible(ctx,b,t,r,n,n)
    const can=other||t===9999?0:x[67]&&e?0:t===9000?chance:1-(1-chance)*(1-b.explos)
    const sameCount=counts[j]===n
    const last=sameCount?chance:counts[j]===2?b.pairOfJokers:counts[j]===4?b.explos:0
    const sidePass=+(rec.pass[k]>0&&rec.pass[k]<=r)
    x[offset]=chance;x[offset+1]=can;x[offset+2]=last;x[offset+3]=+sameCount
    x[offset+4]=sidePass;x[offset+5]=rec.age[k]?sidePass/rec.age[k]:0
    x[offset+6]=rec.pass[k]/15;x[offset+7]=rec.lead[k]/3;x[offset+8]=rec.follow[k]/3
    x[offset+9]=rec.low[k]/15;x[offset+10]=rec.high[k]/15
    x[offset+11]=+(counts[j]<n);x[offset+12]=+(e&&mem?.skipped[j]||false)
    x[offset+13]=+other
    if(e){
      danger=1-(1-danger)*(1-can)
      unable*=1-chance
      runOut=Math.max(runOut,last)
    }else help=last
  }
  x[156]=danger;x[157]=runOut;x[158]=help;x[159]=unable
  x[160]=+(pass&&team&&s.previousSeat===first);x[161]=+(pass&&team&&s.previousSeat===second)
  x[162]=+(pass&&!team&&s.previousSeat===first);x[163]=+(pass&&!team&&s.previousSeat===second)
  x[164]=x[42]*(1-danger);x[165]=x[43]*(1-danger)
  x[166]=+(s.previousSeat!=null&&heroes[s.previousSeat]===4&&!pass)
  x[167]=+(s.previousSeat!=null&&heroes[s.previousSeat]===15&&!pass)
  x[168]=+(s.previousSeat!=null&&heroes[s.previousSeat]===28&&!pass)
  x[169]=+(own===46&&!pass&&!lead)
  x[170]=+(own===23&&!pass&&!lead);x[171]=+(own===4&&!pass&&!lead)
  x[172]=+(own===32&&!pass);x[173]=+(own===9&&pass)
  x[174]=+(own===27&&pass);x[175]=+(own===5&&x[68]&&depth===2)
  let controls=0,weak=0,low=0,unpaired=0,singles=0,pairs=0,trips=0,smallest=18
  for(let i=3;i<=17;i++){
    const count=x[111+i-3]*2
    if(!count)continue
    smallest=Math.min(i,smallest)
    const pb=risk.beat[Math.min(count,4)*18+i]
    controls+=1-pb;weak+=pb
    if(i<=10)low+=pb
    if(count===1){singles++;unpaired+=pb}
    if(count===2)pairs+=pb
    if(count===3)trips+=pb
  }
  const remain=x[40]*6
  x[176]=controls/3;x[177]=weak/5;x[178]=low/4;x[179]=unpaired/3
  x[180]=pairs/3;x[181]=trips/2;x[182]=+(singles===0);x[183]=+(weak<1.1)
  x[184]=+(remain-controls<=1.05);x[185]=+(remain-controls<=.05)
  x[186]=+(smallest>=14);x[187]=+(smallest===15)
  x[188]=+(x[42]&&weak<.2);x[189]=+(x[42]&&unpaired>.6)
  x[190]=x[42]?runOut:0;x[191]=x[42]?help:0
}
