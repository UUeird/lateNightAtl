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
  const parts = ['.back svg', 'h1', '.place-kind', '.cuisines', '.cuisine', '.tags', '.tag', '.now-status', '.now-hero', '.now-line', '.actions', '.actions .btn', '.chart-axis span', '.chart-row', '.notes', '.verified', ...(isMobile ? ['.map-wrap'] : [])];
  for (const { id } of places) {
    await page.goto(`/places/${id}/`);
    expect(await layoutProblems(page, isMobile ? '.place' : '.place-info', parts), id).toEqual([]);
    // The big text and the chart's labels fit their boxes.
    const spills = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.now-hero, .chart-label, .actions .btn')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
    expect(spills, id).toEqual([]);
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

test('L10 place pages: the back button, then the title, type, cuisines, hours and buttons on lines of their own', async ({ page }) => {
  await page.goto('/places/night-owl-diner/');
  const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
  const order = ['.place-top', 'h1', '.place-kind', '.cuisines', '.now', '.actions', '.notes'];
  for (let i = 1; i < order.length; i++) {
    const [above, below] = [await box(order[i - 1]), await box(order[i])];
    expect(below.y, `${order[i]} under ${order[i - 1]}`).toBeGreaterThanOrEqual(above.y + above.height - 1);
    expect(Math.abs(below.x - above.x), `${order[i]} lined up`).toBeLessThanOrEqual(1);
  }
  await page.goto('/places/castleberry-late-lounge/'); // labels: level with the back button
  const [back, tags] = [await box('.back'), await box('.tags')];
  expect(Math.abs(back.y + back.height / 2 - (tags.y + tags.height / 2))).toBeLessThanOrEqual(1);
});

test('L11 place pages: the logo is an icon, named for screen readers; it and the back button go home', async ({ page }) => {
  for (const name of ['Late Night ATL', 'All places']) {
    await page.goto('/places/night-owl-diner/');
    const link = page.getByRole('link', { name, exact: true });
    if (name === 'Late Night ATL') await expect(link).toHaveText('');
    const { width, height } = (await link.boundingBox())!;
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(40);
    await link.click();
    await expect(page).toHaveURL(/:\d+\/(\?|$)/);
  }
});

test('L12 desktop place pages: the moon, the way back and the labels share one bar, which stays while the details scroll', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop-only');
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto('/places/castleberry-late-lounge/');
  const middle = async (sel: string) => {
    const b = (await page.locator(sel).boundingBox())!;
    return b.y + b.height / 2;
  };
  const moon = await middle('.brand-icon');
  expect(Math.abs((await middle('.back')) - moon)).toBeLessThanOrEqual(1);
  await page.locator('.verified').scrollIntoViewIfNeeded();
  expect(Math.abs((await middle('.back')) - moon), 'after scrolling').toBeLessThanOrEqual(1);
  await page.locator('.brand-icon').click({ trial: true });
  await page.locator('.back').click({ trial: true });
});

test('L13 phone place pages: the moon, the way back and the labels share one bar, without the GitHub corner', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone-only');
  await page.goto('/places/castleberry-late-lounge/'); // two labels
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  const [moon, back, tags, title] = [await box('.brand-icon'), await box('.back'), await box('.tags'), await box('h1')];
  for (const b of [back, tags]) expect(Math.abs(b.y + b.height / 2 - (moon.y + moon.height / 2))).toBeLessThanOrEqual(1);
  expect(tags.height, 'labels on one line').toBeLessThan(40);
  expect(moon.x + moon.width).toBeLessThanOrEqual(back.x + 1);
  expect(back.x + back.width).toBeLessThanOrEqual(tags.x + 1);
  expect(title.y).toBeGreaterThanOrEqual(back.y + back.height - 1);
  await expect(page.locator('.github-corner')).toBeHidden();
  // Two labels: the words only where there's room for them.
  const word = page.locator('.back-word');
  await expect(word).toBeVisible({ visible: page.viewportSize()!.width >= 390 });
  await expect(page.getByRole('link', { name: 'Suggest a fix', exact: true })).toBeVisible();
  await expect(page.locator('.verified')).toContainText('call ahead. Suggest a fix'); // spaced from the sentence
  for (const sel of ['.brand-icon', '.back']) await page.locator(sel).click({ trial: true });
  await page.goto('/places/night-owl-diner/'); // no labels: always
  await expect(word).toBeVisible();
});
