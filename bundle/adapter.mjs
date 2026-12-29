import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const VERSION="XS4.5-20261226-r1"
const MODEL_VERSION="v4.5"
const MODELS={"A":"xs4-875cd6b91dafee23","B":"xs4-f5c8122a3d27280e","C":"xs4-5d0ce7f8b665e8ea"}
const MODES=['off','conserve','balance','aggressive']

export async function create(){
  const load=name=>import(pathToFileURL(resolve(name)))
  const rules=JSON.parse(readFileSync(resolve('rules.json'),'utf8'))
  const students=JSON.parse(readFileSync(resolve('students.json'),'utf8'))
  const preview=JSON.parse(readFileSync(resolve('opening-preview.json'),'utf8'))
  const pick=(q,order)=>{
    const id=order.find(h=>q.includes(h))
    assert(id!==undefined)
    return id
  }
  const {finish43}=await load('finish43.mjs')
  const {activeChoice,responseChoice}=await load('rev/index.mjs')
  const {revise}=await load('rev/play.mjs')
  const {enabled}=await load('rev/weights.mjs')
  const {createStrategist}=await load('src/think.js')
  const {engine}=await load('src/adapt.js')
  const {position,candidates,publicMove}=await load('src/input.js')
  const {createOpening}=await load('src/auction.js')
  const {buildPosition}=await load('src/position5.js')
  const {advice,caller}=await load('src/opencall.js')
  const opening=createOpening(JSON.parse(readFileSync(resolve('models/opening/policy.json'),'utf8')))
  const model=createStrategist(JSON.parse(readFileSync(resolve('actor.json'),'utf8')))
  const ai=engine({actor:{model}},true)
  const review=advice(students.calibration,preview.calibration,[])

  const schemes={}
  for(const k of ['A','B','C']){
    const rule=rules[k]
    assert(rule&&rule.profile===k)
    const profiles=preview.place.profiles
    schemes[k]={
      rule,
      orders:[1,2,3].map(i=>profiles[k+i].order),
      pos:buildPosition(profiles,k),
      call:caller(ai,rule,review,7,k==='B'?'updated':'prior'),
    }
  }

  return (k,op,q,changed)=>{
    const entry=schemes[k]
    assert(entry)
    if(op==='health'){
      return {version:VERSION,model:MODELS[k],modelVersion:MODEL_VERSION,modelScheme:k}
    }
    if(op==='active'||op==='response'){
      const active=op==='active'
      const expected=active?['input','menu','s']:['cancel','d','options','s']
      assert.deepEqual(Object.keys(q).sort(),expected)
      const {s}=q
      assert(s&&s.completeHand===true&&Array.isArray(s.hand)&&s.hand.length>0&&s.hand.length<=30)
      assert([0,1,2].includes(s.selfSeat)&&Array.isArray(s.seats)&&s.seats.length===3)
      assert(s.seats.every(p=>p&&Number.isInteger(p.id)&&Number.isInteger(p.count)&&p.count>=1&&p.count<=30&&
        Object.keys(p).every(k=>['id','role','count'].includes(k))))
      assert([0,1,2].every(i=>s.seats.some(p=>p.id===i)))
      assert(s.seats.find(p=>p.id===s.selfSeat).count===s.hand.length)
      assert(s.seats.filter(p=>p.role===1).length===1&&s.seats.filter(p=>p.role===3).length===2)
      assert(Object.keys(s).every(k=>['selfSeat','hand','seats','completeHand','rate','skills','adviceTurn','history','decision','pending'].includes(k)))
      if(active){
        const {menu,input}=q
        assert(menu&&Array.isArray(menu.cards)&&Array.isArray(menu.targets)&&Array.isArray(menu.choices))
        assert(input&&[44,8,42,47].includes(input.skill)&&s.adviceTurn&&menu.key!=null&&menu.key===s.adviceTurn.key)
        assert(Array.isArray(s.skills)&&s.skills.some(o=>o.id===input.skill))
        return {action:activeChoice(s,input,()=>menu)??null}
      }
      const {d,options,cancel}=q
      assert((d?.skill===44&&d.mode==='targets'||d?.skill===4&&d.mode==='confirm')&&Array.isArray(options))
      assert(cancel?.kind==='cancel')
      return {action:responseChoice(s,d,options,cancel)??cancel}
    }
    if(op==='pick'){
      const order=entry.orders[0]
      assert(Array.isArray(q)&&q.length===3&&new Set(q).size===3&&q.every(id=>order.includes(id)))
      return {id:pick(q,order)}
    }
    if(op==='opening'){
      assert(q&&[1,2,3].includes(q.bidOrder)&&Array.isArray(q.candidates)&&q.candidates.length===3)
      const order=entry.orders[q.bidOrder-1]
      const original=pick(q.candidates,order)
      const hero=enabled.rank&&q.limit===0&&q.usedSlots.length===0&&q.candidates.includes(8043)&&order.indexOf(original)>=5
        ?8043:original
      const locked=[0,1,2].map(i=>q.usedSlots.includes(i))
      const limit=MODES[q.limit]?q.limit:0
      const view={
        boxes:q.candidates,
        callOrder:q.bidOrder,
        seen:q.seen,
        locked,
        mode:MODES[limit],
        remaining:q.remaining,
        cap:limit,
        authorized:limit>0&&q.available.length>0,
        secondsLeft:q.timeLeftMs/1000,
        manualSelected:false,
        replaceTimes:locked.map(Number),
        cardCost:0,
      }
      const res=entry.pos(view)
      if(res.action==='swap'&&q.available.includes(res.slot)&&q.candidates[res.slot]!==hero){
        return {id:hero,kind:'swap',slot:res.slot}
      }
      return {id:hero}
    }
    if(op==='bid'){
      const order=entry.orders[0]
      assert(q.hand.length===17&&Number.isInteger(q.seat)&&q.seat>=0&&q.seat<3&&order.includes(q.general))
      assert(Number.isInteger(q.grabTimes)&&q.grabTimes>=0&&q.grabTimes<=3&&typeof q.later==='boolean'&&(!q.later||q.grabTimes>=2))
      const handView={...q,grab:q.grabTimes>0}
      return {id:Number(entry.call(handView,opening.assess(handView),q.later))}
    }
    assert(op==='play'&&Number.isInteger(changed)&&changed>=0)
    const {baseRate,changesSoFar:ignored,...input}=q
    assert(Number.isInteger(baseRate)&&baseRate>=1&&baseRate<=4&&[0,1,2,3,4,5].some(i=>Math.min(32,baseRate*2**i)===input.rate))
    assert(input.heroes?.length===3&&input.heroes.every(h=>h>0))
    const obs=position(input),list=candidates(obs,input)
    const state=ai.observe(obs,list,baseRate)
    const [base,baseReason]=ai.choose(state,entry.rule,changed)
    const proof=state.s&&finish43(state.s,state.list,base)
    const prior=proof?proof.move:base
    const oldReason=proof?5:baseReason
    const move=revise(state,prior,oldReason,changed)
    const reason=move===prior?oldReason:7
    assert(list.includes(move))
    return {move:publicMove(move),reason}
  }
}
