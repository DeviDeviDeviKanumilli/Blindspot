import { useState } from "react";
import AppShell from "./components/AppShell";
import Ingest from "./views/IngestView";
import MapView from "./views/MapOptimizerView";
import Replay from "./views/InvalidationReplayView";
import Cards from "./views/CardStudioView";
import type { Settings } from "./types/aquifer";
import { applyBatch } from "./engine/invalidation";
export default function App() {
  const [settings, set] = useState<Settings>({ threshold: 10, radius: 100 });
  return (
    <AppShell
      settings={settings}
      set={set}
      pages={{
        ingest: (
          <Ingest
            settings={settings}
            onApprove={async (batch) => {
              await applyBatch(batch, settings);
            }}
          />
        ),
        map: <MapView settings={settings} />,
        replay: <Replay settings={settings} />,
        cards: <Cards settings={settings} />,
      }}
    />
  );
}
