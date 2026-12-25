const MAX_CONTENT_CHARS = 2000;

function formatContent(content) {
  if (content === null || content === undefined) return '';
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  if (text.length <= MAX_CONTENT_CHARS) return text;
  return `${text.slice(0, MAX_CONTENT_CHARS)}…`;
}

/**
 * Renders ONLY the server-projected cited evidence (deduplicated items cited
 * by at least one returned valid candidate). All values render as inert
 * React text; content is pretty-printed JSON text, never markup.
 */
export function CitedEvidenceList({ items = [] }) {
  if (items.length === 0) {
    return (
      <p className="hint" role="status">
        No evidence is cited by the returned valid candidates.
      </p>
    );
  }
  return (
    <ul className="claims-evidence-list">
      {items.map((item) => (
        <li key={item.ref} className="claims-evidence-item">
          <div className="claims-evidence-item__head">
            <span className="badge">{item.ref}</span>
            <span className="badge badge--type">{item.category}</span>
            <span className="badge">{item.sourceFamily}</span>
            <span className="badge">{item.qualification}</span>
            <span className="badge">{item.status}</span>
          </div>
          <dl className="claims-evidence-item__meta">
            <div>
              <dt>Scope</dt>
              <dd>{item.scope}</dd>
            </div>
            {item.sourceVersion ? (
              <div>
                <dt>Source version</dt>
                <dd>{item.sourceVersion}</dd>
              </div>
            ) : null}
            <div>
              <dt>Included / omitted</dt>
              <dd>
                {item.includedCount} / {item.omittedCount}
              </dd>
            </div>
          </dl>
          {item.timestamps?.length > 0 ? (
            <p className="hint">
              {item.timestamps.map((ts) => `${ts.name}: ${ts.value}`).join(' · ')}
            </p>
          ) : null}
          {item.limitations?.length > 0 ? (
            <ul className="claims-limitations">
              {item.limitations.map((limitation, index) => (
                <li key={index}>{limitation}</li>
              ))}
            </ul>
          ) : null}
          <pre className="claims-evidence-content">{formatContent(item.content)}</pre>
        </li>
      ))}
    </ul>
  );
}
