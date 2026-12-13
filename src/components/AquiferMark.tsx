export default function AquiferMark({ lines = "white" }: { lines?: string }) {
  return (
    <svg
      viewBox="0 0 34 36"
      width="32"
      height="34"
      fill="none"
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        d="M17 1C12 8 3 16 3 22a14 14 0 0 0 28 0C31 16 22 8 17 1"
      />
      <path
        d="M3 23c11 0 12-9 24-10M4 29c13-1 14-10 27-10M10 34c9-2 12-9 21-9"
        stroke={lines}
        strokeWidth="2.1"
      />
    </svg>
  );
}
