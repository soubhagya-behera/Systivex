import { formatInstant, pluralize } from '../../lib/format.js';
import { StatusBadge, text } from './proposalBits.jsx';

export function ProposalList({ page, selectedKey, onSelect }) {
  return (
    <section className="proposal-list-section" aria-label="Proposal list">
      <ul className="list proposal-list" aria-label="Proposals">
        {page.items.map((proposal) => (
          <li key={proposal.proposalKey}>
            <button
              type="button"
              className="list__item proposal-list__item"
              aria-pressed={proposal.proposalKey === selectedKey}
              onClick={() => onSelect(proposal.proposalKey)}
            >
              <span className="proposal-list__head">
                <span className="list__name proposal-list__title">
                  {text(proposal.title, 'Untitled proposal')}
                </span>
                <StatusBadge status={proposal.status} />
              </span>
              <span className="list__meta proposal-list__meta">
                <span className="mono">{proposal.proposalKey}</span>
                <span>Revision {proposal.revisionNumber}</span>
                <span>Updated {formatInstant(proposal.updatedAt)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Pagination({ page, onPrevious, onNext, busy }) {
  const totalPages = Math.max(1, Math.ceil(page.total / page.size));
  const beyond = page.page >= totalPages && page.total > 0;
  const nextAvailable = (page.page + 1) * page.size < page.total;

  return (
    <div className="proposal-pagination" role="group" aria-label="Proposal pages">
      <button
        type="button"
        className="btn"
        onClick={onPrevious}
        disabled={busy || page.page <= 0}
      >
        Previous page
      </button>
      <span className={beyond ? 'proposal-pagination__beyond' : 'hint'}>
        {beyond
          ? `Page ${page.page + 1} is beyond the available range · ${pluralize(
              page.total,
              'proposal',
            )}`
          : `Page ${page.page + 1} of ${totalPages} · ${pluralize(
              page.total,
              'proposal',
            )}`}
      </span>
      <button
        type="button"
        className="btn"
        onClick={onNext}
        disabled={busy || !nextAvailable}
      >
        Next page
      </button>
    </div>
  );
}
