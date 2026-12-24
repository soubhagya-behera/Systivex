const TRUNCATION_REASON = {
  'node-cap': 'node cap reached',
  'path-cap': 'evidence path cap reached',
};

export function text(value, fallback = 'Not reported') {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value);
}

export function truncationReason(value) {
  if (!value) return 'Reason not reported';
  return TRUNCATION_REASON[value] ?? String(value);
}

export function Fact({ label, children }) {
  return (
    <div className="analysis-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function DirectionLegend() {
  return (
    <ul className="analysis-legend" aria-label="Traversal direction meanings">
      <li>
        <span className="badge">FORWARD</span> follows the stored source to target
        direction.
      </li>
      <li>
        <span className="badge">REVERSE</span> walks against the stored direction,
        from the stored target back to its stored source.
      </li>
    </ul>
  );
}
