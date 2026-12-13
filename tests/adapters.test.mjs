import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = path.join(ROOT, "tests", "fixtures");
const PYTHON =
  process.env.PYTHON ??
  (fs.existsSync("/Library/Frameworks/Python.framework/Versions/3.15/bin/python3")
    ? "/Library/Frameworks/Python.framework/Versions/3.15/bin/python3"
    : "python3");

function withTmpDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aquifer-adapter-test-"));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("USGS WQX 3.0 adapter: preserves detection limits, rejects blank units, skips indeterminate crossings, and attributes same-day status to winning observation", () => {
  withTmpDir((outDir) => {
    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_usgs_wqp.py"),
        path.join(FIXTURES, "usgs_wqx3_sample.csv"),
        "--output-dir",
        outDir,
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const rows = JSON.parse(fs.readFileSync(path.join(outDir, "usgs_wqp.json"), "utf8"));
    const meta = JSON.parse(fs.readFileSync(path.join(outDir, "usgs_wqp_meta.json"), "utf8"));

    assert.equal(meta.raw_rows, 9);
    assert.equal(meta.retained_wells, 3);
    assert.equal(meta.retained_measurements, 6);
    assert.equal(meta.excluded_non_groundwater, 1);
    assert.equal(meta.excluded_systematic_contamination, 1);
    assert.equal(meta.excluded_blank_or_unknown_unit, 1);
    assert.equal(meta.non_detect_measurements, 2);
    // USGS-FIX-02 has < 15.0 ug/L -> indeterminate at 10 ug/L, determinate at 50 ug/L
    assert.equal(meta.indeterminate_observations["10"], 1);
    assert.equal(meta.indeterminate_observations["50"], 0);

    // Only USGS-FIX-01 (18.0 -> <0.5) produces a determinate downward crossing at 10 ug/L.
    // USGS-FIX-02 (<15.0 -> 25.0) MUST NOT produce a crossing at 10 ug/L because <15.0 is indeterminate!
    assert.equal(meta.temporal_crossings["10"].first_to_last_down, 1);
    assert.equal(meta.temporal_crossings["10"].first_to_last_up, 0);
    assert.equal(meta.temporal_crossings["10"].any_consecutive, 1);

    // Compact tuple: [wid, lat, lon, val_or_dl, censored(0/1), county_state, latest_date, dates_n, first_val, crossed_10, status, qual, unit]
    // Latest reading on W1 is non-detect < 0.5 (preserves DL=0.5 & censored=1, NOT 0!)
    const w1 = rows.find((r) => r[0] === "USGS-FIX-01");
    assert.ok(w1, "Expected USGS-FIX-01");
    assert.equal(w1[3], 0.5);
    assert.equal(w1[4], 1);
    assert.equal(w1[9], 1);
    assert.equal(w1[11], "<");
    assert.equal(w1[12], "ug/L");

    // W2 converts 0.025 mg/L -> 25.0 ug/L while preserving original unit "mg/L", original value 0.025, and crossed_10 = 0
    const w2 = rows.find((r) => r[0] === "USGS-FIX-02");
    assert.equal(w2[3], 25);
    assert.equal(w2[4], 0);
    assert.equal(w2[9], 0);
    assert.equal(w2[12], "mg/L");
    assert.equal(w2[13], 0.025);

    // P1 #7: Same-day winning observation on USGS-FIX-06 (18.0 Provisional vs 2.0 Accepted on 2024-09-01)
    // MUST preserve "Provisional" status on the selected observation, NOT "Accepted".
    const w6 = rows.find((r) => r[0] === "USGS-FIX-06");
    assert.ok(w6, "Expected USGS-FIX-06");
    assert.equal(w6[3], 18);
    assert.equal(w6[10], "Provisional");
  });
});

