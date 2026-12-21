/**
 * dsh-wait-music — loop an audio file while DSH waits for the user.
 *
 * It observes the two human-interaction waterfalls in the Host:
 *   - approval/request       (tool permission / authorization decisions)
 *   - user-questions/request (ask_user_question, plan review, option choices)
 *
 * Our listener is registered with `prepend: true`, so it sits in front of the
 * UI answerer and wraps its whole pending lifetime: start the audio, await
 * `next()`, and stop the audio once the answer (or a cancellation) comes back.
 * Multiple concurrent requests share one player, and the audio stops only when
 * the last pending request settles.
 *
 * Playback is a short-lived, hidden Windows PowerShell process using the
 * built-in MCI/winmm MP3 device. This avoids the Windows Toast API (which
 * fails with 0x80073D54 on this installation) and the browser autoplay policy.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-wait-music'
export const inject = []

const HERE = dirname(fileURLToPath(import.meta.url))
const PLAYER = join(HERE, 'player.ps1')
const AUDIO_FILENAME = 'wait-music.mp3'

/**
 * Portable default: each user puts their own copy under their Music folder.
 * The audio file itself is intentionally not bundled in the package.
 */
function defaultAudioFile() {
  return join(homedir(), 'Music', 'dsh-wait-music', AUDIO_FILENAME)
}

const DEFAULTS = {
  /** Master switch. */
  enabled: true,
  /** Absolute path of the audio file (MP3 or another MCI-supported format). */
  audioFile: '',
  /** Playback volume, 0..1. Applied as an MCI setaudio command when supported. */
  volume: 0.45,
  /** Grace period for the graceful stop-file handshake before killing the player. */
  stopGraceMs: 1500,
  /** Optional diagnostic log path. Defaults to %USERPROFILE%\.dsh\logs\dsh-wait-music.log. */
  logFile: '',
}

function normalizeConfig(raw) {
  const cfg = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) }
  const v = Number(cfg.volume)
  cfg.volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : DEFAULTS.volume
  const g = Number(cfg.stopGraceMs)
  cfg.stopGraceMs = Number.isFinite(g) && g > 0 ? Math.min(10000, Math.max(100, Math.floor(g))) : DEFAULTS.stopGraceMs
  cfg.audioFile = typeof cfg.audioFile === 'string' && cfg.audioFile.trim() ? cfg.audioFile.trim() : defaultAudioFile()
  cfg.logFile = typeof cfg.logFile === 'string' ? cfg.logFile.trim() : ''
  return cfg
}

function defaultPowerShellPath() {
  const windir = process.env.windir || process.env.WINDIR || 'C:\\Windows'
  return join(windir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

/** Keep DSH credentials out of the audio child's environment. */
function sanitizedEnv(extra) {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || /KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL/i.test(key)) continue
    env[key] = value
  }
  return { ...env, ...extra }
}

function waitForExit(proc, ms) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true)
  return new Promise((resolveExit) => {
    let timer
    const done = (exited) => {
      clearTimeout(timer)
      proc.off('exit', onExit)
      resolveExit(exited)
    }
    const onExit = () => done(true)
    proc.once('exit', onExit)
    timer = setTimeout(() => done(false), ms)
    if (typeof timer.unref === 'function') timer.unref()
  })
}

