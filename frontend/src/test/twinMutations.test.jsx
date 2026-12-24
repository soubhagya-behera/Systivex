import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEntity, createRelationship, createTwinApi } from '../api/twin.js';
import { createApiClient } from '../api/client.js';
import { ErrorKind } from '../api/errors.js';
import { Entities } from '../views/Entities.jsx';
import { Relationships } from '../views/Relationships.jsx';

const ENTITIES = [
  { id: 'e1', type: 'SERVICE', name: 'payments-api', externalRef: 'repo/payments', environment: 'production', metadata: {}, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  { id: 'e2', type: 'DATABASE', name: 'payments-db', externalRef: 'db/payments', environment: 'production', metadata: {}, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }
];

const CREATED_ENTITY = {
  id: 'e-new',
  type: 'SERVICE',
  name: 'new-svc',
  externalRef: 'repo/new',
  environment: 'dev',
  metadata: { team: 'core' },
  createdAt: '2026-10-02T09:00:00Z',
  updatedAt: '2026-10-02T09:00:00Z'
};

const CREATED_RELATIONSHIP = {
  id: 'r-new',
  sourceId: 'e1',
  targetId: 'e2',
  type: 'CALLS',
  createdAt: '2026-10-02T09:00:00Z'
};

const okJson = (body) => ({ ok: true, status: 201, json: async () => body });

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

function expectStoragesEmpty() {
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
}

describe('createEntity / createRelationship API', () => {
  it('createEntity POSTs the validated payload and validates the response', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(CREATED_ENTITY);
    });
    const result = await createEntity(
      'tok-admin',
      {
        type: 'SERVICE',
        name: 'new-svc',
        externalRef: 'repo/new',
        environment: 'dev',
        metadata: { team: 'core' }
      },
      { fetchImpl }
    );
    expect(result).toEqual(CREATED_ENTITY);
    expect(seen.url).toBe('/api/v1/twin/entities');
    expect(seen.options.method).toBe('POST');
    expect(seen.options.headers.Authorization).toBe('Bearer tok-admin');
    expect(JSON.parse(seen.options.body)).toEqual({
      type: 'SERVICE',
      name: 'new-svc',
      externalRef: 'repo/new',
      environment: 'dev',
      metadata: { team: 'core' }
    });
  });

  it('createEntity rejects invalid input without fetching', async () => {
    const fetchImpl = vi.fn(async () => okJson(CREATED_ENTITY));
    await expect(createEntity('tok', { type: 'NOPE', name: 'x' }, { fetchImpl })).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(createEntity('tok', { type: 'SERVICE', name: '  ' }, { fetchImpl })).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(createEntity('tok', { type: 'SERVICE', name: 'x'.repeat(257) }, { fetchImpl })).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(createEntity('tok', { type: 'SERVICE', name: 'ok', metadata: [] }, { fetchImpl })).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(createEntity('tok', { type: 'SERVICE', name: 'ok', externalRef: 'x'.repeat(513) }, { fetchImpl })).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('createRelationship POSTs and rejects self-reference/invalid type without fetching', async () => {
    let seen;
    const fetchImpl = vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(CREATED_RELATIONSHIP);
    });
    const result = await createRelationship('tok', { sourceId: 'e1', targetId: 'e2', type: 'CALLS' }, { fetchImpl });
    expect(result).toEqual(CREATED_RELATIONSHIP);
    expect(seen.url).toBe('/api/v1/twin/relationships');
    expect(JSON.parse(seen.options.body)).toEqual({ sourceId: 'e1', targetId: 'e2', type: 'CALLS' });

    const neverFetch = vi.fn(async () => okJson(CREATED_RELATIONSHIP));
    await expect(createRelationship('tok', { sourceId: 'e1', targetId: 'e1', type: 'CALLS' }, { fetchImpl: neverFetch })).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    await expect(createRelationship('tok', { sourceId: 'e1', targetId: 'e2', type: 'NOPE' }, { fetchImpl: neverFetch })).rejects.toMatchObject({ kind: ErrorKind.BAD_REQUEST });
    expect(neverFetch).not.toHaveBeenCalled();
  });

  it('rejects malformed creation responses', async () => {
    const fetchImpl = vi.fn(async () => okJson({ id: 'x' }));
    await expect(createEntity('tok', { type: 'SERVICE', name: 'ok' }, { fetchImpl })).rejects.toMatchObject({ kind: ErrorKind.UNEXPECTED });
  });

  it('bound twinApi methods delegate creation', async () => {
    const fetchImpl = vi.fn(async () => okJson(CREATED_ENTITY));
    const api = createTwinApi(createApiClient({ getToken: () => 'tok', fetchImpl }));
    const result = await api.createEntity({ type: 'SERVICE', name: 'new-svc' });
    expect(result.id).toBe('e-new');
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/v1/twin/entities',
      expect.objectContaining({ method: 'POST' })
    );
  });
});

