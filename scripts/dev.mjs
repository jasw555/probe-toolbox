import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electronPath from 'electron';

await import('./buildElectron.mjs');
const server = await createServer();
await server.listen();
const environment = { ...process.env, TOOLBOX_DEV: '1' };
delete environment.ELECTRON_RUN_AS_NODE;
const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: environment,
  windowsHide: true,
});
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
process.on('SIGINT', () => child.kill());