test("USGS WQX adapter: rejects empty, malformed, out-of-scope, and fully filtered snapshots without replacing outputs", () => {
  const fixture = fs.readFileSync(path.join(FIXTURES, "usgs_wqx3_sample.csv"), "utf8");
  const lines = fixture.trimEnd().split(/\r?\n/);
  const noGroundwater = [
    lines[0],
    ...lines.slice(1).map((line) => line.replace(/^[^,]*/, "Surface water")),
  ].join("\n");
  const unmatchedQuote = `${lines[0]}\n${lines[1].replace("Sacramento", "\"Sacramento")}\n`;
  const cases = [
    ["header only", `${lines[0]}\n`],
    ["truncated row", `${lines[0]}\n${lines[1].replace(/,Arsenic$/, "")}\n`],
    ["unmatched quote", unmatchedQuote],
    ["wrong analyte", fixture.replace("Arsenic", "Lead")],
    ["invalid date", fixture.replace("2024-01-10", "not-a-date")],
    ["no retained wells", noGroundwater],
  ];

  withTmpDir((tmpDir) => {
    const inputPath = path.join(tmpDir, "snapshot.csv");
    const outDir = path.join(tmpDir, "out");
    fs.mkdirSync(outDir);
    const rowsPath = path.join(outDir, "usgs_wqp.json");
    const metaPath = path.join(outDir, "usgs_wqp_meta.json");

    for (const [name, csv] of cases) {
      fs.writeFileSync(inputPath, csv);
      fs.writeFileSync(rowsPath, "existing rows\n");
      fs.writeFileSync(metaPath, "existing metadata\n");

      assert.throws(
        () =>
          execFileSync(
            PYTHON,
            [
              path.join(ROOT, "scripts", "preprocess_usgs_wqp.py"),
              inputPath,
              "--output-dir",
              outDir,
            ],
            { cwd: ROOT, stdio: "pipe" },
          ),
        undefined,
        name,
      );
      assert.equal(fs.readFileSync(rowsPath, "utf8"), "existing rows\n", `${name}: rows unchanged`);
      assert.equal(fs.readFileSync(metaPath, "utf8"), "existing metadata\n", `${name}: metadata unchanged`);
    }
  });
});

test("USGS WQX adapter: custom query accepts valid dates outside the national window and raw coordinate columns", () => {
  withTmpDir((tmpDir) => {
    const inputPath = path.join(tmpDir, "snapshot.csv");
    const outDir = path.join(tmpDir, "out");
    const csv = fs
      .readFileSync(path.join(FIXTURES, "usgs_wqx3_sample.csv"), "utf8")
      .replace("Location_LatitudeStandardized", "Location_Latitude")
      .replace("Location_LongitudeStandardized", "Location_Longitude")
      .replace("2024-01-10", "2026-01-10");
    fs.writeFileSync(inputPath, csv);

    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_usgs_wqp.py"),
        inputPath,
        "--output-dir",
        outDir,
        "--api-query",
        "https://example.test/custom-query",
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const meta = JSON.parse(fs.readFileSync(path.join(outDir, "usgs_wqp_meta.json"), "utf8"));
    assert.equal(meta.api_query, "https://example.test/custom-query");
    assert.equal(meta.date_range[1], "2026-01-10");
    assert.equal(meta.retained_wells, 3);
  });
});

