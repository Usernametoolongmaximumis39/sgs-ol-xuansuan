import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync,
  rmSync, unlinkSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {builtin, checkedFile, ensure, home, maxHeader, maxPacked, maxUnpacked,
  parseManifest, sha, verifyHeader} from './model-files.mjs'

const store = join(home,'.xuansuan')
const statePath = join(store,'settings.json')
const folder = /^model-[a-zA-Z0-9]{6}$/
const defaults = {current:'', previous:null, scheme:'B', source:'', auto:false,
  highest:builtin.revision, digest:builtin.bundle}

function validateStore() {
  if (existsSync(store)) ensure(lstatSync(store).isDirectory(), '本地配置目录不能是链接。')
}

function sourcePath(input) {
  ensure(typeof input === 'string' && input === input.trim() && input.length <= 4096 &&
    !/[\x00-\x1f]/.test(input), '无效的更新源。')
  if (!input) return ''
  if (/^https:\/\//i.test(input)) {
    let url
    try { url = new URL(input) } catch {}
    ensure(url && !url.username && !url.password && !url.hash && !url.search,
      '请使用不带账号、口令、查询参数或片段的 HTTPS 更新地址。')
    return url.href
  }
  const local = input.replace(/^[a-z]:[\\/]/i,'')
  ensure(!/^[\\/]{2}/.test(input) && !local.includes(':') && /\.xsu$/i.test(input),
    '请选择本机 .xsu 文件或 HTTPS 地址。')
  return resolve(input)
}

function settings() {
  try {
    validateStore()
    if (!existsSync(statePath)) return {...defaults}
    const s = JSON.parse(checkedFile(statePath,32768))
    ensure(['A','B','C'].includes(s.scheme) && typeof s.auto === 'boolean' &&
      (s.current === '' || folder.test(s.current)) && (s.previous === null || s.previous === '' || folder.test(s.previous)) &&
      Number.isSafeInteger(s.highest) && s.highest >= builtin.revision && /^[a-f0-9]{64}$/.test(s.digest) &&
      sourcePath(s.source) === s.source, '无效配置')
    return s
  } catch { throw Error('读取本地配置失败，可用 reset 恢复内置模型。') }
}

function prepare() {
  try {
    mkdirSync(store,{recursive:true,mode:0o700})
    validateStore()
  } catch { throw Error('请将源码包完整解压到可写的本地目录。') }
}

// All downloads and testing happen before the atomic switch. Running model
// processes keep their original directory, even while the next one is installed.
function save(next, before) {
  prepare()
  const temp = join(store,randomUUID()+'.tmp')
  try {
    writeFileSync(temp, JSON.stringify(next), {flag:'wx',mode:0o600})
    if (before && JSON.stringify(settings()) !== JSON.stringify(before)) throw Error()
    renameSync(temp,statePath)
  } catch {
    try { unlinkSync(temp) } catch {}
    throw Error('配置已变化或无法保存，请检查目录权限并重试。')
  }
  return status()
}

export function selected(name = settings().current) {
  if (name === '') return {...builtin, dir:join(home,'bundle')}
  try {
    validateStore()
    ensure(typeof name === 'string' && folder.test(name), '无效版本')
    const root = join(store,name)
    ensure(lstatSync(root).isDirectory(), '无效目录')
    const header = verifyHeader(checkedFile(join(root,'header.json'),maxHeader))
    return {...header,dir:join(root,'bundle')}
  } catch { throw Error('模型版本记录损坏，请回退或恢复内置模型。') }
}

export function status() {
  const state = settings()
  const {version,revision} = selected(state.current)
  return {version,revision,builtin:!state.current,canRollback:state.previous !== null,
    scheme:state.scheme,source:state.source,auto:state.auto}
}

export function configure(changes) {
  const s = settings(), next = {...s}
  if ('source' in changes) next.source = sourcePath(changes.source)
  if ('auto' in changes) {
    ensure(typeof changes.auto === 'boolean', '更新开关无效。')
    next.auto = changes.auto
  }
  if ('scheme' in changes) {
    ensure(['A','B','C'].includes(changes.scheme), '请指定 A、B 或 C 档。')
    next.scheme = changes.scheme
  }
  return save(next,s)
}

async function stream(source) {
  if (!source && !existsSync(join(home,'latest.xsu'))) {
    source = 'https://github.com/Usernametoolongmaximumis39/sgs-ol-xuansuan/releases/latest/download/latest.xsu'
  }
  if (!source.startsWith('https://')) {
    const path = source || join(home,'latest.xsu')
    ensure(existsSync(path), '找不到更新包。请选择本地 .xsu 文件，或设置更新源。')
    const info = lstatSync(path)
    ensure(info.isFile() && info.size <= maxPacked + maxHeader + 1, '更新文件类型或大小无效。')
    return createReadStream(path)
  }
  const signal = AbortSignal.timeout(45000)
  let url = new URL(source)
  for (let i = 0; i <= 3; i++) {
    const res = await fetch(url, {redirect:'manual',signal,credentials:'omit',referrerPolicy:'no-referrer'})
    if (res.status === 200 && res.body) return res.body
    await res.body?.cancel()
    const location = res.headers.get('location')
    ensure([301,302,303,307,308].includes(res.status) && location,'无法下载更新，请检查更新地址。')
    url = new URL(location,url)
    ensure(url.protocol === 'https:' && !url.username && !url.password,'更新地址跳转被拒绝。')
  }
  throw Error('更新地址跳转过多。')
}

