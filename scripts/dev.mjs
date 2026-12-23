import { spawn } from 'node:child_process';

const server = spawn('npm', ['run', 'dev:server'], { stdio: 'inherit' });
const web = spawn('npm', ['run', 'dev:web'], { stdio: 'inherit' });

const shutdown = () => {
  server.kill('SIGINT');
  web.kill('SIGINT');
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