test("California GAMA adapter: recovers NaN-result '<' rows with RL, preserves indeterminate '< 12' / 'ND', rejects blank units, and ignores indeterminate crossings", () => {
  withTmpDir((outDir) => {
    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_ca_gama.py"),
        path.join(FIXTURES, "ca_gama_ddw_sample.csv"),
        path.join(FIXTURES, "ca_gama_prog_sample.csv"),
        "--output-dir",
        outDir,
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const rows = JSON.parse(fs.readFileSync(path.join(outDir, "ca_gama.json"), "utf8"));
    const meta = JSON.parse(fs.readFileSync(path.join(outDir, "ca_gama_meta.json"), "utf8"));

    assert.equal(meta.raw_rows, 9);
    assert.equal(meta.retained_measurements, 8);
    assert.equal(meta.excluded_blank_or_unknown_unit, 1);
    assert.equal(meta.retained_wells, 5);
    assert.equal(meta.wells_by_category.Municipal, 3);
    assert.equal(meta.wells_by_category.Domestic, 2);

    // Indeterminate observations at 10 ug/L: CA-M1 (<12), CA-M3 (<0, rl=0), CA-D2 (ND, rl=NaN) => 3
    // At 50 ug/L: CA-M1 (<12) becomes determinate at_or_below, leaving CA-M3 + CA-D2 => 2
    assert.equal(meta.indeterminate_observations["10"], 3);
    assert.equal(meta.indeterminate_observations["50"], 2);

    // Latest well classifications:
    // Determinate at 10: CA-M1 (=6), CA-M2 (=18), CA-D1 (<0.1) => 2 <=10, 1 >10; Indeterminate: CA-M3, CA-D2 => 2
    assert.equal(meta.latest_well_thresholds_ug_l.at_or_below_10, 2);
    assert.equal(meta.latest_well_thresholds_ug_l.above_10, 1);
    assert.equal(meta.latest_well_thresholds_ug_l.indeterminate_10, 2);
    // Determinate % >10 = 1 / 3 = 33.3% (NOT 1/5 = 20.0%)
    assert.equal(meta.latest_well_thresholds_ug_l.determinate_pct_above_10, 33.3);

    // Temporal crossings at 10 ug/L:
    // CA-M1 (4 -> <12 indeterminate -> 6): 0 crossings!
    // CA-M2 (<2 -> 18): 1 upward crossing!
    assert.equal(meta.temporal_crossings_municipal["10"].first_to_last_up, 1);
    assert.equal(meta.temporal_crossings_municipal["10"].first_to_last_down, 0);
    assert.equal(meta.temporal_crossings_municipal["10"].any_consecutive, 1);

    // CA-M2 converts 0.018 MG/L -> 18.0 ug/L while preserving original unit "MG/L" and original value 0.018
    const m2 = rows.find((r) => r[0] === "CA-M2");
    assert.equal(m2[3], 18);
    assert.equal(m2[4], 0);
    assert.equal(m2[12], "MG/L");
    assert.equal(m2[13], 0.018);

    // Compact tuple: [wid, lat, lon, val_or_dl, censored(0/1), county, category, latest_date, dates_n, first_val, crossed_10, qualifier, orig_unit, orig_val_or_dl]
    // CA-D1 recovered with dl=0.1, censored=1, qualifier="<"
    const d1 = rows.find((r) => r[0] === "CA-D1");
    assert.ok(d1, "Expected CA-D1 recovered from NaN result + valid RL");
    assert.equal(d1[3], 0.1);
    assert.equal(d1[4], 1);
    assert.equal(d1[11], "<");
    assert.equal(d1[12], "UG/L");
    assert.equal(d1[13], 0.1);

    // CA-D2 retained as ND with val_or_dl=null, censored=1, qualifier="ND" (NOT 0!)
    const d2 = rows.find((r) => r[0] === "CA-D2");
    assert.equal(d2[3], null);
    assert.equal(d2[4], 1);
    assert.equal(d2[11], "ND");
  });
});

test("BGS National & Mandari adapters parse 4-line BGS headers, dd/mm/yyyy dates, and '<0.5' censored readings", () => {
  withTmpDir((outDir) => {
    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_bgs.py"),
        path.join(FIXTURES, "bgs_national_sample.csv"),
        path.join(FIXTURES, "bgs_mandari_sample.csv"),
        "--output-dir",
        outDir,
        "--no-assert-full",
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const natRows = JSON.parse(fs.readFileSync(path.join(outDir, "bgs_national.json"), "utf8"));
    const natMeta = JSON.parse(fs.readFileSync(path.join(outDir, "bgs_national_meta.json"), "utf8"));
    const mndRows = JSON.parse(fs.readFileSync(path.join(outDir, "bgs_mandari.json"), "utf8"));
    const mndMeta = JSON.parse(fs.readFileSync(path.join(outDir, "bgs_mandari_meta.json"), "utf8"));

    assert.equal(natRows.length, 3);
    assert.equal(natMeta.censored_below_dl_count, 1);
    assert.equal(natMeta.threshold_counts_ug_l.above_10, 2);
    assert.equal(natMeta.threshold_counts_ug_l.indeterminate_10, 0);
    assert.equal(natMeta.threshold_counts_ug_l.above_50, 1);
    assert.equal(natRows[0][3], 0.5); // preserves DL 0.5, NOT 0.0!
    assert.equal(natRows[0][4], 1); // censored flag
    assert.equal(natRows[0][8], "1999-03-15");
    assert.equal(natRows[0][11], "<");

    assert.equal(mndRows.length, 3);
    assert.equal(mndMeta.censored_lab_below_dl_count, 1);
    // M-01 (<30) is indeterminate at 10 ug/L and determinate at_or_below at 50 ug/L!
    assert.equal(mndRows[0][3], 30);
    assert.equal(mndRows[0][4], 1);
    assert.equal(mndRows[0][9], "<");
    assert.equal(mndMeta.threshold_counts_ug_l.at_or_below_10, 0);
    assert.equal(mndMeta.threshold_counts_ug_l.above_10, 2);
    assert.equal(mndMeta.threshold_counts_ug_l.indeterminate_10, 1);
    assert.equal(mndMeta.threshold_counts_ug_l.at_or_below_50, 2);
    assert.equal(mndMeta.threshold_counts_ug_l.above_50, 1);
    assert.equal(mndMeta.threshold_counts_ug_l.indeterminate_50, 0);
  });
});

