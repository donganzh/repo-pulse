export function InsightsSkeleton() {
  return (
    <div className="skeleton-stack" role="status" aria-label="loading insights">
      <p className="loading-line">
        querying github
        <span className="cursor" aria-hidden="true" />
      </p>
      <div className="skeleton-strip" aria-hidden="true">
        <div className="skeleton-cell" />
        <div className="skeleton-cell" />
        <div className="skeleton-cell" />
        <div className="skeleton-cell" />
        <div className="skeleton-cell" />
      </div>
      <div className="skeleton-boards" aria-hidden="true">
        <div className="skeleton-block" />
        <div className="skeleton-block" />
      </div>
      <div className="skeleton-line wide" aria-hidden="true" />
    </div>
  );
}

export function NarrativeSkeleton() {
  return (
    <div
      className="skeleton-stack"
      role="status"
      aria-label="generating narrative"
    >
      <p className="loading-line">
        model is reading the numbers
        <span className="cursor" aria-hidden="true" />
      </p>
      <div className="skeleton-line" aria-hidden="true" />
      <div className="skeleton-line" aria-hidden="true" />
      <div className="skeleton-line short" aria-hidden="true" />
      <div className="skeleton-line" aria-hidden="true" />
      <div className="skeleton-line short" aria-hidden="true" />
    </div>
  );
}
