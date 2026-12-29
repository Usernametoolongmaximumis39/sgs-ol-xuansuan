#!/usr/bin/env node
// Standalone entry shared with the local model bundle. No CLI home, account or recording access.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from './vendor/ws/wrapper.mjs';

const LOCAL = '127.0.0.1', PATH = '/sgs/poker/v1', PROTOCOL = 'sgs-poker-v1';
const ORIGIN = /^https?:\/\/(?:web\.sanguosha\.com|(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?)$/;
const MAX_REQUEST = 128 * 1024, MAX_REPLY = 64 * 1024;
const usage = '用法  sgs poker --model <本地推理程序.mjs> [--scheme A|B|C]  默认 B';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (x, keys) => object(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const token = x => typeof x === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(x);

function options(argv) {
  const args = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i], value = argv[i + 1];
    if (!['--model', '--scheme'].includes(key) || args.has(key) || !value || value.startsWith('-')) return;
    args.set(key, value);
  }
  const scheme = args.get('--scheme') ?? 'B', model = args.get('--model');
  if (!['A','B','C'].includes(scheme) || !model?.endsWith('.mjs') || /^[\\/]{2}|^[a-z]+:\/\//i.test(model)) return;
  return { entry: resolve(model), scheme };
}

function validRequest(msg, id) {
  return (exact(msg, ['id','op','q']) || exact(msg, ['id','op','q','changed'])) &&
    Number.isSafeInteger(msg.id) && msg.id === id &&
    ['play','pick','bid','opening'].includes(msg.op) &&
    (msg.op === 'pick' ? Array.isArray(msg.q) : object(msg.q)) &&
    (!Object.hasOwn(msg, 'changed') || Number.isSafeInteger(msg.changed) && msg.changed >= 0);
}

export async function runPoker(argv, {
  write = line => process.stdout.write(line + '\n'), warn = line => process.stderr.write(line + '\n'), signal,
} = {}) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) { write(usage); return 0; }
  const config = options(argv);
  if (!config) { warn(usage); return 2; }
  const { entry, scheme } = config;
  if (signal?.aborted) return 130;
  let model;
  try {
    if (!statSync(entry).isFile()) throw Error();
    model = spawn(process.execPath, [entry, '--scheme', scheme], {
      cwd: dirname(entry), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
      env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
    });
  } catch { warn('无法启动模型，请检查本地 .mjs 文件。'); return 7; }

  return new Promise(done => {
    let server, client, expires, heartbeat, stopped = false, nextId = 1, line = Buffer.alloc(0);
    const pending = new Map();
    const abort = () => stop(130);
    function stop(code, message) {
      if (stopped) return;
      stopped = true;
      process.off('SIGINT', abort);
      process.off('SIGTERM', abort);
      signal?.removeEventListener('abort', abort);
      clearTimeout(expires);
      clearInterval(heartbeat);
      for (const timer of pending.values()) clearTimeout(timer);
      for (const socket of server?.clients ?? []) socket.terminate();
      if (server && !client) server.close();
      // Windows keeps the model directory locked until the child has really exited.
      model.once('close', () => done(code));
      model.stdin.destroy();
      model.stdout.destroy();
      if (model.exitCode == null && model.signalCode == null) model.kill('SIGKILL');
      if (message) warn(message);
    }
    function modelFailed() { stop(7, '本地推理程序异常退出或响应格式不正确，请检查模型版本和文件。'); }
    function ask(request) {
      if (pending.size >= 4) return stop(7, '待处理请求过多，已断开。');
      let body;
      try { body = JSON.stringify(request); } catch { return stop(7, '请求格式不正确，已断开。'); }
      if (Buffer.byteLength(body) > MAX_REQUEST) return stop(7, '请求过大，已断开。');
      pending.set(request.id, setTimeout(() => stop(8, '本地推理超时，已断开。'), request.id ? 10000 : 30000));
      model.stdin.write(body + '\n');
    }
    function receive(raw, binary) {
      if (stopped) return;
      let msg;
      try { if (!binary) msg = JSON.parse(raw); } catch {}
      if (!validRequest(msg, nextId)) return stop(7, '请求格式或序号不匹配，已断开。');
      nextId++;
      ask({ ...msg, changed: msg.changed ?? 0 });
    }
    function pair(health) {
      let serverProof = randomBytes(16).toString('hex'), clientProof = randomBytes(16).toString('hex');
      server = new WebSocketServer({
        host: LOCAL, port: 0, path: PATH, maxPayload: MAX_REQUEST, perMessageDeflate: false,
        verifyClient: ({ origin, req }) => !client && !stopped && ORIGIN.test(origin) && req.url === PATH &&
          req.socket.remoteAddress === LOCAL && req.headers.host === LOCAL + ':' + server.address()?.port &&
          req.headers['sec-websocket-protocol'] === PROTOCOL,
      });
      server.on('error', () => stop(7, '无法开启本机配对端口。'));
      server.once('listening', () => {
        if (stopped) return server.close();
        expires = setTimeout(() => stop(8, '配对码已过期，请重新启动命令。'), 120000);
        write('请在三国斗地主的本地推理中粘贴下一行配对码。两分钟内有效，请勿分享。按 Ctrl+C 停止。');
        write(['sgspoker1', server.address().port, serverProof, clientProof].join('.'));
      });
      server.on('connection', socket => {
        socket.on('error', () => socket.terminate());
        if (client || stopped || server.clients.size > 4) return socket.terminate();
        const timer = setTimeout(() => socket.terminate(), 8000);
        socket.once('close', () => {
          clearTimeout(timer);
          if (socket === client) stop(0);
        });
        socket.send(JSON.stringify({ type: 'hello', proof: serverProof }));
        socket.once('message', (raw, binary) => {
          let msg;
          try { if (!binary && raw.length <= 1024) msg = JSON.parse(raw); } catch {}
          if (client || stopped || !exact(msg, ['type','proof']) || msg.type !== 'pair' || msg.proof !== clientProof)
            return socket.terminate();
          client = socket;
          serverProof = clientProof = '';
          clearTimeout(timer);
          clearTimeout(expires);
          // Stop accepting connections immediately. The paired socket remains open.
          server.close();
          for (const peer of server.clients) if (peer !== client) peer.terminate();
          let alive = true;
          client.on('pong', () => { alive = true; });
          heartbeat = setInterval(() => {
            if (!alive || client.readyState !== WebSocket.OPEN) return stop(8, '本机连接中断。');
            alive = false;
            client.ping();
          }, 15000);
          client.on('message', receive);
          client.send(JSON.stringify({ type: 'ready', health }));
        });
      });
    }
    function reply(raw) {
      const msg = JSON.parse(raw);
      if (!pending.has(msg?.id)) return modelFailed();
      clearTimeout(pending.get(msg.id));
      pending.delete(msg.id);
      if (msg.ok === true && exact(msg, ['id','ok','result']) && object(msg.result)) {
        if (msg.id === 0) {
          const h = msg.result;
          if (!exact(h, ['version','model','modelVersion','modelScheme']) || h.modelScheme !== scheme ||
              ![h.version, h.model, h.modelVersion].every(token)) return modelFailed();
          return pair(h);
        }
      } else if (!msg.id || msg.ok !== false || !exact(msg, ['id','ok','error']) || msg.error !== 'UNSUPPORTED')
        return modelFailed();
      if (client?.readyState !== WebSocket.OPEN || client.bufferedAmount > MAX_REPLY) return stop(7, '本机连接不可用。');
      client.send(JSON.stringify(msg));
    }
    // Bound the unfinished line too, even if a broken model never writes a newline.
    model.stdout.on('data', chunk => {
      try {
        while (!stopped && chunk.length) {
          const end = chunk.indexOf(10), part = end < 0 ? chunk : chunk.subarray(0, end);
          if (line.length + part.length > MAX_REPLY) return modelFailed();
          line = Buffer.concat([line, part]);
          if (end < 0) break;
          reply(line);
          line = Buffer.alloc(0);
          chunk = chunk.subarray(end + 1);
        }
      } catch { modelFailed(); }
    });
    model.stdout.on('error', modelFailed);
    model.stdin.on('error', modelFailed);
    model.on('error', modelFailed);
    model.once('exit', modelFailed);
    process.once('SIGINT', abort);
    process.once('SIGTERM', abort);
    signal?.addEventListener('abort', abort, { once: true });
    ask({ id: 0, op: 'health' });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runPoker(process.argv.slice(2));
}
