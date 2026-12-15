export interface MusicItem {
  name: string;
  url: string;
  image?: string;
  artist?: string;
  plays?: string | number;
}

export interface DayStat {
  dayName?: string;
  date: string;
  hours: string;
  lastHours: string;
  topArtist: string | null;
  topArtistUrl?: string | null;
  topAlbum?: string | null;
  topAlbumArtist?: string | null;
  topAlbumUrl?: string | null;
}

export type DeltaSign = 'positive' | 'negative' | 'neutral';

interface FormattedDelta {
  text: string;
  sign: DeltaSign;
}

interface DayRowView {
  dayName: string;
  date: string;
  hours: string;
  lastHours: string;
  widthPct: number;
  lastWidthPct: number;
  delta: FormattedDelta;
  topArtist: string | null;
  topArtistUrl: string | null;
  topAlbum: string | null;
  topAlbumArtist: string | null;
  topAlbumUrl: string | null;
  tooltip: string;
}

export function formatSignedHours(diff: number): FormattedDelta {
  const rounded = Math.round(diff * 10) / 10;
  if (Object.is(rounded, -0) || rounded === 0) {
    return { text: '0.0h', sign: 'neutral' };
  }
  return rounded > 0
    ? { text: `+${rounded.toFixed(1)}h`, sign: 'positive' }
    : { text: `${rounded.toFixed(1)}h`, sign: 'negative' };
}

export function fallbackDayName(dateStr: string): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

export function summarizeWeekHistory(history: DayStat[]) {
  const totalThisWeek = history.reduce((acc, d) => acc + (parseFloat(d.hours) || 0), 0);
  const totalLastWeek = history.reduce((acc, d) => acc + (parseFloat(d.lastHours) || 0), 0);
  const maxHours = Math.max(
    ...history.map((d) => Math.max(parseFloat(d.hours) || 0, parseFloat(d.lastHours) || 0)),
    0.1
  );

  const rows: DayRowView[] = history.map((d) => {
    const h = parseFloat(d.hours) || 0;
    const lh = parseFloat(d.lastHours) || 0;
    const dayName = d.dayName || fallbackDayName(d.date);
    return {
      dayName,
      date: d.date,
      hours: h.toFixed(1),
      lastHours: lh.toFixed(1),
      widthPct: (h / maxHours) * 100,
      lastWidthPct: (lh / maxHours) * 100,
      delta: formatSignedHours(h - lh),
      topArtist: d.topArtist,
      topArtistUrl: d.topArtistUrl ?? null,
      topAlbum: d.topAlbum ?? null,
      topAlbumArtist: d.topAlbumArtist ?? null,
      topAlbumUrl: d.topAlbumUrl ?? null,
      tooltip: `${dayName} (${d.date}): ${h.toFixed(1)}h this week vs ${lh.toFixed(1)}h prev week`,
    };
  });

  return {
    totalThisWeek: totalThisWeek.toFixed(1),
    totalLastWeek: totalLastWeek.toFixed(1),
    trend: formatSignedHours(totalThisWeek - totalLastWeek),
    rows,
  };
}
