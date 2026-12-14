#!/usr/bin/env node

/**
 * Bump the release version everywhere it is recorded.
 *
 * package.json and server.json must agree with each other and with the git tag
 * that cuts a release. Bumping in the repo — instead of patching the version
 * inside CI — keeps both publish workflows on the same source of truth.
 *
 * Usage: node scripts/bump-version.js 1.6.2
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_RE = /^\d+\.\d+\.\d+$/;

const version = process.argv[2];
if (!version || !VERSION_RE.test(version)) {
  console.error('usage: node scripts/bump-version.js <major.minor.patch>');
  process.exit(1);
}

const packagePath = path.join(projectRoot, 'package.json');
const serverPath = path.join(projectRoot, 'server.json');
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf-8'));
const server = JSON.parse(fs.readFileSync(serverPath, 'utf-8'));

pkg.version = version;
server.version = version;
server.packages = server.packages.map((p) => ({ ...p, version }));

fs.writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`);
fs.writeFileSync(serverPath, `${JSON.stringify(server, null, 2)}\n`);

console.log(`✅ bumped ${pkg.name}: ${pkg.version}`);
console.log('   📦 package.json');
console.log('   🗂  server.json');
console.log(`\nNext: git commit -am "chore(release): v${version}" && git tag v${version}`);
