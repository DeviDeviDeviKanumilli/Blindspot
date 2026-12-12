import type { Settings, Batch } from "../types/aquifer";
export default function IngestView(_props: {
  settings: Settings;
  onApprove: (batch: Batch) => Promise<void>;
}) {
  return (
    <section>
      <small>WORKSPACE PREVIEW / 01</small>
      <h1>Review incoming tests</h1>
      <p>CSV import and lab sheet review will appear here.</p>
    </section>
  );
}
