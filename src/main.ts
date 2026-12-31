import { GameApp } from './core/GameApp';

declare global {
  interface Window {
    __SALUBONG_APP__?: GameApp;
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #game-canvas element');
  }

  const app = new GameApp(canvas);
  window.__SALUBONG_APP__ = app;
  await app.init();
}

bootstrap().catch((err) => {
  console.error('[Sinturon ni Hudas] Fatal startup error:', err);
  const statusEl = document.getElementById('loading-status');
  if (statusEl) {
    statusEl.textContent = `Startup error: ${err instanceof Error ? err.message : String(err)}`;
  }
});
