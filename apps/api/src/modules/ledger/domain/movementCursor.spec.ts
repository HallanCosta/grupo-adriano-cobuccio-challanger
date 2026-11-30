import { describe, expect, it } from 'vitest';
import {
  decodeMovementCursor,
  encodeMovementCursor,
} from './movementCursor.js';

describe('movementCursor', () => {
  it('round-trips a createdAt and entry id', () => {
    const cursor = {
      createdAt: new Date('2026-11-30T19:00:00.000Z'),
      entryId: 42n,
    };

    expect(decodeMovementCursor(encodeMovementCursor(cursor))).toEqual(cursor);
  });

  it('rejects a tampered or malformed cursor', () => {
    expect(decodeMovementCursor('not-a-cursor')).toBeNull();
    expect(decodeMovementCursor('')).toBeNull();
    expect(
      decodeMovementCursor(
        Buffer.from('{"t":"nope","i":"1"}', 'utf8').toString('base64url'),
      ),
    ).toBeNull();
  });
});