test("HydroShare Dataset 1 paired adapter computes exact confusion matrices and excludes invalid rows", () => {
  withTmpDir((outDir) => {
    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_hydroshare_paired.py"),
        path.join(FIXTURES, "hs_paired_sample.csv"),
        "--output-dir",
        outDir,
        "--no-assert-full",
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const out = JSON.parse(
      fs.readFileSync(path.join(outDir, "hs_paired_validation.json"), "utf8"),
    );
    assert.equal(out.raw_rows, 7);
    assert.equal(out.valid_pairs, 6);
    assert.equal(out.excluded_missing_or_invalid, 1);

    // At 10 ug/L (strict kit > 10 vs lab > 10):
    // (0,3.2)->TN, (0,14.5)->FN, (10,8)->TN, (25,65)->TP, (100,45)->TP, (100,120)->TP => TP=3, FN=1, FP=0, TN=2
    assert.deepEqual(
      [out.thresholds["10"].tp, out.thresholds["10"].fn, out.thresholds["10"].fp, out.thresholds["10"].tn],
      [3, 1, 0, 2],
    );
    // At 50 ug/L (strict kit > 50 vs lab > 50):
    // (0,3.2)->TN, (0,14.5)->TN, (10,8)->TN, (25,65)->FN, (100,45)->FP, (100,120)->TP => TP=1, FN=1, FP=1, TN=3
    assert.deepEqual(
      [out.thresholds["50"].tp, out.thresholds["50"].fn, out.thresholds["50"].fp, out.thresholds["50"].tn],
      [1, 1, 1, 3],
    );
  });
});

test("Araihazar kit adapter refuses empty output and keeps missing Union/Village cells blank", () => {
  withTmpDir((tmpDir) => {
    const buildWorkbook = String.raw`
import sys
import zipfile

namespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
headers = ["lat", "lon", "Union", "Village", "As_Result", "Depth_m"]
shared = "".join(f"<si><t>{value}</t></si>" for value in headers)
header_cells = "".join(
    f'<c r="{column}1" t="s"><v>{index}</v></c>'
    for column, index in zip(("B", "C", "G", "H", "J", "K"), range(len(headers)))
)
data_row = (
    '<row r="2"><c r="B2"><v>23.8</v></c><c r="C2"><v>90.6</v></c>'
    '<c r="J2"><v>10</v></c></row>'
    if sys.argv[2] == "with-row"
    else ""
)
workbook = (
    f'<workbook xmlns="{namespace}" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    '<sheets><sheet name="Dissolved As Concentration" sheetId="1" r:id="rId1"/>'
    '</sheets></workbook>'
)
sheet = (
    f'<worksheet xmlns="{namespace}"><sheetData>'
    f'<row r="1">{header_cells}</row>{data_row}</sheetData></worksheet>'
)
with zipfile.ZipFile(sys.argv[1], "w") as archive:
    archive.writestr("xl/workbook.xml", workbook)
    archive.writestr("xl/sharedStrings.xml", f'<sst xmlns="{namespace}">{shared}</sst>')
    archive.writestr("xl/worksheets/sheet1.xml", sheet)
`;
    const emptyWorkbook = path.join(tmpDir, "header-only.xlsx");
    const validWorkbook = path.join(tmpDir, "missing-optional-cells.xlsx");
    execFileSync(PYTHON, ["-c", buildWorkbook, emptyWorkbook, "empty"], { stdio: "pipe" });
    execFileSync(PYTHON, ["-c", buildWorkbook, validWorkbook, "with-row"], { stdio: "pipe" });

    const emptyOut = path.join(tmpDir, "empty-out");
    fs.mkdirSync(emptyOut);
    const rowsPath = path.join(emptyOut, "bd_araihazar_kit.json");
    const metaPath = path.join(emptyOut, "bd_araihazar_kit_meta.json");
    fs.writeFileSync(rowsPath, "existing rows\n");
    fs.writeFileSync(metaPath, "existing metadata\n");
    assert.throws(() =>
      execFileSync(
        PYTHON,
        [path.join(ROOT, "scripts", "preprocess_araihazar_kit.py"), emptyWorkbook, "--output-dir", emptyOut],
        { cwd: ROOT, stdio: "pipe" },
      ),
    );
    assert.equal(fs.readFileSync(rowsPath, "utf8"), "existing rows\n");
    assert.equal(fs.readFileSync(metaPath, "utf8"), "existing metadata\n");

    const validOut = path.join(tmpDir, "valid-out");
    execFileSync(
      PYTHON,
      [path.join(ROOT, "scripts", "preprocess_araihazar_kit.py"), validWorkbook, "--output-dir", validOut],
      { cwd: ROOT, stdio: "pipe" },
    );
    const rows = JSON.parse(fs.readFileSync(path.join(validOut, "bd_araihazar_kit.json"), "utf8"));
    assert.equal(rows.length, 1);
    assert.equal(rows[0][4], "");
    assert.equal(rows[0][5], "");
  });
});