// An automatic startup check should not download the same weights every time.
async function receive(source, state, headerOnly, automatic = false) {
  const current = selected(state.current)
  let header = Buffer.alloc(0), meta, payload, offset = 0
  try {
    for await (const chunk of await stream(source)) {
      let part = Buffer.from(chunk)
      if (!meta) {
        const eol = part.indexOf(10)
        const n = eol < 0 ? part.length : eol
        ensure(header.length + n <= maxHeader, '更新文件格式无效。')
        header = Buffer.concat([header,part.subarray(0,n)])
        if (eol < 0) continue
        meta = verifyHeader(header)
        const {revision,version,bundle,size} = meta
        ensure(revision >= state.highest, '更新版本过旧。需要返回旧版时请使用回退。')
        ensure(revision !== state.highest || bundle === state.digest, '相同修订号的模型内容不一致。')
        const available = revision > current.revision
        if (headerOnly || automatic && !available) return {version,revision,available}
        payload = Buffer.alloc(size)
        part = part.subarray(n+1)
      }
      ensure(offset + part.length <= payload.length, '更新文件长度不符。')
      payload.set(part,offset)
      offset += part.length
    }
  } catch (e) {
    if (e.constructor === Error && !e.code && /^[\u4e00-\u9fa5]/.test(e.message)) throw e
    throw Error('读取更新失败，请检查本地文件或网络连接。')
  }
  ensure(meta && offset === meta.size && sha(payload) === meta.sha256, '更新不完整或摘要不符，已保留原模型。')
  return {revision:meta.revision, version:meta.version, available:meta.revision > current.revision, header, meta, payload}
}

function unpack(root, candidate) {
  const raw = gunzipSync(candidate.payload,{maxOutputLength:maxUnpacked})
  let cursor = 0
  function take(limit) {
    const n = raw.readUInt32BE(cursor)
    cursor += 4
    ensure(n <= limit && cursor + n <= raw.length, '更新数据长度不符。')
    cursor += n
    return raw.subarray(cursor-n,cursor)
  }
  function put(path,bytes) {
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,bytes,{flag:'wx'})
  }
  put(join(root,'header.json'), candidate.header)
  put(join(root,'LICENSE.md'), take(65536))
  put(join(root,'notices/toolbox-LICENSE.txt'), take(65536))
  const bytes = take(512*1024)
  const manifest = parseManifest(bytes,candidate.meta.bundle)
  ensure(manifest.version === candidate.version, '模型版本不符。')
  put(join(root,'bundle/bundle.json'),bytes)
  for (const name of Object.keys(manifest.files).sort()) {
    const data = take(maxUnpacked)
    ensure(sha(data) === manifest.files[name], '模型文件不完整。')
    put(join(root,'bundle',name), data)
  }
  ensure(cursor === raw.length, '模型有额外数据。')
}

function testModel(name) {
  const model = selected(name)
  const run = spawnSync(process.execPath,[join(home,'inference.mjs'),'--self-test','--candidate',name || 'builtin'],{
    cwd:home,windowsHide:true,timeout:30000,encoding:'utf8',maxBuffer:65536,
    env: process.platform === 'win32' ? {SystemRoot:process.env.SystemRoot} : {}
  })
  let result
  try { result = JSON.parse(run.stdout) } catch {}
  ensure(run.status === 0 && result?.ok && result.version === model.version && result.checks === 45,
    '模型自检失败，未切换版本。')
}

export function check(source) {
  const s = settings()
  return receive(sourcePath(source ?? s.source), s, true)
}

export async function update(source, automatic = false) {
  const s = settings()
  const candidate = await receive(sourcePath(source ?? s.source), s, false, automatic)
  const {version,revision,available} = candidate
  if (!available) return {version,revision,changed:false}
  prepare()
  let root
  try {
    root = mkdtempSync(join(store,'model-'))
    unpack(root,candidate)
    const name = root.slice(store.length+1)
    testModel(name)
    save({...s,current:name,previous:s.current,highest:revision,digest:candidate.meta.bundle},s)
  } catch {
    // This is exclusively our newly created staging directory.
    if (root && dirname(root) === store && folder.test(root.slice(store.length+1)) && settings().current !== root.slice(store.length+1)) {
      try { rmSync(root,{recursive:true,force:true}) } catch {}
    }
    throw Error('模型解包、自检或切换失败，原模型未被覆盖。请检查磁盘空间和版本兼容性。')
  }
  return {version,revision,changed:true}
}

export async function rollback() {
  const s = settings()
  ensure(s.previous !== null, '暂无可回退的版本。')
  testModel(s.previous)
  return save({...s,current:s.previous,previous:null,auto:false},s)
}

export async function reset() {
  testModel('')
  let s
  try { s = settings() } catch {}
  return save({...s || defaults,current:'',previous:null,auto:false},s)
}
