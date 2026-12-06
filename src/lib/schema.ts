export const PERSON_ID = 'https://eddiewelker.com/#person';

export const PERSON_SAME_AS = [
  'https://github.com/edwelker',
  'https://www.linkedin.com/in/edwardwelker/',
  'https://bsky.app/profile/edwelker.bsky.social',
  'https://instagram.com/edwelker',
  'https://www.strava.com/athletes/43444098',
  'https://www.last.fm/user/edwelker',
  'https://www.flickr.com/photos/ed_welker/',
  'https://open.spotify.com/user/edwelker',
] as const;

/** Shared Person author object for BlogPosting and Recipe JSON-LD. */
export function getAuthorSchema(site?: URL) {
  return {
    '@type': 'Person',
    '@id': PERSON_ID,
    name: 'Eddie Welker',
    url: site?.href ?? 'https://eddiewelker.com/',
    sameAs: [...PERSON_SAME_AS],
  };
}
