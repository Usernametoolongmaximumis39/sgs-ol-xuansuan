// Offline development only. Keep the original vote on unsupported or close calls.
import assert from 'node:assert/strict'
import {forecast,riskVote} from './role5.js'
import {makeBidRow} from './field.js'

export function channel(x){
  assert(Array.isArray(x)&&x.length===135&&x.every(Number.isSafeInteger))
  const [seat,n,later]=x.slice(132)
  assert(seat>=0&&seat<3&&[0,1].includes(later))
  if(later){
    assert(seat<2&&n>=2&&n<=3-seat)
    return 2
  }
  assert(n>=0&&n<=seat)
  return +(n>0)
}

export function advice(previous,candidate,unsupported){
  assert(Array.isArray(unsupported)&&unsupported.every(s=>[0,1,2].includes(s)))
  assert(new Set(unsupported).size===unsupported.length)
  const prior=forecast(previous),next=forecast(candidate)
  return (x,plain,rule)=>{
    assert(typeof plain==='boolean'&&['A','B','C'].includes(rule.profile))
    assert([rule.price,rule.tail,rule.pace,rule.bid].every(v=>Number.isFinite(v)&&v>=0))
    const stage=channel(x)
    const protect=stage===1&&rule.profile==='B'
    const eligible=!unsupported.includes(stage)
    const original=protect?riskVote(prior(x),rule,'farmer'):true
    const actions=eligible?next(x):null
    const guard=protect&&eligible?riskVote(actions,rule,'farmer'):original
    let proposed=plain
    if(eligible){
      const utility=v=>v[4]+v[7]-rule.price*(v[5]+v[8])-rule.pace*v[10]-rule.tail*(v[6]+v[9]+v[11])
      const delta=utility(actions[1])-utility(actions[0])
      assert(Number.isFinite(delta))
      if(Math.abs(delta)>rule.bid)proposed=delta>0
    }
    return {stage,plain,eligible,original,guard,proposed}
  }
}

// Changing the response model and changing the B veto are independently switchable.
export function vote(record,mask,guard){
  assert(Number.isSafeInteger(mask)&&mask>=0&&mask<8)
  assert(['prior','updated','off'].includes(guard))
  const choose=(mask&(1<<record.stage))?record.proposed:record.plain
  return choose&&(guard==='off'||(guard==='prior'?record.original:record.guard))
}

export function caller(ai,rule,review,mask,guard){
  assert(rule.profile==='B'||guard==='prior')
  return (q,v,later)=>{
    const plain=ai.caller(q,v,later,rule)
    const x=makeBidRow(q,v,later)
    assert(x[132]===q.seat&&x[133]===q.grabTimes&&x[134]===+later)
    return vote(review(x,plain,rule),mask,guard)
  }
}
