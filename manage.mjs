#!/usr/bin/env node
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const model = join(root, 'inference.mjs')
const usage = `用法  node manage.mjs [命令]

  start [--scheme A|B|C]  启动游戏配对，省略命令也可启动
  menu                    打开管理菜单
  status                  显示版本、档位和更新设置
  scheme A|B|C            保存默认档位
  doctor                  检查文件并验证当前模型
  check [更新包]          检查可用版本
  update [更新包]         校验并安装模型，临时指定的来源不会保存
  source 更新包|off       设置更新来源，off 恢复默认来源
  auto on|off             开关启动前自动更新
  rollback                回退到上一模型
  reset                   恢复内置模型

更新包可以是本机 .xsu 文件或 HTTPS 下载地址。路径含空格时请加双引号。`

function scheme(value) {
  const selected = value?.toUpperCase()
  if (!['A', 'B', 'C'].includes(selected)) throw new Error('请选择 A、B 或 C 档。')
  return selected
}

function describe(state) {
  const {version, revision, builtin, canRollback, scheme, source, auto} = state
  // Never print the saved URL path, query or local directories.
  const location = !source ? '本机 latest.xsu 优先，其次 GitHub' : /^https:\/\//i.test(source) ? 'HTTPS 地址' : '本地文件'
  console.log(`模型 ${version} · 修订 ${revision} · ${builtin ? '内置' : '已更新'} · 默认 ${scheme} 档`)
  console.log(`更新源 ${location} · 启动前更新${auto ? '已开启' : '已关闭'} · ${canRollback ? '可回退' : '暂无上一版'}`)
}

function checkFiles() {
  const required = new Set(['manage.mjs', 'inference.mjs', 'updates.mjs', 'model-files.mjs',
    'update-public.pem', 'poker.mjs', 'bundle/bundle.json',
    'LICENSE.md', 'notices/toolbox-LICENSE.txt', 'vendor/ws/LICENSE', 'vendor/ws/wrapper.mjs'])
  const seen = new Set()
  const sums = join(root, 'SHA256SUMS.txt')
  const index = lstatSync(sums)
  if (!index.isFile() || index.size > 512 * 1024) throw new Error()
  const lines = readFileSync(sums, 'utf8').trimEnd().split(/\r?\n/)
  for (const line of lines) {
    const match = /^([a-f0-9]{64})  ([\p{L}\p{N}_.\/-]+)$/u.exec(line)
    if (!match || seen.has(match[2])) throw new Error()
    const [, expected, name] = match
    const parts = name.split('/')
    let path = root
    for (const [i, part] of parts.entries()) {
      if (!part || part.endsWith('.') || /^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(part)) throw new Error()
      path = join(path, part)
      const stat = lstatSync(path)
      if (i === parts.length - 1 ? !stat.isFile() || stat.size > 128 * 1024 * 1024 : !stat.isDirectory()) throw new Error()
    }
    if (createHash('sha256').update(readFileSync(path)).digest('hex') !== expected) throw new Error()
    required.delete(name)
    seen.add(name)
  }
  if (required.size) throw new Error()
  return seen.size
}

function doctor() {
  console.log(`运行环境 Node.js ${process.versions.node} · ${process.platform} ${process.arch}`)
  try {
    console.log(`源码包校验通过，共 ${checkFiles()} 个文件。`)
  } catch {
    throw new Error('源码包文件缺失、已更改或校验清单异常。请将原版 ZIP 完整解压到新目录，再运行自检。')
  }
  const test = spawnSync(process.execPath, [model, '--self-test'], {
    cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true,
    env: process.platform === 'win32' ? {SystemRoot: process.env.SystemRoot} : {}
  })
  let result
  try { result = JSON.parse(test.stdout) } catch {}
  if (test.status !== 0 || result?.ok !== true || result.checks !== 45 ||
      JSON.stringify(result.schemes) !== '["A","B","C"]')
    throw new Error('当前模型自检失败。请在管理菜单回退上一版或恢复内置模型后再试。')
  console.log('当前模型自检通过，A、B、C 三档共 45 项。')
}

async function install(updates, source, automatic = false) {
  console.log('正在检查并校验模型更新…')
  const result = await updates.update(source, automatic)
  console.log(`${result.changed ? '已更新至' : '无需更新'} ${result.version} · 修订 ${result.revision}`)
  return result
}

