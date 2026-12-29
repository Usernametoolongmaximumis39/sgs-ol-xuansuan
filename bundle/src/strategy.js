import { shedCount } from './finish.js'
import { usesLeft } from './sight.js'
import { relations, interaction, WIDE_STATE, WIDE_ACTION } from './relations.js'
import { TACTICAL_STATE, TACTICAL_ACTION, tacticContext, tacticalAction } from './tactics.js'

// Fixed feature layout for the v2 neural actor. The state and action tensors
// are shared by the CPU evaluator, rollout workers and training code.
export const STATE=384, ACTION=128
const kinds=[0,1,2,30,31,32,1000,2000,3000,3100,3200,4100,4200,9000,9999]
const kind=t=>kinds.indexOf(t>=1000&&t<4000?t-t%100:t)
const skillMoves=[5,13,18,21,24,29,34]
const skills=[1,3,7,8,10,20,22,25,37,38,42,44,47]
const empty=new Uint8Array(18)

// Unknown rank counts are approximations when a skill has introduced copies
// or changed faces. Never replace those estimates with the simulator truth.
function threats(s,first,second) {
  const {seat,landlord,counts,memory}=s
  const seen=memory?.visible||[empty,empty,empty]
  const unknown=new Int8Array(18)
  for(let r=3;r<=17;r++)unknown[r]=(r>15?1:4)-(memory?.dead[r]||0)
  for(const c of s.hand)if(c.id%100===0)unknown[Math.floor(c.id/100)%100]--
  const pool=unknown.slice()
  let left=0
  for(let r=3;r<=17;r++){
    pool[r]=Math.max(0,pool[r]-seen[first][r]-seen[second][r]);left+=pool[r]
  }
  // For one seat, probability of at least k matches to a given rank, using
  // its relative hand size for the unknown part of the deal.
  function seatRisk(j) {
    const risk=new Float32Array(90)
    const known=seen[j]
    let n=counts[j]
    for(let r=3;r<=17;r++)n-=known[r]
    const p=Math.max(0,Math.min(1,n/Math.max(1,left)))
    const q=1-p
    for(let r=3;r<=17;r++){
      const x=pool[r], a=known[r]
      const z=q**x, one=x>0?x*p*q**(x-1):0
      const two=x>=2?(x*(x-1)/2)*p*p*q**(x-2):0
      for(let k=1;k<=4;k++){
        const m=k-a
        risk[18*k+r]=m<=0?1:m>x||m>n?0:m===1?1-z:m===2?1-z-one:m===3?1-z-one-two:p**4
      }
    }
    return risk
  }
  const one=seatRisk(first), two=seatRisk(second)
  const both=seat===landlord
  const foe1=both||first===landlord, foe2=both||second===landlord
  const beat=new Float32Array(90)
  const power=new Float32Array(90)
  for(let k=1;k<=4;k++){
    let none1=1,none2=1, higher=0
    for(let r=17;r>=3;r--){
      const index=k*18+r
      beat[index]=1-(foe1?none1:1)*(foe2?none2:1)
      if(k===1&&both&&higher)beat[index]=1
      power[index]=higher
      none1*=1-one[index];none2*=1-two[index]
      higher+=k===1?Math.max(0,unknown[r]):Number(unknown[r]>=k)
    }
  }
  let bombRisk=0
  for(const [j,risks] of [[first,one],[second,two]]){
    if(!both&&j!==landlord)continue
    let safe=1-risks[34]*risks[35]
    if(counts[j]>=4)for(let r=3;r<=15;r++)safe*=1-risks[72+r]
    bombRisk=1-(1-bombRisk)*safe
  }
  return {unknown,beat,power,bombRisk,one,two}
}

function shape(h){
  let singles=0, low=0,pairs=0,triples=0,bombs=0,royal=0,smallPairs=0,top=0
  for(let r=3;r<=17;r++){
    const x=h[r]
    if(!x)continue
    if(x===1){singles++;if(r<=10)low++}
    else if(x===2){pairs++;if(r<=10)smallPairs++}
    else if(x===3)triples++
    else bombs++
    if(r>=14)royal+=(r-13)*x
    top=r
  }
  return {singles,low,pairs,triples,bombs,royal,smallPairs,top}
}

