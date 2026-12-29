import { bySkill } from './generals.js'

export const auctionWidth=128
// All numbers are small integers. Divide by 32 in both the trainer and the
// browser. Strictly pre-auction: there are no bottom cards or turn features.
export function bidFeatures({general,hand}) {
  const skill=general-7999
  if(!Number.isSafeInteger(general)||!bySkill[skill]?.name)throw Error('叫牌武将无效')
  if(!Array.isArray(hand)||hand.length!==17)throw Error('叫牌需要本席十七张起手牌')
  const x=new Uint8Array(auctionWidth),counts=new Uint8Array(18),seen=new Uint8Array(80)
  x[skill-1]=32
  for(const {suit,rank} of hand){
    const code=(suit-1)*16+rank-3
    if(!Number.isInteger(rank)||rank<3||rank>17||!Number.isInteger(suit)||
        (rank>15?suit!==5:suit<1||suit>4)||seen[code])throw Error('起手牌含重复牌或非法花色点数')
    seen[code]=1
    x[49+(rank-3)*4+counts[rank]++]=32
    if(suit<=4)x[108+suit]+=4
  }
  if(counts[16]&&counts[17])x[113]=32
  x[114]=4*(counts[15]+2*counts[16]+3*counts[17])
  for(let r=3;r<=15;r++){
    const n=counts[r]
    if(n)x[114+n]+=4
    if(r<=10&&n===1)x[125]+=4
  }
  for(let level=1;level<=3;level++){
    const goal=[0,5,3,2][level]
    let run=0
    for(let r=3;r<=14;r++){
      run=counts[r]>=level?run+1:0
      x[118+level]=Math.max(x[118+level],run*4)
      if(run>=goal)x[121+level]+=4
    }
  }
  x[126]=x[110]+x[112]
  x[127]=4*(counts[14]+counts[15]+counts[16]+counts[17])
  return x
}
