export default function Brand() {
  return (
    <a href="#home" aria-label="Aquifer home">
      <strong>
        <svg
          aria-hidden="true"
          viewBox="0 0 36 36"
          width="34"
          height="34"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              d="M2 13C10 13 10 4 18 4S26 13 34 13"
              transform={`translate(0 ${i * 4.6})`}
            />
          ))}
        </svg>
        Aquifer
      </strong>
    </a>
  );
}