function context(s,option,wide=false,tactical=false) {
  const {seat,landlord,counts,previous,previousSeat,hand,memory:mem}=s
  const first=s.next??(seat+1)%3,second=3-first-seat
  const solo=landlord===seat, nextAlly=!solo&&first!==landlord
  const partner=solo?-1:nextAlly?first:second
  const ally=solo?0:counts[partner]
  const enemy=solo?Math.min(counts[first],counts[second]):counts[landlord]
  const team=previousSeat===partner
  const lead=!previous?.type
  const heroes=s.heroes||[0,0,0], own=heroes[seat]
  const used=mem?.uses||empty, active=usesLeft(own,used[seat])>0
  const h=new Uint8Array(18)
  let wild=false,size=0
  for(const c of hand){
    if(s.temporary?.includes(c.id))continue
    if(c.wildSkill||c.wild)wild=true
    else h[c.rank]++
    size++
  }
  const before=shape(h), depth=shedCount(h,wild)
  const risk=threats(s,first,second)
  const g=new Float32Array(tactical?TACTICAL_STATE:wide?WIDE_STATE:STATE)
  g[0]=1;g[1]=+solo;g[2]=+lead;g[3]=+team;g[4]=+nextAlly;g[5]=+(previousSeat===first)
  g[6]=+(previousSeat===second);g[7]=+option
  g[8]=(s.turn||0)/40;g[9]=(s.round||0)/12;g[10]=+(s.forced||false)
  g[11]=(s.stashed||0)/3;g[12]=s.temporary?.length||0
  g[13]=ally/12;g[14]=enemy/12;g[15]=+(enemy<=3)
  for(const [slot,j] of [seat,first,second].entries()){
    const n=counts[j],idx=16+slot*12
    g[idx]=n/15;g[idx+1]=+(n<=3);g[idx+2]=+(n<=6)
    if(n>0&&n<=8)g[idx+2+n]=1
    g[idx+11]=+(n>12)
    const k=heroes[j]
    if(k)g[208+slot*50+k]=1
    const b=181+slot*9
    g[b]=(used[j]||0)/3;g[b+1]=Math.min(3,usesLeft(k,used[j]))/3
    if(mem){
      g[b+2]=mem.plays[j]/6;g[b+3]=mem.beaten[j]/4;g[b+4]=mem.last[j]/15
      g[b+5]=mem.passes[j][1]/15;g[b+6]=mem.passes[j][2]/15
      g[b+7]=mem.passes[j][3]/15;g[b+8]=+mem.skipped[j]
    }
  }
  g[52+kind(previous?.type||0)]=1
  g[67]=(previous?.rank||0)/15;g[68]=(previous?.size??previous?.cards?.length??0)/6
  g[69]=depth/6;g[70]=+(depth===1);g[71]=+(depth===2);g[72]=+(depth===3)
  g[73]=before.singles/5;g[74]=before.low/4;g[75]=before.pairs/4;g[76]=before.smallPairs/3
  g[77]=before.triples/2;g[78]=before.bombs;g[79]=before.top/17;g[80]=before.royal/10
  g[81]=h[14]/2;g[82]=h[15]/2;g[83]=h[16];g[84]=h[17];g[85]=h[16]*h[17]
  g[86]=+wild;g[87]=risk.bombRisk;g[88]=+active
  let sure=0,near=0
  for(let r=3;r<=17;r++){
    const x=h[r],i=r-3
    if(x&&risk.beat[r+18]<0.01)sure+=x
    if(x>=2&&risk.beat[r+36]<0.15)near++
    g[91+i]=x/2;g[106+i]=risk.unknown[r]/3
    if(mem){
      g[121+i]=mem.played[first][r]/2;g[136+i]=mem.played[second][r]/2
      g[151+i]=mem.visible[first][r];g[166+i]=mem.visible[second][r]
    }
  }
  g[89]=sure/2;g[90]=near/2
  if(mem)for(let z=0;z<5;z++){
    const p=mem.log.length-4*(z+1)
    if(p<0)break
    const a=mem.log[p],idx=358+4*z
    g[idx]=a===seat?1:a===first?-1:-0.5
    g[idx+1]=kind(mem.log[p+1])/14;g[idx+2]=mem.log[p+2]/15;g[idx+3]=mem.log[p+3]/6
  }
  return {s,g,h,depth,wild,size,before,own,active,heroes,risk,solo,first,second,
    nextAlly,team,ally,enemy,lead,mem,partner,seat,counts}
}

