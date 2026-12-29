// Pre-auction alternatives trained on the natural and the composition-matched cohorts.
// Keep each ensemble member paired across the two training stages.
import assert from 'node:assert/strict'
import {engine as original} from './policy.js'
import {network,consensus} from './network.js'
import {json} from './json.js'
import {makeBidRow} from './field.js'
export function engine(g,second=true){
  const base=original(g)
  const first=network(json('bid.json'),true)
  const tuned=second?network(json('tuned.json'),true):null
  function caller(q,v,late,rule){
    const w=rule?.blend||0
    if(!w||rule.bid==null)return base.caller(q,v,late,rule)
    assert(tuned&&[.5,1].includes(w))
    const x=makeBidRow(q,v,late)
    const a=tuned(x,true)
    let y=a
    if(w<1){
      const b=first(x,true)
      const mix=(u,v)=>u.map((q,j)=>w*q+(1-w)*v[j])
      y={mean:mix(a.mean,b.mean),values:a.values.map((u,i)=>mix(u,b.values[i]))}
    }
    const {mean,spread}=consensus(y,rule)
    const gate=rule.bid+rule.uncertainty*spread
    return v.gap>0?mean>=-gate:mean>gate
  }
  return {...base,caller}
}

