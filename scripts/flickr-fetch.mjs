import { runETL } from './lib-etl.mjs';
import { transformFlickrData } from './flickr-logic.mjs';
import { validateEnv } from './lib-credentials.mjs';
import { fetchOrThrow, runIfMain } from './lib-utils.mjs';

const FLICKR_AUTH_ERROR_CODES = new Set([98, 99, 100]);

export async function fetchFlickrData(apiKey) {
  const url = `https://api.flickr.com/services/rest/?method=flickr.photos.search&api_key=${apiKey}&user_id=72923429@N00&format=json&nojsoncallback=1&extras=url_m,width_m,height_m,date_taken,tags&sort=date-taken-desc`;
  const response = await fetchOrThrow(url);
  const data = await response.json();
  if (data?.stat === 'fail') {
    const err = new Error(
      `Flickr API error ${data.code ?? 'unknown'}: ${data.message ?? 'Unknown error'}`
    );
    err.code = data.code;
    if (FLICKR_AUTH_ERROR_CODES.has(Number(data.code))) {
      err.isAuthError = true;
    }
    throw err;
  }
  return data;
}

export async function run() {
  return runETL({
    name: 'Flickr',
    fetcher: async () => {
      const { apiKey } = validateEnv(
        {
          apiKey: 'FLICKR_API_KEY',
        },
        'Flickr'
      );
      return fetchFlickrData(apiKey);
    },
    transform: transformFlickrData,
    outFile: 'src/data/flickr-photos.json',
    defaultData: [],
  });
}

runIfMain(import.meta.url, run);
