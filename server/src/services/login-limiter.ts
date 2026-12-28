interface Window {
  count: number;
  resetAt: number;
}

/** Counts sign-in attempts per key in a fixed window. In memory: one server process only. */
export class LoginLimiter {
  private readonly windows = new Map<string, Window>();
  private readonly windowMs: number;

  constructor(windowMs = 15 * 60_000) {
    this.windowMs = windowMs;
  }

  /**
   * Counts the attempt first, then answers. Counting after the slow password check would let
   * many parallel requests through before the first failure was recorded.
   */
  take(key: string, max: number): boolean {
    const now = Date.now();
    const current = this.windows.get(key);
    const window = current && current.resetAt > now ? current : { count: 0, resetAt: now + this.windowMs };
    window.count += 1;
    this.windows.set(key, window);
    return window.count <= max;
  }

  clear(key: string): void {
    this.windows.delete(key);
  }

  sweep(): void {
    const now = Date.now();
    for (const [key, window] of this.windows) if (window.resetAt <= now) this.windows.delete(key);
  }
}
