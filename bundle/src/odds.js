// Public combinatorial features for a two-opponent information set.
// Every physical unseen standard card is dealt without replacement. A and B
// have fixed remaining capacities. A count-changing skill can violate this
// model, in which case we rescale the capacities and expose the discrepancy.
const choose=Array.from({length:55},()=>new Float64Array(55))
for(let n=0;n<=54;n++){
  choose[n][0]=choose[n][n]=1
  for(let k=1;k<n;k++)choose[n][k]=choose[n-1][k-1]+choose[n-1][k]
}
const empty=new Uint8Array(18)
const saturate=p=>Math.max(0,Math.min(1,p))
export function publicDistribution(unknown,knownA=empty,knownB=empty,countA,countB){
  const pile=new Uint8Array(18)
  let total=0,freeA=countA,freeB=countB
  for(let i=3;i<=17;i++){
    const seen=knownA[i]+knownB[i]
    pile[i]=Math.min(i>15?1:4,Math.max(0,unknown[i]-seen))
    total+=pile[i]
    freeA-=knownA[i];freeB-=knownB[i]
  }
  freeA=Math.max(0,freeA);freeB=Math.max(0,freeB)
  const a=Math.min(total,Math.round(total*freeA/Math.max(1,freeA+freeB)))
  const all=choose[total][a]
  const jokers=pile[16]+pile[17]
  const oneSeen=knownA[16]+knownA[17],twoSeen=knownB[16]+knownB[17]
  let row=new Float64Array(a+1),next=new Float64Array(a+1)
  function probabilities(mask){
    // higher[18*w+r] gives the chance that any covered seat holds
    // w cards of one rank STRICTLY higher than r. The row polynomial
    // counts ways to split higher ranks so neither seat reaches w.
    const higher=new Float32Array(90)
    let bomb=0,rocket=0
    for(let j=0;j<=jokers;j++){
      if((mask&1&&oneSeen+j>=2)||(mask&2&&twoSeen+jokers-j>=2))
        rocket+=choose[jokers][j]*(choose[total-jokers][a-j]||0)
    }
    for(let w=1;w<=4;w++){
      let lo=0,hi=0,left=total
      row[0]=1
      for(let r=w===1?17:15;r>=2;r--){
        let ways=0
        const m=choose[left],last=Math.min(a,hi)
        for(let i=Math.max(lo,a-left);i<=last;i++)ways+=row[i]*m[a-i]
        higher[w*18+r]=saturate(1-ways/all)
        if(r===2)break
        const n=pile[r]
        const minB=mask&2?Math.max(0,n+knownB[r]-w+1):0
        const maxA=mask&1?Math.min(n,w-1-knownA[r]):n
        if(minB>maxA||lo+minB>a||lo>hi){
          higher.fill(1,w*18+2,w*18+r)
          lo=1;hi=0
          break
        }
        if(!n)continue
        left-=n
        const end=Math.min(a,hi+maxA)
        next.fill(0,lo+minB,end+1)
        for(let i=lo;i<=hi;i++){
          const x=row[i]
          for(let j=minB;j<=maxA&&j+i<=end;j++)next[i+j]+=x*choose[n][j]
        }
        const prev=row;row=next;next=prev
        hi=end;lo+=minB
      }
      if(w===4){
        let neither=0
        for(let j=0;j<=jokers;j++){
          if((mask&1&&oneSeen+j>=2)||(mask&2&&twoSeen+jokers-j>=2))continue
          if(a-j>=lo&&a-j<=hi)neither+=row[a-j]*choose[jokers][j]
        }
        bomb=saturate(1-neither/all)
      }
    }
    return {higher,rocket:saturate(rocket/all),bomb}
  }
  return {pile,freeA,freeB,total,a,delta:freeA+freeB-total,
    one:probabilities(1),two:probabilities(2),both:probabilities(3)}
}
