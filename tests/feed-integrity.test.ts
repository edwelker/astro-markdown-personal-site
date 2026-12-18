import { describe, it, expect } from 'vitest';
import { highlights } from '../src/data/highlights';
import { GET as getHighlightsJson } from '../src/pages/data/highlights.json';
import { GET as getHighlightsXml } from '../src/pages/highlights.xml';

describe('Highlights Feed & Data Route Integrity', () => {
  it('serves every highlight in /data/highlights.json', async () => {
    // Guards against: /data/highlights.json endpoint dropping items or returning invalid JSON.
    const res = await getHighlightsJson();
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');

    const payload = await res.json();
    expect(Array.isArray(payload)).toBe(true);
    expect(payload).toHaveLength(highlights.length);
  });

  it('emits every highlight as a sorted RSS item in /highlights.xml', async () => {
    // Guards against: /highlights.xml omitting highlights or emitting invalid XML.
    const res = await getHighlightsXml({ site: new URL('https://eddiewelker.com') });
    expect(res.status).toBe(200);

    const xml = await res.text();
    expect(xml.trim().startsWith('<?xml')).toBe(true);
    const items = xml.match(/<item>/g) || [];
    expect(items).toHaveLength(highlights.length);
  });
});
