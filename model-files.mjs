// Syntax and integrity checks shared by the inference process and the offline signer.
import {createHash, createPublicKey, verify} from 'node:crypto'
import {lstatSync, readdirSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

export const home = fileURLToPath(new URL('.', import.meta.url))
export const builtin = Object.freeze({
  version:'XS4.5-20261226-r1', revision:2,
  bundle:'ab35822269a91980e0fe0bca7d9ae70eaff60562088679eb4a23c14c9b30923a'
})
export const maxPacked = 64 * 1024 * 1024
export const maxUnpacked = 128 * 1024 * 1024
export const maxHeader = 2048
export const sha = bytes => createHash('sha256').update(bytes).digest('hex')
export const ensure = (ok, message) => { if (!ok) throw Error(message) }
const hash = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const label = s => typeof s === 'string' && /^[a-zA-Z0-9._-]{1,80}$/.test(s)
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x)

export function checkedFile(path, limit) {
  const stat = lstatSync(path)
  ensure(stat.isFile() && stat.size <= limit, '文件类型或大小异常。')
  return readFileSync(path)
}

// The public key comes from the source kit, never from the downloaded model.
export function verifyHeader(bytes) {
  ensure(bytes.length <= maxHeader, '模型更新头过大。')
  let h
  try { h = JSON.parse(bytes) } catch {}
  ensure(plain(h) && Object.keys(h).join() === 'format,revision,version,bundle,size,sha256,signature' &&
    h.format === 'xuansuan-local-v1' && label(h.version) && hash(h.bundle) && hash(h.sha256) &&
    Number.isSafeInteger(h.revision) && h.revision > 0 &&
    Number.isSafeInteger(h.size) && h.size > 0 && h.size <= maxPacked &&
    typeof h.signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(h.signature), '模型更新头不符合本机版格式。')
  const {signature, ...meta} = h
  const key = createPublicKey(checkedFile(join(home, 'update-public.pem'), 2048))
  ensure(key.asymmetricKeyType === 'ed25519' &&
    verify(null, Buffer.from(JSON.stringify(meta)), key, Buffer.from(signature,'base64')), '模型签名无效，已拒绝更新。')
  return meta
}

export function parseManifest(bytes, pin) {
  ensure(bytes.length <= 512 * 1024 && sha(bytes) === pin, '模型清单摘要不符。')
  const m = JSON.parse(bytes)
  ensure(m.api === 1 && label(m.version) && label(m.modelVersion) &&
    ['A','B','C'].every(k => label(m.models?.[k])) && plain(m.files) &&
    Object.keys(m.files).length <= 512 && m.files['adapter.mjs'] && m.files['examples.json'], '模型与当前推理程序不兼容。')
  const names = new Set(['bundle.json'])
  for (const [name, digest] of Object.entries(m.files)) {
    ensure(name.length <= 180 && /^(?:[\w-]+\/)*[\w-]+\.(?:m?js|json)$/.test(name) &&
      !/(?:^|\/)(?:con|nul|prn|aux|com\d|lpt\d|node_modules)(?:[./]|$)/i.test(name) &&
      !names.has(name.toLowerCase()) && hash(digest), '模型文件清单含有无效或重复路径。')
    names.add(name.toLowerCase())
  }
  return m
}

export function inspectBundle(dir, pin, collect) {
  ensure(lstatSync(dir).isDirectory(), '模型目录不可用。')
  const bytes = checkedFile(join(dir,'bundle.json'), 512 * 1024)
  const manifest = parseManifest(bytes, pin)
  const files = new Set(['bundle.json', ...Object.keys(manifest.files)])
  const dirs = new Set()
  for (const path of files) for (const m of path.matchAll(/\//g)) dirs.add(path.slice(0,m.index))
  function walk(prefix) {
    for (const entry of readdirSync(join(dir, prefix), {withFileTypes:true})) {
      const name = prefix + entry.name
      if (entry.isDirectory()) {
        ensure(dirs.has(name), '模型目录有额外目录。')
        walk(name + '/')
      } else ensure(entry.isFile() && files.delete(name), '模型目录有额外文件或链接。')
    }
  }
  walk('')
  ensure(!files.size, '模型目录缺少文件。')
  let total = bytes.length
  collect?.(bytes)
  for (const name of Object.keys(manifest.files).sort()) {
    const data = checkedFile(join(dir, name), maxUnpacked - total)
    ensure(sha(data) === manifest.files[name], '模型文件摘要不符。')
    total += data.length
    collect?.(data)
  }
  return manifest
}
