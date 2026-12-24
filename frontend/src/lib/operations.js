// Shared hypothetical-change operation helpers (D52).
//
// Used by the Simulation & Policy builder and the Proposal Governance
// create/amend form so operation shape, wiring, and client-side validation
// messages stay identical everywhere. The server remains authoritative:
// client validation is advisory usability feedback only.

import { RELATIONSHIP_TYPES } from './constants.js';

export const OPERATION_TYPES = [
  'REMOVE_ENTITY',
  'ADD_RELATIONSHIP',
  'REMOVE_RELATIONSHIP'
];

export function blankOperation(type) {
  return {
    type,
    entity: '',
    source: '',
    target: '',
    relationshipType: 'CALLS'
  };
}

export function createOperation(type, id) {
  return {
    id,
    ...blankOperation(type)
  };
}

/** Maps a draft operation to its exact wire shape (trimmed identifiers). */
export function wireOperation(operation) {
  if (operation.type === 'REMOVE_ENTITY') {
    return {
      type: operation.type,
      entity: String(operation.entity ?? '').trim()
    };
  }
  return {
    type: operation.type,
    source: String(operation.source ?? '').trim(),
    target: String(operation.target ?? '').trim(),
    relationshipType: operation.relationshipType
  };
}

/**
 * Validates draft operations. Returns { form, operations: { [id]: message } }.
 * `forbiddenRefs` marks identifiers that must not be removed (e.g. the
 * simulation analysis root); `forbiddenEntityMessage(label)` customizes
 * that message per caller.
 */
export function validateOperations(
  operations,
  { max = 100, forbiddenRefs = new Set(), forbiddenEntityMessage = null } = {}
) {
  const validation = { form: null, operations: {} };

  if (operations.length > max) {
    validation.form = `At most ${max} operations can be added in this frontend.`;
  }

  operations.forEach((operation, index) => {
    const label = `Operation ${index + 1}`;
    if (!OPERATION_TYPES.includes(operation.type)) {
      validation.operations[operation.id] = `${label}: choose a supported operation type.`;
      return;
    }

    if (operation.type === 'REMOVE_ENTITY') {
      const entity = String(operation.entity ?? '').trim();
      if (!entity) {
        validation.operations[operation.id] =
          `${label}: enter the entity UUID or external reference to remove.`;
      } else if (forbiddenRefs.has(entity)) {
        validation.operations[operation.id] = forbiddenEntityMessage
          ? forbiddenEntityMessage(label)
          : `${label}: this entity cannot be removed.`;
      }
      return;
    }

    if (!String(operation.source ?? '').trim()) {
      validation.operations[operation.id] =
        `${label}: enter the source entity UUID or external reference.`;
      return;
    }
    if (!String(operation.target ?? '').trim()) {
      validation.operations[operation.id] =
        `${label}: enter the target entity UUID or external reference.`;
      return;
    }
    if (!RELATIONSHIP_TYPES.includes(operation.relationshipType)) {
      validation.operations[operation.id] =
        `${label}: choose a supported relationship type.`;
    }
  });

  return validation;
}
