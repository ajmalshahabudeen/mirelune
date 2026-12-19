export function SoundWave() {
  return (
    <svg
      className="sound-wave"
      viewBox="0 0 1250 440"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ember" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#d3230b" stopOpacity="0" />
          <stop offset=".28" stopColor="#ff5217" />
          <stop offset=".65" stopColor="#ff3615" />
          <stop offset=".83" stopColor="#ff651a" />
          <stop offset="1" stopColor="#e4230f" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke="url(#ember)" strokeWidth="0.85">
        {Array.from({ length: 40 }, (_, i) => (
          <path
            key={i}
            opacity={0.26 + i * 0.009}
            d={`M0 258 C162 ${280 - i * 3} 225 ${19 + i * 6} 344 ${183 + i * 4}
              S525 ${500 - i * 6} 705 ${216 - i * 3}
              S904 ${10 + i * 11} 1030 ${164 + i * 3} S1160 240 1250 220`}
          />
        ))}
      </g>
    </svg>
  )
}
