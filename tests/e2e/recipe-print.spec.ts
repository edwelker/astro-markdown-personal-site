import { test, expect } from '@playwright/test';

const RECIPE_URL = '/recipes/fannie-farmer-cranberry-orange-bread/';

test.describe('Recipe Print Stylesheet & Button', () => {
  test('print button calls window.print and beforeprint tracks print exactly once', async ({
    page,
  }) => {
    // Guards against: duplicate beforeprint listeners firing multiple GA4 print events
    await page.addInitScript(() => {
      const events: Array<{ name: string; params: Record<string, unknown> }> = [];
      (window as unknown as Record<string, unknown>).__trackedEvents = events;
      (window as unknown as Record<string, unknown>).__printCallCount = 0;
      (window as unknown as Record<string, unknown>).gtag = (
        command: string,
        name: string,
        params: Record<string, unknown>
      ) => {
        if (command === 'event') {
          events.push({ name, params });
        }
      };
      window.print = () => {
        (window as unknown as Record<string, number>).__printCallCount += 1;
        window.dispatchEvent(new Event('beforeprint'));
      };
    });

    await page.goto(RECIPE_URL);

    const printBtn = page.locator('#recipe-print-btn');
    await expect(printBtn).toBeVisible();
    await printBtn.click();

    const result = await page.evaluate(() => ({
      printCalls: (window as unknown as Record<string, number>).__printCallCount,
      printEvents: (
        (
          window as unknown as Record<
            string,
            Array<{ name: string; params: Record<string, unknown> }>
          >
        ).__trackedEvents || []
      ).filter((e) => e.name === 'recipe_tool_used' && e.params?.tool_action === 'print'),
    }));

    expect(result.printCalls).toBe(1);
    expect(result.printEvents).toHaveLength(1);
    expect(result.printEvents[0].params.recipe_slug).toBe('fannie-farmer-cranberry-orange-bread');
  });

  test('beforeprint does not stack across View Transitions soft navigation', async ({ page }) => {
    // Guards against: astro:page-load re-binding listeners without astro:before-swap cleanup
    await page.addInitScript(() => {
      const events: Array<{ name: string; params: Record<string, unknown> }> = [];
      (window as unknown as Record<string, unknown>).__trackedEvents = events;
      (window as unknown as Record<string, unknown>).__printCallCount = 0;
      (window as unknown as Record<string, unknown>).gtag = (
        command: string,
        name: string,
        params: Record<string, unknown>
      ) => {
        if (command === 'event') {
          events.push({ name, params });
        }
      };
      window.print = () => {
        (window as unknown as Record<string, number>).__printCallCount += 1;
        window.dispatchEvent(new Event('beforeprint'));
      };
    });

    await page.goto(RECIPE_URL);
    await page.evaluate(() => {
      (window as unknown as Record<string, string>).__navMarker = 'same-window';
    });

    // Soft-navigate away to /recipes/ and back to the recipe via Astro View Transitions
    await page.locator('main a[href="/recipes/"]').first().click();
    await expect(page).toHaveURL(/\/recipes\/$/);

    await page.locator(`main a[href="${RECIPE_URL}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`${RECIPE_URL}$`));

    const printBtn = page.locator('#recipe-print-btn');
    await expect(printBtn).toBeVisible();
    await printBtn.click();

    const result = await page.evaluate(() => ({
      navMarker: (window as unknown as Record<string, string>).__navMarker,
      printCalls: (window as unknown as Record<string, number>).__printCallCount,
      printEvents: (
        (
          window as unknown as Record<
            string,
            Array<{ name: string; params: Record<string, unknown> }>
          >
        ).__trackedEvents || []
      ).filter((e) => e.name === 'recipe_tool_used' && e.params?.tool_action === 'print'),
    }));

    expect(result.navMarker).toBe('same-window');
    expect(result.printCalls).toBe(1);
    expect(result.printEvents).toHaveLength(1);
  });

  test('hides chrome and cover photo in print media, forces light mode, and preserves 2x scale', async ({
    page,
  }) => {
    await page.goto(RECIPE_URL);

    // Enable dark mode, check off an ingredient, dim a step, and scale to 2x before printing
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await page.locator('input[data-ingredient-checkbox="0"]').first().check();
    await page.locator('[data-step-btn]').first().click();
    await page.locator('[data-scale-btn="2"]').first().click();

    await page.emulateMedia({ media: 'print' });

    await expect(page.locator('body > header')).toBeHidden();
    await expect(page.locator('body > footer')).toBeHidden();
    await expect(page.locator('#recipe-print-btn')).toBeHidden();
    await expect(page.locator('article[data-recipe-page] img').first()).toBeHidden();
    await expect(page.locator('aside[aria-label="Related recipe"]')).toBeHidden();
    await expect(
      page.locator('[role="group"][aria-label="Scale ingredient quantities"]').first()
    ).toBeHidden();

    await expect(page.locator('#print-scale-badge')).toBeVisible();
    await expect(page.locator('#print-scale-badge')).toHaveText('Scaled 2x');
    await expect(page.locator('[data-ingredient-text]').first()).toContainText('4 cups');
    await expect(page.locator('.recipe-print-source')).toBeVisible();
    await expect(page.locator('.recipe-print-source')).toContainText(
      'eddiewelker.com/recipes/fannie-farmer-cranberry-orange-bread/'
    );

    const printComputed = await page.evaluate(() => {
      const bodyStyle = getComputedStyle(document.body);
      const ingredientStyle = getComputedStyle(
        document.querySelector('[data-ingredient-text]') as Element
      );
      const stepStyle = getComputedStyle(document.querySelector('[data-step-text]') as Element);
      const stepBadgeStyle = getComputedStyle(
        document.querySelector('[data-step-badge]') as Element
      );
      const articleLinkStyle = getComputedStyle(
        document.querySelector('article[data-recipe-page] a[href^="http"]') as Element
      );
      return {
        bodyBg: bodyStyle.backgroundColor,
        bodyColor: bodyStyle.color,
        ingredientOpacity: ingredientStyle.opacity,
        ingredientDecoration: ingredientStyle.textDecorationLine,
        stepOpacity: stepStyle.opacity,
        stepDecoration: stepStyle.textDecorationLine,
        stepBadgeColor: stepBadgeStyle.color,
        articleLinkColor: articleLinkStyle.color,
      };
    });

    expect(printComputed.bodyBg).toBe('rgb(255, 255, 255)');
    expect(printComputed.bodyColor).toBe('rgb(17, 17, 17)');
    expect(printComputed.ingredientOpacity).toBe('1');
    expect(printComputed.ingredientDecoration).toBe('none');
    expect(printComputed.stepOpacity).toBe('1');
    expect(printComputed.stepDecoration).toBe('none');
    expect(printComputed.stepBadgeColor).toBe('rgb(17, 17, 17)');
    expect(printComputed.articleLinkColor).toBe('rgb(17, 17, 17)');
  });
});
