import type { Settings } from "../types/aquifer.ts";

export interface SettingsUpdateResult<TReport> {
  settings: Settings;
  report: TReport;
}

/**
 * Serialized settings and write-operation coordinator.
 *
 * Guarantees:
 * 1. Settings transactions, freshness reassessments, and batch imports execute
 *    strictly in FIFO order so imports always read committed settings.
 * 2. Every committed settings transaction immediately updates in-memory state
 *    and notifies the UI — even when a newer update is already queued — so if a
 *    later queued transaction fails and rolls back, in-memory and displayed
 *    settings remain synchronized with IndexedDB rather than staying stale.
 * 3. Only the latest queued settings operation owns transient status notices.
 */
export function createSettingsCoordinator<TReport>(initialSettings: Settings) {
  let currentSettings: Settings = initialSettings;
  let version = 0;
  let queue: Promise<void> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function getSettings(): Settings {
    return currentSettings;
  }

  function hydrate(
    loader: () => Promise<Settings>,
    onApplied: (committed: Settings) => void,
    afterHydrate?: (committed: Settings) => Promise<void>,
  ): Promise<void> {
    return enqueue(async () => {
      try {
        const persisted = await loader();
        currentSettings = persisted;
        onApplied(persisted);
      } catch {
        // Keep initialSettings fallback when storage is unavailable.
      }
      if (afterHydrate) {
        await afterHydrate(currentSettings);
      }
    });
  }

  function updateSettings(
    next: Settings,
    persist: (candidate: Settings) => Promise<SettingsUpdateResult<TReport>>,
    handlers: {
      onCommit: (committed: Settings, report: TReport, isLatest: boolean) => void;
      onError: (err: unknown, isLatest: boolean) => void;
    },
  ): Promise<void> {
    const targetVersion = ++version;
    return enqueue(async () => {
      try {
        const { settings: committed, report } = await persist(next);
        // Always advance authoritative in-memory state upon transaction commit,
        // even if another update is queued behind this one.
        currentSettings = committed;
        handlers.onCommit(committed, report, version === targetVersion);
      } catch (err) {
        handlers.onError(err, version === targetVersion);
      }
    });
  }

  function runWithCommittedSettings<T>(
    operation: (committed: Settings) => Promise<T>,
  ): Promise<T> {
    return enqueue(() => operation(currentSettings));
  }

  return {
    enqueue,
    getSettings,
    hydrate,
    updateSettings,
    runWithCommittedSettings,
  };
}