// P(another seat can follow the same body). Run cards and copies are not
// independent. This is an input hint, never a legality rule.
function answerRisk(ctx,m,lock) {
  const {risk,solo,first,second,s,counts}=ctx
  const {type:t,rank:r,cards}=m
  if(lock||t===9999)return 0
  if(!t)return 1
  const k=t===1?1:t===2?2:t<=32?3:t>=4000?4:Math.floor(t/1000)
  if(t<=32||t>=4000)return risk.beat[k*18+r]
  const n=t%100, w=k*18
  function runs(j,probs) {
    if(!solo&&j!==s.landlord||counts[j]<cards.length)return 0
    let p=1
    for(let high=r+1;high<=14;high++){
      let product=1
      for(let a=high;a>high-n&&product>0;a--)product*=probs[w+a]
      p*=1-product
    }
    return 1-p
  }
  return 1-(1-runs(first,risk.one))*(1-runs(second,risk.two))
}

function row(ctx,x,m) {
  const {s,h,depth,size,before,own,active,risk,solo,first,second,team,ally,enemy,lead,nextAlly,counts}=ctx
  const {type:t,rank:r,cards,skill:k}=m
  const pass=!t,bomb=t>=9000,back=k===18||!!m.bluff
  const a=ctx.scratch
  a.set(h)
  let red=0,diamond=false,heart=false,wild=ctx.wild,left=size,highest=0,lowest=18
  let power=0,paid=0,virtual=0,usingWild=0
  for(const c of cards){
    if(c.virtual){virtual++;continue}
    if(c.suit===2||c.suit===4||c.rank===17)red++
    if(c.suit===4)diamond=true
    if(c.suit===2)heart=true
    if(back||s.temporary?.includes(c.id))continue
    const p=c.sourceRank||c.rank
    if(c.wild||c.wildSkill){wild=false;usingWild++}else a[p]--
    paid++;left--;highest=Math.max(highest,p);lowest=Math.min(lowest,p)
    power+=Math.max(0,p-12)
  }
  const win=!back&&!left&&!pass
  const regain=k===5||own===43&&!pass&&left>=Math.max(counts[first],counts[second])
  const lock=regain||k===29||own===12&&active&&diamond&&!solo
  const beats=answerRisk(ctx,m,lock)
  const safe=lock?1:1-beats
  let removed=0
  // Predict deterministic self discards. Other players' random effects are
  // unknown here and will be resolved by the rules after choosing.
  if(left>1&&active&&!back&&(own===2&&red>=2||own===33&&paid>=3||own===27&&pass)){
    for(let i=3;i<=17;i++)if(a[i]&&(
      own===2||own===27&&a[i]===1||own===33&&cards.some(c=>Math.abs(c.rank-i)<=1))){
      a[i]--;removed=i;left--;break
    }
  }
  const after=paid||removed?shape(a):before
  const d=paid||removed?shedCount(a,wild):depth
  const gain=depth-d
  let broken=0,split=0,partial=0,cleared=0,limit=0,unbeaten=0
  for(let i=3;i<=17;i++){
    if(a[i]){
      if(risk.beat[18+i]<.1)unbeaten+=a[i]
      if(risk.beat[Math.min(4,a[i])*18+i]<.1)limit++
    }
    if(h[i]===a[i])continue
    if(!a[i])cleared++
    else if(h[i]>=4)broken++
    else if(h[i]===3)partial++
    else if(h[i]===2)split++
  }
  const splitRocket=h[16]&&h[17]&&a[16]+a[17]===1
  const danger=enemy===cards.length
  const last=d===1&&!pass
  const allyTail=!solo&&ally===cards.length
  const body=kinds[kind(t)]
  const single=t===1,pair=t===2
  const cheap=highest===0?0:(highest+lowest-6)/28
  const hold=after.top?1-risk.beat[18+after.top]:0
  x[0]=1;x[1+kind(t)]=1
  x[16]=r/15;x[17]=(highest?lowest:0)/15;x[18]=highest/15;x[19]=cards.length/6
  x[20]=power/4;x[21]=usingWild;x[22]=+splitRocket;x[23]=split;x[24]=partial;x[25]=broken
  x[26]=cleared/3;x[27]=left/15;x[28]=+(left===1);x[29]=+(left===2);x[30]=+(left===3)
  x[31]=after.singles/5;x[32]=after.low/4;x[33]=after.pairs/4;x[34]=after.smallPairs/3
  x[35]=after.triples/2;x[36]=after.bombs;x[37]=after.royal/10;x[38]=after.top/17;x[39]=+wild
  x[40]=d/6;x[41]=gain;x[42]=+last;x[43]=+(d===2);x[44]=+(d===3)
  x[45]=+win;x[46]=+(gain<0);x[47]=+(gain===0);x[48]=+(gain>0)
  x[49]=(before.low-after.low)/2;x[50]=(before.singles-after.singles)/3
  x[51]=limit/3;x[52]=unbeaten/2;x[53]=safe;x[54]=+(beats<.01)
  x[55]=hold;x[56]=last?safe:0;x[57]=last?hold:0;x[58]=safe*(1-risk.bombRisk)
  x[59]=+danger;x[60]=+allyTail;x[61]=+(counts[first]===cards.length)
  x[62]=+(counts[second]===cards.length);x[63]=+(cards.length>enemy)
  x[64]=+(single&&enemy===1);x[65]=+(pair&&enemy===2);x[66]=+bomb
  x[67]=+lock;x[68]=+regain;x[69]=+back
  if(k)x[70+skillMoves.indexOf(k)]=1
  x[77]=+diamond;x[78]=+heart;x[79]=+(red>=2)
  x[80]=removed/15;x[81]=+(removed>0);x[82]=+(own===12&&diamond&&active)
  x[83]=+(k===5&&depth<=3);x[84]=+team;x[85]=+lead
  x[86]=lead?cheap:0;x[87]=team?r/15:0;x[88]=pass?s.previous.rank/15:0
  x[89]=+(pass&&team);x[90]=+(pass&&solo);x[91]=+(pass&&enemy<=3)
  x[92]=+(pass&&ally>0&&ally<=3);x[93]=+(pass&&s.previousSeat===first)
  x[94]=virtual;x[95]=+nextAlly
  for(let i=3;i<=17;i++){x[96+i-3]=(h[i]-a[i])/2;x[111+i-3]=a[i]/2}
  x[126]=+(s.previousSeat!=null&&ctx.heroes[s.previousSeat]===16&&!pass)
  x[127]=+(s.previousSeat!=null&&ctx.heroes[s.previousSeat]===39&&!pass)

  // Logit offset for initial exploration, fixed throughout training. Only
  // immediate wins are decisive, all other preferences can be overturned.
  if(win)return 18
  if(pass)return (team?.2:-2.75)-(enemy<4&&!team?.8:0)+(own===27&&removed?.8:0)
  let prior=1.35*gain+.1*paid+.38*cleared-.18*split-.4*partial-1.9*broken-2.5*splitRocket
    -.26*power-1.1*usingWild-(lead?3.9:1.7)*cheap-(bomb?2.3:0)
    +.22*(before.low-after.low)+.2*safe+(pair?.7:single?.4:0)-((body===4100||body===4200)?2.7:0)
  if(team)prior-=.25+2.1*cheap
  if(lead&&danger)prior-=1.45*beats
  if(lead&&allyTail&&ally<=2)prior+=1.25*(1-cheap)
  if(last)prior+=1.1+4.6*safe+(bomb?2.5:0)-1.4*hold
  if(k===18)prior-=1
  if(k===5||k===29)prior+=1.2-1.65*cheap
  if(k===13)prior+=.45
  if(k===24)prior-=.4
  if(own===12&&active&&diamond)prior+=.5
  if(own===43&&regain)prior+=2
  if(removed)prior+=.5
  return prior
}

