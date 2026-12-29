import { publicMemory } from './sight.js'
import { bySkill,sortCards } from './generals.js'
import { legalMoves,moveKey } from './moves.js'
import { specialMoves } from './special.js'
export class InvalidPosition extends Error {}
function check(ok,message='局面格式无效'){
  if(!ok)throw new InvalidPosition(message)
}
const number=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi
const integer=(n,lo,hi,message)=>{check(number(n,lo,hi),message);return n}
const shape=(o,keys)=>check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k)),'局面字段不符合接口约定')
const ranks=(xs,max=30)=>Array.isArray(xs)&&xs.length<=max&&xs.every(n=>number(n,3,17))
const triple=(a,f)=>Array.isArray(a)&&a.length===3&&a.every(f)
const skillId=n=>number(n,0,49)
const fields=['seat','landlord','counts','hand','previous','previousSeat','skill','uses','heroes','skillUses',
  'next','remaining','history','allowedSkills','canPass','visibleRanks','requiredCardId','turn','round','rate']
const validKinds=[1,2,30,31,32,4100,4200,9000,9999]
const moveSkills=[5,13,18,21,24,29,34]
function kind(t){
  return validKinds.includes(t)||number(t,1005,1012)||number(t,2003,2012)||
    number(t,3002,3012)||number(t,3102,3112)||number(t,3202,3212)
}
function card(c,inHand){
  shape(c,['id','rank','suit','wild','wildSkill','as','virtual','yiji','dynamic','sourceRank'])
  check(number(c.id,1,999999)&&number(c.rank,3,17)&&number(c.suit,1,5),'实体牌缺少编号、点数或花色')
  const out={id:c.id,rank:c.rank,suit:c.suit}
  if(c.wildSkill||c.wild){
    check(c.rank<=15,'王牌不能当癞子')
    out.wildSkill=integer(c.wildSkill||1,1,100)
  }
  if(c.virtual){check(!inHand,'手牌不能包含虚牌');out.virtual=true}
  if(c.yiji)out.yiji=true
  if(c.as){
    check(!inHand||c.as===c.rank,'手牌不能预先声明替代点数')
    out.as=integer(c.as,3,15)
  }
  return out
}
function target(p){
  if(p===null)return null
  shape(p,['type','score','rank','cards','size','skill'])
  check(kind(p.type)&&number(p.score,1,1000000)&&number(p.rank,3,17),'上手牌型或分数未知')
  const size=p.cards?.length??p.size
  check(number(size,1,36),'上手张数无效')
  if(p.cards!=null){
    check(Array.isArray(p.cards))
    for(const c of p.cards)card(c,false)
  }
  const {type:t,score,rank}=p
  const standard={1:1,2:2,30:3,31:4,32:5,9999:2}
  if(standard[t])check(size===standard[t],'上手张数与牌型不符')
  if(t>=1000&&t<4000){
    const width=Math.floor(t/1000)+Math.floor((t%1000)/100)
    check(rank<=14&&rank-(t%100)>=2&&size===width*(t%100),'上手连牌数量或点数无效')
  }
  if(t===9000||t===4100||t===4200){
    const len=size-(t===4100?2:t===4200?4:0)
    check(len>=4&&score===len*10000+rank,'上手炸弹分数不符')
  }else if(t===9999)check(score===1000000&&rank===17,'王炸分数无效')
  else check(score===rank,'上手点数与分数不符')
  return {type:t,score,rank,size,skill:integer(p.skill??0,0,100),cards:Array(size).fill(null)}
}

function memory(data,hand,heroes){
  const {seat,landlord,remaining,visibleRanks,history=[],counts}=data
  check(Array.isArray(history)&&history.length<=400,'公开出牌记录过长')
  const actions=[]
  let round=1,passes=0
  for(const item of history){
    shape(item,['seat','rank','type','size','ranks','skill'])
    const {seat:i,type,rank,size}=item
    check(number(i,0,2))
    if(!type){
      check(type===0&&rank===0&&size===0,'不出记录不完整')
      if(++passes===2){passes=0;round++}
    }else{
      check(kind(type)&&number(rank,3,17)&&number(size,1,36),'公开出牌记录无效')
      passes=0
    }
    if(item.ranks!=null)check(ranks(item.ranks,36)&&item.ranks.length===size,'公开点数数量不符')
    const cards=item.ranks?.map(rank=>({id:1,rank}))??Array(size).fill({virtual:true})
    actions.push({seat:i,move:{type,rank,cards,skill:integer(item.skill??0,0,100)}})
  }
  const mem=publicMemory({bottom:[],actions,landlord},seat)
  if(data.skillUses!=null){
    check(triple(data.skillUses,n=>number(n,0,400)),'技能次数应有三项')
    mem.uses=data.skillUses.slice()
  }
  if(data.uses!=null)mem.uses[seat]=integer(data.uses,0,400)
  if(remaining!=null){
    check(Array.isArray(remaining)&&remaining.length===18&&remaining.slice(0,3).every(x=>x===0),'剩余牌数据无效')
    for(let r=3;r<=17;r++){
      const max=r>15?1:4
      mem.dead[r]=max-integer(remaining[r],0,max,'剩余牌超出标准牌堆')
    }
    for(const c of hand){
      const r=Math.floor(c.id/100)%100
      if(c.id%100===0&&r>=3&&r<=17)mem.dead[r]--
    }
  }
  if(visibleRanks!=null){
    check(triple(visibleRanks,(a,i)=>ranks(a,counts[i])),'已知明牌点数无效')
    for(let j=0;j<3;j++)if(j!==seat)for(const r of visibleRanks[j])mem.visible[j][r]++
  }
  return {memory:mem,round:integer(data.round??round,1,500),turn:integer(data.turn??history.length,0,500)}
}

