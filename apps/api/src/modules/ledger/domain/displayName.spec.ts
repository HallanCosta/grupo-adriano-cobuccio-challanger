import { toDisplayName } from './displayName.js';

describe('toDisplayName', () => {
  it('keeps a single name as it is', () => {
    expect(toDisplayName('Hállan')).toBe('Hállan');
  });

  it('shows the full name', () => {
    expect(toDisplayName('Maria Silva')).toBe('Maria Silva');
  });

  it('keeps middle names and trims extra whitespace', () => {
    expect(toDisplayName('  ana maria costa  ')).toBe('ana maria costa');
  });

  it('returns an empty string for a blank name', () => {
    expect(toDisplayName('   ')).toBe('');
  });
});