test("Pakistan EarthChem 2724 XLSX adapter joins positionally without many-to-many inflation on repeated sample names", () => {
  withTmpDir((outDir) => {
    // Build a minimal valid XLSX workbook matching the 3-sheet EarthChem 2724 layout:
    // sheet2 ('2 Sampling Features', data rows >= 8), sheet3 ('Data ', data rows >= 10),
    // with repeated sample name "DUP-01" at two distinct coordinates plus 1 missing-coord row.
    const xlsxPath = path.join(outDir, "pk_sample.xlsx");
    execFileSync(
      PYTHON,
      [
        "-c",
        `
import sys, zipfile
xlsx_path = sys.argv[1]
ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
shared = f'''<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="{ns}"><si><t>DUP-01</t></si><si><t>UNIQ-02</t></si><si><t>BAD-03</t></si></sst>'''
sheet2 = f'''<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="{ns}"><sheetData>
  <row r="8"><c r="A8" t="s"><v>0</v></c><c r="C8"><v>31.51234567</v></c><c r="D8"><v>74.31234567</v></c></row>
  <row r="9"><c r="A9" t="s"><v>0</v></c><c r="C9"><v>31.61234567</v></c><c r="D9"><v>74.41234567</v></c></row>
  <row r="10"><c r="A10" t="s"><v>1</v></c><c r="C10"><v>31.7</v></c><c r="D10"><v>74.5</v></c></row>
  <row r="11"><c r="A11" t="s"><v>2</v></c><c r="C11"><v></v></c><c r="D11"><v></v></c></row>
</sheetData></worksheet>'''
sheet3 = f'''<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="{ns}"><sheetData>
  <row r="10"><c r="A10" t="s"><v>0</v></c><c r="J10"><v>0</v></c></row>
  <row r="11"><c r="A11" t="s"><v>0</v></c><c r="J11"><v>100</v></c></row>
  <row r="12"><c r="A12" t="s"><v>1</v></c><c r="J12"><v>50</v></c></row>
  <row r="13"><c r="A13" t="s"><v>2</v></c><c r="J13"><v>25</v></c></row>
</sheetData></worksheet>'''
with zipfile.ZipFile(xlsx_path, 'w') as zf:
    zf.writestr('xl/sharedStrings.xml', shared)
    zf.writestr('xl/worksheets/sheet2.xml', sheet2)
    zf.writestr('xl/worksheets/sheet3.xml', sheet3)
`,
        xlsxPath,
      ],
      { stdio: "pipe" },
    );

    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_pakistan.py"),
        xlsxPath,
        "--output-dir",
        outDir,
        "--no-assert-full",
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const rows = JSON.parse(fs.readFileSync(path.join(outDir, "pk_2724.json"), "utf8"));
    const meta = JSON.parse(fs.readFileSync(path.join(outDir, "pk_2724_meta.json"), "utf8"));

    assert.equal(meta.raw_rows, 4);
    assert.equal(meta.retained_records, 3);
    assert.equal(meta.excluded_invalid_coords, 1);
    assert.equal(meta.positional_mismatches, 0);
    assert.equal(meta.repeated_sample_names_with_differing_coords, 1);
    // Repeated sample name DUP-01 preserves exact positional rows 1 (0 ug/L) and 2 (100 ug/L)
    // and exact unrounded coordinate floats
    assert.equal(rows[0][0], 1);
    assert.equal(rows[0][1], "DUP-01");
    assert.equal(rows[0][2], 31.51234567);
    assert.equal(rows[0][4], 0);
    assert.equal(rows[1][0], 2);
    assert.equal(rows[1][1], "DUP-01");
    assert.equal(rows[1][2], 31.61234567);
    assert.equal(rows[1][4], 100);
  });
});

