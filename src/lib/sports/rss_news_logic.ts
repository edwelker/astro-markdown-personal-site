import { MY_TEAMS, LEAGUES } from './constants';

interface SportsNewsItem {
  title: string;
  url: string;
  date: Date;
  description?: string;
  source: string;
  league: 'MLB' | 'NBA';
}

function decodeHTMLEntities(text: string) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1');
}

export function sanitizeExternalUrl(rawUrl: string): string | null {
  const decoded = decodeHTMLEntities(rawUrl.trim());
  if (!decoded) return null;
  try {
    const parsed = new URL(decoded);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return decoded;
    }
  } catch {
    // Reject malformed or relative feed URLs
  }
  return null;
}

async function fetchAndParse(
  url: string,
  source: string,
  league: 'MLB' | 'NBA'
): Promise<SportsNewsItem[]> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return [];
    const text = await response.text();

    const items: SportsNewsItem[] = [];

    // Simple regex based parsing to avoid dependencies
    // Check if Atom or RSS
    const isAtom = text.includes('<feed') || text.includes('xmlns="http://www.w3.org/2005/Atom"');

    if (isAtom) {
      const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
      let match;
      while ((match = entryRegex.exec(text)) !== null) {
        const content = match[1];
        const titleMatch = content.match(/<title[^>]*>([\s\S]*?)<\/title>/);
        // Match href with single or double quotes
        const linkMatch = content.match(/<link[^>]*href=["']([^"']*)["']/);
        // Atom dates: published or updated
        const dateMatch =
          content.match(/<published>([\s\S]*?)<\/published>/) ||
          content.match(/<updated>([\s\S]*?)<\/updated>/);
        const summaryMatch = content.match(/<summary[^>]*>([\s\S]*?)<\/summary>/);

        if (titleMatch && linkMatch && dateMatch) {
          const safeUrl = sanitizeExternalUrl(linkMatch[1]);
          if (safeUrl) {
            items.push({
              title: decodeHTMLEntities(titleMatch[1].trim()),
              url: safeUrl,
              date: new Date(dateMatch[1]),
              description: summaryMatch ? decodeHTMLEntities(summaryMatch[1].trim()) : undefined,
              source,
              league,
            });
          }
        }
      }
    } else {
      // RSS
      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let match;
      while ((match = itemRegex.exec(text)) !== null) {
        const content = match[1];
        const titleMatch = content.match(/<title[^>]*>([\s\S]*?)<\/title>/);
        const linkMatch = content.match(/<link>([\s\S]*?)<\/link>/);
        const dateMatch = content.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
        const descMatch = content.match(/<description>([\s\S]*?)<\/description>/);

        if (titleMatch && linkMatch && dateMatch) {
          const safeUrl = sanitizeExternalUrl(linkMatch[1]);
          if (safeUrl) {
            items.push({
              title: decodeHTMLEntities(titleMatch[1].trim()),
              url: safeUrl,
              date: new Date(dateMatch[1]),
              description: descMatch ? decodeHTMLEntities(descMatch[1].trim()) : undefined,
              source,
              league,
            });
          }
        }
      }
    }
    return items;
  } catch (e) {
    console.error(`Error fetching ${url}`, e);
    return [];
  }
}

export async function getMyTeamsNews() {
  const promises = MY_TEAMS.map((t) => fetchAndParse(t.url, t.name, t.league));
  const results = await Promise.all(promises);
  return results.flat().sort((a, b) => b.date.getTime() - a.date.getTime());
}

export async function getAllLeagueNews() {
  const promises = LEAGUES.map((l) => fetchAndParse(l.url, l.name, l.league));
  const results = await Promise.all(promises);
  return results.flat().sort((a, b) => b.date.getTime() - a.date.getTime());
}

export async function fetchHoopsRumorsNews(slug: string, teamName: string) {
  try {
    const res = await fetch(`https://www.hoopsrumors.com/${slug}/feed`);
    if (!res.ok) return [];
    const text = await res.text();

    const items: any[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;

    while ((match = itemRegex.exec(text)) !== null) {
      const itemContent = match[1];
      const titleMatch = itemContent.match(/<title[^>]*>([\s\S]*?)<\/title>/);
      const linkMatch = itemContent.match(/<link>([\s\S]*?)<\/link>/);
      const dateMatch = itemContent.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const descMatch = itemContent.match(/<description>([\s\S]*?)<\/description>/);

      if (titleMatch && linkMatch && dateMatch) {
        const safeUrl = sanitizeExternalUrl(linkMatch[1]);
        if (safeUrl) {
          items.push({
            title: decodeHTMLEntities(titleMatch[1].trim()),
            url: safeUrl,
            date: new Date(dateMatch[1]),
            description: descMatch ? decodeHTMLEntities(descMatch[1].trim()) : undefined,
            source: teamName,
          });
        }
      }
    }
    return items;
  } catch (e) {
    console.error(`Error fetching news for ${teamName}`, e);
    return [];
  }
}
