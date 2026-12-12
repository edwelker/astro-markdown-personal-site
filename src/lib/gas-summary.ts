import { formatPrice } from './utils';

export interface GasStationSummaryRow {
  Station?: unknown;
  City?: unknown;
  Net?: unknown;
}

export interface CheapestGasStation {
  price: string;
  station: string;
  city: string;
  locationLabel: string;
}

export interface GasUpdatedTimestamp {
  iso: string;
  label: string;
}

function cleanText(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function cleanCity(value: unknown): string {
  return cleanText(value).split('/')[0].trim();
}

export function getCheapestStation(
  sortedStations: GasStationSummaryRow[]
): CheapestGasStation | null {
  const first = sortedStations.find(
    (row) => cleanText(row.Station) !== '' && formatPrice(row.Net) !== 'N/A'
  );
  if (!first) return null;

  const price = formatPrice(first.Net);
  const station = cleanText(first.Station);
  const city = cleanCity(first.City);
  const locationLabel = city ? `${station} in ${city}` : station;

  return { price, station, city, locationLabel };
}

export function buildGasMetaDescription(
  regionName: string,
  cheapest: CheapestGasStation | null
): string {
  if (!cheapest) {
    return `Current gas prices in ${regionName}, sorted by net price after station discounts with live driving times. Updated multiple times a day.`;
  }
  return `Cheapest right now: ${cheapest.price} at ${cheapest.locationLabel}. Current gas prices in ${regionName}, sorted by net price after station discounts.`;
}

export function resolveGasUpdatedTimestamp(
  rawLastUpdated: unknown,
  fallbackDate: Date = new Date()
): GasUpdatedTimestamp {
  const parsed = typeof rawLastUpdated === 'string' ? new Date(rawLastUpdated) : null;
  const date = parsed && !isNaN(parsed.getTime()) ? parsed : fallbackDate;

  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);

  return { iso: date.toISOString(), label };
}
