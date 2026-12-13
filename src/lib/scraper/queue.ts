/**
 * Lightweight async concurrency limiter (semaphore) to bound simultaneous
 * Playwright browser contexts and keep RAM usage predictable.
 */
export class ConcurrencyQueue {
  private readonly limit: number;
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(limit = 2) {
    this.limit = Math.max(1, limit);
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => {
        this.waiting.push(resolve);
      });
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.waiting.shift();
      if (next) next();
    }
  }

  get stats() {
    return {
      active: this.active,
      queued: this.waiting.length,
      limit: this.limit,
    };
  }
}

const defaultConcurrency = parseInt(process.env.VOXCUT_CONCURRENCY || "3", 10);

export const captureQueue = new ConcurrencyQueue(
  Number.isFinite(defaultConcurrency) && defaultConcurrency > 0
    ? defaultConcurrency
    : 3
);