export function position(data){
  shape(data,fields)
  const {seat,landlord,counts,previousSeat}=data
  check(number(seat,0,2)&&number(landlord,0,2),'无效座号')
  check(triple(counts,n=>number(n,1,36)),'须给出三席当前张数')
  check(Array.isArray(data.hand)&&data.hand.length===counts[seat]&&data.hand.length<=28,'请提供完整的本席手牌，最多 28 张')
  const hand=data.hand.map(c=>card(c,true)).sort(sortCards)
  check(new Set(hand.map(c=>c.id)).size===hand.length,'手牌编号重复')
  check(hand.filter(c=>c.wildSkill).length<=1,'暂不支持多张癞子')
  const histogram=new Uint8Array(18)
  for(const c of hand)check(++histogram[c.rank]<=(c.rank>15?1:9),'同一点数张数异常')
  const previous=target(data.previous)
  // A seat swap can bring the same seat back before two passes.
  if(previous)check(number(previousSeat,0,2)&&(previousSeat!==seat||
    (data.heroes?.includes?.(38)&&data.next!=null&&data.next!==(seat+1)%3)),'上手出牌席不明')
  else check(previousSeat==null,'领出局面不应有前手')
  check(data.canPass==null||typeof data.canPass==='boolean','跟牌权限不明')
  check(!data.canPass||!!previous,'能不出时必须给出上手')
  const next=data.next??(seat+1)%3
  check(number(next,0,2)&&next!==seat,'行动顺序不正确')
  if(data.heroes!=null)check(triple(data.heroes,skillId),'武将应使用本模式技能号')
  const heroes=data.heroes?.slice()??[0,0,0]
  if(data.skill!=null){
    check(skillId(data.skill),'本席技能号无效')
    check(!heroes[seat]||!data.skill||heroes[seat]===data.skill,'本席技能不一致')
    heroes[seat]=data.skill||heroes[seat]
  }
  if(data.allowedSkills!=null)check(Array.isArray(data.allowedSkills)&&data.allowedSkills.length<=16&&
    data.allowedSkills.every(k=>number(k,1,100)),'可用技能号无效')
  const forced=data.requiredCardId!=null
  if(forced)check(!previous&&hand.some(c=>c.id===data.requiredCardId),'强制领出牌无效')
  const obs={seat,landlord,counts,previous,previousSeat:previous?previousSeat:null,hand,heroes,next,
    ...memory(data,hand,heroes),temporary:[],stashed:0,forced,rate:integer(data.rate??1,1,2047)}
  return obs
}

export function candidates(obs,data){
  const {hand,previous,seat,heroes,memory,forced}=obs
  let moves=legalMoves(hand,previous)
  if(forced){
    const required=hand.find(c=>c.id===data.requiredCardId)
    const priority=[required,...hand.filter(c=>c.id!==required.id)]
    moves=legalMoves(priority).filter(m=>m.cards.some(c=>c.id===required.id))
  }
  const k=heroes[seat]
  if(!forced&&moveSkills.includes(k)&&data.allowedSkills?.includes(k)&&memory.uses[seat]<(bySkill[k].limit??Infinity)){
    const seen=new Set()
    for(const move of specialMoves(k,hand,previous,memory.uses[seat],{includeBluffs:false})){
      // The classic table can declare a replacement in the normal play
      // dialog. It cannot reliably combine this with a second skill dialog.
      if(move.cards.some(c=>c.as&&c.as!==c.rank))continue
      if(k===29&&(move.type>=9000||move.cards.length>=hand.length))continue
      const key=moveKey(move)
      if(!seen.has(key)){moves.push(move);seen.add(key)}
    }
  }
  if(previous?.skill===29&&(obs.landlord===seat)!==(obs.landlord===obs.previousSeat))moves=moves.filter(m=>!m.type)
  if(data.canPass===false)moves=moves.filter(m=>m.type)
  check(moves.length>0,'未找到符合本次询问的候选')
  return moves
}

export function publicMove(m){
  return {type:m.type,rank:m.rank,score:m.score,...m.skill&&{skill:m.skill},
    cards:m.cards.map(c=>({id:c.id,rank:c.rank,suit:c.suit,...c.as&&{as:c.as},...c.virtual&&{virtual:true},
      ...c.sourceRank&&{sourceRank:c.sourceRank},...c.wildSkill&&{wildSkill:c.wildSkill}}))}
}