async function start(updates, selected) {
  const settings = updates.status()
  let version = settings.version
  if (settings.auto) {
    try { version = (await install(updates, undefined, true)).version }
    catch (error) { console.error(`自动更新失败。${error.message} 继续使用原模型。`) }
  }
  const choice = selected || settings.scheme
  console.log(`正在启动本地推理 · ${version} · ${choice} 档`)
  const {runPoker} = await import('./poker.mjs').catch(() => {
    throw new Error('无法加载命令行或随包依赖。请运行自检，必要时重新解压源码包。')
  })
  return runPoker(['--model', model, '--scheme', choice])
}

async function execute(updates, command, input) {
  switch (command) {
    case 'status': return updates.status()
    case 'scheme': return updates.configure({scheme: scheme(input)})
    case 'source': return updates.configure({source: input === 'off' ? '' : input})
    case 'auto': return updates.configure({auto: input === 'on'})
    case 'rollback': return updates.rollback()
    case 'reset': return updates.reset()
    case 'update': await install(updates, input); return
    case 'check': {
      const result = await updates.check(input)
      console.log(`${result.available ? '发现可用更新' : '没有新版本'} · ${result.version} · 修订 ${result.revision}`)
    }
  }
}

async function menu(updates) {
  const rl = createInterface({input: process.stdin, output: process.stdout, crlfDelay: Infinity, historySize: 0})
  const lines = rl[Symbol.asyncIterator]()
  async function ask(prompt) {
    process.stdout.write(prompt + '  ')
    const {value} = await lines.next()
    return value?.trim().replace(/^"(.+)"$/, '$1')
  }
  try {
    for (;;) {
      console.log('\n玄算 · 本地管理')
      try { describe(updates.status()) } catch (error) { console.error(error.message) }
      console.log(`
  1  启动配对      2  切换档位      3  运行自检
  4  检查更新      5  更新模型      6  设置更新源
  7  自动更新      8  回退上一版    9  恢复内置
  0  退出\n`)
      const choice = await ask('请选择编号')
      if (choice === undefined || choice === '0') return 0
      if (choice === '1') break
      try {
        if (choice === '2') {
          const name = await ask('默认档位 A / B / C')
          if (name) await execute(updates, 'scheme', name)
        } else if (choice === '3') doctor()
        else if (choice === '4' || choice === '5') {
          const source = await ask('输入本机 .xsu 路径或 HTTPS 地址，直接回车沿用默认来源')
          if (source !== undefined) await execute(updates, choice === '4' ? 'check' : 'update', source || undefined)
        } else if (choice === '6') {
          const source = await ask('输入本机 .xsu 路径或 HTTPS 地址，off 恢复默认，回车取消')
          if (source) await execute(updates, 'source', source)
        } else if (choice === '7') {
          const next = updates.status().auto ? 'off' : 'on'
          if ((await ask(`${next === 'on' ? '开启' : '关闭'}启动前自动更新？输入 y 确认`))?.toLowerCase() === 'y')
            await execute(updates, 'auto', next)
        } else if (choice === '8' || choice === '9') {
          if ((await ask(`${choice === '8' ? '回退到上一版' : '恢复内置模型'}？输入 y 确认`))?.toLowerCase() === 'y')
            await execute(updates, choice === '8' ? 'rollback' : 'reset')
        } else console.error('请选择 0 到 9。')
      } catch (error) { console.error(error.message) }
    }
  } finally { rl.close() }
  return start(updates)
}

async function main(args) {
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('需要 Node.js 22 或更高版本。')
  console.log('本地玄算 · 仅限非商业使用 · LICENSE.md')
  if (args[0] === '--scheme') args.unshift('start')
  const [command = 'start', value, option] = args
  if (['help', '--help', '-h'].includes(command)) { console.log(usage); return 0 }
  const valid = (['menu', 'start', 'status', 'doctor', 'rollback', 'reset'].includes(command) && args.length <= 1)
    || (command === 'start' && value === '--scheme' && args.length === 3 && /^[abc]$/i.test(option))
    || (['update', 'check'].includes(command) && args.length <= 2 && value !== '')
    || (args.length === 2 && value && (command === 'source' || command === 'scheme' && /^[abc]$/i.test(value)
      || command === 'auto' && ['on', 'off'].includes(value)))
  if (!valid) { console.error(usage); return 2 }
  if (command === 'doctor') { doctor(); return 0 }
  const updates = await import('./updates.mjs').catch(() => {
    throw new Error('无法加载模型管理模块。请运行自检，必要时重新解压源码包。')
  })
  if (command === 'menu') return menu(updates)
  if (command === 'start') return start(updates, option === undefined ? undefined : scheme(option))
  const state = await execute(updates, command, value)
  if (state) describe(state)
  return 0
}

try { process.exitCode = await main(process.argv.slice(2)) }
catch (error) { console.error(error.message); process.exitCode = 1 }
