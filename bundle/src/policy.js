import assert from 'node:assert/strict'
import {network,gain,consensus} from './network.js'
import {makeBidRow} from './field.js'
import {alternatives} from './position.js'
import {beliefModel} from './belief.js'
import {canExit} from './think.js'
import {search,dominance} from './search.js'
const configured={"draws":20,"limit":57,"hand":21,"width":5,"prior":0.009,"margin":0.015,"ceiling":0.999,"depth":16,"scale":0.9}
import {projectedAward} from './value.js'
import {json} from './json.js'
export const config={...configured,limited:true}
export const base='base'
export function metrics(r,l,b,t){
  const v=projectedAward(r*(l?100:50),l,b,50)
  return [+(r>0),Math.max(0,v),Math.max(0,-v),+(v<=-800),+(r===-32),t]
}
function compare(s,b,z,rule){
  if(!z||s.rate>=32||z.extra!==0||rule.se===null)return null
  const root=s.seat===s.landlord,ref=z.best,results=z.outcomes
  let value=0,choice=null
  for(let i=0;i<results.length;i++)if(i!==ref){
    let n=0,sum=0,sq=0,lost=0,big=0,changes=0,turns=0
    for(let j=0;j<z.draws;j++){
      const x=results[ref][j],y=results[i][j]
      if(!x||!y)continue
      n++
      const a=metrics(x,root,b,z.turns[ref][j]),c=metrics(y,root,b,z.turns[i][j])
      const u=gain(c,rule)-gain(a,rule)
      sum+=u;sq+=u*u;changes+=+(x!==y);turns+=c[5]-a[5]
      lost+=+(x>0&&y<0)
      big+=c[3]-a[3]
    }
    if(n<16||changes<2||lost>rule.flips||big>rule.big)continue
    const mean=sum/n
    const sem=Math.sqrt(Math.max(0,(sq-sum*sum/n)/(n*(n-1))))
    const gap=mean-rule.se*sem-rule.fee
    if(gap>value){value=gap;choice=i}
  }
  return choice
}
export function engine(g){
  const bid=network(json('bid.json'),true),play=network(json('play.json'),false)
  const belief=beliefModel(json('models/belief/policy.json'))
  const actor=g.actor.model
  assert(config.draws===20&&config.depth===16)
  function caller(q,v,late,rule){
    const yes=v.gap>0
    if(!rule||rule.bid==null)return yes
    const z=bid(makeBidRow(q,v,late),true)
    const {mean,spread}=consensus(z,rule)
    const gate=rule.bid+rule.uncertainty*spread
    return yes?mean>=-gate:mean>gate
  }
  function observe(s,list,b,draws=20,forcedActor=actor){
    assert(list.length>=1&&Number.isInteger(b)&&b>=1&&b<=4)
    if(list.length===1)return {list,original:list[0]}
    const p=forcedActor.evaluate(s,list)
    const z=!draws||s.turn>=350||s.counts.some(c=>c>24)?null:search(forcedActor,s,p.ranked,p.value,config,belief)
    const original=z?list[z.index]:p.ranked[0].move
    return {s,p,z,list,original,b}
  }
  function choose(state,r,changed=0){
    const {s,p,z,list,original,b}=state
    if(!r||!s||changed>=r.maxChanges||canExit(list,s.hand.length))return [original,0]
    if(z){
      if(r.dominance&&z.extra===0&&s.rate<32){
        let best=0,alt=null
        for(let i=0;i<z.outcomes.length;i++)if(i!==z.best){
          const pass=dominance(z.outcomes[z.best],z.outcomes[i])
          if(pass&&pass.gain>best){best=pass.gain;alt=p.ranked[i].move}
        }
        if(alt)return [alt,1]
      }
      const index=compare(s,b,z,r)
      if(index!==null)return [p.ranked[index].move,2]
      if(z.best!==0||r.searched===false)return [original,0]
    }
    const lord=s.seat===s.landlord
    if(r.action==null||s.rate>=32||(r.farmOnly&&lord))return [original,0]
    if(!state.options){
      state.options=alternatives(s,p,b).map(a=>[a,play(a.row,true)])
    }
    let best=r.action,chosen=original
    for(const [a,y] of state.options){
      const {mean,spread}=consensus(y,r)
      const v=mean-r.uncertainty*spread
      if(v<=best)continue
      // Preserve any clear search rejection and avoid extrapolation beyond its candidate set.
      if(z){
        const j=p.ranked.findIndex(m=>m.move===a.choice.move)
        if(j<0||j>=z.scores.length||z.scores[j]<z.scores[0]-.05)continue
      }
      chosen=a.choice.move;best=v
    }
    return [chosen,chosen!==original?4:0]
  }
  return {observe,choose,caller}
}
