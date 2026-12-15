// Invoked on Linux (Windows/ARM) and on the ARM Mac (Intel signer).
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const [host, command, program, ...args] = process.argv.slice(2)
const windows = host === 'Windows'
const signer = host === 'Intel'
const env = process.env
const seconds = Number(env.REMOTE_GIT_TIMEOUT_SECONDS ?? 180)
const attempts = Number((signer && env.SIGN_GIT_MAX_RETRIES) || env.REMOTE_GIT_ATTEMPTS || 3)
const delay = Number((signer && env.SIGN_GIT_RETRY_DELAY) || env.REMOTE_GIT_RETRY_SECONDS || 5)
if (![seconds, attempts, delay].every(Number.isInteger) ||
    seconds < 1 || seconds > 3600 || attempts < 1 || attempts > 10 || delay < 0 || delay > 300) {
  console.error('Invalid remote Git timeout (1–3600s), attempts (1–10) or retry delay (0–300s).')
  process.exit(1)
}

const quote = value => `'${value.replaceAll("'", "'\\''")}'`
const ssh = 'ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=10 -o ServerAliveCountMax=3'
const settings = {
  GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '',
  GIT_HTTP_LOW_SPEED_LIMIT: '1', GIT_HTTP_LOW_SPEED_TIME: '45',
  GIT_SSH_COMMAND: (signer && env.SIGN_GIT_SSH_COMMAND) || ssh
}
const prefix = Object.entries(settings).map(([key, value]) =>
  windows ? `set ${key}=${value}&& ` : `export ${key}=${quote(value)}; `
).join('')

// Only split the known release grammar. Never replay arbitrary configured shell code.
const inner = windows ? (command.match(/^\s*cmd\.exe\s+\/c\s+"(.*)"\s*$/i)?.[1] ?? command) : command
const parts = inner.trim().split(/\s*&&\s*/)
const cd = /^cd (?:\/d )?['"]?[\w. /:\\-]+['"]?$/i.test(parts[0]) ? `${parts.shift()} && ` : ''
const known = /^git (?:fetch origin|checkout [\w./-]+|pull --ff-only(?: --tags --force)?|submodule (?:--quiet )?update --init --recursive|-C houston-common (?:checkout main|pull --ff-only)|rev-parse HEAD|status --porcelain --untracked-files=no)$/
const standard = parts.every(part => known.test(part))
const transient = /timed? out|timeout|connection (?:reset|closed|refused|aborted)|broken pipe|early eof|unexpected disconnect|could not resolve|temporary failure|network is unreachable|returned error: (?:429|5\d\d)|curl (?:18|28|56|92)\b/i
const permanent = /authentication failed|permission denied|host key verification failed|terminal prompts disabled|not possible to fast-forward|repository not found/i

function run(remote) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, [...args, remote], { stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    let timedOut = false
    for (const [stream, destination] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      stream.on('data', chunk => {
        output = (output + chunk).slice(-8192)
        destination.write(chunk)
      })
    }
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
      child.stdout.destroy()
      child.stderr.destroy()
    }, seconds * 1000)
    child.on('error', reject)
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ code: timedOut ? 124 : code ?? 1, timedOut, output })
    })
  })
}

for (const step of standard ? parts : [inner]) {
  const network = standard && /^git (?:-C houston-common )?(?:fetch|pull) /.test(step)
  const limit = network ? attempts : 1
  const label = standard ? step : 'configured Git command'
  const body = prefix + (standard ? cd : '') + step + (network ? ' --no-recurse-submodules' : '')
  const remote = windows ? `cmd.exe /c "${body}"` : signer ? `bash -lc ${quote(body)}` : body
  for (let n = 1; n <= limit; n++) {
    console.error(`${host}: ${label} (attempt ${n}/${limit}, timeout ${seconds}s)`)
    const { code, timedOut, output } = await run(remote)
    if (!code) break
    if (timedOut) console.error(`${host}: ${label} timed out after ${seconds}s`)
    if (n === limit || permanent.test(output) || !(timedOut || transient.test(output))) {
      console.error(`${host}: ${label} failed (exit ${code})`)
      process.exitCode = code
      break
    }
    console.error(`${host}: retrying ${label} in ${delay}s`)
    await sleep(delay * 1000)
  }
  if (process.exitCode) break
}
