// Standalone process. The frozen model resolves its data relative to cwd.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {inspectBundle} from './model-files.mjs'
import {selected} from './updates.mjs'

const schemes = ['A', 'B', 'C']
const integer = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max

// Verify all three schemes against the bundled examples.
function selfTest(run, manifest) {
  const sample = JSON.parse(readFileSync('examples.json'))
  let checks = 0
  for (const [index, k] of schemes.entries()) {
    const i = index + 1
    assert.deepEqual(run(k, 'health'), {
      version: manifest.version, model: manifest.models[k],
      modelScheme: k, modelVersion: manifest.modelVersion
    })
    assert.equal(run(k, 'pick', sample.offers, 0).id, sample.expectedPick[i])
    checks++
    for (const {query, expected} of sample.openingChecks) {
      const available = query.remaining && query.timeLeftMs > 3000 ? query.available : []
      assert.deepEqual(run(k, 'opening', {...query, available}, 0), expected[i])
      checks++
    }
    for (const {query, expected} of sample.bidChecks) {
      assert.equal(run(k, 'bid', query, 0).id, expected[i])
      checks++
    }
    for (const {query, expected} of sample.playChecks) {
      const {reason, move} = run(k, 'play', query, 0)
      assert.deepEqual([reason, move.type, move.rank, move.cards.map(c => c.id), move.skill || 0], expected[i])
      checks++
    }
  }
  assert.equal(checks, 45)
  return {ok: true, version: manifest.version, schemes, checks}
}

function decide(run, scheme, {op, q, changed = 0}) {
  assert(Number.isSafeInteger(changed) && changed >= 0)
  if (op === 'opening') {
    const {candidates, bidOrder, limit = 0, remaining = 0, usedSlots = []} = q
    assert(limit === 0 && remaining === 0 && Array.isArray(usedSlots) && !usedSlots.length)
    assert(integer(bidOrder, 1, 3) && Array.isArray(candidates) && candidates.length === 3)
    assert(new Set(candidates).size === 3 && candidates.every(id => integer(id, 8000, 8048)))
    const result = run(scheme, op, {
      candidates, bidOrder, seen: candidates, limit, remaining, usedSlots,
      available: [], timeLeftMs: 0, inventory: 0
    }, 0)
    assert(!result.kind && candidates.includes(result.id))
    return {id: result.id}
  }
  assert(['health', 'pick', 'bid', 'play'].includes(op))
  if (op === 'bid') {
    assert(Array.isArray(q.hand) && q.hand.length === 17)
    assert(q.hand.every(c => integer(c.id, 1, 999999) && integer(c.rank, 3, 17) && integer(c.suit, 1, 5)))
    assert.equal(new Set(q.hand.map(c => c.id)).size, 17)
  }
  return run(scheme, op, q, changed)
}

function reply(line, run, scheme) {
  let id = null
  try {
    assert(line.length <= 1024 * 1024)
    const request = JSON.parse(line)
    assert(Number.isSafeInteger(request.id) && request.id >= 0)
    id = request.id
    assert(Object.keys(request).every(k => ['id', 'op', 'q', 'changed'].includes(k)))
    return {id, ok: true, result: decide(run, scheme, request)}
  } catch {
    // Never echo requests, hands, or internal assertion details.
    return {id, ok: false, error: 'UNSUPPORTED'}
  }
}

async function main(args) {
  const test = args.includes('--self-test')
  const options = args.filter(arg => arg !== '--self-test')
  const candidate = test && options.length === 2 && options[0] === '--candidate'
  if (!candidate && options.length && !(options.length === 2 && options[0] === '--scheme' && schemes.includes(options[1]))) {
    console.error('用法  node inference.mjs [--scheme A|B|C] [--self-test]')
    process.exitCode = 2
    return
  }
  const scheme = candidate ? 'B' : options[1] ?? 'B'
  const name = candidate && options[1] === 'builtin' ? '' : candidate ? options[1] : undefined
  const model = selected(name)
  const manifest = inspectBundle(model.dir, model.bundle)
  assert.equal(manifest.version, model.version)
  process.chdir(model.dir)
  const {create} = await import(pathToFileURL(join(model.dir, 'adapter.mjs')))
  const run = await create()
  if (test) {
    console.log(JSON.stringify(selfTest(run, manifest)))
    return
  }
  const lines = createInterface({input: process.stdin, crlfDelay: Infinity})
  for await (const line of lines) {
    const output = JSON.stringify(reply(line, run, scheme)) + '\n'
    if (!process.stdout.write(output)) await once(process.stdout, 'drain')
  }
}

main(process.argv.slice(2)).catch(() => {
  console.error('本地推理启动或校验失败，请检查 Node.js 版本和模型包完整性。')
  process.exitCode = 1
})