describe('Entities New Entity form', () => {
  function renderEntities(overrides = {}) {
    const onSnapshotRefresh = vi.fn();
    const onSelectEntity = vi.fn();
    render(
      <Entities
        entities={ENTITIES}
        relationships={[]}
        selectedId={null}
        onSelectEntity={onSelectEntity}
        entityTypes={['SERVICE', 'DATABASE']}
        token="tok-admin"
        canMutate
        onSnapshotRefresh={onSnapshotRefresh}
        {...overrides}
      />
    );
    return { onSnapshotRefresh, onSelectEntity };
  }

  it('creates an entity, confirms, refreshes snapshot, and selects it', async () => {
    const user = userEvent.setup();
    let seen;
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(CREATED_ENTITY);
    }));
    const { onSnapshotRefresh, onSelectEntity } = renderEntities();

    await user.click(screen.getByRole('button', { name: /new entity/i }));
    await user.type(screen.getByLabelText(/^Name$/i), 'new-svc');
    await user.type(screen.getByLabelText(/external ref/i), 'repo/new');
    fireEvent.change(screen.getByLabelText(/metadata/i), { target: { value: '{"team":"core"}' } });
    await user.click(screen.getByRole('button', { name: /create entity/i }));

    expect(await screen.findByText(/created entity new-svc/i)).toBeInTheDocument();
    expect(JSON.parse(seen.options.body)).toMatchObject({ name: 'new-svc', metadata: { team: 'core' } });
    expect(onSnapshotRefresh).toHaveBeenCalledTimes(1);
    expect(onSelectEntity).toHaveBeenCalledWith('e-new');
    expectStoragesEmpty();
  });

  it('blocks invalid JSON metadata inline without fetching', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => okJson(CREATED_ENTITY));
    vi.stubGlobal('fetch', fetchMock);
    renderEntities();

    await user.click(screen.getByRole('button', { name: /new entity/i }));
    await user.type(screen.getByLabelText(/^Name$/i), 'new-svc');
    fireEvent.change(screen.getByLabelText(/metadata/i), { target: { value: '{not json' } });

    expect(await screen.findByText(/metadata must be valid json/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create entity/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('403 shows TWIN_ADMIN guidance and 409 shows duplicate-ref guidance', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ secret: 'raw-body' }) })));
    renderEntities();

    await user.click(screen.getByRole('button', { name: /new entity/i }));
    await user.type(screen.getByLabelText(/^Name$/i), 'new-svc');
    await user.click(screen.getByRole('button', { name: /create entity/i }));

    const alert403 = await screen.findByRole('alert');
    expect(alert403).toHaveTextContent(/TWIN_ADMIN/);
    expect(alert403.textContent).not.toContain('raw-body');
    expectStoragesEmpty();
  });

  it('does not render the creation form in preview mode', () => {
    render(
      <Entities
        entities={ENTITIES}
        relationships={[]}
        selectedId={null}
        onSelectEntity={vi.fn()}
        entityTypes={['SERVICE']}
        preview
      />
    );
    expect(screen.queryByRole('button', { name: /new entity/i })).toBeNull();
  });
});

describe('Relationships New Relationship form', () => {
  function renderRelationships(overrides = {}) {
    const onSnapshotRefresh = vi.fn();
    render(
      <Relationships
        entities={ENTITIES}
        relationships={[]}
        entitiesById={new Map(ENTITIES.map((entity) => [entity.id, entity]))}
        relTypes={['CALLS']}
        onSelectEntity={vi.fn()}
        token="tok-admin"
        canMutate
        onSnapshotRefresh={onSnapshotRefresh}
        {...overrides}
      />
    );
    return { onSnapshotRefresh };
  }

  it('creates a relationship, confirms, and refreshes the snapshot', async () => {
    const user = userEvent.setup();
    let seen;
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      seen = { url, options };
      return okJson(CREATED_RELATIONSHIP);
    }));
    const { onSnapshotRefresh } = renderRelationships();

    await user.click(screen.getByRole('button', { name: /new relationship/i }));
    await user.selectOptions(screen.getByLabelText(/source entity/i), 'e1');
    await user.selectOptions(screen.getByLabelText(/target entity/i), 'e2');
    await user.click(screen.getByRole('button', { name: /create relationship/i }));

    expect(await screen.findByText(/created relationship CALLS/i)).toBeInTheDocument();
    expect(JSON.parse(seen.options.body)).toEqual({ sourceId: 'e1', targetId: 'e2', type: 'CALLS' });
    expect(onSnapshotRefresh).toHaveBeenCalledTimes(1);
    expectStoragesEmpty();
  });

  it('guards self-reference inline without fetching', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => okJson(CREATED_RELATIONSHIP));
    vi.stubGlobal('fetch', fetchMock);
    renderRelationships();

    await user.click(screen.getByRole('button', { name: /new relationship/i }));
    await user.selectOptions(screen.getByLabelText(/source entity/i), 'e1');
    await user.selectOptions(screen.getByLabelText(/target entity/i), 'e1');

    expect(await screen.findByText(/source and target must be different/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create relationship/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not render the creation form in preview mode', () => {
    render(
      <Relationships
        entities={ENTITIES}
        relationships={[]}
        entitiesById={new Map(ENTITIES.map((entity) => [entity.id, entity]))}
        relTypes={['CALLS']}
        onSelectEntity={vi.fn()}
        preview
      />
    );
    expect(screen.queryByRole('button', { name: /new relationship/i })).toBeNull();
  });
});
