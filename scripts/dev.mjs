#!/usr/bin/env node
/**
 * 跨平台单终端开发启动器：同时拉起后端 FastAPI (uvicorn) 与前端 Vite，
 * 日志按 [后端]/[前端] 彩色前缀区分，按 Ctrl+C 自动同时终止两个进程树。
 *
 * 用法：
 *   node scripts/dev.mjs
 *   node scripts/dev.mjs --open
 *   node scripts/dev.mjs --backend-port 8000 --web-port 5173
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BACKEND_DIR = path.join(ROOT, 'backend')
const WEB_DIR = path.join(ROOT, 'web')
const IS_WIN = process.platform === 'win32'

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
}

function logSystem(msg, color = COLORS.green) {
  console.log(`${color}[启动]${COLORS.reset} ${msg}`)
}

function parseArgs(argv) {
  const opts = {
    open: false,
    reload: true,
    bypassLock: false,
    backendPort: 8000,
    webPort: 5173,
    help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--open' || arg === '-o') opts.open = true
    else if (arg === '--no-reload') opts.reload = false
    else if (arg === '--bypass-lock') opts.bypassLock = true
    else if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--backend-port' && argv[i + 1]) {
      opts.backendPort = Number(argv[++i]) || 8000
    } else if (arg === '--web-port' && argv[i + 1]) {
      opts.webPort = Number(argv[++i]) || 5173
    }
  }
  return opts
}

function probePython(cmd) {
  const res = spawnSync(cmd, ['-c', 'import fastapi, uvicorn'], {
    stdio: 'ignore',
    windowsHide: true,
  })
  return res.status === 0
}

function resolvePython() {
  const candidates = []
  if (process.env.PYTHON) candidates.push(process.env.PYTHON)

  const venvPython = IS_WIN
    ? path.join(BACKEND_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(BACKEND_DIR, '.venv', 'bin', 'python')
  if (existsSync(venvPython)) candidates.push(venvPython)

  candidates.push('python')
  if (!IS_WIN) candidates.push('python3')

  for (const cmd of candidates) {
    if (probePython(cmd)) return cmd
  }

  // 若均未装依赖，至少返回一个可执行的 python 方便报错提示
  for (const cmd of candidates) {
    const res = spawnSync(cmd, ['--version'], { stdio: 'ignore', windowsHide: true })
    if (res.status === 0) return { cmd, missingDeps: true }
  }
  return null
}

function pipePrefixed(stream, prefix, color, target = process.stdout) {
  let buf = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk) => {
    buf += chunk
    let idx
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).replace(/\r$/, '')
      buf = buf.slice(idx + 1)
      if (line.length > 0) {
        target.write(`${color}${prefix}${COLORS.reset} ${line}\n`)
      }
    }
  })
  stream.on('end', () => {
    const rest = buf.replace(/\r$/, '')
    if (rest.length > 0) {
      target.write(`${color}${prefix}${COLORS.reset} ${rest}\n`)
    }
  })
}

function checkUrl(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 1000 }, (res) => {
      res.resume()
      resolve((res.statusCode ?? 500) < 500)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

function openBrowser(url) {
  if (IS_WIN) {
    spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true, windowsHide: true }).unref()
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { stdio: 'ignore', detached: true }).unref()
  } else {
    spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref()
  }
}

function killTree(child) {
  if (!child || child.exitCode !== null || child.killed) return
  if (IS_WIN && child.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    })
  } else {
    try {
      child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
  }
}

const opts = parseArgs(process.argv.slice(2))
if (opts.help) {
  console.log(`用法: node scripts/dev.mjs [选项]

选项:
  --open, -o             前后端就绪后自动打开浏览器
  --no-reload            关闭后端 uvicorn --reload 热重载
  --backend-port <端口>  后端端口（默认 8000）
  --web-port <端口>      前端端口（默认 5173）
  --help, -h             显示帮助`)
  process.exit(0)
}

const pyResolved = resolvePython()
if (!pyResolved) {
  logSystem('未检测到可用的 Python，请先安装 Python 3.11+ 或通过环境变量 PYTHON 指定路径。', COLORS.red)
  process.exit(1)
}
if (typeof pyResolved === 'object' && pyResolved.missingDeps) {
  logSystem(
    `检测到 Python (${pyResolved.cmd})，但缺少 fastapi/uvicorn，请先运行：cd backend && pip install -r requirements.txt`,
    COLORS.red,
  )
  process.exit(1)
}
const pythonCmd = typeof pyResolved === 'string' ? pyResolved : pyResolved.cmd

const viteBin = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js')
if (!existsSync(viteBin)) {
  logSystem('未检测到前端依赖 web/node_modules，请先运行：cd web && pnpm install（或 npm install）', COLORS.red)
  process.exit(1)
}

logSystem(`使用 Python: ${pythonCmd}`)
logSystem(`正在同一终端启动后端 (:${opts.backendPort}) 与前端 (:${opts.webPort})…`)

const backendArgs = [
  '-m',
  'uvicorn',
  'app.main:app',
  '--host',
  '127.0.0.1',
  '--port',
  String(opts.backendPort),
]
if (opts.reload) backendArgs.push('--reload')

const backend = spawn(pythonCmd, backendArgs, {
  cwd: BACKEND_DIR,
  env: { ...process.env, PYTHONUNBUFFERED: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
})

const webArgs = [viteBin, '--host', '127.0.0.1', '--port', String(opts.webPort)]
if (opts.bypassLock) webArgs.push('--bypass-lock')
const web = spawn(process.execPath, webArgs, {
  cwd: WEB_DIR,
  env: { ...process.env },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
})

pipePrefixed(backend.stdout, '[后端]', COLORS.cyan, process.stdout)
pipePrefixed(backend.stderr, '[后端]', COLORS.cyan, process.stderr)
pipePrefixed(web.stdout, '[前端]', COLORS.magenta, process.stdout)
pipePrefixed(web.stderr, '[前端]', COLORS.magenta, process.stderr)

let shuttingDown = false
let readyTimer = null

function shutdown(exitCode = 0, reason = null) {
  if (shuttingDown) return
  shuttingDown = true
  if (readyTimer) clearInterval(readyTimer)
  if (reason) logSystem(reason, exitCode === 0 ? COLORS.yellow : COLORS.red)
  killTree(web)
  killTree(backend)
  setTimeout(() => process.exit(exitCode), 150)
}

process.on('SIGINT', () => shutdown(0, '收到 Ctrl+C，正在同时关闭前后端服务…'))
process.on('SIGTERM', () => shutdown(0, '收到终止信号，正在同时关闭前后端服务…'))
process.on('exit', () => {
  killTree(web)
  killTree(backend)
})

backend.on('exit', (code, signal) => {
  if (shuttingDown) return
  shutdown(code ?? 1, `后端进程已退出 (code=${code ?? 'null'}, signal=${signal ?? 'none'})，正在联动关闭前端…`)
})
web.on('exit', (code, signal) => {
  if (shuttingDown) return
  shutdown(code ?? 1, `前端进程已退出 (code=${code ?? 'null'}, signal=${signal ?? 'none'})，正在联动关闭后端…`)
})

// 轮询等待前后端就绪，输出清晰访问提示
const backendHealthUrl = `http://127.0.0.1:${opts.backendPort}/api/health`
const webUrl = `http://127.0.0.1:${opts.webPort}`
let backendReady = false
let webReady = false
let attempts = 0

readyTimer = setInterval(async () => {
  if (shuttingDown) return
  attempts++
  if (!backendReady) backendReady = await checkUrl(backendHealthUrl)
  if (!webReady) webReady = await checkUrl(webUrl)

  if (backendReady && webReady) {
    clearInterval(readyTimer)
    readyTimer = null
    logSystem(`前后端均已就绪！`, COLORS.green)
    logSystem(`  前端界面 → ${webUrl}`, COLORS.green)
    logSystem(`  后端文档 → http://127.0.0.1:${opts.backendPort}/docs`, COLORS.green)
    logSystem(`  按 Ctrl+C 即可同时关闭前后端服务`, COLORS.dim)
    if (opts.open) openBrowser(webUrl)
  } else if (attempts >= 75) {
    clearInterval(readyTimer)
    readyTimer = null
  }
}, 400)