function optionRow(ctx,x,o) {
  x[0]=1;x[95]=1
  if(!o){x[1]=1;return 0}
  const {s,h,depth,seat,size,solo,first,counts,lead,enemy}=ctx
  const {skill:k,j,c,p,count,pos}=o
  const self=j===seat,ally=j!=null&&!self&&!solo&&j!==s.landlord
  const foe=j!=null&&!ally&&!self,n=counts[j]||0
  const r=c?.rank||0,power=p?.rank||0,base=h[r]||0
  const post=ctx.scratch
  post.set(h)
  let wild=ctx.wild
  if(c){
    if(k===42)post[r]++
    else if(c.wildSkill)wild=false
    else post[r]--
  }
  if(p)post[power]++
  const d=c?shedCount(post,wild):depth
  const gain=depth-d
  const single=base===1
  x[2+skills.indexOf(k)]=1
  x[16]=r/15;x[17]=power/15;x[18]=n/15;x[19]=(n-5)/5
  x[20]=+single;x[21]=+(base===2);x[22]=+(base===3);x[23]=+(base>=4)
  x[24]=+(r>=16);x[25]=+(r===15);x[26]=+(r===14);x[27]=+(r<=8)
  x[28]=+(power>=15);x[29]=(power-r)/12;x[30]=h[power]/2
  x[31]=+self;x[32]=+ally;x[33]=+foe;x[34]=+(j===first)
  x[35]=+(j===s.previousSeat);x[36]=+(j===s.landlord)
  x[37]=+(n===1);x[38]=+(n===2);x[39]=+(n<=4)
  x[40]=d/6;x[41]=gain;x[42]=+(d===1);x[43]=+(d===2);x[44]=+(d===3)
  x[45]=+(count===1);x[46]=+(count===2);x[47]=+(pos===0);x[48]=+(pos===1);x[49]=+(pos===2)
  x[50]=+(foe&&n<5);x[51]=+((self||ally)&&n>5)
  x[52]=+(n===enemy&&foe);x[53]=+(n===ctx.ally&&ally)
  x[54]=+(s.previous?.type===1&&r>s.previous?.rank)
  x[55]=+(k===8&&size===2);x[56]=+(k===1&&size===2)
  x[57]=+!!c?.wildSkill;x[58]=+lead
  if(j!=null&&ctx.heroes[j])x[60+(ctx.heroes[j]%32)]=1
  for(let i=3;i<=17;i++){x[96+i-3]=(h[i]-post[i])/2;x[111+i-3]=post[i]/2}
  const cost=Math.max(0,r-11)+3*(base>=4)+3*Number(!!c?.wildSkill)
  switch(k){
    case 1:return 2*gain+.6-cost-(ally?.7:3.3)-(n<=2&&ally?1.6:0)
    case 3:return -.05-(depth<=2?2:0)
    case 7:return 1.9*gain-1.55-.95*cost+(10-r)*.24
    case 8:return 2*gain-.6-cost+(ally?1.15:-1.2)+(d===1&&lead?2:0)
    case 10:return 1.3
    case 20:return depth<=2?-2:-1
    case 22:return foe?.5+(n<6?.45:0):-2.3
    case 25:return count===2?.1:-.55
    case 37:return -.7
    case 38:return -1.5
    case 42:return 2*gain+Math.max(0,r-11)*.45-1.5
    case 44:return Math.max(-4,Math.min(4,(n-5)*(foe?-1:1)*.9))
    case 47:return 2.1*gain+(power-r)*.25-.45
    default:return 0
  }
}

