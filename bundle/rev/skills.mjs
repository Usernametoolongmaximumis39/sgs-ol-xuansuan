// Called synchronously inside the existing pilot, after the original safety and menu checks.
import {options, tag, scores} from './features.mjs'
import {classify} from './model-moves.js'
import {weights, enabled} from './weights.mjs'
const seats=[0,1,2]
const face=c=>Number.isSafeInteger(c?.id)&&!c.disabled&&!c.hidden&&!c.wildSkill&&!c.wild&&
  Number.isInteger(c.rank)&&c.rank>=3&&c.rank<=17

function query(s,k,m,u,prev,previous){
  if(!s?.completeHand||!seats.includes(s.selfSeat)||s.pending||s.trustee||s.ended||s.leaving||
     !Array.isArray(s.seats)||s.seats.length!==3||!Array.isArray(s.hand)||!s.hand.length||
     !s.hand.every(face)||new Set(s.hand.map(c=>c.id)).size!==s.hand.length||
     !Number.isInteger(u)||u<0||u>=({4:4,8:3,42:3,44:2})[k])return
  const rows=seats.map(j=>s.seats.find(p=>p.id===j))
  if(rows.some(p=>!p||![1,3].includes(p.role)||!Number.isInteger(p.count)||p.count<1||p.count>30)||
     rows.filter(p=>p.role===1).length!==1||rows[s.selfSeat].count!==s.hand.length)return
  const i=s.selfSeat,l=rows.findIndex(p=>p.role===1),role=(i-l+3)%3
  if(rows[i].generalId!=null&&rows[i].generalId!==7999+k)return
  if(!(k===44&&enabled.xun||k===8&&enabled.gan&&role!==0||
       k===4&&enabled.zhao&&role===1||k===42&&enabled.wang&&role===0))return
  if(k!==4&&(!Number.isInteger(s.rate)||s.rate<1||s.rate>32))return
  const h=s.hand.map(c=>c.rank)
  if((k===8||k===42)&&h.some((x,j)=>j&&x>h[j-1]))return
  if(![-1,...seats].includes(prev)||prev===i)return
  return {k,i,l,c:rows.map(p=>p.count),h:h.sort((a,b)=>b-a),pile:[],m,u,prev,
    pr:previous?.rank||0,pt:previous?.type||0,rate:s.rate}
}

// Same gates as the held-out imitation experiments. Keep the original when a legal option is missing.
function predict(q,base,legal){
  const list=options(q),key=tag(base),ref=list.findIndex(a=>tag(a)===key)
  if(ref<0||list.length<2||!list.every(a=>legal.has(tag(a)))||list.length!==legal.size)return base
  const y=scores(q,list,weights)
  const max=Math.max(...y),mass=y.slice(1).reduce((v,x)=>v+Math.exp(x-max),0)
  const p=mass/(mass+Math.exp(y[0]-max))
  if(p<.40)return []
  if(!ref&&p<.58)return base
  const j=y.indexOf(Math.max(...y.slice(1)),1)
  return ref&&y[j]-y[ref]<.30?base:list[j]
}

function copy(q,s,menu,base,action){
  const {h,i,c,u,prev}=q
  if(h.length<2||!menu.cards.every(face))return base
  const positions=[0,h.length>>1,h.length-1],eligible=[]
  for(const [pos,j] of positions.entries()){
    if(pos===1&&h.length%2===0||h[j]>=16)continue
    const card=s.hand[j]
    if(menu.cards.some(v=>v.id===card.id&&v.rank===card.rank))eligible.push({pos,card})
  }
  if(!eligible.length||menu.cards.some(v=>!eligible.some(a=>a.card.id===v.id)))return base
  const ref=base?eligible.find(a=>a.card.id===base.ids[0]):null
  if(base&&!ref)return base
  const ctx=[1,+(h.length<=7),+(prev===-1),0,+c.some((n,j)=>j!==i&&n<=3),+(u>=1)]
  const row=v=>{
    const r=v?.card.rank,n=h.filter(x=>x===r).length
    return [+!!v,+(v?.pos===0),+(v?.pos===1),+(n===1),+(n===2),+(n>=3),+(r>=14),+(h.includes(r-1)&&h.includes(r+1))]
  }
  const init=row(ref)
  let best=.025,answer=base
  for(const v of [null,...eligible]){
    const f=row(v)
    let y=0
    for(let j=0;j<6;j++)for(let a=0;a<8;a++)y+=ctx[j]*(f[a]-init[a])*weights.copy[j*8+a]
    if(y>best){best=y;answer=v?action([v.card.id]):null}
  }
  return answer
}

