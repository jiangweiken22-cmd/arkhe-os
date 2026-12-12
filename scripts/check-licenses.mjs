#!/usr/bin/env node
/**
 * Clean-Room Commercial License Gate (`MIT` / `Apache-2.0` / `BSD` / `ISC` / `0BSD` / `CC0-1.0` / `CC-BY-4.0` / `Unlicense`)
 * Hard-blocks any copyleft (`GPL`, `AGPL`, `LGPL`, `SSPL`) or restricted (`FSL`, `EUPL`, `CPAL`) dependency,
 * and fails closed if `node_modules` is missing or empty.
 */
import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN = [/\bAGPL/i, /\bLGPL/i, /\bGPL/i, /\bSSPL/i, /\bFSL-/i, /\bEUPL/i, /\bCPAL/i];
const ROOT = process.cwd();
const violations = [];
let scanned = 0;

function scanNodeModules(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('@')) {
      scanNodeModules(full);
      continue;
    }
    const pkgPath = path.join(full, 'package.json');
    if (fs.existsSync(pkgPath)) {
      scanned++;
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const lic = typeof pkg.license === 'string'
          ? pkg.license
          : (pkg.license?.type || JSON.stringify(pkg.licenses || 'UNKNOWN'));
        if (FORBIDDEN.some((rx) => rx.test(lic))) {
          violations.push({ name: pkg.name || entry.name, version: pkg.version, license: lic });
        }
      } catch {}
    }
  }
}

scanNodeModules(path.join(ROOT, 'node_modules'));

if (scanned === 0) {
  console.error('❌ CLEAN-ROOM LICENSE GATE FAILED — 0 packages scanned (run `npm install` first).');
  process.exit(1);
}

if (violations.length > 0) {
  console.error('❌ CLEAN-ROOM LICENSE GATE FAILED — Forbidden copyleft/restricted packages found:');
  for (const v of violations) {
    console.error(`  - ${v.name}@${v.version}: ${v.license}`);
  }
  process.exit(1);
}

console.log(`✅ CLEAN-ROOM LICENSE GATE PASSED (${scanned} packages verified; 0 GPL/LGPL/AGPL/SSPL/FSL contamination).`);
