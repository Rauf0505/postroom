#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');

const root = resolve(__dirname, '../../..');
const envFile = resolve(root, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Local/single-database convenience. Supabase production should set a separate
// pooled DATABASE_URL and direct DIRECT_URL for migrations.
if (!process.env.DIRECT_URL && process.env.DATABASE_URL) process.env.DIRECT_URL = process.env.DATABASE_URL;

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: with-root-env.cjs <command> [...args]');
  process.exit(1);
}

const result = spawnSync(command, args, { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
process.exit(result.status ?? 1);