export function apply(ctx, rawConfig = {}) {
  const cfg = normalizeConfig(rawConfig)
  if (!cfg.enabled) return

  const logPath = cfg.logFile ? resolve(cfg.logFile) : join(homedir(), '.dsh', 'logs', 'dsh-wait-music.log')
  const log = (level, message) => {
    const line = `${new Date().toISOString()} [${level}] ${message}\n`
    try {
      mkdirSync(dirname(logPath), { recursive: true })
      appendFileSync(logPath, line, 'utf8')
    } catch {
      // Diagnostics must never break the notification path.
    }
    try {
      const fn = ctx.logger?.[level === 'error' ? 'warn' : level]
      if (typeof fn === 'function') fn.call(ctx.logger, `dsh-wait-music: ${message}`)
    } catch {
      // Optional logger.
    }
  }

  /** Tokens of requests currently waiting for the user. */
  const pending = new Set()
  let tokenSeq = 0
  let spawnSeq = 0
  let disposed = false

  /** The one live player process, or null. Entry = { proc, stopFile, stderr }. */
  let active = null
  /** Serialize start/stop passes so an overlapping request cannot lose its audio. */
  let queue = Promise.resolve()
  function enqueue(task) {
    const run = queue.then(task)
    queue = run.catch(() => {})
    return run
  }

  async function stopActive(reason) {
    const entry = active
    if (!entry) return
    log('debug', `stopping player pid=${entry.proc.pid ?? '?'} reason=${reason} pending=${pending.size}`)
    try {
      writeFileSync(entry.stopFile, reason || 'stop', 'utf8')
    } catch (error) {
      log('warn', `could not write player stop file: ${String(error)}`)
    }
    let exited = await waitForExit(entry.proc, cfg.stopGraceMs)
    if (!exited) {
      log('warn', `player did not stop within ${cfg.stopGraceMs}ms; killing pid=${entry.proc.pid ?? '?'}`)
      try { entry.proc.kill() } catch {}
      exited = await waitForExit(entry.proc, 700)
      if (!exited) log('error', `player pid=${entry.proc.pid ?? '?'} is still alive after kill`)
    }
    if (active === entry) active = null
    try { rmSync(entry.stopFile, { force: true }) } catch {}
  }

  function startPlayer(reason) {
    if (disposed || pending.size === 0 || active) return
    const audioFile = resolve(cfg.audioFile)
    if (!existsSync(audioFile)) {
      log('error', `audio file missing: ${audioFile}`)
      return
    }
    if (!existsSync(PLAYER)) {
      log('error', `player script missing: ${PLAYER}`)
      return
    }
    const stamp = `${process.pid}-${Date.now()}-${++spawnSeq}`
    const stopFile = join(tmpdir(), `dsh-wait-music-${stamp}.stop`)
    try { rmSync(stopFile, { force: true }) } catch {}
    const powershell = defaultPowerShellPath()
    let proc
    try {
      proc = spawn(
        powershell,
        ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', PLAYER],
        {
          env: sanitizedEnv({
            DSH_ANTHEM_FILE: audioFile,
            DSH_ANTHEM_STOP: stopFile,
            DSH_ANTHEM_PARENT_PID: String(process.pid),
            DSH_ANTHEM_VOLUME: String(Math.round(cfg.volume * 1000)),
          }),
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
    } catch (error) {
      log('error', `could not spawn player: ${String(error)}`)
      return
    }
    const entry = { proc, stopFile, stderr: '' }
    active = entry
    log('info', `player-started pid=${proc.pid ?? '?'} reason=${reason} pending=${pending.size} file=${audioFile} volume=${cfg.volume}`)

    proc.stdout?.setEncoding('utf8')
    proc.stdout?.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) log('info', `player-stdout ${line.trim()}`)
      }
    })
    proc.stderr?.setEncoding('utf8')
    proc.stderr?.on('data', (chunk) => {
      const text = String(chunk)
      entry.stderr = (entry.stderr + text).slice(-4000)
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) log('warn', `player-stderr ${line.trim()}`)
      }
    })
    proc.once('error', (error) => {
      log('error', `player process error: ${String(error)}`)
      if (active === entry) active = null
      try { rmSync(stopFile, { force: true }) } catch {}
    })
    proc.once('exit', (code, signal) => {
      log('info', `player-exited pid=${proc.pid ?? '?'} code=${String(code)} signal=${String(signal)} pending=${pending.size}`)
      if (active === entry) active = null
      try { rmSync(stopFile, { force: true }) } catch {}
    })
  }

  /** Bring the real playback state in line with pending.size. Runs serially. */
  function reconcile(reason) {
    return enqueue(async () => {
      if (disposed || pending.size === 0) {
        await stopActive(reason)
      } else if (!active) {
        startPlayer(reason)
      }
    })
  }

  function labelFor(kind, request) {
    if (kind === 'approval') {
      const tool = typeof request?.toolName === 'string' ? request.toolName.slice(0, 60) : ''
      return `approval:${tool || 'unknown'}`
    }
    const count = Array.isArray(request?.questions) ? request.questions.length : 0
    return `question:${count}`
  }

  function observe(eventName, kind) {
    const off = ctx.on(
      eventName,
      async (request, next) => {
        if (disposed) return next()
        const token = ++tokenSeq
        pending.add(token)
        const label = labelFor(kind, request)
        log('info', `wait-start #${token} ${label} pending=${pending.size}`)
        try {
          await reconcile('wait-start')
          return await next()
        } finally {
          pending.delete(token)
          log('info', `wait-end #${token} ${label} pending=${pending.size}`)
          try {
            await reconcile('wait-end')
          } catch (error) {
            log('error', `reconcile failed during wait-end: ${String(error)}`)
          }
        }
      },
      { prepend: true },
    )
    return off
  }

  // Wrapping the waterfall is the authoritative start/stop signal: `next()`
  // settles exactly when the user answers, rejects, cancels, or the request
  // aborts/times out. `prepend` keeps us ahead of the UI-forwarding listener.
  const disposers = [
    observe('approval/request', 'approval'),
    observe('user-questions/request', 'question'),
  ]

  ctx.effect(() => () => {
    disposed = true
    pending.clear()
    log('info', 'plugin-disposing: stop any playing anthem')
    return reconcile('plugin-disposed')
  }, 'dsh-wait-music: playback lifecycle')

  log('info', `plugin-ready pid=${process.pid} audioFile=${resolve(cfg.audioFile)} volume=${cfg.volume}`)

  // Keep a reference so tooling can dispose manually if needed.
  ctx.effect(() => () => { for (const off of disposers) { try { off() } catch {} } }, 'dsh-wait-music: event listeners')
}
