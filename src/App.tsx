import Overview from "./views/Overview";
import { useState } from "react";
import AppShell from "./components/AppShell";
import Ingest from "./views/IngestView";
import MapView from "./views/MapOptimizerView";
import Replay from "./views/InvalidationReplayView";
import Cards from "./views/CardStudioView";
import type { Settings } from "./types/aquifer";
import { applyBatch } from "./engine/invalidation";
export default function App() {
  const [budget, setBudget] = useState(20);
  const [settings, set] = useState<Settings>({ threshold: 10, radius: 100 });
  return (
    <AppShell
      settings={settings}
      set={set}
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
