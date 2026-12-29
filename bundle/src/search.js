// Single-observation search for the 4.5 policy. Hidden cards are sampled
// from public evidence. Each candidate gets the same 20 draws and a
// maximum of 16 actions before the network supplies the leaf value.
import {legalMoves,moveKey} from './moves.js'
import {specialMoves} from './special.js'
import {bySkill,sortCards} from './generals.js'
import {sight} from './sight.js'
import {mix} from './mix.js'
import {condition} from './posterior.js'
import {canExit} from './think.js'

const ids=[0,1,2]
const byRank=Array.from({length:18},(_,rank)=>{
  const suits=rank<3?[]:rank<16?[1,2,3,4]:[5]
  return suits.map(suit=>({id:suit*10000+rank*100,rank,suit}))
})

function random(t) {
  t.rng=(Math.imul(1664525,t.rng)+1013904223)>>>0
  return t.rng/4294967296
}
function int(t,n){return Math.floor(random(t)*n)}
function pick(t,a){return a[int(t,a.length)]}
function shuffle(t,a){for(let i=a.length-1;i>0;i--){const j=int(t,i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
function opponents(t,i){return ids.filter(j=>(j===t.landlord)!==(i===t.landlord))}
function can(t,i,s){return t.has(i,s) && (t.status[i].uses[s]||0)<(bySkill[s].limit??Infinity)}
function sort(t){
  // Most turns only remove cards. Keep sorted hands in place.
  for(const h of t.live)for(let j=1;j<h.length;j++){
    if(sortCards(h[j-1],h[j])>0){h.sort(sortCards);break}
  }
}
function newCard(t,rank=3+int(t,13),suit=1+int(t,4),extra={}){
  const base=suit*10000+rank*100
  const serial=t.serial[base]=(t.serial[base]||0)+1
  if(serial>=100)throw Error('牌号副本耗尽')
  return {id:base+serial,rank,suit,...extra}
}
function note(t,seat,skill,targets=[],increment=true){
  const st=t.status[seat]
  if(increment) st.uses[skill]=(st.uses[skill]||0)+1
  const a={seat,skill,targets,uses:st.uses[skill]||0,transfers:[],updates:[]}
  t.actions.push(a)
  return a
}
function remove(t,i,cards) {
  if(cards.length===1){
    const hand=t.live[i], id=cards[0].id
    const index=hand.findIndex(c=>c.id===id)
    if(index<0)throw Error('实体牌不在该席手中')
    const left=hand.slice()
    left.splice(index,1)
    t.live[i]=left
    return
  }
  const gone=new Set(cards.map(c=>c.id))
  const left=t.live[i].filter(c=>!gone.has(c.id))
  if(t.live[i].length-left.length!==cards.length)throw Error('实体牌不在该席手中')
  t.live[i]=left
}
function transfer(t,a,from,to,src,dst,cards,visible=false){
  if(!cards.length)return
  if(src===201)remove(t,from,cards)
  if(dst===201)t.live[to].push(...cards)
  a.transfers.push({from,to,src,dst,cards:cards.slice(),public:visible})
  sort(t)
}
function change(t,a,i,cards){
  t.live[i]=t.live[i].map(c=>cards.find(x=>x.id===c.id)||c)
  a.updates.push({seat:i,cards})
  sort(t)
}
function double(t){t.rate=Math.min(32,t.rate*2)}

const seats=[0,1,2], NONE=255, HAND=201, PLAY=204, PILE=203, DISCARD=103
const draw=(t,a,cards,i=a.seat)=>transfer(t,a,NONE,i,0,HAND,cards)
const drop=(t,a,i,cards)=>transfer(t,a,i,NONE,HAND,DISCARD,cards,true)
const give=(t,a,i,j,cards)=>transfer(t,a,i,j,HAND,HAND,cards)
const sample=(t,h,n)=>shuffle(t,h.slice()).slice(0,n)
const copy=(t,c)=>newCard(t,c.rank,c.suit)
const low=h=>h.at(-1)
const amount=(h,c)=>h.filter(x=>x.rank===c.rank).length
const foe=(t,i)=>opponents(t,i).sort((a,b)=>t.live[a].length-t.live[b].length)[0]
function drawMatching(t,i,skill) {
  const c=pick(t,t.live[i].filter(c=>c.rank<16))
  if(c)draw(t,note(t,i,skill),[skill===9?copy(t,c):newCard(t,c.rank)])
}

function activeOptions(t){
  const i=t.active,s=t.status[i], h=t.live[i], k=t.seats[i].skills[0]
  const others=seats.filter(j=>j!==i)
  if(!can(t,i,k)||(!t.previous&&s.must))return []
  const options=[]
  const add=data=>options.push({skill:k,...data})
  const left=h.slice(0,Math.ceil(h.length/2))
  switch(k){
    case 1: case 8:
      if(h.length>1&&(k===8||!t.previous))for(const j of others)if(k===1||t.live[j].length>1)
        for(const c of left)add({j,c})
      break
    case 3:
      for(const j of others)if(!s.marked.includes(j))add({j})
      break
    case 7:
      if(h.length>1)for(const c of h)add({c})
      break
    case 10: case 20: case 37: add({});break
    case 22: case 38:
      for(const j of others)if(k===38||!t.status[j].moon)add({j})
      break
    case 25:
      for(const count of [1,2])if(h.some(c=>c.rank<16&&amount(h,c)===count))
        add({count})
      break
    case 42:
      for(const [pos,index] of [0,Math.floor(h.length/2),h.length-1].entries()){
        const c=h[index]
        if(c.rank<16&&!s.marked.includes(pos))add({pos,c})
      }
      break
    case 44:
      for(const j of seats)if(t.live[j].length<=10&&t.live[j].length!==5)add({j})
      break
    case 47:
      for(const c of h)for(const p of s.power)add({c,p})
      break
  }
  return options
}

function activate(t,{skill:k,j,c,p,count,pos}){
  const i=t.active,s=t.status[i],a=note(t,i,k,j==null?[]:[j])
  switch(k){
    case 1:give(t,a,i,j,[c]);break
    case 3:{
      s.marked.push(j)
      a.options=sample(t,t.live[j],6)
      const view=a.options.filter(c=>c.rank<16).sort(sortCards)
      if(view.length){a.selected=[view[0].id];draw(t,a,[copy(t,view[0])])}
      break
    }
    case 7:drop(t,a,i,[c]);draw(t,a,[newCard(t)]);break
    case 8:drop(t,a,i,[c]);drop(t,a,j,[pick(t,t.live[j])]);break
    case 10:{
      const temp=[newCard(t),newCard(t)]
      s.marked.push(...temp.map(c=>c.id))
      draw(t,a,temp)
      break
    }
    case 20:draw(t,a,[newCard(t)]);break
    case 22:t.status[j].moon=true;break
    case 25:{
      a.effect=count
      const source=pick(t,t.live[i].filter(x=>x.rank<16&&amount(t.live[i],x)===count))
      draw(t,a,[newCard(t,source.rank)])
      break
    }
    case 37:
      a.double=true;double(t)
      draw(t,a,[newCard(t),newCard(t)])
      drop(t,a,i,[low(t.live[i])])
      break
    case 38:
      draw(t,a,[newCard(t),newCard(t)])
      ;[t.order[i],t.order[j]]=[t.order[j],t.order[i]]
      a.order=t.order.slice()
      break
    case 42:a.selected=[c.id];a.position=pos;s.marked.push(pos);draw(t,a,[copy(t,c)]);break
    case 44:{
      const n=t.live[j].length-5
      if(n>0)drop(t,a,j,sample(t,t.live[j],n))
      else draw(t,a,Array.from({length:-n},()=>newCard(t)),j)
      break
    }
    case 47:{
      transfer(t,a,i,i,HAND,PILE,[c])
      transfer(t,a,i,i,PILE,HAND,[p])
      s.power=s.power.filter(x=>x.id!==p.id)
      s.power.push(c)
      if(!can(t,i,47)){transfer(t,a,i,NONE,PILE,DISCARD,s.power,true);s.power=[]}
      break
    }
  }
}

function startTurn(t){
  const i=t.active,s=t.status[i],h=t.live[i]
  if(!t.previous&&s.moon){
    s.must=pick(t,h).id
    delete s.moon
  }
  if(t.has(i,41)){
    let c=h.find(c=>c.id===s.changed)
    if(!c){
      c=h.findLast(c=>c.rank<16)
      if(!c)return
      s.changed=c.id
    }
    const a=note(t,i,41,[],false)
    a.effect=1
    change(t,a,i,[{...c,rank:3+int(t,13),dynamic:41}])
  }
}
function endTurn(t,i){
  const s=t.status[i]
  if(t.has(i,10)&&s.marked.length){
    const rest=t.live[i].filter(c=>s.marked.includes(c.id))
    if(rest.length)drop(t,note(t,i,10,[],false),i,rest)
    s.marked=[]
  }
  delete s.challenged
}

function onPass(t,i){
  const s=t.status[i], h=t.live[i]
  delete s.skip
  if(can(t,i,9))drawMatching(t,i,9)
  if(can(t,i,27)&&h.length>1){
    const c=h.findLast(c=>amount(h,c)===1)
    if(c)drop(t,note(t,i,27),i,[c])
  }
  if(s.challenged!=null&&t.live[i].length>1){
    const cards=sample(t,t.live[i],3)
    const a=note(t,s.challenged,45,[i],false)
    a.options=cards.slice()
    drop(t,a,i,[cards.sort(sortCards)[0]])
  }
}

function chongzhen(t,i,j,key){
  const s=t.status[i]
  if(can(t,i,4)&&(s[key]||0)<2&&t.live[j].length>1&&opponents(t,i).includes(j)){
    s[key]=(s[key]||0)+1
    give(t,note(t,i,4,[j]),j,i,[pick(t,t.live[j])])
  }
}
function wild(t,i,k){
  if(!t.live[i].some(c=>c.wildSkill))draw(t,note(t,i,k),[newCard(t,undefined,undefined,{wildSkill:k})])
}
function canLink(c,h){
  if(amount(h,c)>=2)return true
  for(let r=c.rank-2;r<=c.rank;r++){
    if(r>=3&&r+2<=14&&[r,r+1,r+2].every(p=>p===c.rank||h.some(x=>x.rank===p)))return true
  }
  return false
}
function beaten(t,i,j,exposed,recover){
  const s=t.status[j]
  s.beaten++
  chongzhen(t,i,j,'counter')
  chongzhen(t,j,i,'countered')
  const h=t.live[j]
  if(t.has(j,14)){
    const min=low(h).rank, small=h.filter(c=>c.rank===min)
    if(min<13&&small.length<4)change(t,note(t,j,14),j,small.map(c=>({...c,rank:min+1,dynamic:14})))
  }
  if(exposed.length&&can(t,j,15))recover(j,15,j,exposed.slice(0,2))
  if(exposed.length&&can(t,j,16))recover(j,16,i,exposed.slice(-3))
  if(can(t,j,28)&&s.beaten>=2)wild(t,j,28)
  if(can(t,j,39))draw(t,note(t,j,39),[newCard(t,3+int(t,4))],i)
  if(can(t,i,23)&&t.live[j].length>1)
    drop(t,note(t,i,23,[j]),j,[pick(t,t.live[j].slice(0,5))])

}

function onPlay(t,i,old,move){
  const s=t.status[i], cards=move.cards.filter(c=>!c.virtual)
  const exposed=cards.map(({as,sourceRank,...c})=>sourceRank?{...c,rank:sourceRank,dynamic:0}:c).sort(sortCards)
  const recover=(owner,skill,target,part,options)=>{
    const take=part.filter(c=>!c.wildSkill||!t.live[target].some(x=>x.wildSkill))
    if(!take.length)return
    transfer(t,note(t,owner,skill,[],false),i,target,PLAY,HAND,take,true)
    if(options)t.actions.at(-1).options=options
    if(skill!==18)t.actions.at(-1).uses=t.status[owner].uses[skill]=(t.status[owner].uses[skill]||0)+1
    for(const c of take)exposed.splice(exposed.findIndex(x=>x.id===c.id),1)
  }
  if(old!=null)beaten(t,i,old,exposed,recover)
  if(move.skill===18&&exposed.length)recover(i,18,i,exposed.map(c=>({...c,yiji:true})))
  if(can(t,i,2)&&cards.filter(c=>[2,4].includes(c.suit)||c.rank===17).length>=2&&t.live[i].length>1)
    drop(t,note(t,i,2),i,[low(t.live[i])])
  if(can(t,i,12)&&cards.some(c=>c.suit===4)){
    const j=foe(t,i);note(t,i,12,[j]);t.status[j].skip=true
  }
  if(can(t,i,32))draw(t,note(t,i,32),[newCard(t,11+int(t,3))])
  if(can(t,i,33)&&cards.length>=3&&t.live[i].length>1){
    const c=t.live[i].findLast(c=>cards.some(x=>Math.abs(x.rank-c.rank)<=1))
    if(c)drop(t,note(t,i,33),i,[c])
  }
  if(can(t,i,45)){
    const j=foe(t,i)
    note(t,i,45,[j]);t.status[j].challenged=i
  }
  if(can(t,i,48)&&!(s.plays%2))drawMatching(t,i,48)

  for(const j of seats){
    if(t.has(j,47)&&can(t,j,47)&&!t.status[j].types.includes(move.type)){
      const st=t.status[j], c=newCard(t)
      st.types.push(move.type);st.power.push(c)
      transfer(t,note(t,j,47,[],false),NONE,j,101,PILE,[c])
    }
    if(j===i)continue
    if(can(t,j,17)&&t.next(i)===j){
      const options=exposed.filter(c=>canLink(c,t.live[j]))
      if(options.length)recover(j,17,j,[options[0]],options)
    }
    if(can(t,j,26)){
      const heart=exposed.find(c=>c.suit===2)
      if(heart)recover(j,26,j,[heart])
    }
    if(can(t,j,40)&&t.live[i].length>0&&t.live[i].length<=10)wild(t,j,40)
  }
}

function responses(t){
  const i=t.active, s=t.status[i], h=t.live[i].map(c=>({...c})), id=t.seats[i].skills[0]
  const prev=t.previous
  const forced=!prev && s.must
  if(prev && (s.skip||prev.skill===29 && opponents(t,i).includes(t.previousSeat)))return [{type:0,rank:0,score:0,cards:[]}]
  let choices=legalMoves(h,prev,{distinctSuits:!!forced})
  if(forced)return choices.filter(m=>m.cards.some(c=>c.id===forced))
  if(can(t,i,id) && [5,13,18,21,24,29,34].includes(id)) {
    const extras=specialMoves(id,h,prev,s.uses[id]||0,{includeBluffs:false})
    // A return must be possible even when another skill has consumed exposed cards.
    const keys=new Set()
    for(const m of extras){
      const key=moveKey(m)
      if(!keys.has(key)){choices.push(m);keys.add(key)}
    }
  }
  return choices
}

const add=(r,x)=>Math.min(99,Math.max(0,r+x))
function publicSeed(obs){
  let s=mix(0x55ccd21d^(obs.turn*5+obs.seat))
  for(const x of obs.hand)s=mix(s^x.id^x.rank)
  for(const c of obs.counts)s=mix(s^c)
  for(const d of obs.memory.dead)s=mix(s^d)
  return s
}
function prepare(obs){
  const {seat,next,memory:m,landlord,heroes,counts,previous,previousSeat}=obs
  if(!m||seat===next||previous&&previousSeat===seat||obs.stashed||obs.forced||obs.temporary?.length||
      heroes.some(k=>!bySkill[k]||k===100||[46,49].includes(k))||counts.some(n=>n<=0)||counts[seat]!==obs.hand.length)return null
  const other=[next,3-next-seat]
  const order=[0,0,0]
  order[next]=1;order[other[1]]=2
  const handSet=new Set(obs.hand.map(c=>c.id))
  const pool=byRank.map(row=>row.filter(c=>!handSet.has(c.id)))
  const missing=counts.slice()
  const known=other.map(i=>m.visible[i])
  let extra=0
  for(let r=3;r<=17;r++){
    const k=known[0][r]+known[1][r]
    for(let j=0;j<2;j++)missing[other[j]]-=known[j][r]
    extra+=Math.max(k,pool[r].length-Math.max(0,m.dead[r]))
  }
  extra=counts[other[0]]+counts[other[1]]-extra
  if(Math.abs(extra)>6||other.some(i=>missing[i]<0))return null
  const serial={}
  for(const c of obs.hand)if(c.id%100){
    const key=c.id-c.id%100
    serial[key]=Math.max(serial[key]??0,c.id%100)
  }
  const nextAfterPrevious=previous&&(previousSeat===next)
  const target=previous?{...previous,cards:Array(previous.size??previous.cards?.length??0)}:null
  const types=new Set()
  for(let i=1;i<m.log.length;i+=4)if(m.log[i])types.add(m.log[i])
  const seats=heroes.map(k=>({skills:[k]}))
  const initial={seats,landlord,order,active:seat,skills:true,bottom:[],
    next(i){return this.order.indexOf((this.order[i]+1)%3)},
    has(i,k){return heroes[i]===k},
    turn:obs.turn,rate:obs.rate,round:obs.round,previous:target,previousSeat,passes:nextAfterPrevious?1:0,winner:null,spring:0}
  function sample(seed){
    const t={rng:seed,serial:{...serial},live:[[],[],[]]}
    t.live[seat]=obs.hand.slice()
    const bag=[]
    for(let r=3;r<=17;r++){
      const row=shuffle(t,pool[r].slice())
      row.length=Math.max(0,row.length-Math.max(0,m.dead[r]))
      for(let j=0;j<2;j++)for(let count=known[j][r];count>0;count--)t.live[other[j]].push(row.pop()??newCard(t,r))
      for(const c of row)bag.push(c)
    }
    while(bag.length<missing[next]+missing[other[1]])bag.push(newCard(t))
    shuffle(t,bag)
    for(const i of other)t.live[i].push(...bag.splice(0,missing[i]))
    sort(t)
    return {live:t.live,rng:t.rng,serial:t.serial}
  }
  function branch(world){
    const status=ids.map(i=>({uses:{[heroes[i]]:m.uses[i]},plays:m.plays[i],beaten:m.beaten[i],
      skip:m.skipped[i],marked:[],types:[...types],stashed:[],power:[]}))
    for(const i of ids){
      if(heroes[i]===4){
        status[i].counter=Math.ceil(m.uses[i]/2);status[i].countered=Math.floor(m.uses[i]/2)
      }
    }
    return {...initial,order:order.slice(),rng:world.rng,serial:{...world.serial},status,actions:[],
      live:world.live.map(h=>h.slice())}
  }
  function observe(t){
    const s=sight(t),info=s.memory
    for(let r=3;r<=17;r++)info.dead[r]+=m.dead[r]
    info.log=m.log.concat(info.log)
    for(let i=0;i<3;i++){
      for(let r=3;r<=17;r++)info.played[i][r]=add(info.played[i][r],m.played[i][r])
      for(let k=1;k<=3;k++)if(m.passes[i][k])info.passes[i][k]=Math.min(info.passes[i][k]||18,m.passes[i][k])
      info.uses[i]=t.status[i].uses[heroes[i]]??0
      info.plays[i]=t.status[i].plays
      info.beaten[i]=t.status[i].beaten
      if(!info.last[i])info.last[i]=m.last[i]
      info.skipped[i]=!!t.status[i].skip
    }
    return s
  }
  return {sample,branch,observe,extra}
}

const RATE_CAP=32
// Every sampled deal must have finished, with the same winner as before.
// Never trade a worse outcome on one sampled deal for a gain on another.
// A larger winning multiplier means more income, a smaller losing multiplier
// means less cost. The seat and initial fee are fixed across the pair.
export function dominance(reference,alternative){
  if(!reference || !alternative || reference.length!==alternative.length || reference.length<8)return null
  let gain=0,better=0
  for(let i=0;i<reference.length;i++){
    const a=reference[i],b=alternative[i]
    if(!a || !b || !Number.isInteger(a) || !Number.isInteger(b) ||
       Math.abs(a)>RATE_CAP || Math.abs(b)>RATE_CAP || a*b<=0 || b<a)return null
    if(b>a){better++;gain+=b-a}
  }
  return better>=Math.ceil(reference.length*.25)?{better,gain}:null
}

export function search(policy,obs,ranked,value,cfg,model){
  const {limit,hand,draws,width,prior,margin,ceiling,active=true,depth}=cfg
  if(depth!==16 || draws!==20 || width!==5)return
  if(ranked.length<2 || ranked[0].probability>ceiling || value<.04 || value>.96 || obs.hand.length>hand ||
     obs.counts[0]+obs.counts[1]+obs.counts[2]>limit || canExit(ranked.map(r=>r.move),obs.hand.length))return
  const scene=prepare(obs)
  if(!scene)return
  const adjust=scene.extra===0?condition(obs,model,cfg.scale):null
  const candidates=ranked.slice(0,width).filter((r,i)=>i<2||r.probability>.025)
  const seed=publicSeed(obs),scores=candidates.map(()=>0)
  const outcomes=candidates.map(()=>new Int8Array(draws))
  const turns=candidates.map(()=>new Uint16Array(draws))
  const root=obs.seat===obs.landlord
  function scoreBranch(world,id,draw){
    const t=scene.branch(world)
    function advance(move){
      const i=t.active, s=t.status[i], old=t.previousSeat
      if(move.skill)note(t,i,move.skill)
      t.actions.push({seat:i,move})
      t.turn++
      let regain=false
      if(!move.type){
  
        t.passes++
        onPass(t,i)
      } else {
        s.plays++
        if(!t.previous)delete s.must
        remove(t,i,move.cards.some(c=>c.virtual)?move.cards.filter(c=>!c.virtual):move.cards)
        const largest=t.live[i].length>=Math.max(t.live[0].length,t.live[1].length,t.live[2].length)
        t.previous=move
        t.previousSeat=i
        t.passes=0
        if(move.type>=9000){double(t);if(t.has(i,6)){note(t,i,6).double=true;double(t)}}
        // A winning play settles before a skill can draw the player back in.
        if(t.live[i].length || move.skill===18) {
          onPlay(t,i,old,move)
          regain=move.skill===5 || (t.has(i,43)&&largest)
          if(t.has(i,43)&&largest)note(t,i,43)
        }
      }
      endTurn(t,i)
      sort(t)
      const winner=ids.find(j=>!t.live[j].length)
      if(winner!==undefined){
        t.winner=winner
        t.active=null
        if(winner===t.landlord&&opponents(t,winner).every(j=>!t.status[j].plays))t.spring=1
        if(winner!==t.landlord&&t.status[t.landlord].plays===1)t.spring=2
        if(t.spring)double(t)
        return
      }
      if(regain || t.passes===2){
        t.active=t.previousSeat
        t.previous=t.previousSeat=null
        t.passes=0
        t.round++
        for(const st of t.status){delete st.challenged}
      }else t.active=t.next(i)
      if(t.turn>400) throw Error('超过 400 手，检查规则循环')
      startTurn(t)
    }
    advance(candidates[id].move)
    for(let ply=1;ply<=16 && t.winner==null;ply++){
      let list=responses(t)
      const options=active&&!(cfg.limited&&t.active===obs.seat)&&activeOptions(t)
      let view
      if(options?.length&&!canExit(list,t.live[t.active].length)){
        view=scene.observe(t)
        const k=policy.decide(view,[null,...options],true).index-1
        if(k>=0){
          activate(t,options[k])
          sort(t)
          list=responses(t)
          view=null
        }
      }
      if(list.length===1&&ply<16)advance(list[0])
      else{
        const reply=policy.decide(view??scene.observe(t),list)
        if(ply===16)return (t.active===t.landlord)===root?reply.value:1-reply.value
        advance(list[reply.index])
      }
    }
    const won=(t.winner===t.landlord)===root
    turns[id][draw]=t.turn-obs.turn
    outcomes[id][draw]=(won?1:-1)*Math.min(t.rate,RATE_CAP)
    return +won
  }
  for(let j=0;j<draws;j++){
    const raw=scene.sample(mix(seed+j))
    const world=adjust?adjust(raw,mix((seed+j)^0xba763f05)):raw
    for(let i=0;i<candidates.length;i++)scores[i]+=scoreBranch(world,i,j)
  }
  const adjusted=scores.map((s,i)=>s/draws-(i===0?0:margin+prior*(ranked[0].score-ranked[i].score)))
  let best=0
  for(let i=1;i<scores.length;i++)if(adjusted[i]>adjusted[best]+1e-7)best=i
  return {conditioned:!!adjust,best,index:ranked[best].index,scores:scores.map(x=>x/draws),seed,draws,
    adjusted,extra:scene.extra,outcomes,turns}
}
