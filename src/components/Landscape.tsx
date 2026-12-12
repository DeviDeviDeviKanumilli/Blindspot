export default function Landscape() {
  return (
    <svg
      className="land"
      aria-hidden
      viewBox="0 0 560 240"
      preserveAspectRatio="xMaxYMax meet"
    >
      <defs>
        <pattern
          id="sediment"
          width="26"
          height="16"
          patternUnits="userSpaceOnUse"
        >
          <path d="M0 4h5m9 8h3" stroke="#fff" opacity=".35" strokeWidth="2" />
        </pattern>
        <g id="tree">
          <path fill="#197969" d="M0 0q-20 0 -9 -27Q0 -52 9 -27Q20 0 0 0" />
          <path stroke="#124e50" strokeWidth="2" d="M0 6v-26" />
        </g>
      </defs>
      <circle cx="382" cy="76" r="46" fill="#ffbf62" />
      <path fill="#b2ded0" d="M0 240Q185 56 272 95T440 83L560 28V240H0" />
      <path fill="#72bfab" d="M0 240Q250 85 359 109T560 60V240H0" />
      <path fill="#399c86" d="M0 240Q162 117 320 133T560 95V240H0" />
      <path fill="#a5cd71" d="M0 240Q186 113 316 143T560 126V240H0" />
      {[155, 184, 427, 462, 487, 534].map((x, i) => (
        <use
          key={x}
          href="#tree"
          transform={
            "translate(" +
            x +
            " " +
            [151, 145, 145, 143, 142, 133][i] +
            ") scale(" +
            [1, 0.7, 1.3, 0.9, 1.5, 1][i] +
            ")"
          }
        />
      ))}
      <path fill="#e4b675" d="M0 240Q120 117 300 156T560 138V240" />
      <path fill="url(#sediment)" d="M0 240Q120 117 300 156T560 138V240" />
      <path fill="#159b9d" d="M0 240Q112 145 300 182T560 170V240" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <path
          key={i}
          transform={"translate(0 " + i * 8 + ")"}
          fill="none"
          stroke="#85ddd5"
          d="M10 240Q130 155 300 190T560 178"
        />
      ))}
      <g fill="none" stroke="#103f49" strokeWidth="8">
        <path d="M288 208V90h-24v14M288 94V72l62 24M268 149h40" />
        <path stroke="#fff" strokeWidth="2" d="M288 204v-48" />
      </g>
      <rect x="278" y="85" width="20" height="47" rx="4" fill="#135664" />
      <path fill="#0588af" d="M264 108q-10 16 0 16t0-16" />
      <path
        fill="none"
        stroke="#296b69"
        strokeWidth="2"
        d="M165 68q7 -3 12 4q3 -7 12 -7m12 -18q7 -3 12 4q3 -7 12 -7"
      />
    </svg>
  );
}
