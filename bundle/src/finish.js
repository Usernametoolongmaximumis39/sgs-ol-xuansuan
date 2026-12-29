// Minimum number of uncontested plays to shed a hand without skill triggers.
// Take runs (including winged aeroplanes) before the other melds. Once
// runs are fixed, only the multiset of multiplicities and the rocket matter.
const plainMemo = new Map()
function plain(counts) {
  counts = counts.filter(n=>n>0).sort((a,b)=>b-a)
  if (!counts.length || counts[0] <= 2) return counts.length
  const key = counts.join(',')
  if (plainMemo.has(key)) return plainMemo.get(key)
  let best = counts.length
  function rest() {
    const value = 1 + plain(counts)
    if (value < best) best = value
  }
  // Any meld with a body >= 3 can be taken first. If there is none,
  // playing every distinct rank as a group is at least as good.
  for (let i=0; i<counts.length && counts[i]>=3; i++) {
    if (i && counts[i-1]===counts[i]) continue
    const n=counts[i]
    for(let size=3;size<=n;size++) {
      counts[i]=n-size
      rest()
      for(let step=1;step<=2;step++) for(let j=0;j<counts.length;j++) {
        if(counts[j]<step || (j===i&&size===3))continue
        counts[j]-=step
        if(size===3)rest()
        else for(let k=j;k<counts.length;k++) {
          if(counts[k]<step || (i===j&&i===k))continue
          counts[k]-=step
          rest()
          counts[k]+=step
        }
        counts[j]+=step
      }
    }
    counts[i]=n
  }
  plainMemo.set(key,best)
  return best
}

const buckets=new Map()
function plainCost(h) {
  let b=0
  for(let r=3;r<=15;r++){
    const n=h[r]
    if(n) b+=n<13?16**(n-1):0
  }
  const jokers=h[16]+h[17]
  const cacheKey=b*4+jokers
  let best=buckets.get(cacheKey)
  if(best!==undefined)return best
  const a=[]
  for(let r=3;r<=15;r++)if(h[r])a.push(h[r])
  best=jokers===2?1+plain(a):16
  for(let j=0;j<jokers;j++)a.push(1)
  best=Math.min(best,plain(a))
  buckets.set(cacheKey,best)
  return best
}

// Rank histogram with 3..15 as base-13 digits and two bits for the jokers.
// Base 13 leaves room for extra copies, without rounding a JS number.
const unit=Array.from({length:18},(_,r)=>r===17?2:r===16?1:r>=3?4*13**(r-3):0)
const memo=new Map()
function solve(h,key,count){
  if(count<=1)return count
  const saved=memo.get(key)
  if(saved!==undefined)return saved
  let best=plainCost(h)
  if(best<=1||count<5)return best

  // Build the bit sets of feasible starting ranks once. Testing every
  // isolated card as a possible straight is expensive across a full legal set.
  let singles=0,pairs=0,triples=0
  for(let r=3;r<=14;r++){
    const n=h[r],mask=1<<r
    if(n)singles|=mask
    if(n>=2)pairs|=mask
    if(n>=3)triples|=mask
  }
  const adjacent=singles&(singles>>>1)
  singles=adjacent&(adjacent>>>2)&(singles>>>4)
  pairs&=(pairs>>>1)&(pairs>>>2)
  triples&=triples>>>1
  function wings(left,step,from,remain,size) {
    if(best<=1)return
    if(left===0){
      if(!size){best=1;return}
      if(best>2)best=Math.min(best,1+solve(h,remain,size))
      return
    }
    for(let r=from;r<=17;r++)if(h[r]>=step){
      h[r]-=step
      wings(left-1,step,r,remain-step*unit[r],size-step)
      h[r]+=step
    }
  }
  // A remaining group count of two can only be improved by a single run.
  // Longer runs and wider bodies first reduce the branching factor.
  for(let width=3;width>=1&&best>1;width--){
    const span=width===3?2:width===2?3:5
    let starts=width===3?triples:width===2?pairs:singles
    for(;starts&&best>1;starts&=starts-1){
      const first=31-Math.clz32(starts&-starts)
      let end=first,remain=key
      while(end<=14&&h[end]>=width){h[end]-=width;remain-=width*unit[end];end++}
      while(end>first){
        const n=end-first
        if(n>=span&&best>1){
          const left=count-width*n
          if(!left)best=1
          else{
            if(best>2)best=Math.min(best,1+solve(h,remain,left))
            if(width===3&&left>=n){
              wings(n,1,3,remain,left)
              if(left>=2*n)wings(n,2,3,remain,left)
            }
          }
        }
        --end;h[end]+=width;remain+=width*unit[end]
      }
    }
  }
  memo.set(key,best)
  return best
}

// h contains printed counts (excluding one optional flexible card).
// Only a feature, never used to reject or manufacture legal moves.
export function shedCount(h,wild=false){
  let key=0,count=0
  for(let r=3;r<=17;r++){
    if(h[r]>=12 || (r>=16&&h[r]>1))return Math.max(1,h.reduce((n,v)=>n+Number(!!v),0))
    key+=unit[r]*h[r];count+=h[r]
  }
  if(memo.size>120000)memo.clear()
  // Extremely large generated hands use a deterministic fallback. Cache
  // warmth must never alter the policy on the same public decision.
  if(count>26)return plainCost(h)
  if(!wild)return solve(h,key,count)
  if(!count)return 1
  let best=16
  for(let r=3;r<=15&&best>1;r++){
    h[r]++
    best=Math.min(best,solve(h,key+unit[r],count+1))
    h[r]--
  }
  return best
}
