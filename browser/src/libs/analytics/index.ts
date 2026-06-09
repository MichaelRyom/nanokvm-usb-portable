// Lightweight, privacy-local usage analytics.
//
// Counts how often each menu feature is used and persists the totals in
// localStorage (same store as every other app setting). Nothing leaves the
// browser — this is purely so the user can see, over time, which buttons and
// features they actually use.

const STATS_KEY = 'nanokvm-usb-usage-stats';

export interface UsageStat {
  count: number;
  lastUsed: number; // epoch milliseconds
}

export type UsageStats = Record<string, UsageStat>;

export function getUsageStats(): UsageStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as UsageStats;
    }
  } catch {
    /* corrupt/unavailable storage — start fresh */
  }
  return {};
}

// Record one use of `id` (a menu item id such as `video` or `mouse.jiggler`).
export function track(id: string): void {
  if (!id) return;
  try {
    const stats = getUsageStats();
    const existing = stats[id];
    stats[id] = {
      count: (existing?.count ?? 0) + 1,
      lastUsed: Date.now(),
    };
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    /* ignore quota / serialization errors — stats are non-critical */
  }
}

export function resetUsageStats(): void {
  try {
    localStorage.removeItem(STATS_KEY);
  } catch {
    /* ignore */
  }
}
