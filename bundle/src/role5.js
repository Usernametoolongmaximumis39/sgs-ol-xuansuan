// Fitted on synthetic training auctions, projected to the legal role outcomes of each public prefix.
import assert from 'node:assert/strict'
import {parameters,vector} from './student5.js'
const bounded=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))
const width=67
const numeric=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<1e6)
export function forecast(spec){
  parameters(spec,['format','stages'])
  assert(spec.format==='xs5-auction-stages-v1'&&spec.stages.length===3)
  for(const model of spec.stages){
    parameters(model,['center','scale','weight','bias','penalty'])
    assert(numeric(model.center,width)&&numeric(model.scale,width)&&model.scale.every(v=>v>=.1))
    assert(model.weight.length===width&&model.weight.every(v=>numeric(v,24))&&numeric(model.bias,24))
    assert([8,32,128,512,2048].includes(model.penalty))
  }
  return x=>{
    vector(x,true)
    const [gap,seat,n,late]=x.slice(131)
    const m=spec.stages[late?2:+(n>0)]
    const u=[+(seat===1),+(seat===2),+(n===2),+(n===3),+(x[36]>0),x[113],x[114],x[115],
      x[118],x[119],x[125],x[127],...x.slice(128,132),+(gap>0),Math.abs(gap),...x.slice(0,49)]
    assert.equal(u.length,width)
    const z=m.bias.slice()
    for(let i=0;i<width;i++){
      const t=bounded((u[i]-m.center[i])/m.scale[i],-6,6)
      for(let j=0;j<24;j++)z[j]+=t*m.weight[i][j]
    }
    const b=[z.slice(0,12),z.slice(12)]
    for(const a of b){
      for(let j=0;j<12;j++)a[j]=bounded(a[j],0,j<4||[6,9,11].includes(j)?1:Infinity)
      if(late)a.fill(0,1,4)
      if(n)a[3]=0
    }
    b[0][3]=0
    if(n||seat){b[0][0]=0;b[0].fill(0,7,10)}
    if(x[36]>0||late){b[1][0]=1;b[1].fill(0,1,7)}
    return b
  }
}
// Optional conservative veto. Base decisions are never turned into new raises.
export function riskVote(actions,rule,kind){
  const [no,yes]=actions
  const farmer=a=>a[4]-rule.price*a[5]-rule.tail*a[6]
  const full=a=>farmer(a)+a[7]-rule.price*a[8]-rule.tail*(a[9]+a[11])-rule.pace*a[10]
  const loss=farmer(yes)<farmer(no)
  const unlikely=yes[0]<1/3
  if(kind==='farmer')return !(unlikely&&loss)
  if(kind==='total')return !(unlikely&&loss&&full(yes)<full(no))
  throw Error('invalid veto')
}
