import Papa from "papaparse";

const FORMULA_PREFIX_RE = /^[\t\r\n ]*[=+\-@]/;

export function sanitizeCsvCell(value: unknown): unknown {
  if (typeof value !== "string") return value;
  if (FORMULA_PREFIX_RE.test(value)) {
    return "'" + value;
  }
  return value;
}

export function formatSafeCsv(rows: readonly Record<string, unknown>[]): string {
  const sanitized = rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k, sanitizeCsvCell(v)]),
    ),
  );
  return "\uFEFF" + Papa.unparse(sanitized, { escapeFormulae: true });
}

export function csv(name: string, rows: readonly Record<string, unknown>[]) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([formatSafeCsv(rows)], {
      type: "text/csv;charset=utf-8",
    }),
  );
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function exportJsonBackup(name: string, payload: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
