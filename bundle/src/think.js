import { encodeDecision, STATE, ACTION } from './strategy.js'
import { logSumExp, sigmoid } from './math.js'
import { matrixEngine } from './matrix.js'
import { WIDE_STATE,WIDE_ACTION } from './relations.js'
import { TACTICAL_STATE,TACTICAL_ACTION } from './tactics.js'

export const layout='sight-384x128-v2'
export const wideLayout='relations-640x192-v3'
export const tacticalLayout='tactics-896x256-v5'
function floats(encoded) {
  const data=atob(encoded)
  if(data.length%4)throw Error('策略参数编码不完整')
  const out=new Uint8Array(data.length)
  for(let i=0;i<data.length;i++)out[i]=data.charCodeAt(i)
  const w=new Float32Array(out.buffer)
  if(!w.every(Number.isFinite))throw Error('策略权重包含非法数值')
  return w
}

export function createStrategist(spec,{simd=true}={}) {
  const tactical=spec.layout===tacticalLayout,wide=tactical||spec.layout===wideLayout
  const obsSize=tactical?TACTICAL_STATE:wide?WIDE_STATE:STATE
  const moveSize=tactical?TACTICAL_ACTION:wide?WIDE_ACTION:ACTION
  if(spec.format!==2||!wide&&spec.layout!==layout)throw Error('不是可识别的自对弈策略')
  const priorScale=spec.priorScale??1
  if(spec.pool!=null&&spec.pool!=='mean-max-v1')throw Error('未知的候选汇总方式')
  const {sizes=null}=spec
  let infer=null
  if(sizes){
    if(sizes.length!==4||!sizes.every(n=>n>0&&n<=512&&n%16===0))throw Error('模型隐藏层尺寸不正确')
    const [a,b,c,d]=sizes
    const weights=floats(spec.parameters)
    const engine=matrixEngine(weights,simd)
    let index=0
    function block(m,n,bias=true) {
      const w=index
      index+=m*n
      const base=bias?weights.subarray(index,index+n):null
      if(bias)index+=n
      return {w,m,n,base}
    }
    const h1=block(obsSize,a),h2=block(a,b),value=block(b,1)
    const shared=block(b,c),action=block(moveSize,c,false),hidden=block(c,d),score=block(d,1,false)
    const pooled=spec.pool?block(c*2,d,false):null,pooledValue=pooled?block(c*2,1,false):null
    if(index!==weights.length)throw Error('自对弈网络参数长度不匹配')
    const head=(h,layer)=>{
      let z=layer.base?.[0]??0
      for(let i=0;i<h.length;i++)z+=h[i]*weights[layer.w+i]
      return z
    }
    const y1=new Float32Array(a),y2=new Float32Array(b),context=new Float32Array(c)
    const x1=new Float32Array(c),x2=new Float32Array(d)
    const aggregate=new Float32Array(c*2),offset=new Float32Array(d)
    let activations=new Float32Array(0)
    infer=({g,x,prior},out)=>{
      engine(y1,g,h1);engine(y2,y1,h2)
      engine(context,y2,shared,shared.base,false)
      const estimate=head(y2,value)
      if(pooled){
        const n=out.length
        if(activations.length<n*c)activations=new Float32Array(n*c)
        aggregate.fill(0)
        for(let i=0;i<n;i++){
          engine(x1,x.subarray(i*moveSize,(i+1)*moveSize),action,context)
          activations.set(x1,i*c)
          for(let j=0;j<c;j++){
            aggregate[j]+=x1[j]
            if(x1[j]>aggregate[j+c])aggregate[j+c]=x1[j]
          }
        }
        for(let j=0;j<c;j++)aggregate[j]/=n
        engine(offset,aggregate,pooled,hidden.base,false)
        for(let i=0;i<n;i++){
          engine(x2,activations.subarray(i*c,(i+1)*c),hidden,offset)
          out[i]=head(x2,score)+prior[i]*priorScale
        }
        return estimate+head(aggregate,pooledValue)
      }
      for(let i=0;i<out.length;i++){
        engine(x1,x.subarray(i*moveSize,(i+1)*moveSize),action,context)
        engine(x2,x1,hidden)
        out[i]=head(x2,score)+prior[i]*priorScale
      }
      return estimate
    }
  }
  function predict(encoded){
    const {prior,finish}=encoded
    const logits=new Float32Array(prior.length)
    let v=0
    if(infer)v=infer(encoded,logits)
    else for(let i=0;i<prior.length;i++)logits[i]=prior[i]*priorScale
    // A legal empty hand is terminal. Keep a guaranteed win ahead of
    // any statistical score. Feed this flag to the value model as well.
    if(finish>=0){
      let max=-Infinity
      for(let i=0;i<prior.length;i++)if(i!==finish&&logits[i]>max)max=logits[i]
      logits[finish]=Math.max(logits[finish],max+18)
    }
    return {logits,value:finish>=0?1:sigmoid(v),raw:v}
  }
  function decide(state,choices,option=false) {
    const encoded=encodeDecision(state,choices,option,wide,tactical)
    const p=predict(encoded)
    let index=0
    for(let i=1;i<p.logits.length;i++)if(p.logits[i]>p.logits[index])index=i
    return {...p,encoded,index}
  }
  function evaluate(state,choices,option=false){
    const {logits,value}=decide(state,choices,option)
    const norm=logSumExp(logits)
    const ranked=choices.map((move,index)=>({move,index,score:logits[index],probability:Math.exp(logits[index]-norm)}))
      .sort((a,b)=>b.score-a.score||a.index-b.index)
    return {ranked,value}
  }
  return {decide,evaluate,predict,spec}
}

export function canExit(moves,size) {
  return moves.some(m=>!m.bluff&&m.skill!==18&&m.cards.length>=size&&
    m.cards.length-Number(m.skill===13)===size)
}
