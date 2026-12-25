/* Shaped like the real rows, so the layout arrives before the data does. Still on
   purpose: a shimmer across a list that loads in a second reads as anxiety. */
export function ListSkeleton({ rows = 6, label = 'Loading' }) {
  return (
    <div className="lines" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="line">
          <i className="line-mark" />
          <span className="skel" style={{ width: '70%' }} />
          <span className="skel" style={{ width: '3.4rem' }} />
          <span className="skel" style={{ width: '60%', marginLeft: 'auto' }} />
          <span className="skel" style={{ width: '2.6rem', marginLeft: 'auto' }} />
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  )
}
