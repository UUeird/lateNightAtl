import type { Page } from '@playwright/test';
import { test, expect, places, waitForMap, showList } from './fixtures';

const PAGES = ['/', '/places/castleberry-late-lounge/', '/places/night-owl-diner/', '/nope/'];

for (const path of PAGES) {
  test(`L01 no sideways scrolling: ${path}`, async ({ page, consoleErrors }) => {
    await page.goto(path);
    if (path === '/nope/') consoleErrors.length = 0; // the 404 status itself is expected
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

/** Controls under 40×40px (a thumb's width) that are on screen now. Inline text links are
    left out: they wrap with their sentence, and the whole line is the target. */
async function smallTargets(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, select, input, summary, .btn')]
      .filter((el) => el.checkVisibility() && el.getClientRects().length)
      .map((el) => el.closest<HTMLElement>('.menu-option, .sub-head-option') ?? el) // a checkbox's target is its whole label
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { el: el.id || el.getAttribute('aria-label') || el.className || el.tagName, w: Math.round(r.width), h: Math.round(r.height) };
      })
      .filter(({ w, h }) => w < 40 || h < 40),
  );
}

test.describe('tap targets are at least 40×40px on phones', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone-only');
  test.use({ permissions: ['geolocation'], geolocation: { latitude: 33.7645, longitude: -84.3493 } });

  test('L02 home: the map, its popup, Near me and each menu', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    expect(await smallTargets(page), 'map as it opens').toEqual([]);

    await page.locator('.maplibregl-marker.map-dot-place').first().click();
    await expect(page.locator('.maplibregl-popup')).toBeVisible();
    expect(await smallTargets(page), 'a place popup').toEqual([]);
    await page.locator('.maplibregl-popup-close-button').click();

    await page.click('#near-me');
    await expect(page.locator('#within-chip')).toBeVisible();
    expect(await smallTargets(page), 'Near me on, with Within').toEqual([]);

    const when = page.locator('#when-menu');
    await when.locator('summary').click();
    expect(await smallTargets(page), 'the When menu, open').toEqual([]);
    await when.locator('summary').click(); // close it

    const type = page.locator('.chip-menu[data-filter=type]');
    await type.locator('summary').click();
    await type.locator('input[name=cuisine]').first().setChecked(true); // so its Clear shows too
    expect(await smallTargets(page), 'the Type menu, open').toEqual([]);
    await type.locator('summary').click(); // close it
  });

  test('L03 home: the list', async ({ page }) => {
    await page.goto('/');
    await showList(page);
    expect(await smallTargets(page)).toEqual([]);
  });

  test('L04 a place page, with your location and route', async ({ page }) => {
    await page.goto('/places/castleberry-late-lounge/');
    await waitForMap(page);
    await expect(page.locator('#route')).toBeVisible(); // location allowed: shown without asking
    expect(await smallTargets(page), 'with Drive/Walk').toEqual([]);
  });
});

test('L05 the search hint fits its box', async ({ page }) => {
  await page.goto('/');
  const fits = await page.locator('input[name=q]').evaluate((input: HTMLInputElement) => {
    // Measure the placeholder in the input's own font against the room inside it.
    const cs = getComputedStyle(input);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    // From the outer box: Chromium's clientWidth for a search input already leaves out the padding.
    const room = input.getBoundingClientRect().width - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return ctx.measureText(input.placeholder).width <= room;
  });
  expect(fits).toBe(true);
});

/** Problems among the parts of each `container` on screen: two that overlap, one that runs
    outside it, or one whose text is cut off. Parts inside one another don't count as
    overlapping. `mayCut` parts may shorten their text with an ellipsis. */
async function layoutProblems(page: Page, container: string, parts: string[], mayCut: string[] = []) {
  return page.evaluate(
    ({ container, parts, mayCut }) => {
      const problems: string[] = [];
      let checked = 0;
      for (const box of document.querySelectorAll<HTMLElement>(container)) {
        if (!box.checkVisibility()) continue;
        const outer = box.getBoundingClientRect();
        const items = parts
          .flatMap((sel) => [...box.querySelectorAll<HTMLElement>(sel)].map((el) => ({ sel, el, r: el.getBoundingClientRect() })))
          .filter(({ el, r }) => el.checkVisibility() && r.width > 1 && r.height > 1); // not hidden, or for screen readers only
        checked += items.length;
        const where = box.dataset.id ?? container;
        items.forEach(({ sel, el, r }, i) => {
          if (r.left < outer.left - 1 || r.right > outer.right + 1 || r.top < outer.top - 1 || r.bottom > outer.bottom + 1) problems.push(`${where}: ${sel} runs outside`);
          const cut = getComputedStyle(el).overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1;
          if (cut && !mayCut.includes(sel)) problems.push(`${where}: ${sel} is cut off`);
          for (const other of items.slice(i + 1)) {
            if (el.contains(other.el) || other.el.contains(el)) continue;
            const w = Math.min(r.right, other.r.right) - Math.max(r.left, other.r.left);
            const h = Math.min(r.bottom, other.r.bottom) - Math.max(r.top, other.r.top);
            if (w > 1 && h > 1) problems.push(`${where}: ${sel} overlaps ${other.sel}`);
          }
        });
      }
      if (!checked) problems.push(`${container}: nothing to check`);
      return problems;
    },
    { container, parts, mayCut },
  );
}

