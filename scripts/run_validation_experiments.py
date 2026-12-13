#!/usr/bin/env python3
"""Reproducible competitive empirical validation suite for Aquifer.

Runs two comprehensive, strictly reproducible experiments:
  1. Spatial Coverage Optimization Multi-Baseline & Exact Optimality Study
     across Araihazar (n=6,595), Northern Punjab (n=20,575), and Mandari Village (n=236),
     including:
       - Exact Global Optimum (OPT) via HiGHS MILP (scipy.optimize.milp)
       - Greedy Maximum Coverage (production algorithm) and exact OPT ratio
       - Minoux / Nemhauser-Wolsey online submodular upper bound
       - Spatially Dispersed Density Ranking (NMS at min-sep = R and 2R)
       - Farthest-Point Selection (k-center dispersion from highest-density seed)
       - Naive Density Ranking
       - Exact Analytical Expected Random Coverage
       - Exact-coordinate-deduplicated sensitivity analysis (records vs unique coordinate pairs)

  2. Retrospective Laboratory-Confirmation Prioritization Holdout Study
     on HydroShare Araihazar Dataset 1 (n=943 valid non-negative kit/lab pairs),
     strictly hiding laboratory labels from ranking policies under:
       - 5-fold Stratified Cross-Validation
       - 4-Quadrant Spatial Block Holdout (geographic holdout)
     evaluating both:
       - Objective A: Detecting false-reassurance exceedances (lab > T) among low-kit wells (kit <= T)
       - Objective B: Resolving classification errors (FN + FP) across all 943 wells
     comparing held-out calibrated kit-bin priority (exact expected yield over ties),
     held-out kit + spatial neighbor-kit priority, spatial-only priority, distance-to-threshold
     heuristic, and exact analytical random testing.

Usage (from repo root):
    python3 scripts/run_validation_experiments.py [--dataset1 path/to/Dataset1.csv]
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import math
import time
from pathlib import Path

import numpy as np
from scipy import sparse
from scipy.optimize import Bounds, LinearConstraint, milp

EARTH_R = 6_371_000.0
DEG = math.pi / 180.0


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dlat = (lat2 - lat1) * DEG
    dlon = (lon2 - lon1) * DEG
    a = (
        math.sin(dlat / 2.0) ** 2
        + math.cos(lat1 * DEG) * math.cos(lat2 * DEG) * math.sin(dlon / 2.0) ** 2
    )
    return 2.0 * EARTH_R * math.asin(math.sqrt(min(1.0, max(0.0, a))))


def build_coverage_graph(
    cands: list[tuple[str, float, float]],
    demands: list[tuple[str, float, float]],
    radius_m: float,
) -> tuple[list[list[int]], list[int]]:
    """Build exact Haversine coverage adjacency using 3D Cartesian grid indexing."""
    if not cands or not demands:
        return [[] for _ in cands], [0 for _ in demands]

    # Chord cell size matching src/engine/spatial.ts
    cell = max(radius_m / EARTH_R, 1e-6)
    grid: dict[tuple[int, int, int], list[int]] = collections.defaultdict(list)
    d_coords = []
    for j, (_, lat, lon) in enumerate(demands):
        phi = lat * DEG
        lam = lon * DEG
        cphi = math.cos(phi)
        x, y, z = cphi * math.cos(lam), cphi * math.sin(lam), math.sin(phi)
        key = (math.floor(x / cell), math.floor(y / cell), math.floor(z / cell))
        grid[key].append(j)
        d_coords.append((lat, lon))

    cand_covers: list[list[int]] = []
    demand_deg = [0] * len(demands)
    for _, clat, clon in cands:
        phi = clat * DEG
        lam = clon * DEG
        cphi = math.cos(phi)
        x, y, z = cphi * math.cos(lam), cphi * math.sin(lam), math.sin(phi)
        gx, gy, gz = math.floor(x / cell), math.floor(y / cell), math.floor(z / cell)
        covered: list[int] = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    bucket = grid.get((gx + dx, gy + dy, gz + dz))
                    if not bucket:
                        continue
                    for j in bucket:
                        dlat, dlon = d_coords[j]
                        if haversine_m(clat, clon, dlat, dlon) <= radius_m:
                            covered.append(j)
                            demand_deg[j] += 1
        cand_covers.append(covered)
    return cand_covers, demand_deg


def eval_covered(selected: list[int], cand_covers: list[list[int]]) -> int:
    seen: set[int] = set()
    for i in selected:
        seen.update(cand_covers[i])
    return len(seen)


def run_greedy(cand_covers: list[list[int]], k: int) -> tuple[int, list[int], int]:
    """Returns (covered_count, selected_indices, minoux_submodular_upper_bound)."""
    n_c = len(cand_covers)
    if n_c == 0 or k <= 0:
        return 0, [], 0
    k_eff = min(k, n_c)
    covered: set[int] = set()
    used = [False] * n_c
    selected: list[int] = []

    for _ in range(k_eff):
        best_i = -1
        best_gain = 0
        for i in range(n_c):
            if used[i]:
                continue
            gain = sum(1 for d in cand_covers[i] if d not in covered)
            if gain > best_gain:
                best_gain = gain
                best_i = i
        if best_i == -1:
            break
        used[best_i] = True
        selected.append(best_i)
        covered.update(cand_covers[best_i])

    # Nemhauser-Wolsey / Minoux online submodular upper bound:
    # For any monotone submodular f and any S, OPT <= f(S) + sum of top-k_eff marginal gains over S.
    rem_gains = sorted(
        (sum(1 for d in cand_covers[i] if d not in covered) for i in range(n_c) if not used[i]),
        reverse=True,
    )
    ub = len(covered) + sum(rem_gains[:k_eff])
    return len(covered), selected, ub


def run_naive_density(cand_covers: list[list[int]], k: int) -> int:
    order = sorted(
        range(len(cand_covers)), key=lambda i: (-len(cand_covers[i]), i)
    )
    return eval_covered(order[:k], cand_covers)


def run_dispersed_density(
    cands: list[tuple[str, float, float]],
    cand_covers: list[list[int]],
    k: int,
    min_sep_m: float,
) -> int:
    """Non-maximum suppression density baseline: highest-density candidates separated by > min_sep_m."""
    order = sorted(
        range(len(cand_covers)), key=lambda i: (-len(cand_covers[i]), i)
    )
    selected: list[int] = []
    for i in order:
        if len(selected) >= k or len(cand_covers[i]) == 0:
            break
        _, lat, lon = cands[i]
        if all(
            haversine_m(lat, lon, cands[j][1], cands[j][2]) > min_sep_m
            for j in selected
        ):
            selected.append(i)
    return eval_covered(selected, cand_covers)


def run_farthest_point(
    cands: list[tuple[str, float, float]],
    cand_covers: list[list[int]],
    k: int,
) -> int:
    """k-center farthest-point dispersion over active candidates (degree > 0), seeded at highest-density candidate."""
    active = [i for i in range(len(cand_covers)) if len(cand_covers[i]) > 0]
    if not active or k <= 0:
        return 0
    k_eff = min(k, len(active))
    # Seed with highest-density candidate (deterministic tie-break by index)
    seed = min(active, key=lambda i: (-len(cand_covers[i]), i))
    selected = [seed]
    min_d = {
        i: haversine_m(cands[i][1], cands[i][2], cands[seed][1], cands[seed][2])
        for i in active
    }
    in_sel = {seed}
    for _ in range(1, k_eff):
        nxt = max(
            (i for i in active if i not in in_sel),
            key=lambda i: (min_d[i], len(cand_covers[i]), -i),
        )
        selected.append(nxt)
        in_sel.add(nxt)
        nlat, nlon = cands[nxt][1], cands[nxt][2]
        for i in active:
            if i not in in_sel:
                d = haversine_m(cands[i][1], cands[i][2], nlat, nlon)
                if d < min_d[i]:
                    min_d[i] = d
    return eval_covered(selected, cand_covers)


def analytical_random_coverage(n_cands: int, demand_deg: list[int], k: int) -> float:
    if n_cands <= 0 or k <= 0:
        return 0.0
    k_eff = min(k, n_cands)
    total = 0.0
    for d in demand_deg:
        if d <= 0:
            continue
        if d > n_cands - k_eff:
            total += 1.0
        else:
            p_miss = 1.0
            for j in range(k_eff):
                p_miss *= (n_cands - d - j) / (n_cands - j)
            total += 1.0 - p_miss
    return total


def solve_exact_milp(
    cand_covers: list[list[int]], n_demands: int, k: int, time_limit_s: float = 20.0
) -> tuple[int | None, float | None, str]:
    """Exact maximum coverage via HiGHS MILP.
    Reduces graph to active candidates (degree > 0) and coverable demands (degree > 0),
    and deduplicates identical candidate coverage sets for rapid exact solves.
    """
    active_cands = [i for i, cov in enumerate(cand_covers) if cov]
    if not active_cands or k <= 0:
        return 0, 0.0, "optimal"

    # Deduplicate candidates with identical coverage sets (exact equivalence)
    unique_sets: dict[frozenset[int], int] = {}
    for i in active_cands:
        fs = frozenset(cand_covers[i])
        if fs not in unique_sets:
            unique_sets[fs] = i
    cand_sets = list(unique_sets.keys())
    m = len(cand_sets)
    if m <= k:
        union: set[int] = set()
        for fs in cand_sets:
            union.update(fs)
        return len(union), float(len(union)), "optimal"

    # Collect coverable demands and remap indices
    demand_to_cands: dict[int, list[int]] = collections.defaultdict(list)
    for ci, fs in enumerate(cand_sets):
        for d in fs:
            demand_to_cands[d].append(ci)
    demands_list = list(demand_to_cands.keys())
    nd = len(demands_list)

    # Variables: x_0..x_{m-1} (binary candidate picks), y_0..y_{nd-1} (continuous in [0,1] demand covered)
    # Note: y_j automatically takes values in {0, 1} at optimum because y_j <= sum_{i covers j} x_i and objective maximizes sum y_j!
    n_vars = m + nd
    c = np.zeros(n_vars, dtype=float)
    c[m:] = -1.0  # maximize sum y_j

    integrality = np.zeros(n_vars, dtype=int)
    integrality[:m] = 1

    # Constraints:
    # 1) sum_{i=0..m-1} x_i <= k
    # 2) For each demand j: y_j - sum_{i covers j} x_i <= 0
    rows_idx: list[int] = []
    cols_idx: list[int] = []
    vals: list[float] = []

    # Row 0: budget
    for ci in range(m):
        rows_idx.append(0)
        cols_idx.append(ci)
        vals.append(1.0)

    # Rows 1..nd: coverage
    for dj_idx, d in enumerate(demands_list):
        r = dj_idx + 1
        rows_idx.append(r)
        cols_idx.append(m + dj_idx)
        vals.append(1.0)
        for ci in demand_to_cands[d]:
            rows_idx.append(r)
            cols_idx.append(ci)
            vals.append(-1.0)

    A = sparse.csc_matrix((vals, (rows_idx, cols_idx)), shape=(1 + nd, n_vars))
    ub = np.zeros(1 + nd, dtype=float)
    ub[0] = float(k)
    lb = np.full(1 + nd, -np.inf, dtype=float)

    res = milp(
        c=c,
        integrality=integrality,
        bounds=Bounds(0.0, 1.0),
        constraints=LinearConstraint(A, lb, ub),
        options={"time_limit": time_limit_s, "mip_rel_gap": 0.0},
    )
    if res.status == 0 and res.fun is not None:
        opt = int(round(-res.fun))
        return opt, float(opt), "optimal"
    # If time-limited, report best upper bound if available
    if res.mip_dual_bound is not None:
        return None, float(-res.mip_dual_bound), f"bound_only(status={res.status})"
    return None, None, f"failed(status={res.status})"


def load_spatial_datasets(repo_root: Path) -> dict[str, list[tuple[str, float, float, float | None, bool, float | None]]]:
    """Returns dict[name] -> list of (id, lat, lon, val_if_detected, is_censored, dl_if_censored)."""
    # 1. Araihazar (6,595)
    bd_raw = json.loads((repo_root / "src/data/bd.json").read_text(encoding="utf-8"))
    bd = [(f"BD-{r[0]}", float(r[1]), float(r[2]), float(r[3]), False, None) for r in bd_raw]

    # 2. Pakistan EarthChem 2724 (20,575)
    pk_raw = json.loads((repo_root / "src/data/pk_2724.json").read_text(encoding="utf-8"))
    pk = [
        (f"PK-R{int(r[0]):05d}", float(r[2]), float(r[3]), float(r[4]), False, None)
        for r in pk_raw
    ]

    # 3. BGS Mandari (236)
    mnd_raw = json.loads((repo_root / "src/data/bgs_mandari.json").read_text(encoding="utf-8"))
    mnd = [
        (
            f"MND-{r[0]}",
            float(r[1]),
            float(r[2]),
            None if int(r[4]) == 1 else float(r[3]),
            int(r[4]) == 1,
            float(r[3]) if int(r[4]) == 1 and r[3] is not None else None,
        )
        for r in mnd_raw
    ]
    return {"araihazar": bd, "pakistan": pk, "mandari": mnd}


def classify_point(val: float | None, is_cens: bool, dl: float | None, threshold: float) -> str:
    if not is_cens:
        if val is None:
            return "indeterminate"
        return "exceeds" if val > threshold else "at_or_below"
    if dl is not None and 0 < dl <= threshold:
        return "at_or_below"
    return "indeterminate"


def deduplicate_by_exact_coords(
    rows: list[tuple[str, float, float, float | None, bool, float | None]],
    cand_threshold: float,
    demand_threshold: float,
) -> tuple[list[tuple[str, float, float]], list[tuple[str, float, float]], int]:
    """Conservatively collapse duplicate exact (lat, lon) pairs into unique coordinate locations.
    A coordinate location is demand if ANY reading exceeds demand_threshold;
    it is a candidate only if ALL determinate readings are <= cand_threshold and no reading exceeds cand_threshold.
    """
    groups: dict[tuple[float, float], list[tuple[str, float | None, bool, float | None]]] = (
        collections.defaultdict(list)
    )
    for sid, lat, lon, val, is_cens, dl in rows:
        groups[(lat, lon)].append((sid, val, is_cens, dl))

    cands: list[tuple[str, float, float]] = []
    demands: list[tuple[str, float, float]] = []
    for (lat, lon), items in sorted(groups.items(), key=lambda kv: kv[1][0][0]):
        rep_id = min(x[0] for x in items)
        any_demand = any(
            classify_point(v, ic, dl, demand_threshold) == "exceeds"
            for _, v, ic, dl in items
        )
        all_cand = all(
            classify_point(v, ic, dl, cand_threshold) == "at_or_below"
            for _, v, ic, dl in items
        )
        if any_demand:
            demands.append((rep_id, lat, lon))
        if all_cand:
            cands.append((rep_id, lat, lon))
    return cands, demands, len(groups)


def run_spatial_experiment(repo_root: Path) -> dict[str, object]:
    datasets = load_spatial_datasets(repo_root)
    configs = [
        # (dataset_key, label, cand_th, demand_th, radii, budgets)
        ("araihazar", "Araihazar, Bangladesh (Lab, n=6,595)", 10.0, 10.0, [50, 100, 200], [5, 10, 20, 50]),
        ("araihazar", "Araihazar, Bangladesh (Lab, >50 demand)", 10.0, 50.0, [100], [5, 10, 20, 50]),
        ("pakistan", "Northern Punjab, Pakistan (Field kit, n=20,575)", 10.0, 10.0, [50, 100, 200], [5, 10, 20, 50]),
        ("pakistan", "Northern Punjab, Pakistan (Field kit, >50 demand)", 10.0, 50.0, [100], [5, 10, 20, 50]),
        ("mandari", "Mandari Village, Bangladesh (Lab DL=30, 10 ug/L negative)", 10.0, 10.0, [100, 200], [20]),
        ("mandari", "Mandari Village, Bangladesh (Lab DL=30, 50 ug/L std)", 50.0, 50.0, [100, 200], [5, 10, 20]),
    ]

    results = []
    for ds_key, label, cand_th, dem_th, radii, budgets in configs:
        rows = datasets[ds_key]
        cands = sorted(
            [
                (sid, lat, lon)
                for sid, lat, lon, val, ic, dl in rows
                if classify_point(val, ic, dl, cand_th) == "at_or_below"
            ],
            key=lambda x: x[0],
        )
        demands = sorted(
            [
                (sid, lat, lon)
                for sid, lat, lon, val, ic, dl in rows
                if classify_point(val, ic, dl, dem_th) == "exceeds"
            ],
            key=lambda x: x[0],
        )
        for r in radii:
            cand_covers, demand_deg = build_coverage_graph(cands, demands, float(r))
            for k in budgets:
                t0 = time.perf_counter()
                greedy_cov, _, submod_ub = run_greedy(cand_covers, k)
                greedy_ms = (time.perf_counter() - t0) * 1000.0
                naive_dens = run_naive_density(cand_covers, k)
                nms_r = run_dispersed_density(cands, cand_covers, k, float(r))
                nms_2r = run_dispersed_density(cands, cand_covers, k, float(2 * r))
                farthest = run_farthest_point(cands, cand_covers, k)
                rand_exp = analytical_random_coverage(len(cands), demand_deg, k)
                opt_val, opt_ub, opt_status = solve_exact_milp(cand_covers, len(demands), k)
                ratio = (
                    round(100.0 * greedy_cov / opt_val, 2)
                    if opt_val and opt_val > 0
                    else (100.0 if opt_val == 0 and greedy_cov == 0 else None)
                )
                results.append(
                    {
                        "dataset": ds_key,
                        "label": label,
                        "cand_threshold_ug_l": cand_th,
                        "demand_threshold_ug_l": dem_th,
                        "radius_m": r,
                        "budget_k": k,
                        "n_candidates": len(cands),
                        "n_demands": len(demands),
                        "greedy": greedy_cov,
                        "exact_opt": opt_val,
                        "opt_status": opt_status,
                        "greedy_pct_of_opt": ratio,
                        "submodular_ub": submod_ub,
                        "dispersed_density_1r": nms_r,
                        "dispersed_density_2r": nms_2r,
                        "farthest_point": farthest,
                        "naive_density": naive_dens,
                        "analytical_random": round(rand_exp, 1),
                        "greedy_ms": round(greedy_ms, 1),
                    }
                )

    # Duplicate-coordinate deduplicated sensitivity check (at flagship 100m, k=20)
    dedup_sensitivity = []
    for ds_key, cand_th, dem_th in [
        ("araihazar", 10.0, 10.0),
        ("araihazar", 10.0, 50.0),
        ("pakistan", 10.0, 10.0),
        ("pakistan", 10.0, 50.0),
        ("mandari", 50.0, 50.0),
    ]:
        rows = datasets[ds_key]
        dcands, ddemands, n_unique_coords = deduplicate_by_exact_coords(rows, cand_th, dem_th)
        cc, dd = build_coverage_graph(dcands, ddemands, 100.0)
        g, _, _ = run_greedy(cc, 20)
        opt_v, _, _ = solve_exact_milp(cc, len(ddemands), 20)
        nms_r = run_dispersed_density(dcands, cc, 20, 100.0)
        nms_2r = run_dispersed_density(dcands, cc, 20, 200.0)
        fp = run_farthest_point(dcands, cc, 20)
        nd = run_naive_density(cc, 20)
        re = analytical_random_coverage(len(dcands), dd, 20)
        dedup_sensitivity.append(
            {
                "dataset": ds_key,
                "raw_records": len(rows),
                "unique_exact_coords": n_unique_coords,
                "cand_threshold_ug_l": cand_th,
                "demand_threshold_ug_l": dem_th,
                "radius_m": 100,
                "budget_k": 20,
                "dedup_candidates": len(dcands),
                "dedup_demands": len(ddemands),
                "greedy": g,
                "exact_opt": opt_v,
                "dispersed_density_1r": nms_r,
                "dispersed_density_2r": nms_2r,
                "farthest_point": fp,
                "naive_density": nd,
                "analytical_random": round(re, 1),
            }
        )

    return {"benchmarks": results, "deduplicated_sensitivity": dedup_sensitivity}


def expected_hits_for_scores(scores: list[float], labels: list[int], budget: int) -> float:
    """Exact analytical expected hits under uniform random tie-breaking within equal scores."""
    n = len(scores)
    if n == 0 or budget <= 0:
        return 0.0
    b = min(budget, n)
    groups: dict[float, list[int]] = collections.defaultdict(list)
    for s, y in zip(scores, labels):
        groups[round(s, 8)].append(y)
    rem = b
    hits = 0.0
    for s in sorted(groups.keys(), reverse=True):
        ys = groups[s]
        if rem >= len(ys):
            hits += sum(ys)
            rem -= len(ys)
        else:
            hits += sum(ys) * (rem / len(ys))
            break
    return hits


def run_lab_confirmation_experiment(dataset1_path: Path) -> dict[str, object]:
    """Retrospective held-out lab-confirmation budget prioritization on HydroShare Dataset 1 (n=943)."""
    records: list[dict[str, float | str]] = []
    with dataset1_path.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            try:
                kit = float(r["Kit category"])
                lab = float(r["Laboratory measured As (ppb)"])
                lat = float(r["Latitude"])
                lon = float(r["Longitude"])
            except (TypeError, ValueError, KeyError):
                continue
            if kit < 0 or lab < 0 or not (math.isfinite(kit) and math.isfinite(lab)):
                continue
            records.append(
                {"id": r["Sample"].strip(), "kit": kit, "lab": lab, "lat": lat, "lon": lon}
            )
    assert len(records) == 943, f"Expected 943 valid non-negative pairs, got {len(records)}"

    n = len(records)
    # Precompute neighbor kit context (ONLY kit values, NEVER lab values!) within 250 m
    # Using leave-one-out on the record itself; in spatial-block holdout we ALSO restrict neighbors
    # strictly to same-fold or all-observable kit readings (kit is observed at screening time!).
    nbr_250: list[list[int]] = [[] for _ in range(n)]
    for i in range(n):
        for j in range(n):
            if i == j:
                continue
            if (
                haversine_m(
                    float(records[i]["lat"]),
                    float(records[i]["lon"]),
                    float(records[j]["lat"]),
                    float(records[j]["lon"]),
                )
                <= 250.0
            ):
                nbr_250[i].append(j)

    # Create deterministic 5-fold stratified split (by kit category + lab>50) AND 4-quadrant spatial block split
    med_lat = float(np.median([float(r["lat"]) for r in records]))
    med_lon = float(np.median([float(r["lon"]) for r in records]))
    spatial_folds = [
        (0 if float(r["lat"]) <= med_lat else 2) + (0 if float(r["lon"]) <= med_lon else 1)
        for r in records
    ]

    # Deterministic 5-fold stratified split by (kit, lab>10, lab>50)
    buckets: dict[tuple[float, int, int], list[int]] = collections.defaultdict(list)
    for idx, r in enumerate(records):
        buckets[(float(r["kit"]), int(float(r["lab"]) > 10.0), int(float(r["lab"]) > 50.0))].append(idx)
    strat_folds = [0] * n
    for key in sorted(buckets):
        for pos, idx in enumerate(buckets[key]):
            strat_folds[idx] = pos % 5

    out: dict[str, object] = {
        "valid_pairs": n,
        "median_lat": round(med_lat, 5),
        "median_lon": round(med_lon, 5),
        "spatial_quadrant_counts": dict(sorted(collections.Counter(spatial_folds).items())),
        "neighbor_250m_coverage_pct": round(100.0 * sum(len(nb) > 0 for nb in nbr_250) / n, 1),
        "experiments": [],
    }

    for threshold in (10.0, 50.0):
        # Compute observable neighbor kit exceedance rate within 250m (uses ONLY kit readings)
        nbr_kit_high_rate = []
        for i in range(n):
            nb = nbr_250[i]
            if nb:
                # Laplace-smoothed local neighbor kit > threshold rate
                hi = sum(float(records[j]["kit"]) > threshold for j in nb)
                nbr_kit_high_rate.append((hi + 0.5) / (len(nb) + 1.0))
            else:
                nbr_kit_high_rate.append(0.5)

        for cv_name, fold_ids in (
            ("5-fold stratified CV", strat_folds),
            ("4-quadrant spatial block holdout", spatial_folds),
        ):
            unique_folds = sorted(set(fold_ids))

            # --- Objective A: False-reassurance detection among low-kit wells (kit <= T) ---
            low_idx = [i for i in range(n) if float(records[i]["kit"]) <= threshold]
            low_labels = [1 if float(records[i]["lab"]) > threshold else 0 for i in low_idx]
            total_fn = sum(low_labels)

            # Out-of-fold calibrated P(lab > T | kit) and P(lab > T | kit, neighbor_kit_high_rate)
            oof_kit_only = [0.0] * len(low_idx)
            oof_kit_spatial = [0.0] * len(low_idx)
            oof_spatial_only = [nbr_kit_high_rate[i] for i in low_idx]
            oof_boundary_heur = [float(records[i]["kit"]) for i in low_idx]  # closer to T = higher kit

            for f_id in unique_folds:
                train_low = [i for i in low_idx if fold_ids[i] != f_id]
                # Laplace-smoothed empirical P(lab > T | kit) on training folds ONLY
                bin_pos = collections.Counter()
                bin_tot = collections.Counter()
                prior_pos = sum(float(records[i]["lab"]) > threshold for i in train_low)
                prior_rate = (prior_pos + 1.0) / (len(train_low) + 2.0)
                for i in train_low:
                    kval = float(records[i]["kit"])
                    bin_tot[kval] += 1
                    if float(records[i]["lab"]) > threshold:
                        bin_pos[kval] += 1

                # Fit simple 2-feature L2-regularized logistic score (bin logit + neighbor kit rate)
                # using closed-form ridge / empirical shrinkage strictly on train_low
                # Compute correlation sign & weight of neighbor rate within train_low
                train_xs = np.array(
                    [
                        [
                            (bin_pos[float(records[i]["kit"])] + prior_rate * 2.0)
                            / (bin_tot[float(records[i]["kit"])] + 2.0),
                            nbr_kit_high_rate[i],
                            1.0,
                        ]
                        for i in train_low
                    ],
                    dtype=float,
                )
                train_ys = np.array(
                    [1.0 if float(records[i]["lab"]) > threshold else 0.0 for i in train_low],
                    dtype=float,
                )
                # Ridge regression (lambda=5.0) on held-in folds only
                reg = np.diag([5.0, 5.0, 0.0])
                w = np.linalg.solve(train_xs.T @ train_xs + reg, train_xs.T @ train_ys)

                for pos_idx, i in enumerate(low_idx):
                    if fold_ids[i] != f_id:
                        continue
                    kval = float(records[i]["kit"])
                    p_bin = (bin_pos[kval] + prior_rate * 2.0) / (bin_tot[kval] + 2.0)
                    oof_kit_only[pos_idx] = p_bin
                    oof_kit_spatial[pos_idx] = float(
                        w[0] * p_bin + w[1] * nbr_kit_high_rate[i] + w[2]
                    )

            budgets_a = [0.10, 0.20, 0.30, 0.50]
            rows_a = []
            for frac in budgets_a:
                # Evaluate budget strictly WITHIN each held-out fold independently and sum across folds
                # (avoids cross-fold OOF score-scale anti-correlation artifacts in block holdout).
                kit_hits = kit_sp_hits = heur_hits = sp_only_hits = rand_hits = 0.0
                total_b = 0
                for f_id in unique_folds:
                    fold_pos = [idx for idx, orig_i in enumerate(low_idx) if fold_ids[orig_i] == f_id]
                    if not fold_pos:
                        continue
                    b_f = max(1, int(round(frac * len(fold_pos))))
                    total_b += b_f
                    flab = [low_labels[p] for p in fold_pos]
                    rand_hits += b_f * sum(flab) / len(fold_pos)
                    kit_hits += expected_hits_for_scores([oof_kit_only[p] for p in fold_pos], flab, b_f)
                    kit_sp_hits += expected_hits_for_scores([oof_kit_spatial[p] for p in fold_pos], flab, b_f)
                    heur_hits += expected_hits_for_scores([oof_boundary_heur[p] for p in fold_pos], flab, b_f)
                    sp_only_hits += expected_hits_for_scores([oof_spatial_only[p] for p in fold_pos], flab, b_f)

                rows_a.append(
                    {
                        "budget": total_b,
                        "pct_of_pool": round(100.0 * total_b / len(low_idx), 1),
                        "calibrated_kit_hits": round(kit_hits, 2),
                        "calibrated_kit_recall_pct": round(100.0 * kit_hits / total_fn, 1),
                        "calibrated_kit_plus_spatial_hits": round(kit_sp_hits, 2),
                        "calibrated_kit_plus_spatial_recall_pct": round(100.0 * kit_sp_hits / total_fn, 1),
                        "boundary_heuristic_hits": round(heur_hits, 2),
                        "spatial_only_hits": round(sp_only_hits, 2),
                        "random_hits": round(rand_hits, 2),
                        "random_recall_pct": round(100.0 * rand_hits / total_fn, 1),
                        "lift_vs_random": round(kit_hits / rand_hits, 2) if rand_hits > 0 else None,
                    }
                )

            out["experiments"].append(
                {
                    "objective": "false_reassurance_detection (kit <= T, target: lab > T)",
                    "threshold_ug_l": threshold,
                    "validation_scheme": cv_name,
                    "pool_size": len(low_idx),
                    "total_positives": total_fn,
                    "base_rate_pct": round(100.0 * total_fn / len(low_idx), 1),
                    "budgets": rows_a,
                }
            )

            # --- Objective B: Total misclassification resolution (FN + FP) across ALL 943 wells ---
            all_labels = [
                1
                if (float(records[i]["kit"]) <= threshold) != (float(records[i]["lab"]) <= threshold)
                else 0
                for i in range(n)
            ]
            total_err = sum(all_labels)
            oof_err_kit = [0.0] * n
            oof_err_kit_sp = [0.0] * n
            oof_err_heur = [-abs(float(records[i]["kit"]) - threshold) for i in range(n)]
            oof_err_sp_only = [
                1.0 - abs(2.0 * nbr_kit_high_rate[i] - 1.0) for i in range(n)
            ]  # spatial boundary uncertainty

            for f_id in unique_folds:
                train_all = [i for i in range(n) if fold_ids[i] != f_id]
                bin_err = collections.Counter()
                bin_tot = collections.Counter()
                prior_err = (sum(all_labels[i] for i in train_all) + 1.0) / (len(train_all) + 2.0)
                for i in train_all:
                    kval = float(records[i]["kit"])
                    bin_tot[kval] += 1
                    bin_err[kval] += all_labels[i]

                train_xs = np.array(
                    [
                        [
                            (bin_err[float(records[i]["kit"])] + prior_err * 2.0)
                            / (bin_tot[float(records[i]["kit"])] + 2.0),
                            abs(
                                (1.0 if float(records[i]["kit"]) > threshold else 0.0)
                                - nbr_kit_high_rate[i]
                            ),  # spatial disagreement with target kit call!
                            1.0,
                        ]
                        for i in train_all
                    ],
                    dtype=float,
                )
                train_ys = np.array([float(all_labels[i]) for i in train_all], dtype=float)
                w = np.linalg.solve(
                    train_xs.T @ train_xs + np.diag([5.0, 5.0, 0.0]),
                    train_xs.T @ train_ys,
                )

                for i in range(n):
                    if fold_ids[i] != f_id:
                        continue
                    kval = float(records[i]["kit"])
                    p_err = (bin_err[kval] + prior_err * 2.0) / (bin_tot[kval] + 2.0)
                    disagree = abs((1.0 if kval > threshold else 0.0) - nbr_kit_high_rate[i])
                    oof_err_kit[i] = p_err
                    oof_err_kit_sp[i] = float(w[0] * p_err + w[1] * disagree + w[2])

            rows_b = []
            for frac in (0.05, 0.10, 0.20, 0.30):
                kit_hits = kit_sp_hits = heur_hits = sp_only_hits = rand_hits = 0.0
                total_b = 0
                for f_id in unique_folds:
                    fold_pos = [i for i in range(n) if fold_ids[i] == f_id]
                    if not fold_pos:
                        continue
                    b_f = max(1, int(round(frac * len(fold_pos))))
                    total_b += b_f
                    flab = [all_labels[i] for i in fold_pos]
                    rand_hits += b_f * sum(flab) / len(fold_pos)
                    kit_hits += expected_hits_for_scores([oof_err_kit[i] for i in fold_pos], flab, b_f)
                    kit_sp_hits += expected_hits_for_scores([oof_err_kit_sp[i] for i in fold_pos], flab, b_f)
                    heur_hits += expected_hits_for_scores([oof_err_heur[i] for i in fold_pos], flab, b_f)
                    sp_only_hits += expected_hits_for_scores([oof_err_sp_only[i] for i in fold_pos], flab, b_f)

                rows_b.append(
                    {
                        "budget": total_b,
                        "pct_of_pool": round(100.0 * total_b / n, 1),
                        "calibrated_kit_hits": round(kit_hits, 2),
                        "calibrated_kit_recall_pct": round(100.0 * kit_hits / total_err, 1),
                        "calibrated_kit_plus_spatial_hits": round(kit_sp_hits, 2),
                        "calibrated_kit_plus_spatial_recall_pct": round(100.0 * kit_sp_hits / total_err, 1),
                        "boundary_heuristic_hits": round(heur_hits, 2),
                        "spatial_only_hits": round(sp_only_hits, 2),
                        "random_hits": round(rand_hits, 2),
                        "random_recall_pct": round(100.0 * rand_hits / total_err, 1),
                        "lift_vs_random": round(kit_hits / rand_hits, 2) if rand_hits > 0 else None,
                    }
                )

            out["experiments"].append(
                {
                    "objective": "all_misclassification_resolution (FN + FP across all 943 pairs)",
                    "threshold_ug_l": threshold,
                    "validation_scheme": cv_name,
                    "pool_size": n,
                    "total_positives": total_err,
                    "base_rate_pct": round(100.0 * total_err / n, 1),
                    "budgets": rows_b,
                }
            )

    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--dataset1",
        type=Path,
        default=Path(
            "/Users/thefermentedone/.gemini/antigravity-cli/brain/0dec524b-d64e-49d6-b17c-cbd57bdfcec5/scratch/Dataset1.csv"
        ),
    )
    parser.add_argument("--output", type=Path, default=Path("src/data/validation_experiments.json"))
    args = parser.parse_args()

    repo_root = Path.cwd()
    spatial = run_spatial_experiment(repo_root)
    lab_conf = run_lab_confirmation_experiment(args.dataset1)

    summary = {
        "spatial_optimization": spatial,
        "lab_confirmation_prioritization": lab_conf,
    }
    args.output.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    print("=== SPATIAL OPTIMIZATION MULTI-BASELINE & EXACT OPTIMALITY ===")
    for row in spatial["benchmarks"]:
        print(
            f"{row['dataset']:9s} T={int(row['cand_threshold_ug_l']):2d}/{int(row['demand_threshold_ug_l']):2d} "
            f"r={row['radius_m']:3d}m k={row['budget_k']:2d} | "
            f"OPT={str(row['exact_opt']):>5s} Greedy={row['greedy']:4d} ({str(row['greedy_pct_of_opt']):>6s}%) | "
            f"NMS(R)={row['dispersed_density_1r']:4d} NMS(2R)={row['dispersed_density_2r']:4d} "
            f"Farthest={row['farthest_point']:4d} NaiveDens={row['naive_density']:4d} Rand={row['analytical_random']:5.1f}"
        )

    print("\n=== DUPLICATE-COORDINATE DEDUPLICATED SENSITIVITY (100m, k=20) ===")
    for row in spatial["deduplicated_sensitivity"]:
        print(
            f"{row['dataset']:9s} {row['raw_records']}->{row['unique_exact_coords']} coords "
            f"T={int(row['cand_threshold_ug_l'])}/{int(row['demand_threshold_ug_l'])} | "
            f"OPT={row['exact_opt']} Greedy={row['greedy']} NMS(R)={row['dispersed_density_1r']} "
            f"NMS(2R)={row['dispersed_density_2r']} Farthest={row['farthest_point']} "
            f"Naive={row['naive_density']} Rand={row['analytical_random']}"
        )

    print("\n=== LAB-CONFIRMATION HOLDOUT PRIORITIZATION (HydroShare Dataset 1, n=943) ===")
    for exp in lab_conf["experiments"]:
        print(
            f"\n[{exp['validation_scheme']}] T={int(exp['threshold_ug_l'])} ug/L | {exp['objective']} "
            f"(pool={exp['pool_size']}, targets={exp['total_positives']}, base={exp['base_rate_pct']}%)"
        )
        for b in exp["budgets"]:
            print(
                f"  B={b['budget']:3d} ({b['pct_of_pool']:4.1f}%): "
                f"CalibKit={b['calibrated_kit_hits']:5.2f} ({b['calibrated_kit_recall_pct']:4.1f}%, {b['lift_vs_random']}x) | "
                f"Kit+Spatial={b['calibrated_kit_plus_spatial_hits']:5.2f} ({b['calibrated_kit_plus_spatial_recall_pct']:4.1f}%) | "
                f"Heur={b['boundary_heuristic_hits']:5.2f} | SpatialOnly={b['spatial_only_hits']:5.2f} | "
                f"Rand={b['random_hits']:5.2f} ({b['random_recall_pct']:4.1f}%)"
            )


if __name__ == "__main__":
    main()
