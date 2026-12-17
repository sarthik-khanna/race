import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import './styles/base.css';
import { currentRole } from './device.ts';
import { pick } from './dom.ts';

async function start(): Promise<void> {
  const root = pick(document, '#app');
  if (currentRole() === 'controller') {
    const { mountController } = await import('./controller/screen.ts');
    mountController(root);
  } else {
    const { mountGame } = await import('./game/screen.ts');
    mountGame(root);
  }
}

start().catch((error: unknown) => {
  console.error(error);
  pick(document, '#app').textContent = 'The game could not load. Check your connection and refresh the page.';
});
