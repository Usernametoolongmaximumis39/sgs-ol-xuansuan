// Scores use ranks, own legal choices, remaining counts, public identities and rate only.
import {classify} from './model-moves.js'
export const tag=a=>a.join('/')
export const ranks=a=>a.map(c=>c.rank).sort((x,y)=>y-x)
const seq=[0,1,2]
const limits={8:3,37:1,44:2,47:5,23:4}
const uniq=a=>Array.from(new Map(a.map(x=>[tag(x),x])).values())
export function options(q){
 const {i,k,c,h,pile,offer,m,u}=q
 if(m==='p')return q.options
 if(m==='d')return uniq(h.map(x=>[x]))
 if(m==='f')return uniq(offer.flatMap((x,j)=>offer.slice(j+1).map(y=>[Math.max(x,y),Math.min(x,y)])))
 const list=[[]]
 if(u>=limits[k])return list
 if(k===44)return [...list,...seq.filter(j=>c[j]>0&&c[j]<=10&&c[j]!==5).map(j=>[j])]
 if(k===8&&h.length>=2)return uniq([...list,...seq.filter(j=>j!==i&&c[j]>1).flatMap(j=>h.slice(0,Math.ceil(h.length/2)).map(x=>[j,x]))])
 if(k===47)return uniq([...list,...h.flatMap(x=>pile.map(y=>[x,y]))])
 if(k===23&&seq.includes(q.other)&&i!==q.other||k===37)return [[],[1]]
 return list
}
function count(h){
 const n=new Array(18).fill(0)
 for(const r of h)n[r]++
 return n
}
function group(n){
 let singles=0,pairs=0,trips=0,bombs=0,linked=0,length=0,chain=0,connected=0
 for(let r=3;r<=17;r++){
   const v=n[r]
   singles+=+(v===1);pairs+=+(v===2);trips+=+(v===3);bombs+=+(v>=4)
   length=r<15&&v>0?length+1:0
   chain=Math.max(chain,length);linked+=+(length>=5)
   connected+=+(r<15&&v>0&&n[r-1]>0)
 }
 return [singles,pairs,trips,bombs+n[16]*n[17],linked,chain,connected,n[15]+n[16]+n[17],n[16]+n[17]]
}
function canFinish(h){
 if(h.length>20||!h.length)return 0
 return +!!classify(h.map((rank,i)=>({rank,id:10000+rank*100+i,suit:1})))
}
function run(n,r){
 if(!r||r>14)return 0
 let length=1
 for(let j=r+1;j<=14&&n[j];j++)length++
 for(let j=r-1;j>=3&&n[j];j--)length++
 return length
}
export function features(q,opts){
 const {i,l,k,c,h,m,u,pt,pr,prev}=q
 const self=i===l,mate=self?-1:3-i-l,foe=j=>j>=0&&((j===l)!==self)
 const n=count(h),g=group(n),size=h.length
 const enemy=Math.min(...seq.filter(foe).map(j=>c[j]))
 const side=+(prev===mate&&mate>=0),danger=+(enemy<=3),late=+(size<=6)
 const ctx=[+self,+((i-l+3)%3===2),+(prev<0),side,danger,late,+(q.rate>=4)]
 const common=[1,...ctx,size/18,Math.min(enemy,18)/18,+(enemy<=2),+(enemy>=9),+(size>=13),+(size<=3),+(u>0),u/4,
   +(pt===1),+(pt===2),+(pt>=9000),pr/17,g[0]/7,g[1]/5,g[2]/3,Math.min(1,g[3]),g[4]/4,g[7]/4,
   +(mate>=0&&c[mate]<=4),+(mate>=0&&c[mate]>=10),+(q.rate>=8),+(q.rate>=16),+(q.pile.length>1),
   +(q.pile.some(r=>n[r]>=2)),+(q.pile.some(r=>r>=14)),+(k===23&&foe(q.other)),+(k===23&&c[q.other]<=3)]
 function vector(a){
   const active=a.length>0&&m!=='p'||m==='p'&&a[0]!==0
   const who=k===44||k===8?a[0]:k===23?q.other:null
   const j=m==='p'||who==null?-1:who,v=c[j]||0
   const take=m==='f'?a:m==='a'&&k===47?[a[1]]:[]
   const drop=m==='p'?a.slice(1):m==='d'||k===47?[a[0]]:k===8?[a[1]]:[]
   const r=drop[0]||0,t=take[0]||0,t2=take[1]||0
   const after=n.slice(),used=new Set(drop)
   for(const x of drop)after[x]--
   for(const x of take)after[x]++
   const post=group(after)
   const delta=post.map((x,z)=>x-g[z])
   const len=size+take.length-drop.length
   const split=[...used].filter(x=>after[x]>0).length
   const canOut=active&&len>=1&&len<=9&&drop.length+take.length?canFinish(after.flatMap((x,z)=>Array(x).fill(z))):0
   const v1=[1,+(j===i),+(j>=0&&j===mate),+foe(j),+(j===(i+1)%3),+(j===prev&&j>=0),v/20,
     +(v>0&&v<=2),+(v>0&&v<=4),+(v===5),+(v>=6&&v<=8),+(v>=9),+(v===10),
     +(foe(j)&&v<=4),+(foe(j)&&v>=6),+(j===mate&&v>=6&&mate>=0),+(j===i&&v>=6),
     +(foe(j)&&v===enemy),+(j===i&&v<5),+(j===i&&size===10),+(foe(j)&&v<=2),
     r/17,+(r===h.at(-1)),+(r===h[0]),+(r>=14),+(r>=15),+(r>=16),+(n[r]===1),+(n[r]===2),+(n[r]===3),+(n[r]>=4),
     +(run(n,r)>=5),split,+(split>0),t/17,t2/17,+(t>=14),+(t2>=14),+(t>=15),+(t2>=15),
     +(t>0&&t===t2),+(t&&n[t]===1),+(n[t]===2),+(n[t]>=3),+(n[t2]>0),+(n[t2]>=2),
     +(t>0&&t>r),+(t>0&&t===r),+(t>0&&run(n,t)>=5),...(delta.map(v=>Math.max(-2,Math.min(2,v)))),
     +canOut,+(len===1),+(len===2),+(len===3),+(len===0)]
   if(m==='p'){
     const type=a[0],high=Math.max(0,...drop)
     v1.push(+(type===1),+(type===2),+(type===3),+(type>=9000),+(drop.length>=5),drop.length/5,
       +(drop.length===2),+(drop.length===3),+(drop.length===4),+(high>=15),+(high>=16),high/17,
       +(drop.length===enemy),+(mate>=0&&drop.length===c[mate]),+(enemy<=1&&type===1),+(high===pr+1),
       +(!split&&drop.length>=3),+(high===17),+(type===9999),+(r>0&&r===Math.min(...h)))
   }
   const selected=[1,2,3,7,11,21,27,31,33,34,42,49,52,58]
   if(m==='p')selected.push(63,64,66,68,72,77)
   const arr=[...common,...v1,...ctx.flatMap(x=>selected.map(z=>.5*x*v1[z]))]
   if(!active)arr.fill(0)
   return arr
 }
 return opts.map(vector)
}
export function scores(q,opts,model){
 const w=model.heads[q.k+q.m]?.w
 if(!w||opts.length<2)return null
 return features(q,opts).map(x=>{
   if(x.length!==w.length)throw Error('feature size')
   let y=0
   for(let j=0;j<x.length;j++)y+=x[j]*w[j]
   if(!Number.isFinite(y))throw Error('invalid logit')
   return y
 })
}
export function preference(q,opts,base,model,margin){
 const y=scores(q,opts,model)
 if(!y||base<0)return base
 const best=y.indexOf(Math.max(...y))
 return y[best]-y[base]>margin?best:base
}
