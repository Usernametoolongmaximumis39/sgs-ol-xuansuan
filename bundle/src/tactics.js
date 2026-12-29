// Third feature layout. The first 640 and 192 coordinates are deliberately
// untouched to allow lossless widening from a two-tower or pooled network.
import { publicDistribution } from './odds.js'
import { shortPlans } from './plan.js'

export const TACTICAL_STATE=896,TACTICAL_ACTION=256
const remainingKey=Array.from({length:15},(_,i)=>2*11**i)
const width=t=>t===1?1:t===2?2:t>=30&&t<=32?3:t>=4100&&t<=9000?4:0
const cap=(n,scale)=>Math.min(1,n/scale)
const missing=new Uint8Array(18)

function over(m,b,seatCount,runChance){
  if(m.type===9999)return 0
  const n=m.size??m.cards.length,w=width(m.type)
  if(m.type===9000)return n===4?b.higher[72+m.rank]:0
  if(seatCount<n)return 0
  if(!w)return runChance
  if(m.type===4100&&n>6||m.type===4200&&n>8)return 0
  return b.higher[18*w+m.rank]
}

function runEstimate(m,risk){
  if(width(m.type)||m.type>=9000)return 0
  const k=Math.floor(m.type/1000),n=m.type%100
  let pass=1
  for(let r=m.rank+1;r<=14;r++){
    let p=1
    for(let j=r;j>r-n&&p>0;j--)p*=risk[18*k+j]
    pass*=1-p
  }
  return 1-pass
}

// For a short line, only a lead with an ordinary body must be retained.
// Overlapping bombs/runs, special skills and later transfers are approximate.
function safety(ctx,d,m){
  if(m.type===9999)return 1
  const {solo,first,second,s,counts,risk}=ctx
  const b=solo?d.both:first===s.landlord?d.one:d.two
  let p
  if(width(m.type))p=over(m,b,solo?Math.max(counts[first],counts[second]):counts[s.landlord],0)
  else{
    const a=solo||first===s.landlord?over(m,d.one,counts[first],runEstimate(m,risk.one)):0
    const z=solo||second===s.landlord?over(m,d.two,counts[second],runEstimate(m,risk.two)):0
    p=1-(1-a)*(1-z)
  }
  return (1-p)*(1-(m.type===9000?b.rocket:b.bomb))
}

export function tacticContext(ctx,g,choices,option){
  const {h,first,second,risk,mem,counts,s,solo,depth}=ctx
  const known1=mem?.visible[first]??missing,known2=mem?.visible[second]??missing
  const d=publicDistribution(risk.unknown,known1,known2,counts[first],counts[second])
  const foe=solo?d.both:first===s.landlord?d.one:d.two
  let idx=640
  for(const t of [d.one,d.two,d.both]){
    for(let k=1;k<=4;k++)for(let r=2;r<=16;r++)g[idx++]=t.higher[k*18+r]
  }
  idx=820
  for(const t of [d.one,d.two,d.both]){
    g[idx++]=t.bomb;g[idx++]=t.rocket
    g[idx++]=t.higher[18+14];g[idx++]=t.higher[36+13]
  }
  g[832]=d.total/36;g[833]=d.freeA/15;g[834]=d.freeB/15;g[835]=d.delta/6
  g[836]=+(d.delta===0);g[837]=+(d.freeA===0);g[838]=+(d.freeB===0)
  let less=0,control=0
  for(let i=3;i<=17;i++){
    const j=839+i-3
    const known=solo?known1[i]+known2[i]:first===s.landlord?known1[i]:known2[i]
    g[j]=known/3
    if(h[i]){
      const p=foe.higher[Math.min(h[i],4)*18+i]
      g[j+15]=1-p;less+=p;control+=1-p
    }
  }
  g[869]=less/6;g[870]=control/4;g[871]=foe.bomb
  for(const c of s.hand){
    if(c.suit>=1&&c.suit<=4)g[871+c.suit]+=1/6
    if(c.rank>=14&&c.suit>=1&&c.suit<=4)g[875+c.suit]+=1/3
    if(c.dynamic||c.id%100)g[880]+=.25
    if(c.yiji)g[881]+=.25
  }
  g[882]=+(s.previous?.skill===29);g[883]=+(s.previous?.skill===24)
  g[884]=+!!mem?.skipped[first];g[885]=+!!mem?.skipped[second]
  let plans=null
  if(!ctx.wild&&!s.temporary?.length&&(s.hand.length<=13||depth<=3||ctx.lead&&!option)){
    const reuse=ctx.lead&&!option&&!s.forced
    plans=shortPlans(s.hand,m=>safety(ctx,d,m),reuse?choices:null)
    if(plans){
      g[886]=1;g[887]=Math.log1p(plans.count)/5
      g[888]=cap(plans.controls,4);g[889]=cap(plans.bombs,3)
      const two=depth===2?plans.pair(plans.root):null
      const three=depth===3?plans.triple(plans.root):null
      const plan=two??three
      if(plan){
        g[890]=plan.best;g[891]=plan.cover;g[892]=Math.log1p(plan.count)/5
        g[893]=+(plan.best>=.999);g[894]=+(plan.best>.6)
      }
    }
  }
  g[895]=+(ctx.lead&&ctx.ally>0&&ctx.ally<=2)
  return {d,foe,plans,solo,known1,known2}
}

