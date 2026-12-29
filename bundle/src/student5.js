// Stripped student inference. No simulator, teacher, RNG, current deal or mutable cross-request cache.
import assert from 'node:assert/strict'
export function parameters(x,fields){
  assert(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join('|')===fields.slice().sort().join('|'),'unexpected input fields')
}
function numbers(a,n,limit=5e4){
  assert(Array.isArray(a)&&a.length===n&&Object.keys(a).length===n)
  for(let j=0;j<n;j++)assert(Object.hasOwn(a,j)&&Number.isFinite(a[j])&&Math.abs(a[j])<limit)
}
export function vector(input,bid){
  numbers(input,bid?135:109)
  if(bid){
    assert(input.every(Number.isInteger)&&[0,1,2].includes(input[132])&&[0,1,2,3].includes(input[133])&&[0,1].includes(input[134]))
    assert(!input[134]||input[133]>=2)
    return [...input,input[131]*+(input[133]===0),input[131]*input[134],input[131]*input[133],+(input[133]===0),+(input[133]>=2)]
  }
  assert([1,2,3,4,6,8,12,16,24,32].includes(input[12])&&[1,2,3,4].includes(input[13]))
  return input
}
