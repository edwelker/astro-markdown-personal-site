import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

const BLOG_PATH = path.resolve(process.cwd(), 'src/content/blog');

function getFilesRecursively(dir: string, baseDir: string = dir): string[] {
  let results: string[] = [];
  if (!fs.existsSync(dir)) return [];
  for (const file of fs.readdirSync(dir)) {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      results = results.concat(getFilesRecursively(fullPath, baseDir));
    } else if (file.endsWith('.md') || file.endsWith('.mdx')) {
      results.push(path.relative(baseDir, fullPath));
    }
  }
  return results;
}

function extractBodyImageUrls(body: string): string[] {
  const urls: string[] = [];
  // Markdown images: ![alt](url "optional title")
  const mdRegex = /!\[[^\]]*\]\(([^)\s]+)(?:[^)]*)\)/g;
  for (const match of body.matchAll(mdRegex)) {
    if (match[1]) urls.push(match[1].trim());
  }
  // HTML <img> tags: <img ... src="url" ...>
  const htmlRegex = /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  for (const match of body.matchAll(htmlRegex)) {
    if (match[1]) urls.push(match[1].trim());
  }
  return urls;
}

function extractFlickrPhotoId(url: string): string | null {
  const match = url.match(/live\.staticflickr\.com\/\d+\/(\d+)_/i);
  return match ? match[1] : null;
}

function isSameImage(coverUrl: string, bodyUrl: string): boolean {
  if (coverUrl.trim() === bodyUrl.trim()) return true;
  const coverFlickrId = extractFlickrPhotoId(coverUrl);
  const bodyFlickrId = extractFlickrPhotoId(bodyUrl);
  return Boolean(coverFlickrId && bodyFlickrId && coverFlickrId === bodyFlickrId);
}

const blogFiles = getFilesRecursively(BLOG_PATH);

describe('Blog Hero / Cover Image Rules', () => {
  it('detects duplicate Flickr images even across different size suffixes', () => {
    expect(
      isSameImage(
        'https://live.staticflickr.com/65535/54643091613_fdd12269b4_b.jpg',
        'https://live.staticflickr.com/65535/54643091613_fdd12269b4_c.jpg',
      ),
    ).toBe(true);
    expect(
      isSameImage(
        'https://live.staticflickr.com/65535/54643091613_fdd12269b4_b.jpg',
        'https://live.staticflickr.com/65535/54643079414_0d98929fc7_b.jpg',
      ),
    ).toBe(false);
  });

  it('extracts both Markdown and HTML image URLs from post bodies', () => {
    const sample = `
      ![alt text](https://example.com/one.jpg)
      <figure><img src="https://example.com/two.jpg" alt="two" /></figure>
    `;
    expect(extractBodyImageUrls(sample)).toEqual([
      'https://example.com/one.jpg',
      'https://example.com/two.jpg',
    ]);
  });

  it.each(blogFiles)('validates coverImage and coverImageAlt for: %s', (file) => {
    const raw = fs.readFileSync(path.join(BLOG_PATH, file), 'utf-8');
    const { data, content } = matter(raw);

    expect(
      data.heroImage,
      `${file} uses legacy "heroImage" frontmatter; use "coverImage" instead.`,
    ).toBeUndefined();

    if (data.coverImage) {
      expect(
        String(data.coverImage).trim(),
        `${file} uses placeholder "TODO" for coverImage; comment it out until a real image is ready.`,
      ).not.toMatch(/^TODO$/i);

      expect(
        typeof data.coverImageAlt === 'string' ? data.coverImageAlt.trim() : '',
        `${file} defines coverImage without a descriptive coverImageAlt.`,
      ).toMatch(/.{6,}/);

      expect(
        String(data.coverImageAlt).trim(),
        `${file} coverImageAlt should describe the photo instead of using the generic "Cover image for ..." fallback.`,
      ).not.toMatch(/^Cover image for /i);

      if (typeof data.coverImage === 'string') {
        const bodyImages = extractBodyImageUrls(content);
        const duplicates = bodyImages.filter((url) => isSameImage(data.coverImage, url));
        expect(
          duplicates,
          `${file} duplicates its coverImage (${data.coverImage}) inside the post body; BlogPostItem.astro already renders coverImage at the top.`,
        ).toEqual([]);
      }
    } else {
      expect(
        data.coverImageAlt,
        `${file} defines coverImageAlt without a coverImage.`,
      ).toBeUndefined();
    }
  });
});
