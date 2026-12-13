import { useState } from "react";
import { RISK_LIGHT } from "./risk";

export type CalibrationBin = {
  kit: number;
  n: number;
  rate: number;
  ci: [number, number];
  count: number;
};

const W = 845;
const H = 264;
const PAD = { top: 34, right: 8, bottom: 42, left: 52 };

// Share of wells the lab confirmed above threshold, per field-kit reading bin (Wilson 95% CI).
export default function CalibrationChart({
  bins,
  threshold,
}: {
  bins: CalibrationBin[];
  threshold: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const step = plotW / bins.length;
  const barW = Math.min(41, step - 23);
  const y = (v: number) => PAD.top + plotH * (1 - v);
  const boundary = bins.findIndex((b) => b.kit === threshold);
  const active = hover ?? boundary;
  const a = active >= 0 ? bins[active] : null;

  return (
    <figure className="rv-chart">
      <div className="rv-chartRead" aria-live="polite">
        {a && (
          <>
            <span>
              <b>
                {(a.rate * 100).toFixed(a.rate === 1 || a.rate === 0 ? 0 : 1)}%
              </b>{" "}
              of wells the kit read as <b>{a.kit} µg/L</b> were above{" "}
              {threshold} µg/L in the lab · {a.count} of {a.n} · 95% CI{" "}
              {(a.ci[0] * 100).toFixed(1)}–{(a.ci[1] * 100).toFixed(1)}%
            </span>
          </>
        )}
      </div>
      <div
        className="rv-chartPlot"
        role="region"
        aria-label="Field-kit chart"
        tabIndex={0}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="group"
          aria-label={`Laboratory-confirmed share above ${threshold} µg/L for each field-kit reading bin`}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y(t)}
                y2={y(t)}
                className={t === 0 ? "rv-axis" : "rv-grid"}
              />
              <text
                x={PAD.left - 8}
                y={y(t) + 4}
                textAnchor="end"
                className="rv-tick"
              >
                {t * 100}%
              </text>
            </g>
          ))}
          {bins.map((b, i) => {
            const cx = PAD.left + step * i + step / 2;
            const top = y(b.rate);
            const h = Math.max(0, y(0) - top);
            const r = Math.min(3, h / 2);
            const fill =
              b.kit > threshold
                ? "var(--kit-above, #638f84)"
                : b.kit === threshold
                  ? RISK_LIGHT.above
                  : RISK_LIGHT.below;
            return (
              <g
                key={b.kit}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`Kit ${b.kit} µg/L. ${b.count} of ${b.n} above threshold in the lab. 95% interval ${(b.ci[0] * 100).toFixed(1)} to ${(b.ci[1] * 100).toFixed(1)} percent.`}
                className="rv-binG"
                data-dim={hover !== null && hover !== i}
              >
                <rect
                  x={PAD.left + step * i}
                  y={0}
                  width={step}
                  height={H}
                  fill={i === boundary ? "#f7eee0" : "transparent"}
                  rx={5}
                />
                <path
                  d={`M${cx - barW / 2},${y(0)} V${top + r} q0,-${r} ${r},-${r} H${cx + barW / 2 - r} q${r},0 ${r},${r} V${y(0)} Z`}
                  style={{ fill }}
                />
                <line
                  x1={cx}
                  x2={cx}
                  y1={y(b.ci[1])}
                  y2={y(b.ci[0])}
                  className="rv-ci"
                />
                <line
                  x1={cx - 4}
                  x2={cx + 4}
                  y1={y(b.ci[1])}
                  y2={y(b.ci[1])}
                  className="rv-ci"
                />
                <line
                  x1={cx - 4}
                  x2={cx + 4}
                  y1={y(b.ci[0])}
                  y2={y(b.ci[0])}
                  className="rv-ci"
                />
                <text
                  x={cx}
                  y={Math.max(15, y(b.ci[1]) - 9)}
                  textAnchor="middle"
                  className={i === boundary ? "rv-annot" : "rv-tick"}
                >
                  {Math.round(b.rate * 100)}%
                </text>
                <text
                  x={cx}
                  y={H - PAD.bottom + 18}
                  textAnchor="middle"
                  className="rv-tick strong"
                >
                  {b.kit.toLocaleString()}
                </text>
                <text
                  x={cx}
                  y={H - PAD.bottom + 33}
                  textAnchor="middle"
                  className="rv-tick rv-n"
                >
                  n {b.n}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="rv-chartScroll">Scroll across to see all reading bins.</p>
      <figcaption>
        <span className="rv-key">
          <i style={{ background: RISK_LIGHT.below }} />
          Kit below {threshold}
        </span>
        <span className="rv-key">
          <i style={{ background: RISK_LIGHT.above }} />
          Kit at {threshold}
        </span>
        <span className="rv-key">
          <i style={{ background: "var(--kit-above, #638f84)" }} />
          Kit above {threshold}
        </span>
        <span className="rv-key">
          <i className="ci" />
          95% CI
        </span>
        <span className="rv-axisLabel">Field-kit reading (µg/L)</span>
      </figcaption>
    </figure>
  );
}
