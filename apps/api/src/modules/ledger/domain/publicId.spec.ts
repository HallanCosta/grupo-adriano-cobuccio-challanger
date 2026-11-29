import {
  generatePublicId,
  PublicIdPrefix,
  publicIdPattern,
} from './publicId.js';

describe('generatePublicId', () => {
  it.each(Object.values(PublicIdPrefix))(
    'returns a %s prefix plus a UUID v7',
    (prefix) => {
      const id = generatePublicId(prefix);
      expect(id).toMatch(publicIdPattern(prefix));
      expect(id.startsWith(prefix)).toBe(true);
    },
  );

  it('generates distinct values', () => {
    const ids = new Set(
      Array.from({ length: 20 }, () =>
        generatePublicId(PublicIdPrefix.account),
      ),
    );
    expect(ids.size).toBe(20);
  });
});
