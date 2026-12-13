const BASE_TITLE = "Aquifer";

export function titleForHash(rawHash: string): string {
  const hash = (rawHash || "#map").trim();
  if (hash === "#home") return `${BASE_TITLE} — Groundwater Arsenic Fieldwork`;
  if (hash === "#map/atlas" || hash.startsWith("#map/atlas/"))
    return `Global Atlas · ${BASE_TITLE}`;
  if (hash.startsWith("#map/") && hash.endsWith("/plan"))
    return `Inspection planner · ${BASE_TITLE}`;
  if (hash === "#map" || hash.startsWith("#map/"))
    return `Explore wells · ${BASE_TITLE}`;
  if (hash === "#cards" || hash.startsWith("#cards/"))
    return `Field cards · ${BASE_TITLE}`;
  if (hash === "#ingest" || hash.startsWith("#ingest/"))
    return `Import readings · ${BASE_TITLE}`;
  if (hash === "#replay/overview" || hash === "#replay/trends")
    return `Overview · ${BASE_TITLE}`;
  if (hash === "#replay/queue" || hash === "#replay/queue-demo" || hash === "#queue")
    return `Verification queue · ${BASE_TITLE}`;
  if (hash === "#replay/calibration" || hash === "#calibration")
    return `Kit accuracy · ${BASE_TITLE}`;
  if (hash === "#replay" || hash.startsWith("#replay/"))
    return `Field review · ${BASE_TITLE}`;
  return `${BASE_TITLE} — Groundwater Arsenic Fieldwork`;
}

export function initTitleSync() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const sync = () => {
    document.title = titleForHash(window.location.hash);
  };
  sync();
  window.addEventListener("hashchange", sync);
}