test('L06 list cards: nothing overlaps, spills out or is cut off', async ({ page, isMobile }) => {
  await page.goto('/?night=5&at=1440'); // Friday, midnight: includes places with tags
  await showList(page);
  const parts = ['.type-emoji', 'h2', '.card-sub', '.status-pill', '.distance', '.tag-emoji', '.kinds .kind-emoji', '.locate'];
  // Long names end in an ellipsis on desktop, and long details do on phones.
  expect(await layoutProblems(page, '.card', parts, isMobile ? ['.card-sub'] : ['h2'])).toEqual([]);
});

test('L07 place pages: nothing overlaps, spills out or is cut off', async ({ page, isMobile }) => {
  // Desktop: the map lies outside the details column (see L09), which scrolls; a tall
  // window shows all of it at once.
  if (!isMobile) await page.setViewportSize({ width: 1280, height: 1600 });
  const parts = ['.back', 'h1', '.place-info .area', '.kind-pills', '.kind-pills .kind', '.tags', '.tag', '.status.big', '.actions', '.actions .btn', '.other-maps', '.hours', '.verified', ...(isMobile ? ['.map-wrap'] : [])];
  for (const { id } of places) {
    await page.goto(`/places/${id}/`);
    expect(await layoutProblems(page, isMobile ? '.place' : '.place-info', parts), id).toEqual([]);
  }
});

test('L08 filters: nothing overlaps or is cut off', async ({ page }) => {
  for (const path of ['/', '/?type=bar', '/?cuisine=pizza']) {
    await page.goto(path);
    await waitForMap(page);
    expect(await layoutProblems(page, '#filter-bar', ['input[name=q]', '.chip-menu > summary', '#clear-filters']), path).toEqual([]);
  }
});

test('L09 desktop place pages: the map fills the window beside the details', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop-only');
  for (const size of [{ width: 820, height: 500 }, { width: 1280, height: 900 }, { width: 2200, height: 1200 }]) {
    await page.setViewportSize(size);
    await page.goto('/places/castleberry-late-lounge/');
    await waitForMap(page);
    const map = (await page.locator('#map').boundingBox())!;
    const info = (await page.locator('.place-info').boundingBox())!;
    expect([map.y, map.height, map.x + map.width], `${size.width}px wide`).toEqual([0, size.height, size.width]);
    expect(info.x + info.width).toBeLessThanOrEqual(map.x + 1);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'the page itself').toBeLessThanOrEqual(0);
    await page.locator('.verified').scrollIntoViewIfNeeded(); // the details scroll in their column
    await expect(page.locator('.verified')).toBeInViewport();
    await page.locator('.map-locate').click({ trial: true }); // not under the GitHub corner
  }
});

test('L10 place pages: the back button beside the title, then the neighborhood, type pills and cuisine pills on lines of their own', async ({ page }) => {
  await page.goto('/places/night-owl-diner/');
  const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
  const [back, title, area, types, cuisines] = [await box('.back'), await box('h1'), await box('.place-info .area'), await box('.main-kinds .kind'), await box('.sub-kinds .kind')];
  expect(back.x + back.width).toBeLessThanOrEqual(title.x);
  expect(Math.abs(area.x - title.x), 'neighborhood under the title').toBeLessThanOrEqual(1);
  for (const [above, below] of [[title, area], [area, types], [types, cuisines]]) {
    expect(below.y).toBeGreaterThanOrEqual(above.y + above.height - 1);
  }
  for (const pill of [types, cuisines]) expect(Math.abs(pill.x - back.x)).toBeLessThanOrEqual(1);
});

test('L11 place pages: the logo is an icon, named for screen readers; it and the back button go home', async ({ page }) => {
  for (const name of ['Late Night ATL', 'All places']) {
    await page.goto('/places/night-owl-diner/');
    const link = page.getByRole('link', { name, exact: true });
    await expect(link).toHaveText('');
    const { width, height } = (await link.boundingBox())!;
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(40);
    await link.click();
    await expect(page).toHaveURL(/:\d+\/(\?|$)/);
  }
});
