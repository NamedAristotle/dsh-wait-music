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
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

/** Windows' own notification sounds: used only when the configured audio is absent. */
const FALLBACK_AUDIO_NAMES = [
  'Windows Notify System Generic.wav',
  'Windows Notify.wav',
  'notify.wav',
  'chimes.wav',
]
function defaultFallbackAudioFile() {
  const windir = process.env.windir || process.env.WINDIR || 'C:\\Windows'
  const media = join(windir, 'Media')
  for (const name of FALLBACK_AUDIO_NAMES) {
    const candidate = join(media, name)
    if (existsSync(candidate)) return candidate
  }
  return ''
}

/**
 * MCI waveaudio ignores setaudio volume on Windows 11 (error 261). Scale the
 * samples of a PCM16 WAV into a temporary copy so the configured volume still
 * applies to the built-in fallback sound. Returns false for non-PCM16 WAVs.
 */
function writeAttenuatedPcm16Wav(sourceFile, gain, destinationFile) {
  try {
    const input = readFileSync(sourceFile)
    if (input.length < 44 || input.toString('ascii', 0, 4) !== 'RIFF' || input.toString('ascii', 8, 12) !== 'WAVE') return false
    let format = null
    let data = null
    let offset = 12
    while (offset + 8 <= input.length) {
      const id = input.toString('ascii', offset, offset + 4)
      const size = input.readUInt32LE(offset + 4)
      const start = offset + 8
      if (id === 'fmt ' && size >= 16) {
        format = {
          formatTag: input.readUInt16LE(start),
          channels: input.readUInt16LE(start + 2),
          sampleRate: input.readUInt32LE(start + 4),
          bitsPerSample: input.readUInt16LE(start + 14),
        }
      } else if (id === 'data') {
        data = { start, size: Math.min(size, input.length - start) }
        break
      }
      offset = start + size + (size % 2)
    }
    if (!format || !data || format.formatTag !== 1 || format.bitsPerSample !== 16) return false
    const output = Buffer.from(input)
    const scale = Math.max(0, Math.min(1, Number(gain) || 0))
    for (let i = data.start; i + 1 < data.start + data.size; i += 2) {
      output.writeInt16LE(Math.round(output.readInt16LE(i) * scale), i)
    }
    writeFileSync(destinationFile, output)
    return true
  } catch {
    return false
  }
}

const DEFAULTS = {
  /** Master switch. */
  enabled: true,
  /** Absolute path of the audio file (MP3 or another MCI-supported format). */
  audioFile: '',
  /**
   * Audio used when audioFile does not exist. Empty = auto-detect a built-in
   * Windows notification WAV so a fresh install still makes sound; 'none'
   * disables the fallback; any other string is a custom absolute path.
   */
  fallbackAudioFile: '',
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
  cfg.fallbackAudioFile = typeof cfg.fallbackAudioFile === 'string' ? cfg.fallbackAudioFile.trim() : ''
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
    const requestedAudioFile = resolve(cfg.audioFile)
    let audioFile = requestedAudioFile
    let usingFallback = false
    if (!existsSync(audioFile)) {
      const fallbackSetting = cfg.fallbackAudioFile
      if (fallbackSetting.toLowerCase() === 'none') {
        log('error', `audio file missing: ${audioFile}; fallback disabled`)
        return
      }
      const fallbackAudio = fallbackSetting ? resolve(fallbackSetting) : defaultFallbackAudioFile()
      if (!fallbackAudio || !existsSync(fallbackAudio)) {
        log('error', `audio file missing: ${audioFile}; no fallback audio available`)
        return
      }
      audioFile = fallbackAudio
      usingFallback = true
      log('warn', `audio file missing: ${requestedAudioFile}; using fallback: ${fallbackAudio}`)
    }
    if (!existsSync(PLAYER)) {
      log('error', `player script missing: ${PLAYER}`)
      return
    }
    const stamp = `${process.pid}-${Date.now()}-${++spawnSeq}`
    const stopFile = join(tmpdir(), `dsh-wait-music-${stamp}.stop`)
    let tempAudioFile = ''
    let sourceAudioFile = audioFile
    if (audioFile.toLowerCase().endsWith('.wav')) {
      const scaled = join(tmpdir(), `dsh-wait-music-${stamp}.wav`)
      if (writeAttenuatedPcm16Wav(audioFile, cfg.volume, scaled)) {
        tempAudioFile = scaled
        audioFile = scaled
      } else {
        log('warn', `WAV is not PCM16; cannot scale volume, playing original: ${sourceAudioFile}`)
      }
    }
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
      if (tempAudioFile) { try { rmSync(tempAudioFile, { force: true }) } catch {} }
      return
    }
    const entry = { proc, stopFile, tempAudioFile, stderr: '' }
    active = entry
    log('info', `player-started pid=${proc.pid ?? '?'} reason=${reason} pending=${pending.size} file=${sourceAudioFile} volume=${cfg.volume}${usingFallback ? ' fallback=true' : ''}${tempAudioFile ? ' volume-scaled-wav=true' : ''}`)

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
      try { if (tempAudioFile) rmSync(tempAudioFile, { force: true }) } catch {}
    })
    proc.once('exit', (code, signal) => {
      log('info', `player-exited pid=${proc.pid ?? '?'} code=${String(code)} signal=${String(signal)} pending=${pending.size}`)
      if (active === entry) active = null
      try { rmSync(stopFile, { force: true }) } catch {}
      try { if (tempAudioFile) rmSync(tempAudioFile, { force: true }) } catch {}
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
