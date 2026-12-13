import Register from "./views/Register";
import FieldQueue from "./views/FieldQueue";
import Overview from "./views/Overview";
import { useState, useEffect } from "react";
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
  const [streets, openMap] = useState(false);
  useEffect(() => {
    const reset = () => {
      if (location.hash.startsWith("#map/")) openMap(false);
      if (location.hash === "#replay/india") openReplay(true);
    };
    window.addEventListener("hashchange", reset);
    return () => window.removeEventListener("hashchange", reset);
  }, []);
  const [stations, openReplay] = useState(location.hash === "#replay/india");
  return (
    <AppShell
      tools={{
        map: (
          <div className="modes">
            <button aria-pressed={!streets} onClick={() => openMap(false)}>
              Well register
            </button>
            <button aria-pressed={streets} onClick={() => openMap(true)}>
              Street map & alternatives
            </button>
          </div>
        ),
        replay: (
          <div className="modes">
            <button aria-pressed={!stations} onClick={() => openReplay(false)}>
              Field queue & simulation
            </button>
            <button aria-pressed={stations} onClick={() => openReplay(true)}>
              Station history & crossings
            </button>
          </div>
        ),
      }}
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
        map: (
          <>
            {streets ? (
              <MapView
                settings={settings}
                update={set}
                budget={budget}
                setBudget={setBudget}
              />
            ) : (
              <Register settings={settings} budget={budget} set={setBudget} />
            )}
          </>
        ),
        replay: (
          <>
            <div hidden={stations}>
              <FieldQueue settings={settings} />
            </div>
            {stations && <Replay settings={settings} />}
          </>
        ),
        cards: <Cards settings={settings} />,
      }}
    />
  );
}
