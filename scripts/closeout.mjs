// Run from the client checkout with the broadcaster checkout beside it.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tls from 'node:tls';
import { stripVTControlCharacters } from 'node:util';

const client = dirname(dirname(fileURLToPath(import.meta.url)));
const server = resolve(client, '../houston-broadcaster');
const player = join(server, 'studiosharevideoplayer');
const files = process.argv.slice(2);
if (files.length % 2) {
  console.error('Usage: node scripts/closeout.mjs [original recovered] ...');
  process.exit(2);
}
if (!tls.setDefaultCACertificates) {
  console.error('SMTP tests require Node 22.19+ or 24.5+. Try: npx --offline -y -p node@24 -- node scripts/closeout.mjs');
  process.exit(2);
}

const root = join(client, 'qa-results');
mkdirSync(root, { recursive: true });
const out = mkdtempSync(join(root, `closeout-${new Date().toISOString().slice(0, 10)}-`));
const report = join(out, 'results.txt');
const lines = [];
let failed = 0;
function record(text) {
  lines.push(text);
  console.log(text);
  writeFileSync(report, lines.join('\n') + '\n');
}

record(`45Flow local verification | ${new Date().toISOString()} | ${process.version}`);
record(`Evidence: ${out}`);
for (const cwd of [client, server]) {
  const git = args => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const head = git(['rev-parse', 'HEAD']);
  const status = git(['status', '--short']);
  if (head.status !== 0 || status.status !== 0) {
    record(`FAIL candidate identity: ${cwd}: ${head.error?.message || head.stderr || status.stderr}`);
    failed++;
  } else {
    record(`${cwd}: ${head.stdout.trim()} ${status.stdout ? '(local changes; not a clean release)' : '(clean)'}`);
  }
}

function run(cwd, name, ...args) {
  const log = `${name}.log`;
  const fd = openSync(join(out, log), 'w');
  console.log(`Running ${name}...`);
  const result = spawnSync('yarn', args, {
    cwd, stdio: ['ignore', fd, fd], timeout: 20 * 60_000,
    env: { ...process.env, NO_COLOR: '1' },
  });
  closeSync(fd);
  if (result.signal === 'SIGINT') process.exit(130);
  if (result.status !== 0) {
    failed++;
    record(`FAIL ${name}: ${result.error?.message || result.signal || `exit ${result.status}`} | ${log}`);
    return;
  }
  if (args[0] === 'test') {
    const summary = stripVTControlCharacters(readFileSync(join(out, log), 'utf8')).split('\n').findLast(line => /^\s*Tests\s+\d/.test(line));
    if (!summary || !/\b[1-9]\d* passed/.test(summary)) {
      failed++;
      record(`UNVERIFIED ${name}: no passing test summary | ${log}`);
      return;
    }
    record(`${/skipped|todo|pending/i.test(summary) ? 'REVIEW' : 'PASS'} ${name}: ${summary.trim()} | ${log}`);
  } else {
    record(`PASS ${name} | ${log}`);
  }
}

record('Local checks only. No deployment or release approval.');
run(client, 'client-types', 'type-check');
run(client, 'client-ui', 'check:ui');
run(client, 'client-tests', 'test');
run(client, 'web-build', 'build:web');
run(server, 'server-build', 'build:server');
run(server, 'server-tests', 'test');
run(player, 'player-ui', 'check:ui');
run(player, 'player-tests', 'test');
run(player, 'player-build', 'build');

const guide = join(client, 'docs/45Flow_User_Guide.md');
const text = readFileSync(guide, 'utf8');
const images = [...text.matchAll(/!\[[^\]]*\]\((images\/[^)]+)\)/g)].map(match => match[1]);
const missing = images.filter(image => !existsSync(join(dirname(guide), image)));
if (!images.length || missing.length) {
  failed++;
  record(`FAIL guide screenshots: ${missing.join(', ') || 'no image references found'}`);
} else {
  record(`PASS ${images.length} guide image references resolve`);
}
for (const topic of ['No-IP', 'Data Saver', 'gateway', 'Security overview']) {
  if (!text.toLowerCase().includes(topic.toLowerCase())) record(`REVIEW public guide: no mention of ${topic}`);
}

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
for (let i = 0; i < files.length; i += 2) {
  const label = `Transfer pair ${i / 2 + 1}`;
  try {
    const [a, b] = files.slice(i, i + 2).map(path => statSync(path));
    if (!a.isFile() || !b.isFile() || (a.dev === b.dev && a.ino === b.ino)) throw new Error('use two distinct regular files');
    if (a.size < 10 * 1024 ** 3 || a.size !== b.size) throw new Error('expected equal sizes of at least 10 GiB');
    const original = await digest(files[i]);
    const recovered = await digest(files[i + 1]);
    if (original !== recovered) throw new Error(`SHA-256 mismatch: ${original} vs ${recovered}`);
    record(`PASS ${label}: ${a.size} bytes, SHA-256 ${original}`);
  } catch (error) {
    failed++;
    record(`FAIL ${label}: ${error.message}`);
  }
}
if (!files.length) record('NOT RUN recovered transfer hashes: no file pairs supplied');

record(`
${failed ? `HOLD: ${failed} failed or unverified checks` : 'Local commands passed; review skips and outstanding evidence below.'}
ONE SIGN-OFF PASS — attach evidence for this exact candidate; unchecked = OPEN.
[ ] 1-4 Matt: approved baseline vs GPU/CPU times and fallback, mobile startup/bytes,
    preload and download sizes. Record hardware, settings and targets.
[ ] 5-8 No-IP creation/update and renewal warning, trusted external link. Confirm approved
    gateway setup and independent exposure sign-off. Play, interrupt each >=10 GiB
    upload/download, recover and compare hashes. After lab outage retry the same link.
[ ] 9-10,14 Watch a new admin create a client and email a review unaided. Repeat the
    desktop comparison in Chrome, Edge, Firefox and macOS Safari: transfer, previews,
    PDF markup, approval, replacement, email retry and export. On cellular iOS Safari
    and Android Chrome check modes, comments, markup, approval, replacement and revocation.
[ ] 12-13,15 Check Security overview indicators and guide links, independent review,
    prior QA findings, supported fresh installs, desktop installers and upgrades.
    Compare originals, shares, comments, approvals, jobs and Free/Pro/fallback access.
[ ] 16-20 Review responsibility, data flow, hardening, internal/public guides and
    all tours against final screens. Implement missing items before sign-off.
[ ] 11,21 Record versions, results, skips and owners. Fix and retest blockers.
    Attach evidence, release notes, rollback and Support handoff. Obtain approval before shipping.`);
process.exitCode = failed ? 1 : 0;
