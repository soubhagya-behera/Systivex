import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Entities } from '../views/Entities.jsx';

const ENTITIES = [
  {
    id: 'e1',
    type: 'SERVICE',
    name: 'payments-api',
    externalRef: 'repo/apps/payments',
    environment: 'production',
    metadata: {},
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
  },
  {
    id: 'e2',
    type: 'DATABASE',
    name: 'ledger-db',
    externalRef: 'db/ledger',
    environment: 'production',
    metadata: {},
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-03T00:00:00Z',
  },
];

function Harness({ initialSelectedId = 'e1', onSelectEntity }) {
  const [selectedId, setSelectedId] = useState(initialSelectedId);

  const handleSelect = (id) => {
    onSelectEntity?.(id);
    setSelectedId(id);
  };

  return (
    <Entities
      entities={ENTITIES}
      relationships={[]}
      selectedId={selectedId}
      onSelectEntity={handleSelect}
      entityTypes={['SERVICE', 'DATABASE']}
    />
  );
}

describe('Entities selection accessibility', () => {
  it('exposes aria-pressed=true only on the initially selected entity button', () => {
    render(<Harness initialSelectedId="e1" />);

    const selected = screen.getByRole('button', { name: /payments-api/i });
    const unselected = screen.getByRole('button', { name: /ledger-db/i });

    expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(unselected).toHaveAttribute('aria-pressed', 'false');
    expect(selected).not.toHaveAttribute('aria-selected');
    expect(unselected).not.toHaveAttribute('aria-selected');
    expect(screen.getByRole('heading', { name: 'payments-api' })).toBeInTheDocument();
  });

  it('exposes aria-pressed=false on every entity button when nothing is selected', () => {
    render(<Harness initialSelectedId={null} />);

    expect(screen.getByRole('button', { name: /payments-api/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: /ledger-db/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('Select an entity to inspect its attributes.')).toBeInTheDocument();
  });

  it('moves aria-pressed and the detail heading when the selection changes', async () => {
    const user = userEvent.setup();
    const onSelectEntity = vi.fn();
    render(<Harness initialSelectedId="e1" onSelectEntity={onSelectEntity} />);

    await user.click(screen.getByRole('button', { name: /ledger-db/i }));

    expect(onSelectEntity).toHaveBeenCalledTimes(1);
    expect(onSelectEntity).toHaveBeenCalledWith('e2');
    expect(screen.getByRole('button', { name: /payments-api/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: /ledger-db/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('heading', { name: 'ledger-db' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'payments-api' })).not.toBeInTheDocument();
  });
});
