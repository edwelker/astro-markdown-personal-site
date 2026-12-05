import { getCollection } from 'astro:content';
import { OGImageRoute } from 'astro-og-canvas';
import { buildOgImageOptions, buildOgPages } from '@lib/og';

export const prerender = true;

const [blogPosts, recipes] = await Promise.all([getCollection('blog'), getCollection('recipes')]);

const pages = buildOgPages(blogPosts, recipes);

export const { getStaticPaths, GET } = await OGImageRoute({
  pages,
  getSlug: (routePath) => `${routePath}.png`,
  getImageOptions: (_routePath, page) => buildOgImageOptions(page),
});
