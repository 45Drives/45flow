#!/usr/bin/env node
// Explicit maintainer-only vendoring; building the app never needs a sibling checkout.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const source = process.argv[2];
if (!source || process.argv.length > 4 || (process.argv[3] && process.argv[3] !== '--check')) {
  throw new Error('Usage: node scripts/sync-upgrade-checker.cjs <canonical upgrade-readiness.py> [--check]');
}
const bytes = fs.readFileSync(source, 'utf8');
if (!bytes.includes('POLICY_VERSION = "2.6.1"')) throw new Error('Review the UI policy before changing checker versions.');
const digest = crypto.createHash('sha256').update(bytes).digest('hex');
const output = `# Generated from the canonical Broadcaster upgrade checker. Do not edit this copy.\n# Source SHA256: ${digest}\n${bytes}`;
const destination = path.resolve(__dirname, '../src/renderer/assets/upgrade-readiness.py');
if (process.argv[3] === '--check') {
  if (fs.readFileSync(destination, 'utf8') !== output) throw new Error('Bundled checker differs from the canonical source; run sync-upgrade-checker.cjs again.');
} else fs.writeFileSync(destination, output);
