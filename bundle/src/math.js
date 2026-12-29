export const sigmoid = z => 1 / (1 + Math.exp(-z))
export function logSumExp(scores) {
  let peak = -Infinity, sum = 0
  for (const z of scores) peak = Math.max(z, peak)
  for (const z of scores) sum += Math.exp(z - peak)
  return peak + Math.log(sum)
}
