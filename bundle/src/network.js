// Decision-time inputs: a public board or the caller's own 17 cards and public auction.
import assert from 'node:assert/strict'
const dims=[128,64,18]
export function network(models,bid){
  const width=bid?140:109
  const nets=models.map(net=>{
    assert(net.width===width&&net.layers.length===6)
    const p=net.layers.map(s=>Float32Array.from(new Float32Array(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer)))
    for(let k=0;k<3;k++){
      assert.equal(p[k*2].length,dims[k]*(k?dims[k-1]:width))
      assert.equal(p[k*2+1].length,dims[k])
    }
    return {p,net}
  })
  assert(nets.length>0)
  return (input,all=false)=>{
    const x=bid?[...input,input[131]*+(input[133]===0),input[131]*input[134],input[131]*input[133],+(input[133]===0),+(input[133]>=2)]:input
    assert(x.length===width&&x.every(Number.isFinite))
    const values=nets.map(({p,net})=>{
      let row=Float32Array.from(x,(v,i)=>Math.max(-6,Math.min(6,(v-net.mean[i])/net.scale[i])))
      for(let k=0;k<3;k++){
        const w=p[2*k],b=p[2*k+1],next=new Float32Array(b.length)
        for(let j=0,l=0;j<b.length;j++){
          let t=b[j]
          for(let i=0;i<row.length;i++)t+=w[l++]*row[i]
          next[j]=k===2?t:t/(1+Math.exp(-t))
        }
        row=next
      }
      const y=Array.from(row,(v,i)=>v*net.yscale[i]+net.ycenter[i])
      return y.slice(0,6).map((v,i)=>.70*v+.30*(y[i+12]-y[i+6]))
    })
    const mean=values[0].map((_,i)=>values.reduce((s,r)=>s+r[i],0)/values.length)
    assert(mean.every(Number.isFinite))
    return all?{mean,values}:mean
  }
}
// Linearization of log(income) - w log(cost) - (1-w) log(turns + overhead).
export function gain(row,rule){
  const [,income,cost,big,cap,turns]=row
  return income-cost*rule.price-turns*rule.pace-rule.tail*(big+cap)
}
export function consensus(y,rule){
  const mean=gain(y.mean,rule)
  const spread=Math.sqrt(y.values.reduce((s,row)=>s+(gain(row,rule)-mean)**2,0)/y.values.length)
  return {mean,spread}
}