function planRow(x,plans,t,score,leadChance){
  let key=0
  for(let i=0;i<15;i++)key+=x[111+i]*remainingKey[i]
  if(!key||key>plans.root)return
  const steps=Math.round(x[40]*6)
  const last=steps===1?plans.one.get(key):null
  const line=steps===2?plans.pair(key):steps===3?plans.triple(key):null
  x[216]=1
  if(last){
    x[217]=1;x[218]=last.safe;x[219]=+(last.type===t)
    x[220]=+(last.type===t&&last.score>score||last.type>=9000&&last.type>t)
    x[221]=+(last.type===1);x[222]=+(last.type===2)
    x[223]=+(last.type>=9000);x[224]=last.rank/17
    x[225]=leadChance
  }
  if(line){
    x[226]=1;x[227]=line.best;x[228]=line.cover;x[229]=Math.log1p(line.count)/5
    x[230]=+(line.best>=.999);x[231]=+(line.best>=.6);x[232]=line.best*leadChance
    x[233]=+(line.best*leadChance>=.999)
    x[234]=steps===2?line.best*leadChance:0
  }
  if(!t)return
  const ret=plans.recapture(key,t,score)
  x[235]=cap(ret.count,4);x[236]=+!!ret.high
  x[237]=ret.high?.safe||0;x[238]=(ret.high?.rank||0)/17
  x[239]=+!!ret.bomb;x[240]=ret.bomb?.safe||0;x[241]=+ret.closing
  x[242]=+(ret.closing&&x[237]>.9)
  x[243]=+(ret.high&&ret.high.safe>=.999||false)
}

export function tacticalAction(ctx,tactics,x,m,option){
  const {d,foe,plans,known1,known2}=tactics
  const {s,counts,first,second,solo,team,heroes}=ctx
  if(option){
    if(!m)return
    const r=m.c?.rank,k=m.skill
    const b=m.j===first?d.one:m.j===second?d.two:null
    if(b){
      x[192]=b.bomb;x[193]=b.rocket;x[194]=b.higher[18+14];x[195]=b.higher[36+13]
      x[196]=b.higher[54+2];x[197]=b.higher[72+2]
    }
    if(r){
      x[198]=foe.higher[18+r];x[199]=foe.higher[36+r]
      x[200]=foe.higher[54+r];x[201]=foe.higher[72+r]
      if(b){x[202]=b.higher[18+r];x[203]=b.higher[36+r]}
    }
    x[204]=+(k===1||k===8);x[205]=+(k===44)
    x[206]=+(s.previousSeat===m.j&&team);x[207]=+(ctx.lead&&ctx.depth<=3)
    if(plans&&r&&(k===1||k===8||k===7))planRow(x,plans,0,0,1)
    return
  }
  const pass=!m.type,current=pass?s.previous:m,t=current.type,r=current.rank
  const n=current.size??current.cards.length,w=width(t)
  const lock=!!x[67],bomb=t>=9000
  let canBeat=0,allyBeat=0,danger=0,help=0
  for(let i=0;i<2;i++){
    const j=i?second:first,b=i?d.two:d.one,enemy=solo||j===s.landlord
    const after=i?142:128,o=192+12*i,known=i?known2:known1
    const waiting=pass&&j===s.previousSeat
    const blocked=t===9999||waiting||lock&&enemy||ctx.mem?.skipped[j]
    const p=blocked?0:over(current,b,counts[j],x[after])
    const chance=blocked?0:1-(1-p)*(1-(bomb?b.rocket:b.bomb))
    const finish=blocked?0:counts[j]===n?Math.max(p,n===2?b.rocket:0):
      counts[j]===2?b.rocket:counts[j]===4?b.higher[72+(bomb?r:2)]:0
    const ability=heroes[j]
    x[o]=p;x[o+1]=chance;x[o+2]=finish;x[o+3]=+(p<.001)
    x[o+4]=+(p>.999);x[o+5]=+!!blocked;x[o+6]=+(known[r]>=w&&!!w)
    x[o+7]=+(counts[j]===n&&p>.85);x[o+8]=+(ability===24&&t<=32&&counts[j]>=n)
    x[o+9]=+(ability===21&&t===1&&r<14||ability===34&&t===2&&r<14)
    x[o+10]=+(enemy&&counts[j]<=2&&chance>.8)
    x[o+11]=+(enemy&&counts[j]===n&&p>.01)
    if(enemy){
      canBeat=1-(1-canBeat)*(1-chance)
      danger=Math.max(danger,finish)
    }else{allyBeat=chance;help=finish}
  }
  const safe=pass?+(team&&s.previousSeat===first):
    lock?1:solo&&w&&!ctx.mem?.skipped[first]&&!ctx.mem?.skipped[second]?
    (1-over(m,foe,Math.max(counts[first],counts[second]),0))*(1-(bomb?foe.rocket:foe.bomb)):1-canBeat
  if(plans&&!m.bluff)planRow(x,plans,t,current.score??r,safe)
  x[244]=safe;x[245]=+(safe>.999);x[246]=+(safe<.001)
  x[247]=allyBeat;x[248]=help;x[249]=danger;x[250]=safe*help
  x[251]=safe*x[42];x[252]=safe*x[43];x[253]=safe*x[44]
  x[254]=+(safe>.95&&x[42]>.5);x[255]=+(danger>.01&&x[42]>.5)
}
