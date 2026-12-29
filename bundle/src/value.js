export function projectedAward(points,landlord,baseRate,score=50){
  if(points<=0||score!==50)return points
  return Math.max(0,points-(landlord?8:4)*baseRate)
}
