/** Converts integer cents held as bigint into a JSON-safe number. */
export const toCentsNumber = (value: bigint): number => {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new Error('Amount exceeds the safe integer range');
  }
  return Number(value);
};
