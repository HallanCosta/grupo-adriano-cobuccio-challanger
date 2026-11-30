/**
 * Public display name used to confirm a transfer recipient.
 * The full name is shown, with leading/trailing space trimmed and
 * internal whitespace collapsed (e.g. "  Maria Silva  " → "Maria Silva").
 */
export const toDisplayName = (fullName: string): string =>
  fullName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .join(' ');
