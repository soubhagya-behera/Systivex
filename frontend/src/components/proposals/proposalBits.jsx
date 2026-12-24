import { formatInstant, prettyJson } from '../../lib/format.js';

export function text(value, fallback = 'Not reported') {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value);
}

export function Fact({ label, children }) {
  return (
    <div className="analysis-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function Instant({ value }) {
  if (value === null || value === undefined) {
    return <span className="hint">Not reported</span>;
  }
  return <time dateTime={value}>{formatInstant(value)}</time>;
}

export function Hash({ value }) {
  if (value === null || value === undefined) {
    return <span className="hint">Not reported</span>;
  }
  return <span className="mono proposal-hash">{value}</span>;
}

export function JsonBlock({ label, value, description }) {
  if (value === null || value === undefined) {
    return <p className="hint">{description} not reported.</p>;
  }
  return (
    <details className="proposal-json">
      <summary>{label}</summary>
      <pre className="proposal-json__body" aria-label={label}>
        {prettyJson(value)}
      </pre>
    </details>
  );
}

export function StatusBadge({ status }) {
  return (
    <span className="badge proposal-status" data-status={String(status).toLowerCase()}>
      {status}
    </span>
  );
}
