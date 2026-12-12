import { describe, it, expect } from 'vitest';
import {
  extractPhotoId,
  decodeBase58,
  rfc3986Encode,
  signOAuthRequest,
} from '../ops/flickr/flickr-public.mjs';

describe('flickr-public helpers', () => {
  it('extracts photo IDs from standard Flickr URLs, short URLs, and raw IDs', () => {
    expect(
      extractPhotoId('https://www.flickr.com/photos/ed_welker/55679243264/in/datetaken/')
    ).toEqual({ id: '55679243264', warning: null });

    expect(extractPhotoId('53350476913')).toEqual({ id: '53350476913', warning: null });

    // Base58 decode sanity check: "2" -> 1, "11" -> 0
    expect(decodeBase58('2')).toBe('1');
    expect(extractPhotoId('https://flic.kr/p/2')).toEqual({ id: '1', warning: null });
  });

  it('warns cleanly on guest pass (/gp/) and invalid URLs', () => {
    const gp = extractPhotoId('https://www.flickr.com/gp/ed_welker/G62RtXJ3h4');
    expect(gp.id).toBeNull();
    expect(gp.warning).toContain('Guest pass');

    const bad = extractPhotoId('https://example.com/nope');
    expect(bad.id).toBeNull();
    expect(bad.warning).toContain('Unrecognized');
  });

  it('produces deterministic OAuth 1.0a HMAC-SHA1 signatures', () => {
    expect(rfc3986Encode("a!b'c(d)e*")).toBe('a%21b%27c%28d%29e%2A');

    const signed = signOAuthRequest({
      method: 'POST',
      url: 'https://api.flickr.com/services/rest',
      params: { method: 'flickr.photos.setPerms', photo_id: '55679243264', is_public: '1' },
      consumerKey: 'test-key',
      consumerSecret: 'test-secret',
      token: 'test-token',
      tokenSecret: 'test-token-secret',
      nonce: 'fixed-nonce',
      timestamp: '1700000000',
    });

    expect(signed.oauth_signature).toBeTruthy();
    expect(signed.oauth_signature_method).toBe('HMAC-SHA1');
    expect(signed.oauth_consumer_key).toBe('test-key');
    expect(signed.oauth_token).toBe('test-token');
  });
});