test("UNEP GEMStat adapter filters out rivers, preserves mg/l original values, and classifies high-DL non-detects as indeterminate", () => {
  withTmpDir((outDir) => {
    const zipPath = path.join(outDir, "gfqa_sample.zip");
    execFileSync(
      PYTHON,
      [
        "-c",
        `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w") as zf:
    zf.writestr("GEMStat_station_metadata.csv",
        "GEMS Station Number;Country Name;Water Type;Latitude;Longitude\\n"
        "GW001;Mexico;Groundwater station;25.5;-103.4\\n"
        "GW002;France;Groundwater station;48.8;2.3\\n"
        "RV001;Brazil;River station;-3.1;-60.0\\n"
    )
    zf.writestr("Arsenic.csv",
        "GEMS Station Number;Sample Date;Parameter Code;Analysis Method Code;Value Flags;Value;Unit;Data Quality\\n"
        "GW001;2020-01-10;As-Tot;0;;0.025;mg/l;Fair\\n"
        "GW001;2021-01-10;As-Tot;0;<;0.002;mg/l;Fair\\n"
        "GW002;2022-05-01;As-Dis;0;<;0.02;mg/l;Fair\\n"
        "RV001;2022-05-01;As-Tot;0;;0.05;mg/l;Fair\\n"
    )
`,
        zipPath,
      ],
      { stdio: "pipe" },
    );

    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_gemstat.py"),
        zipPath,
        "--output-dir",
        outDir,
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const rows = JSON.parse(fs.readFileSync(path.join(outDir, "gemstat_gw.json"), "utf8"));
    const meta = JSON.parse(fs.readFileSync(path.join(outDir, "gemstat_gw_meta.json"), "utf8"));
    assert.equal(meta.retained_groundwater_stations, 2);
    assert.equal(meta.excluded_non_groundwater_rows, 1);
    assert.equal(meta.country_count, 2);
    // GW001 crossed 10 ug/L downward (25 -> <2); GW002 (<20 ug/L) is indeterminate at 10 ug/L
    assert.equal(meta.temporal_crossings["10"].first_to_last_down, 1);
    assert.equal(meta.latest_station_thresholds_ug_l.indeterminate_10, 1);
    const gw1 = rows.find((r) => r[0] === "GW001");
    assert.equal(gw1[3], 2);
    assert.equal(gw1[4], 1);
    assert.equal(gw1[11], "mg/l");
    assert.equal(gw1[12], 0.002);
  });
});

test("Cambodia WellMap adapter converts UTM 48N, excludes missing arsenic, and flags PHUM COORD village centroids", () => {
  withTmpDir((outDir) => {
    const geoPath = path.join(outDir, "kh_sample.geojson");
    fs.writeFileSync(
      geoPath,
      JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [494022, 1326178] },
            properties: { WDB_ID: 1, PROVINCE: "Kandal", WGS_E: 494022, WGS_N: 1326178, COORD_SRC: "DATABASE", "water qual": "UNICEF Arsenic Database", "water qu_9": 75.0, "water qu_2": "27-Feb-08" },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [500000, 1330000] },
            properties: { WDB_ID: 2, PROVINCE: "Prey Veng", WGS_E: 500000, WGS_N: 1330000, COORD_SRC: "PHUM COORD", "water qual": "RDI DWQI Database", "water qu_9": 5.0, "water qu_2": "01-Mar-08" },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [495000, 1327000] },
            properties: { WDB_ID: 3, PROVINCE: "Kandal", WGS_E: 495000, WGS_N: 1327000, COORD_SRC: "DATABASE", "water qual": "TSRWSSP", "water qu_9": null },
          },
        ],
      }),
    );

    execFileSync(
      PYTHON,
      [
        path.join(ROOT, "scripts", "preprocess_cambodia.py"),
        geoPath,
        "--output-dir",
        outDir,
      ],
      { cwd: ROOT, stdio: "pipe" },
    );

    const rows = JSON.parse(fs.readFileSync(path.join(outDir, "kh_wellmap.json"), "utf8"));
    const meta = JSON.parse(fs.readFileSync(path.join(outDir, "kh_wellmap_meta.json"), "utf8"));
    assert.equal(meta.raw_geojson_features, 3);
    assert.equal(meta.retained_records, 2);
    assert.equal(meta.excluded_no_arsenic, 1);
    assert.equal(meta.well_level_database_coords, 1);
    assert.equal(meta.village_centroid_phum_coords, 1);
    assert.equal(rows[0][5], 0); // DATABASE
    assert.equal(rows[1][5], 1); // PHUM COORD centroid flagged!
    assert.ok(rows[0][1] > 11 && rows[0][1] < 13 && rows[0][2] > 104 && rows[0][2] < 106);
  });
});