export function encodeDecision(state,choices,option=false,wide=false,tactical=false) {
  if(!choices.length)throw Error('决策至少需要一个合法候选')
  wide=wide||tactical
  const ctx=context(state,option,wide,tactical), n=choices.length
  // One private working histogram per decision, reused across candidates.
  ctx.scratch=new Uint8Array(18)
  const extended=wide?relations(ctx,ctx.g):null
  const advanced=tactical?tacticContext(ctx,ctx.g,choices,option):null
  const width=tactical?TACTICAL_ACTION:wide?WIDE_ACTION:ACTION
  const x=new Float32Array(n*width),prior=new Float32Array(n)
  let best=-Infinity,finish=-1,highestGain=-10,locks=0,minDepth=100
  for(let i=0;i<n;i++){
    const features=x.subarray(i*width,(i+1)*width)
    prior[i]=option?optionRow(ctx,features,choices[i]):row(ctx,features,choices[i])
    if(extended)interaction(ctx,extended,features,choices[i],option)
    if(advanced)tacticalAction(ctx,advanced,features,choices[i],option)
    if(!option&&features[45]&&finish<0)finish=i
    if(prior[i]>best)best=prior[i]
    highestGain=Math.max(highestGain,features[41]);minDepth=Math.min(minDepth,features[40])
    if(!option&&features[54]&&choices[i].type)locks++
  }
  const g=ctx.g
  g[378]=+(finish>=0);g[379]=+(n===1);g[380]=Math.log(n)/5
  g[381]=highestGain;g[382]=+(locks>0);g[383]=minDepth
  return {g,x,prior,finish,best}
}