function active(s,input,menu,base){
  const k=input?.skill
  if(![44,8,42].includes(k)||!s?.adviceTurn||s.decision||input.requiredCardId||
     !menu||menu.key==null||menu.key!==s.adviceTurn.key||!Array.isArray(menu.targets)||!Array.isArray(menu.cards))return base
  const opt=s.skills?.find(p=>p.id===k&&p.enabled&&p.remaining!==0)
  if(!opt)return base
  const q=query(s,k,'a',input.uses,input.previous?input.previousSeat:-1,input.previous)
  if(!q||classify(s.hand,input.previous)||menu.targets.some(j=>!seats.includes(j))||
     new Set(menu.targets).size!==menu.targets.length)return base
  const action=(ids,target)=>({kind:'active',skill:k,ids,target,option:undefined,label:'发动'+(opt.label||k)})
  if(k===42)return copy(q,s,menu,base,action)
  if(k===44){
    const legal=new Set(['',...menu.targets.filter(j=>q.c[j]<=10&&q.c[j]!==5).map(String)])
    const b=predict(q,base?[base.target]:[],legal)
    return !b.length?null:b[0]===base?.target?base:action([],b[0])
  }
  if(base||q.h.length<2||q.c[q.l]<2||!menu.targets.includes(q.l))return base
  const left=s.hand.slice(0,Math.ceil(q.h.length/2))
  if(!left.every(c=>menu.cards.some(x=>face(x)&&c.id===x.id&&c.rank===x.rank)))return base
  const legal=new Set([''])
  for(const j of menu.targets)if(j!==q.i&&q.c[j]>1)for(const c of left)legal.add(tag([j,c.rank]))
  const [target,r]=predict(q,[],legal)
  const c=left.find(x=>x.rank===r)
  return target===q.l&&c?action([c.id],target):base
}

function response(s,d,opts,cancel,base){
  if(!cancel||cancel.kind!=='cancel'||!Array.isArray(opts)||!Array.isArray(s?.history)||
     ![4,44].includes(d?.skill)||!opts.length||opts.some(o=>o.enabled===false)||
     new Set(opts.map(o=>o.id)).size!==opts.length)return base
  const k=d.skill,me=s.seats?.find(p=>p.id===s.selfSeat)
  const prev=s.history.filter(p=>p.type==='play'&&p.seat!==s.selfSeat).at(-1)?.seat
  const uses=me?.skillUses?.[k]??s.history.filter(p=>p.type==='skill'&&p.seat===s.selfSeat&&p.skill===k).length
  const q=query(s,k,'r',uses,prev)
  if(!q||prev===-1)return base
  if(k===4){
    if(d.mode==='confirm'&&prev===q.l&&q.c[prev]>=3&&q.h.length>=2&&opts.some(o=>o.id===1))
      return {kind:'choose',id:1,label:'确认技能'}
    return base
  }
  if(d.mode!=='targets'||opts.some(o=>!seats.includes(o.id)))return base
  const legal=new Set(['',...opts.filter(o=>q.c[o.id]<=10&&q.c[o.id]!==5).map(o=>String(o.id))])
  const b=predict(q,base?.kind==='target'?[base.id]:[],legal)
  return b.length?{kind:'target',id:b[0],label:'节命选人'}:cancel
}

export function bind44(original){
  return {
    activeChoice(s,input,preview){
      let menu
      const base=original.activeChoice(s,input,preview?(...args)=>(menu=preview(...args)):preview)
      try{return active(s,input,menu,base)}catch{return base}
    },
    responseChoice(s,d,opts,cancel){
      const base=original.responseChoice(s,d,opts,cancel)
      try{return response(s,d,opts,cancel,base)}catch{return base}
    }
  }
}
