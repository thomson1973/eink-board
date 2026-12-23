import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const server = spawn('npm', ['run', 'dev:server'], { stdio: 'inherit', shell: isWin });
const web = spawn('npm', ['run', 'dev:web'], { stdio: 'inherit', shell: isWin });

const shutdown = () => {
  server.kill('SIGINT');
  web.kill('SIGINT');
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
