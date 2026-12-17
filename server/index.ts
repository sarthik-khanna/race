import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createGameServer } from './app.ts';

const DEFAULT_PORT = 4400;
const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const isDev = process.argv.includes('--dev');
const port = Number(process.env.PORT ?? DEFAULT_PORT);

const { app, http } = createGameServer((line) => console.log(line));

if (isDev) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root,
    // The tunnel gives us a new random hostname each time, so accept any.
    server: { middlewareMode: true, allowedHosts: true, ws: false },
  });
  app.use(vite.middlewares);
} else {
  if (!existsSync(path.join(dist, 'index.html'))) {
    console.error('No build found. Run "npm run build" first.');
    process.exit(1);
  }
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist));
}

http.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Stop the other program or set PORT to another number.`
      : error,
  );
  process.exit(1);
});

http.listen(port, () => {
  console.log(`Tilt GP is running on http://localhost:${port}${isDev ? ' (dev)' : ''}`);
});
