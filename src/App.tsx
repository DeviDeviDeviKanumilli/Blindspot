import Stations from "./views/StationHistory";
import { useState } from "react";
import AppShell from "./components/AppShell";
import Ingest from "./views/IngestView";
import MapView from "./views/MapOptimizerView";
import Replay from "./views/InvalidationReplayView";
import Cards from "./views/CardStudioView";
import type { Settings } from "./types/aquifer";
import { applyBatch, reevaluatePlans } from "./engine/invalidation";
import { DEFAULT_FRESHNESS_DAYS } from "./engine/spatial";

export default function App() {
  const [budget, setBudget] = useState(20);
  const [settings, setSettingsState] = useState<Settings>({
    threshold: 10,
    radius: 100,
    freshness_days: DEFAULT_FRESHNESS_DAYS,
  });
  const [policyNotice, setPolicyNotice] = useState("");

  async function updateSettings(next: Settings) {
    setSettingsState(next);
    try {
      const report = await reevaluatePlans(next);
      if (report.suspended_plan_ids.length > 0) {
        setPolicyNotice(
          `Policy change reevaluated active plans: ${report.suspended_plan_ids.length} suspended, ${report.replacements.length} pending replacement candidate(s) queued.`,
        );
      } else {
        setPolicyNotice("");
      }
    } catch (err) {
      setPolicyNotice(`Settings reevaluation error: ${String(err)}`);
    }
  }

  return (
    <AppShell
      settings={settings}
      set={updateSettings}
      policyNotice={policyNotice}
      onDismissNotice={() => setPolicyNotice("")}
      pages={{
        stations: <Stations settings={settings} />,
        ingest: (
          <Ingest
            settings={settings}
            onApprove={async (batch) => {
              await applyBatch(batch, settings);
            }}
          />
        ),
        map: (
          <MapView
            update={updateSettings}
            settings={settings}
            budget={budget}
            set={setBudget}
          />
        ),
        replay: <Replay settings={settings} />,
        cards: <Cards settings={settings} />,
      }}
    />
  );
}
