import Overview from "./views/Overview";
import { useEffect, useRef, useState } from "react";
import AppShell from "./components/AppShell";
import Ingest from "./views/IngestView";
import MapView from "./views/MapOptimizerView";
import Replay from "./views/InvalidationReplayView";
import Cards from "./views/CardStudioView";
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
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const lastFreshnessCheckRef = useRef<number | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Automatic startup settings hydration + freshness reassessment on startup and lifecycle events.
  useEffect(() => {
    let cancelled = false;

    async function runFreshnessCheck(targetSettings: Settings, force = false) {
      const now = Date.now();
      if (!force && !needsFreshnessReassessment(lastFreshnessCheckRef.current, now)) {
        return;
      }
      try {
        const report = await reevaluatePlans(targetSettings, { now });
        lastFreshnessCheckRef.current = now;
        if (!cancelled && report.suspended_plan_ids.length > 0) {
          setPolicyNotice(
            `Freshness reassessment suspended ${report.suspended_plan_ids.length} plan(s) whose supporting evidence expired or no longer meets policy.`,
          );
        }
      } catch {
        // Leave lastFreshnessCheckRef unchanged so next lifecycle event retries.
      }
    }

    loadPersistedSettings(DEFAULT_SETTINGS)
      .then((loaded) => {
        if (cancelled) return;
        settingsRef.current = loaded;
        setSettingsState(loaded);
        return runFreshnessCheck(loaded, true);
      })
      .catch(() => {
        if (!cancelled) runFreshnessCheck(settingsRef.current, true);
      });

    const onLifecycleResume = () => {
      if (document.visibilityState === "visible") {
        runFreshnessCheck(settingsRef.current, false);
      }
    };
    const onFocus = () => runFreshnessCheck(settingsRef.current, false);
    const intervalId = window.setInterval(
      () => runFreshnessCheck(settingsRef.current, false),
      15 * 60 * 1000,
    );

    document.addEventListener("visibilitychange", onLifecycleResume);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onLifecycleResume);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  // Reconcile settings changes transactionally: ONLY update displayed state after the
  // atomic Dexie transaction (settings + plan reevaluation + tasks) commits.
  async function updateSettings(next: Settings) {
    try {
      const { settings: committed, report } =
        await updateSettingsTransactionally(next);
      settingsRef.current = committed;
      lastFreshnessCheckRef.current = Date.now();
      setSettingsState(committed);
      if (report.suspended_plan_ids.length > 0) {
        setPolicyNotice(
          `Policy change reevaluated active plans: ${report.suspended_plan_ids.length} suspended, ${report.replacements.length} pending replacement candidate(s) queued.`,
        );
      } else {
        setPolicyNotice("");
      }
    } catch (err) {
      // Displayed settings remain unchanged and consistent with rolled-back IndexedDB state.
      setPolicyNotice(
        `Settings change rolled back because plan reevaluation failed: ${String(err instanceof Error ? err.message : err)}`,
      );
    }
  }

  return (
    <AppShell
      settings={settings}
      set={updateSettings}
      policyNotice={policyNotice}
      onDismissNotice={() => setPolicyNotice("")}
      pages={{
        overview: (
          <Overview settings={settings} budget={budget} change={setBudget} />
        ),
        ingest: (
          <Ingest
            settings={settings}
            onApprove={async (batch) => {
              await applyBatch(batch, settings);
            }}
          />
        ),
        map: <MapView settings={settings} budget={budget} set={setBudget} />,
        replay: <Replay settings={settings} />,
        cards: <Cards settings={settings} />,
      }}
    />
  );
}
