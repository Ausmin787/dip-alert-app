/* One set: stroke weight matches the text beside it, ends are rounded, and navigation
   icons are filled. Filled glyphs are from Tabler Icons (MIT), except the pool. Strokes
   are hand-drawn on a 24 grid. */
const FILLED = {
  // The app's own mark: three levels, each deeper than the last.
  pool: (
    <>
      <rect x="2.5" y="3" width="5.2" height="7.5" rx="1.6" />
      <rect x="9.4" y="3" width="5.2" height="12.5" rx="1.6" />
      <rect x="16.3" y="3" width="5.2" height="18" rx="1.6" />
    </>
  ),
  bell: (
    <>
      <path d="M14.235 19c.865 0 1.322 1.024.745 1.668a3.992 3.992 0 0 1-2.98 1.332a3.992 3.992 0 0 1-2.98-1.332c-.552-.616-.158-1.579.634-1.661l.11-.006h4.471z" />
      <path d="M12 2c1.358 0 2.506.903 2.875 2.141l.046.171l.008.043a8.013 8.013 0 0 1 4.024 6.069l.028.287l.019.289v2.931l.021.136a3 3 0 0 0 1.143 1.847l.167.117l.162.099c.86.487.56 1.766-.377 1.864l-.116.006h-16c-1.028 0-1.387-1.364-.493-1.87a3 3 0 0 0 1.472-2.063l.021-.143l.001-2.97a8 8 0 0 1 3.821-6.454l.248-.146l.01-.043a3.003 3.003 0 0 1 2.562-2.29l.182-.017l.176-.004z" />
    </>
  ),
  gear: (
    <path d="M14.647 4.081a.724.724 0 0 0 1.08.448c2.439-1.485 5.23 1.305 3.745 3.744a.724.724 0 0 0 .447 1.08c2.775.673 2.775 4.62 0 5.294a.724.724 0 0 0-.448 1.08c1.485 2.439-1.305 5.23-3.744 3.745a.724.724 0 0 0-1.08.447c-.673 2.775-4.62 2.775-5.294 0a.724.724 0 0 0-1.08-.448c-2.439 1.485-5.23-1.305-3.745-3.744a.724.724 0 0 0-.447-1.08c-2.775-.673-2.775-4.62 0-5.294a.724.724 0 0 0 .448-1.08c-1.485-2.439 1.305-5.23 3.744-3.745a.722.722 0 0 0 1.08-.447c.673-2.775 4.62-2.775 5.294 0zm-2.647 4.919a3 3 0 1 0 0 6a3 3 0 0 0 0-6z" />
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </>
  ),
  check: (
    <path d="M17 3.34a10 10 0 1 1-14.995 8.984l-.005-.324l.005-.324a10 10 0 0 1 14.995-8.336zm-1.293 5.953a1 1 0 0 0-1.32-.083l-.094.083l-3.293 3.292l-1.293-1.292l-.094-.083a1 1 0 0 0-1.403 1.403l.083.094l2 2l.094.083a1 1 0 0 0 1.226 0l.094-.083l4-4l.083-.094a1 1 0 0 0-.083-1.32z" />
  ),
  warn: (
    <path d="M12 1.67c.955 0 1.845.467 2.39 1.247l.105.16l8.114 13.548a2.914 2.914 0 0 1-2.307 4.363l-.195.008h-16.225a2.914 2.914 0 0 1-2.582-4.2l.099-.185l8.11-13.538a2.914 2.914 0 0 1 2.491-1.403zm.01 13.33l-.127.007a1 1 0 0 0 0 1.986l.117.007l.127-.007a1 1 0 0 0 0-1.986l-.117-.007zm-.01-7a1 1 0 0 0-.993.883l-.007.117v4l.007.117a1 1 0 0 0 1.986 0l.007-.117v-4l-.007-.117a1 1 0 0 0-.993-.883z" />
  ),
}

const STROKED = {
  x: <path d="M18 6L6 18M6 6l12 12" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="M5 12.5l5 5L19.5 7" />,
  chevron: <path d="M9 5l7 7-7 7" />,
  pencil: <path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5 4 20z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  play: <path d="M7 4.5v15l12-7.5z" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  link: <path d="M8 16L18 6M10 6h8v8" />,
}

export default function Icon({ name, filled = false, weight = 2.2, ...props }) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
        {FILLED[name]}
      </svg>
    )
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {STROKED[name]}
    </svg>
  )
}
