import { useCallback, useEffect, useRef, useState } from "react";
import AppShell from "./components/AppShell";
import Ingest from "./views/IngestView";
import MapView from "./views/MapOptimizerView";
import Replay from "./views/InvalidationReplayView";
import Cards from "./views/CardStudioView";
import Overview from "./views/review/Overview";
import type { Settings } from "./types/aquifer";
import {
  applyBatch,
  loadPersistedSettings,
  needsFreshnessReassessment,
  reevaluatePlans,
  updateSettingsTransactionally,
} from "./engine/invalidation";
import { DEFAULT_FRESHNESS_DAYS } from "./engine/spatial";

const DEFAULT_SETTINGS: Settings = {
  threshold: 10,
  radius: 100,
  freshness_days: DEFAULT_FRESHNESS_DAYS,
};

export default function App() {
  const [budget, setBudget] = useState(20);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [policyNotice, setPolicyNotice] = useState("");

  // Serialized coordination refs prevent startup/lifecycle freshness checks
  // from racing with user-initiated transactional settings updates.
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const hydratedRef = useRef(false);
  const versionRef = useRef(0);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const lastFreshnessCheckRef = useRef<number | null>(null);

  const enqueue = useCallback((task: () => Promise<void>) => {
    const next = queueRef.current.then(task, task);
    queueRef.current = next.catch(() => {});
    return next;
  }, []);

  const runFreshnessCheck = useCallback(
    (force = false) =>
      enqueue(async () => {
        if (!hydratedRef.current) return;
        const now = Date.now();
        if (
          !force &&
          !needsFreshnessReassessment(lastFreshnessCheckRef.current, now)
        ) {
          return;
        }
        const versionBefore = versionRef.current;
        const activeSettings = settingsRef.current;
        try {
          const report = await reevaluatePlans(activeSettings, { now });
          if (versionRef.current !== versionBefore) return;
          lastFreshnessCheckRef.current = now;
          if (report.suspended_plan_ids.length > 0) {
            setPolicyNotice(
              `Automatic freshness reassessment suspended ${report.suspended_plan_ids.length} stale plan(s) and queued ${report.replacements.length} pending replacement candidate(s).`,
            );
          }
        } catch {
          // Non-fatal on background lifecycle checks; next lifecycle trigger retries.
        }
      }),
    [enqueue],
  );

  // Hydrate persisted settings first, then run initial freshness reassessment
  // inside the same serialized queue so startup cannot race with settings changes.
  useEffect(() => {
    let cancelled = false;
    void enqueue(async () => {
      try {
        const persisted = await loadPersistedSettings(DEFAULT_SETTINGS);
        if (!cancelled && versionRef.current === 0) {
          settingsRef.current = persisted;
          setSettingsState(persisted);
        }
      } catch {
        // Fall back to default settings if storage unavailable.
      } finally {
        hydratedRef.current = true;
      }

      if (cancelled) return;
      const now = Date.now();
      const versionBefore = versionRef.current;
      const activeSettings = settingsRef.current;
      try {
        const report = await reevaluatePlans(activeSettings, { now });
        if (!cancelled && versionRef.current === versionBefore) {
          lastFreshnessCheckRef.current = now;
          if (report.suspended_plan_ids.length > 0) {
            setPolicyNotice(
              `Automatic freshness reassessment suspended ${report.suspended_plan_ids.length} stale plan(s) and queued ${report.replacements.length} pending replacement candidate(s).`,
            );
          }
        }
      } catch {
        // Non-fatal on startup check.
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enqueue]);

  // Reassess evidence freshness on tab resume, focus, and periodic intervals.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void runFreshnessCheck(false);
      }
    };
    const onFocus = () => {
      void runFreshnessCheck(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(() => {
      void runFreshnessCheck(false);
    }, 15 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
    };
  }, [runFreshnessCheck]);

  // Atomically update persisted settings and reevaluate plans inside one Dexie
  // transaction on the serialized queue. Displayed settings only change after commit.
  const updateSettings = useCallback(
    (next: Settings) => {
      const targetVersion = ++versionRef.current;
      return enqueue(async () => {
        try {
          const { settings: committed, report } =
            await updateSettingsTransactionally(next);
          if (versionRef.current !== targetVersion) return;
          settingsRef.current = committed;
          setSettingsState(committed);
          lastFreshnessCheckRef.current = Date.now();
          if (report.suspended_plan_ids.length > 0) {
            setPolicyNotice(
              `Policy change reevaluated active plans: ${report.suspended_plan_ids.length} suspended, ${report.replacements.length} pending replacement candidate(s) queued.`,
            );
          } else {
            setPolicyNotice(
              "Workspace settings saved. Active plans reassessed.",
            );
            window.setTimeout(
              () =>
                setPolicyNotice((current) =>
                  current ===
                  "Workspace settings saved. Active plans reassessed."
                    ? ""
                    : current,
                ),
              3200,
            );
          }
        } catch (err) {
          if (versionRef.current !== targetVersion) return;
          setPolicyNotice(
            `Settings update failed (rolled back; displayed settings remain unchanged): ${String(err instanceof Error ? err.message : err)}`,
          );
        }
      });
    },
    [enqueue],
  );

  return (
    <AppShell
      settings={settings}
      set={(next) => {
        void updateSettings(next);
      }}
      policyNotice={policyNotice}
      onDismissNotice={() => setPolicyNotice("")}
      pages={{
        ingest: (
          <Ingest
            settings={settings}
            onApprove={async (batch) => {
              const imported_at = new Date().toISOString();
              await applyBatch(
                {
                  ...batch,
                  measurements: batch.measurements.map((m) => ({
                    ...m,
                    imported_at,
                  })),
                },
                settingsRef.current,
              );
            }}
          />
        ),
        map: (
          <MapView
            update={(next) => {
              void updateSettings(next);
            }}
            settings={settings}
            budget={budget}
            set={setBudget}
          />
        ),
        replay: (section) => (
          <Replay
            section={section}
            settings={settings}
            update={(next) => {
              void updateSettings(next);
            }}
          />
        ),
        cards: <Cards settings={settings} />,
        overview: (
          <Overview
            settings={settings}
            update={(next) => {
              void updateSettings(next);
            }}
          />
        ),
      }}
    />
  );
}
