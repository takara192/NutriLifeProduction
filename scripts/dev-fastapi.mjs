import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { request } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGoogleLoopback } from '../backend/account/src/google-loopback.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const backend = resolve(root, 'backend');
const frontend = resolve(root, 'frontend');
const localPython = resolve(backend, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const python = process.env.NUTRIMATE_PYTHON || (existsSync(localPython) ? localPython : 'python');
const envPath = process.env.NUTRIMATE_SQLSERVER_ENV ? resolve(process.env.NUTRIMATE_SQLSERVER_ENV) : resolve(backend, '.env.sqlserver');
const apiPort = process.env.NUTRIMATE_API_PORT || '3000';
const webPort = process.env.NUTRIMATE_WEB_PORT || '5173';
const onlyApi = process.argv.includes('--api-only');
const running = new Set();
let stopping = false;
let googleLoopback;

if (!existsSync(envPath) && !process.env.NUTRIMATE_DATABASE_URL && !process.env.MSSQL_HOST) {
  console.error('Đặt cấu hình SQL Server trong backend/.env.sqlserver hoặc biến môi trường MSSQL_*.');
  process.exit(1);
}

function stop(code) {
  if (stopping) return;
  stopping = true;
  googleLoopback?.close();
  for (const process of running) process.kill();
  process.exitCode = code;
}

function launch(name, executable, args, cwd, env = {}) {
  const child = spawn(executable, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit', windowsHide: true });
  running.add(child);
  child.on('error', error => { console.error(`${name}: ${error.message}`); stop(1); });
  child.on('exit', (code, signal) => {
    running.delete(child);
    if (!stopping) {
      console.error(`${name} đã dừng (${code ?? signal}).`);
      stop(code || 1);
    }
  });
}

process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
const apiConfig = existsSync(envPath) ? ['--env-file', envPath] : [];
if (existsSync(envPath)) process.loadEnvFile(envPath);
const forwardGoogle = (incoming, outgoing) => {
  const proxy = request({ hostname: '127.0.0.1', port: Number(apiPort), path: incoming.url,
    method: 'GET', headers: incoming.headers }, response => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  proxy.on('error', () => { outgoing.writeHead(503, { 'Cache-Control': 'no-store' }); outgoing.end(); });
  proxy.end();
};
try {
  googleLoopback = await startGoogleLoopback(forwardGoogle, { ...process.env, NODE_ENV: 'development' }, apiPort);
} catch (error) {
  console.error(`Google OAuth loopback: ${error.message}`);
  process.exit(1);
}
launch('FastAPI', python, ['-m', 'uvicorn', 'api.main:app', '--host', '127.0.0.1', '--port', apiPort,
  '--no-access-log', ...apiConfig], backend);
if (!onlyApi) launch('Web', process.execPath, [resolve(frontend, 'node_modules/vite/bin/vite.js'), '--config', 'web/vite.config.ts',
  '--host', '127.0.0.1', '--port', webPort], frontend, { API_PROXY_TARGET: `http://127.0.0.1:${apiPort}` });
