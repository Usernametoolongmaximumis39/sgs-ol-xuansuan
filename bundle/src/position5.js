/** Pre-auction menu decisions. Unknown replacement cards are never accepted as input. */
import assert from 'node:assert/strict'
export const modes=Object.freeze(['off','conserve','balance','aggressive'])
const possible=['boxes','callOrder','seen','locked','mode','remaining','cap','authorized',
  'secondsLeft','manualSelected','replaceTimes','cardCost']
const ids=new Set(Array.from({length:49},(_,i)=>8000+i).filter(h=>![8018,8029,8030].includes(h)))
export function usableMenu(boxes){
  return Array.isArray(boxes)&&boxes.length===3&&new Set(boxes).size===3&&boxes.every(h=>ids.has(h))
}
function createPolicy({order,value,rules,prior}){
  assert(order.length===46&&new Set(order).size===46&&order.every(h=>ids.has(h)))
  assert(prior.length===46&&prior.every(w=>w===1))
  assert(value.length===46&&value.every((v,i)=>Number.isFinite(v)&&Math.abs(v)<5000&&(!i||v<=value[i-1])))
  assert(rules.length===4&&rules.every(({limit,stop,cost},j)=>limit===j&&stop===3&&Number.isFinite(cost)&&cost>=0))
  const index=h=>order.indexOf(h)
  return view=>{
    const {boxes,seen,locked,mode='off',remaining=0,cap=0,authorized=false,
      secondsLeft,manualSelected,replaceTimes,cardCost=0}=view
    assert(usableMenu(boxes)&&modes.includes(mode))
    const best=Math.min(...boxes.map(index)),hero=order[best]
    const stop=(reason,info={})=>({action:'pick',hero,reason,gain:0,risk:0,...info})
    const rule=rules[modes.indexOf(mode)]
    if(!rule.limit||authorized!==true)return stop('disabled')
    if(!Number.isSafeInteger(remaining)||remaining<1||!Number.isSafeInteger(cap)||cap<1||cap>3)return stop('unavailable')
    if(!Number.isFinite(secondsLeft)||secondsLeft<=3)return stop('clock')
    if(manualSelected!==false||!Number.isFinite(cardCost)||cardCost<0||cardCost>1e6)return stop('incomplete')
    if(!Array.isArray(locked)||!Array.isArray(seen)||locked.length!==3||!locked.every(v=>typeof v==='boolean')||
       !Array.isArray(replaceTimes)||replaceTimes.length!==3||!locked.every((v,i)=>replaceTimes[i]===Number(v)))
      return stop('incomplete')
    const used=locked.filter(Boolean).length
    if(seen.length!==3+used||!seen.every(h=>ids.has(h))||new Set(seen).size!==seen.length||
       !boxes.every((h,i)=>locked[i]?seen.slice(3).includes(h):h===seen[i]))return stop('incomplete')
    if(used>=Math.min(rule.limit,cap))return stop('cap')
    if(best<rule.stop)return stop('strong')
    const slot=boxes.findIndex((h,i)=>!locked[i]&&h!==hero)
    if(slot<0)return stop('protected')
    const charge=rule.cost+cardCost
    const possible=Math.min(rule.limit-used,cap-used,remaining)
    const unseen=order.map(h=>!seen.includes(h))
    const memo=new Map()
    // All sequences of lower draws are equivalent. A better draw locks the new best.
    // The former best remains eligible if its original box has never been changed.
    function next(b,fixed,depth){
      if(depth>=possible||b<rule.stop||3-used-depth<=+!fixed)return 0
      const key=b*8+depth*2+ +fixed
      if(memo.has(key))return memo.get(key)
      const total=46-seen.length-depth
      let count=0,improve=0
      for(let j=0;j<b;j++)if(unseen[j]){
        improve+=value[j]-value[b]+Math.max(0,next(j,true,depth+1))
        count++
      }
      const rest=total-count
      assert(rest>=0)
      const unchanged=rest?rest*Math.max(0,next(b,fixed,depth+1)):0
      const answer=(improve+unchanged)/total-charge
      memo.set(key,answer)
      return answer
    }
    const gain=next(best,locked[boxes.indexOf(hero)],0)
    const oneStep=order.reduce((acc,h,j)=>acc+(j<best&&unseen[j]?value[j]-value[best]:0),0)/(46-seen.length)
    const info={gain,risk:0,oneStep,charge}
    if(gain<=1e-10)return stop('value',info)
    return {action:'swap',slot,reason:'improve',...info}
  }
}
export function buildPosition(profiles,profile){
  assert(['A','B','C'].includes(profile))
  const policies=[1,2,3].map(i=>createPolicy(structuredClone(profiles[profile+i])))
  return view=>{
    assert(view&&Object.getPrototypeOf(view)===Object.prototype&&
      Reflect.ownKeys(view).every(key=>possible.includes(key)),'unsupported opening fields')
    if(view.manualSelected===true)return {action:'hold',reason:'manual'}
    if(![1,2,3].includes(view.callOrder))return {action:'hold',reason:'callOrder'}
    return policies[view.callOrder-1](view)
  }
}
