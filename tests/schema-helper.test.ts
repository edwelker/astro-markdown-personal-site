import { describe, expect, it } from 'vitest';
import { PERSON_ID, PERSON_SAME_AS, getAuthorSchema, safeJsonForScript } from '../src/lib/schema';

describe('schema helpers', () => {
  it('getAuthorSchema returns canonical author metadata with default and custom site URLs', () => {
    const defaultAuthor = getAuthorSchema();
    expect(defaultAuthor).toEqual({
      '@type': 'Person',
      '@id': PERSON_ID,
      name: 'Eddie Welker',
      url: 'https://eddiewelker.com/',
      sameAs: [...PERSON_SAME_AS],
    });

    const customAuthor = getAuthorSchema(new URL('https://preview.eddiewelker.com/'));
    expect(customAuthor.url).toBe('https://preview.eddiewelker.com/');
    expect(customAuthor.sameAs).not.toBe(PERSON_SAME_AS);
  });

  it('safeJsonForScript escapes script-breaking characters and preserves JSON round-trip', () => {
    const payload = {
      title: 'Soup & Bread </script><script>alert(1)</script>',
      notes: 'Line\u2028sep\u2029para > all',
    };

    const serialized = safeJsonForScript(payload);

    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('>');
    expect(serialized).not.toContain('&');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).not.toContain('\u2029');
    expect(JSON.parse(serialized)).toEqual(payload);
    expect(safeJsonForScript(undefined)).toBe('null');
  });
});
