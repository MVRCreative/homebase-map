#!/usr/bin/env node
// Production web build for the OpenOps preview. Mapbox style artifacts stay in build/;
// the browser app is written to dist/.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args) {
  const result = spawnSync(command, args, { cwd: repoRoot, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(process.execPath, ['scripts/build.mjs', '--mode', 'config']);
run(process.execPath, ['scripts/build.mjs', '--mode', 'static']);
run('npx', ['vite', 'build', '--config', 'preview/vite.config.ts']);
