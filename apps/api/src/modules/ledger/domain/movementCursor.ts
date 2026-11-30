export type MovementCursor = {
  createdAt: Date;
  entryId: bigint;
};

type CursorPayload = {
  t: string;
  i: string;
};

/** Opaque keyset cursor (createdAt + ledger entry id). Internal ids stay hidden. */
export const encodeMovementCursor = (cursor: MovementCursor): string => {
  const payload: CursorPayload = {
    t: cursor.createdAt.toISOString(),
    i: cursor.entryId.toString(),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
};

export const decodeMovementCursor = (value: string): MovementCursor | null => {
  try {
    const raw = Buffer.from(value, 'base64url').toString('utf8');
    const payload = JSON.parse(raw) as CursorPayload;
    if (typeof payload.t !== 'string' || typeof payload.i !== 'string') {
      return null;
    }
    const createdAt = new Date(payload.t);
    if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== payload.t) {
      return null;
    }
    if (!/^[0-9]+$/.test(payload.i)) {
      return null;
    }
    return { createdAt, entryId: BigInt(payload.i) };
  } catch {
    return null;
  }
};
