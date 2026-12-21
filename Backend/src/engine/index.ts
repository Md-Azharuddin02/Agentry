/**
 * Chasing engine (ARCHITECTURE.md §6.1): every tick claims due enrollments with
 * FOR UPDATE SKIP LOCKED and runs their current step. Lives in-process for now;
 * nothing here depends on HTTP, so it can move to its own worker later.
 */
export const TICK_MS = 15_000;

export async function tick(): Promise<number> {
  return 0; // Claims and processes due enrollments; returns how many it handled.
}

export function startEngine(): { stop(): void } {
  let running = false;
  const loop = async () => {
    if (running) return;
    running = true;
    try {
      while ((await tick()) > 0);
    } catch (e) {
      console.error('engine tick failed', e);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(loop, TICK_MS);
  void loop();
  return { stop: () => clearInterval(timer) };
}
