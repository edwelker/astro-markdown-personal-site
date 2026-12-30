import { describe, it, expect } from 'vitest';
import * as consts from '../src/consts';
import { SITE, SOCIALS } from '../src/consts';

describe('Constants', () => {
  it('SITE has required non-empty properties', () => {
    expect(SITE.TITLE.trim().length).toBeGreaterThan(0);
    expect(SITE.DESCRIPTION.trim().length).toBeGreaterThan(0);
    expect(SITE.EMAIL.trim().length).toBeGreaterThan(0);
    expect(SITE.NUM_POSTS_ON_HOMEPAGE).toBeGreaterThan(0);
    expect(SITE.NUM_RECIPES_ON_HOMEPAGE).toBeGreaterThan(0);
    expect(SITE.NUM_HIGHLIGHTS_ON_HOMEPAGE).toBeGreaterThan(0);
    expect(SITE.AMAZON_ASSOCIATES_TAG.trim().length).toBeGreaterThan(0);
  });

  it('every exported Metadata constant has non-empty TITLE and DESCRIPTION', () => {
    const metadataExports = Object.entries(consts).filter(
      ([name, value]) =>
        name !== 'SITE' &&
        name !== 'SOCIALS' &&
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value)
    );

    expect(metadataExports.length).toBeGreaterThanOrEqual(4);

    for (const [name, meta] of metadataExports) {
      const record = meta as Record<string, unknown>;
      expect(typeof record.TITLE, `${name}.TITLE should be a string`).toBe('string');
      expect(
        (record.TITLE as string).trim().length,
        `${name}.TITLE should be non-empty`
      ).toBeGreaterThan(0);
      expect(typeof record.DESCRIPTION, `${name}.DESCRIPTION should be a string`).toBe('string');
      expect(
        (record.DESCRIPTION as string).trim().length,
        `${name}.DESCRIPTION should be non-empty`
      ).toBeGreaterThan(0);
    }
  });

  it('SOCIALS is an array of unique valid links', () => {
    expect(Array.isArray(SOCIALS)).toBe(true);
    expect(SOCIALS.length).toBeGreaterThan(0);

    const seenNames = new Set<string>();
    const seenHrefs = new Set<string>();

    for (const social of SOCIALS) {
      expect(social.NAME.trim().length).toBeGreaterThan(0);
      expect(social.HREF).toMatch(/^(https:\/\/|\/)/);
      expect(seenNames.has(social.NAME), `Duplicate social NAME: ${social.NAME}`).toBe(false);
      expect(seenHrefs.has(social.HREF), `Duplicate social HREF: ${social.HREF}`).toBe(false);
      seenNames.add(social.NAME);
      seenHrefs.add(social.HREF);
    }
  });
});
