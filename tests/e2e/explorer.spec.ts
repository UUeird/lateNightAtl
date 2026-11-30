import { test, expect, visibleNames, pick, showList, searchFor, swipe, setWhen, whenValue, waitForMap, ANY } from './fixtures';

test('E01 starts at tonight, 9 PM, closing soonest first', { tag: ANY }, async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#count')).toHaveText('8 places');
  const names = await visibleNames(page);
  expect(names.slice(-2)).toEqual(['Night Owl Diner (sample)', 'Poncey 24 Pharmacy (sample)']); // open all night: last
  expect(names).not.toContain('Castleberry Late Lounge (sample)'); // opens at 10 PM
});

test.describe('a new visitor', { tag: ANY }, () => {
  test.use({ freshVisitor: true });

  test('E02 sees everything but errands (no pharmacy)', async ({ page }) => {
    await page.goto('/');
    await showList(page);
    const names = await visibleNames(page);
    expect(names).not.toContain('Poncey 24 Pharmacy (sample)'); // the fixtures' CVS
    expect(names).toContain('Edgewood Hi-Fi (sample)'); // bars, clubs and food are in
    expect(names).toContain('Night Owl Diner (sample)');
    const ticked = await page.locator('.chip-menu[data-filter=type] input:checked').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(ticked).not.toContain('pharmacy');
    await expect(page.locator('.chip-menu[data-filter=type]')).toHaveClass(/is-active/);
    expect(page.url()).not.toContain('type='); // the default stays out of the URL
    // The map shows the same results as the list.
    await expect(page.locator('#map')).toHaveAttribute('data-labels', /\|/); // the map loads after the list
    const labels = (await page.locator('#map').getAttribute('data-labels'))!.split('|');
    expect(labels).toEqual(names);
  });

  test('E03 keeps their Type filter between visits, and a shared link wins', async ({ page }) => {
    await page.goto('/');
    await pick(page, 'type', 'pharmacy');
    await page.goto('/'); // a later visit, same browser
    await showList(page);
    await expect.poll(() => visibleNames(page)).toContain('Poncey 24 Pharmacy (sample)');
    await page.locator('.chip-menu[data-filter=type] summary').click();
    await page.locator('.chip-menu[data-filter=type] .menu-clear').click(); // all types
    await page.goto('/');
    await expect(page.locator('.chip-menu[data-filter=type] input:checked')).toHaveCount(0);
    expect(page.url()).toContain('type=all');
    await page.goto('/?type=bar'); // a shared link shows what was shared…
    await expect(page.locator('#count')).toHaveText('1 place');
    await page.goto('/'); // …without changing what's remembered
    await expect(page.locator('.chip-menu[data-filter=type] input:checked')).toHaveCount(0);
  });

  test('E04 keeps their cuisine too, but not the night or time', async ({ page }) => {
    await page.goto('/');
    await pick(page, 'type', 'food'); // opens the menu; Food starts on, with every cuisine
    await page.locator('input[name=type][value=food]').click(); // from its minus (no fast food): all…
    await page.locator('input[name=type][value=food]').click(); // …then all off…
    await pick(page, 'cuisine', 'pizza'); // …then just Pizza
    await setWhen(page, { night: '6', at: '1440' }); // Sat night, 12 AM
    await page.goto('/');
    await expect(page.locator('input[name=cuisine]:checked')).toHaveCount(1);
    await expect(page.locator('input[name=cuisine][value=pizza]')).toBeChecked();
    await expect(whenValue(page, 'night')).toHaveValue('tonight');
    await expect(whenValue(page, 'at')).toHaveValue('1260');
    // The type default still applies alongside them.
    await expect(page.locator('.chip-menu[data-filter=type] input[value=pharmacy]')).not.toBeChecked();
    // A shared link shows exactly what was shared, not these.
    await page.goto('/?type=bar');
    await expect(whenValue(page, 'night')).toHaveValue('tonight');
    await expect(page.locator('input[name=cuisine]:checked')).toHaveCount(0);
  });
});

test('E05 "open until" counts hours that run past midnight', { tag: ANY }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-14T07:00:00Z')); // 2 AM, so every result is open now
  await page.goto('/?night=5&at=1560&type=all'); // Friday night, 2 AM, every type
  await expect(page.locator('#count')).toHaveText('7 places');
  await expect.poll(() => visibleNames(page)).toEqual([
    'Taqueria Tardía (sample)',
    'Edgewood Hi-Fi (sample)',
    'Little Five Slice (sample)',
    'Buford Hwy Noodle House (sample)',
    'Castleberry Late Lounge (sample)',
    'Night Owl Diner (sample)',
    'Poncey 24 Pharmacy (sample)',
  ]); // closing soonest first
  const statuses = await page.locator('.card:not([hidden]) [data-status]').allTextContents();
  expect(statuses).toEqual(['Open till 2:30 AM', 'Open till 3 AM', 'Open till 3 AM', 'Open till 4 AM', 'Open till 4 AM', 'Open 24 hours', 'Open 24 hours']);
  // On screen, each is a compact pill; within an hour of closing, marked as soon.
  const pills = page.locator('.card:not([hidden]) [data-status-short]');
  await expect(pills).toHaveText(['’til 2:30am', '’til 3am', '’til 3am', '’til 4am', '’til 4am', '24h', '24h']);
  // At 2 AM: the 2:30 and 3 AM closers are within the hour; the 4 AM ones aren't.
  for (const i of [0, 1, 2]) await expect(pills.nth(i)).toHaveClass(/soon/);
  for (const i of [3, 4, 5]) await expect(pills.nth(i)).not.toHaveClass(/soon/);
});

test('E06 from 9 PM it opens on "Right now", using the current time with the time picker off', { tag: ANY }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-14T03:30:00Z')); // 10:30 PM
  await page.goto('/');
  await expect(whenValue(page, 'night')).toHaveValue('now');
  await expect(page.locator('#when-times input').first()).toBeDisabled();
  await expect(page.locator('#when-menu summary')).toHaveAccessibleName('When: Right now');
  await expect(page.locator('#when-menu')).not.toHaveClass(/is-active/); // the default, not a choice
  await expect(page.locator('#count')).toHaveText('9 places'); // 10:30 PM: the lounge is open now
  expect(page.url()).not.toContain('night=');
});

test('E06a before 9 PM it opens on "Tonight"; picking "Right now" closes the menu', { tag: ANY }, async ({ page }) => {
  await page.goto('/'); // 8:30 PM
  await expect(whenValue(page, 'night')).toHaveValue('tonight');
  await setWhen(page, { night: 'now' });
  await expect(page.locator('#when-menu')).not.toHaveAttribute('open'); // "Right now" needs no time
  await expect(page.locator('#when-menu')).toHaveClass(/is-active/);
  await expect(page).toHaveURL(/night=now/);
});

test('E06b "Open until" starts half an hour out, and that default stays out of the URL', { tag: ANY }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-14T04:40:00Z')); // 11:40 PM
  await page.goto('/');
  await expect(whenValue(page, 'at')).toHaveValue('1470'); // 12:30 AM, for when Tonight is picked
  await setWhen(page, { night: 'tonight' });
  await expect(page.locator('#when-menu summary')).toHaveAccessibleName('When: Tonight · till 12:30 AM');
  expect(page.url()).not.toContain('at=');
  await page.goto('/?night=5'); // a shared link without a time gets it too
  await expect(whenValue(page, 'at')).toHaveValue('1470');
});

test('E06c tonight, places that open later still show, dimmed and marked, after the open ones', { tag: ANY }, async ({ page }) => {
  await page.goto('/?at=1440&type=all'); // 8:30 PM, open until midnight
  await showList(page);
  const names = await visibleNames(page);
  expect(names.at(-1)).toBe('Castleberry Late Lounge (sample)'); // opens at 10 PM
  const lounge = page.locator('.card[data-id=castleberry-late-lounge]');
  await expect(lounge).toHaveClass(/not-yet/);
  await expect(lounge.locator('[data-status]')).toHaveText('Not open yet · 10 PM – 4 AM');
  await expect(page.locator('.card.not-yet')).toHaveCount(1);
  // Another night has no "now": nothing is marked.
  await setWhen(page, { night: '6' });
  await expect(page.locator('.card.not-yet')).toHaveCount(0);
});

test('E07 filters sync to the URL and restore from it', { tag: ANY }, async ({ page }) => {
  await page.goto('/');
  await pick(page, 'type', 'bar');
  await expect(page).toHaveURL(/[?&]type=bar/);
  await expect(page.locator('#count')).toHaveText('1 place');
  await page.reload();
  await expect(page.locator('input[name=type][value=bar]')).toBeChecked();
  await expect(page.locator('#count')).toHaveText('1 place');
  await expect(page.locator('.chip-menu[data-filter=type]')).toHaveClass(/is-active/); // marked as in use
  await expect(page.locator('.chip-menu[data-filter=type] summary')).toHaveAccessibleName('Type: Bar');
});

test('E08 filters are multi-select: any of the picked values, in each filter', { tag: ANY }, async ({ page }) => {
  await page.goto('/');
  await pick(page, 'type', 'bar');
  await expect(page.locator('#count')).toHaveText('1 place');
  await pick(page, 'type', 'food');
  await expect(page.locator('.chip-menu[data-filter=type] summary')).toHaveAccessibleName('Type: 2 picked');
  await expect(page).toHaveURL(/type=bar&type=food|type=food&type=bar/);
  const both = await page.locator('#count').textContent();
  expect(parseInt(both!)).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.chip-menu[data-filter=type]')).not.toHaveAttribute('open');
  await page.reload(); // restores both from the URL
  await expect(page.locator('#count')).toHaveText(both!);
  // (Read in the page: Playwright's :checked doesn't count Food at its minus.)
  expect(await page.locator('input[name=type]').evaluateAll((els) => els.filter((e) => (e as HTMLInputElement).checked).length)).toBe(2);
});

test('E08b Food is the parent of its cuisines: all of them, some (a minus), or none', { tag: ANY }, async ({ page }) => {
  await page.goto('/?type=bar');
  const food = page.locator('input[name=type][value=food]');
  const cuisines = page.locator('input[name=cuisine]');
  const summary = page.locator('.chip-menu[data-filter=type] summary');
  const partial = () => food.evaluate((b: HTMLInputElement) => b.indeterminate);

  await pick(page, 'type', 'food'); // Food ticks the usual cuisines: all but fast food
  await expect(cuisines.and(page.locator(':not(:checked)'))).toHaveCount(1);
  await expect(page.locator('input[name=cuisine][value="fast food"]')).not.toBeChecked();
  await expect.poll(partial).toBe(true);
  await expect(summary).toHaveAccessibleName('Type: 2 picked'); // Bar, Food
  await expect(page).not.toHaveURL(/cuisine=/); // the usual food is just type=food

  await page.goto('/?type=food&cuisine=pizza'); // some cuisines: a minus
  await expect(food).toBeChecked();
  await expect.poll(partial).toBe(true);
  await expect(summary).toHaveAccessibleName('Type: Pizza');
  await expect.poll(() => visibleNames(page)).toEqual(['Little Five Slice (sample)']);

  await summary.click(); // open the menu
  await food.click(); // from the minus: all food
  await expect(cuisines.and(page.locator(':checked'))).toHaveCount(await cuisines.count());
  await expect.poll(partial).toBe(false);
  await expect(summary).toHaveAccessibleName('Type: Food');

  await page.locator('input[name=cuisine][value=pizza]').uncheck(); // one off: a minus again
  await expect.poll(partial).toBe(true);
  await food.click(); // all on…
  await expect.poll(partial).toBe(false); // (the next click's meaning depends on it)
  await food.click(); // …then all off
  await expect(food).not.toBeChecked();
  await expect(cuisines.and(page.locator(':checked'))).toHaveCount(0);

  await pick(page, 'cuisine', 'mexican'); // a cuisine on its own brings Food back, at a minus
  await expect(food).toBeChecked();
  await expect.poll(partial).toBe(true);
});

test('E08c similar cuisines share one entry; places keep their own, and old links still work', { tag: ANY }, async ({ page }) => {
  await page.goto('/?type=food&cuisine=diner'); // an old link, from before Diner joined Euromerican
  await expect(page.locator('input[name=cuisine][value=euromerican]')).toBeChecked();
  await expect(page.locator('input[name=cuisine][value=diner]')).toHaveCount(0);
  await expect(page.locator('input[name=cuisine][value=euromerican] ~ .opt-text')).toHaveText('Euromerican');
  await expect(page.locator('input[name=cuisine][value="southeast asian"] ~ .opt-text')).toHaveText('Southeast Asian');
  await expect.poll(() => visibleNames(page)).toEqual(['Night Owl Diner (sample)']);
  await expect(page.locator('.card:not([hidden]) .meta')).toContainText('Diner'); // its own words on its card
  await page.goto('/?type=food&cuisine=southeast%20asian');
  await expect.poll(() => visibleNames(page)).toEqual(['Westside Phở & Bánh Mì (sample)']);
  await page.goto('/');
  await page.locator('input[name=q]').fill('vietnamese'); // search still knows the specific cuisine
  await expect(page.locator('#count')).toHaveText('1 place');
});

test('E16b hovering a dot lights it and its name together', { tag: ANY }, async ({ page }) => {
  await page.goto('/');
  await waitForMap(page);
  const dot = page.locator('.maplibregl-marker.map-dot-place[aria-label="Little Five Slice (sample)"]');
  await dot.hover();
  await expect(dot).toHaveClass(/is-hover/);
  await expect(page.locator('#map')).toHaveAttribute('data-highlight', 'little-five-slice');
  await page.mouse.move(5, 5); // away
  await expect(dot).not.toHaveClass(/is-hover/);
  await expect(page.locator('#map')).toHaveAttribute('data-highlight', '');
});

test.describe('fast food', { tag: ANY }, () => {
  test.use({ freshVisitor: true });

  test('E08d Fast Food sits under Food but starts unticked; Food shows a minus for it', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-14T00:00:00Z')); // Friday, 7 PM: the fast food spot is open
    await page.goto('/?night=now');
    const fast = page.locator('input[name=cuisine][value="fast food"]');
    const food = page.locator('input[name=type][value=food]');
    await expect(fast).not.toBeChecked();
    await expect(page.locator('input[name=cuisine][value=coffee]')).toHaveCount(0); // only food places' cuisines (not the café's)…
    await expect(food).toBeChecked();
    expect(await food.evaluate((b: HTMLInputElement) => b.indeterminate)).toBe(true); // …and Food has a minus: all but fast food
    await expect(page.locator('.chip-menu[data-filter=type] summary')).toHaveAccessibleName('Type: 5 picked'); // Bar, Club, Café, Venue, Food
    await expect.poll(() => visibleNames(page)).not.toContain('Cook Spot (sample)');
    expect(page.url()).not.toContain('cuisine='); // the usual food is the default
    await pick(page, 'cuisine', 'fast food');
    await expect.poll(() => visibleNames(page)).toContain('Cook Spot (sample)');
    await expect(page).toHaveURL(/cuisine=all/); // every cuisine, now
    await page.goto('/'); // remembered between visits (a plain visit, not a shared link)
    await expect(fast).toBeChecked();
  });
});

test('E09 a place can have several types', { tag: ANY }, async ({ page }) => {
  for (const t of ['bar', 'venue']) {
    await page.goto(`/?type=${t}`);
    await expect.poll(() => visibleNames(page)).toEqual(['Edgewood Hi-Fi (sample)']);
  }
  await expect(page.locator('.card:not([hidden]) .meta')).toContainText('Bar & Venue');
  await page.goto('/?type=grocery'); // Grocery is gone: old links show pharmacies
  await expect(page.locator('input[name=type][value=pharmacy]')).toBeChecked();
});

test('E10 old Restaurant/Diner links map to Food', { tag: ANY }, async ({ page }) => {
  await page.goto('/?type=diner');
  await expect(page.locator('input[name=type][value=food]')).toBeChecked();
  await expect(page).toHaveURL(/[?&]type=food/);
});

test('E11 tags show on cards and are searchable', { tag: ANY }, async ({ page }) => {
  await page.goto('/?night=5&at=1440'); // Friday, midnight: the lounge is open
  const card = page.locator('.card:not([hidden])', { hasText: 'Castleberry Late Lounge' });
  // Emoji on cards, named for screen readers and in a tooltip on hover.
  const tags = card.locator('.tag-emoji');
  await expect(tags).toHaveText(['🎟️', '🔞']);
  expect(await tags.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Cover charge', '21+']);
  await searchFor(page, 'cover');
  await expect(page.locator('#count')).toHaveText('1 place');
  await expect.poll(() => visibleNames(page)).toEqual(['Castleberry Late Lounge (sample)']);
});

test('E11b desktop cards show types and cuisines as emoji, named on hover; a click still opens the place', async ({ page, isMobile }) => {
  await page.goto('/');
  if (isMobile) await showList(page);
  const card = page.locator('.card[data-id=night-owl-diner]');
  await card.scrollIntoViewIfNeeded();
  if (isMobile) {
    await expect(card.locator('.kinds')).toBeHidden(); // phones keep the words
    await expect(card.locator('.type-emoji')).toBeHidden();
    expect((await card.locator('.meta').boundingBox())!.width).toBeGreaterThan(20);
    return;
  }
  expect((await card.locator('.meta').boundingBox())!.width).toBeLessThanOrEqual(1); // words: screen readers only
  const type = card.locator('.type-emoji'); // main type: top left, before the name
  await expect(type).toHaveText('🍽️');
  await expect(type).toHaveAttribute('data-tip', 'Food');
  const corner = (await type.boundingBox())!;
  const name = (await card.locator('h2').boundingBox())!;
  expect(corner.x + corner.width).toBeLessThanOrEqual(name.x);
  expect(Math.abs(corner.y + corner.height / 2 - (name.y + name.height / 2))).toBeLessThan(4);
  const kind = card.locator('.kinds .kind-emoji').first(); // the rest: in the body
  await expect(kind).toBeVisible();
  await kind.hover();
  await expect(page.locator('.tooltip')).toHaveText((await kind.getAttribute('data-tip'))!);
  await kind.click();
  await expect(page).toHaveURL(/\/places\/night-owl-diner\/$/);
});

test('E12 search and empty state', { tag: ANY }, async ({ page }) => {
  await page.goto('/');
  await searchFor(page, 'pizza');
  await expect(page.locator('#count')).toHaveText('1 place');
  await expect.poll(() => visibleNames(page)).toEqual(['Little Five Slice (sample)']);
  await searchFor(page, 'zzzz');
  await expect(page.locator('#count')).toHaveText('0 places');
  await showList(page);
  await expect(page.locator('#empty')).toBeVisible();
});

test.describe('near me', { tag: ANY }, () => {
  test.use({ permissions: ['geolocation'], geolocation: { latitude: 33.7645, longitude: -84.3493 } }); // Little Five Points

  test('E13 sorts by distance and filters by radius', async ({ page }) => {
    await page.goto('/');
    await page.click('#near-me');
    await expect(page.locator('#near-me')).toHaveAttribute('aria-pressed', 'true');
    expect((await visibleNames(page))[0]).toBe('Little Five Slice (sample)');
    const miles = (await page.locator('.card:not([hidden]) [data-distance]').allTextContents()).map((s) =>
      s.startsWith('<') ? 0 : parseFloat(s),
    );
    expect(miles).toEqual([...miles].sort((a, b) => a - b));

    await expect(page.locator('#within-chip')).toBeVisible(); // appears once Near me is on
    await page.locator('#within-chip summary').click();
    await page.locator('.within-stop', { hasText: '1 mi' }).click(); // a stop under the slider
    await expect(page.locator('input[name=within]')).toHaveValue('0');
    await expect(page.locator('#within-chip .within-text')).toHaveText('Within 1 mi');
    await expect(page.locator('#count')).toHaveText('2 places');
    expect(page.url()).not.toContain('within'); // location stays out of shared links

    await page.click('#near-me'); // toggle off
    await expect(page.locator('input[name=within]').first()).toBeDisabled(); // its fieldset is
    await expect(page.locator('#within-chip')).toBeHidden();
    await expect(page.locator('#count')).toHaveText('8 places');
  });
});

test('E14 near me explains a denied permission', async ({ page, isMobile }) => {
  await page.goto('/');
  await page.click('#near-me');
  await expect(page.locator('#geo-msg')).toContainText('Location is blocked for this site');
  // iPhones (the phone projects) get Safari's own setting, since Safari never prompts when it's Deny.
  await expect(page.locator('#geo-msg')).toContainText(isMobile ? 'Settings → Apps → Safari → Location' : 'site settings');
  // …and the system-wide Safari Websites switch, which refuses every site without asking.
  if (isMobile) await expect(page.locator('#geo-msg')).toContainText('Location Services → Safari Websites');
  await expect(page.locator('#count')).toHaveText('8 places');
});

test('E15 near me explains when the device can’t find a location', { tag: ANY }, async ({ page }) => {
  // Simulate location being off at the OS level (POSITION_UNAVAILABLE).
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition: (_ok: unknown, fail: (e: { code: number }) => void) => setTimeout(() => fail({ code: 2 }), 50) },
    });
  });
  await page.goto('/');
  await page.click('#near-me');
  await expect(page.locator('#geo-msg')).toContainText('couldn’t find your location');
  await expect(page.locator('#geo-msg')).toContainText('Settings'); // device-specific hint (desktop project reports Windows)
  await expect(page.locator('#near-me')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#near-me')).toBeEnabled();
});

test('E16 map dots are fixed-size HTML markers, one per result', { tag: ANY }, async ({ page }) => {
  // SVG circle markers scale during a pinch zoom, then snap back; HTML markers don't.
  await page.goto('/');
  const dots = page.locator('.maplibregl-marker.map-dot-place');
  await expect(dots).toHaveCount(8);
  const before = (await dots.first().boundingBox())!;
  await page.click('.maplibregl-ctrl-zoom-in');
  // Once the zoom has moved the dot, it should still be the same size.
  await expect.poll(async () => (await dots.first().boundingBox())!.x, { timeout: 5000 }).not.toBe(before.x);
  await expect.poll(async () => (await dots.first().boundingBox())!.width).toBe(before.width);
});

test('E07c "All night" is open at 5 AM: the places open around the clock', { tag: ANY }, async ({ page }) => {
  await page.goto('/?night=tonight&at=1740');
  await expect(page.locator('input[name=at][value="1740"]')).toBeChecked();
  await expect(page.locator('#when-menu .when-text')).toHaveText('Tonight · all night');
  const statuses = await page.locator('.card:not([hidden]) [data-status]').allTextContents();
  expect(statuses.length).toBeGreaterThan(0);
  expect(new Set(statuses)).toEqual(new Set(['Open 24 hours']));
});

test('E16c dots too close to name become a count, which zooms in when clicked', { tag: ANY }, async ({ page }) => {
  await page.goto('/');
  await waitForMap(page);
  const map = page.locator('#map');
  const bubbles = page.locator('.map-cluster');
  // Zoomed out far enough that dots overlap, they group into bubbles, and their own dots hide.
  for (let i = 0; i < 6 && !(await bubbles.count()); i++) {
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('.maplibregl-ctrl-zoom-out')!.click());
    await page.waitForTimeout(400);
  }
  await expect(bubbles.first()).toBeVisible();
  // Once the zoom has settled (the groups stop changing).
  let settled = '';
  await expect
    .poll(async () => {
      const prev = settled;
      settled = (await map.getAttribute('data-groups'))!;
      return settled !== '' && settled === prev;
    }, { intervals: [500] })
    .toBe(true);
  const counts = settled.split(',').map(Number);
  expect(counts.every((n) => n >= 2)).toBe(true);
  const grouped = page.locator('.map-dot-place.is-grouped');
  await expect(grouped).toHaveCount(counts.reduce((a, b) => a + b, 0));
  await expect(grouped.first()).toBeHidden();
  await expect(bubbles).toHaveText(counts.map(String));
  // A bubble zooms in towards its places: fewer of them stay grouped.
  const before = await grouped.count();
  await bubbles.first().click();
  await expect.poll(() => grouped.count()).toBeLessThan(before);
});

test('E17 map labels follow the results, best first', { tag: ANY }, async ({ page }) => {
  // The names are drawn into the map canvas (with collision handling), so check what it's given.
  await page.goto('/?type=bar');
  await expect(page.locator('#map')).toHaveAttribute('data-labels', 'Edgewood Hi-Fi (sample)');
  await page.goto('/');
  await expect(page.locator('#map')).toHaveAttribute('data-labels', /\|/); // the map loads after the list
  const names = (await page.locator('#map').getAttribute('data-labels'))!.split('|');
  expect(names).toEqual(await visibleNames(page));
});

test('E18 map popup has Directions and Details buttons', async ({ page, isMobile }) => {
  await page.goto('/');
  await showList(page);
  if (isMobile) await page.locator('.card[data-id=night-owl-diner] .locate').click(); // a card's little map
  else await page.locator('.maplibregl-marker[aria-label="Night Owl Diner (sample)"]').click(); // its dot
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toBeVisible();
  await expect(popup.locator('.popup-status')).toHaveText('Open 24 hours');
  const directions = popup.getByRole('link', { name: 'Directions' });
  await expect(directions).toHaveAttribute(
    'href',
    isMobile // iPhones get Apple Maps
      ? 'https://maps.apple.com/?daddr=100%20Example%20St%20NE%2C%20Atlanta%2C%20GA%2030308'
      : 'https://www.google.com/maps/dir/?api=1&destination=100%20Example%20St%20NE%2C%20Atlanta%2C%20GA%2030308',
  );
  await expect(popup.getByRole('link', { name: 'Details' })).toHaveAttribute('href', '/places/night-owl-diner/');
  // Its tap-target sizes are checked with the rest in layout.spec.ts.
});

test('E19 clearing filters: each menu\'s own Clear, and Clear for all (desktop)', async ({ page, isMobile }) => {
  await page.goto('/');
  await pick(page, 'type', 'food');
  await expect(page.locator('#count')).toHaveText('5 places');
  // A menu's Clear clears just that menu.
  await page.locator('.chip-menu[data-filter=type] .menu-clear').click();
  await expect(page.locator('#count')).toHaveText('8 places');
  await expect(page.locator('.chip-menu[data-filter=type] .menu-clear')).toBeHidden(); // nothing left to clear
  await pick(page, 'cuisine', 'pizza'); // just Pizza, under Food
  await expect(page.locator('#count')).toHaveText('1 place');
  if (isMobile) {
    await expect(page.locator('#clear-filters')).toBeHidden(); // phones clear menu by menu
    return;
  }
  await page.mouse.click(5, 5); // close the menu
  await page.click('#clear-filters');
  await expect(page.locator('#clear-filters')).toBeHidden();
  await expect(page.locator('#count')).toHaveText('8 places');
  await expect(page).not.toHaveURL(/cuisine=/);
  await expect(page).toHaveURL(/type=all/); // all types isn't the default, so it's spelled out
  await expect(page.locator('input[type=checkbox]:checked')).toHaveCount(0);
});

test('E20 filters fit in one row', async ({ page }) => {
  await page.goto('/');
  // Desktop: one row of chips. Phones: one row of icons, each over a one-word label.
  expect((await page.locator('#filters').boundingBox())!.height).toBeLessThanOrEqual(52);
});

test.describe('desktop fits the window', () => {
  test.skip(({ isMobile }) => isMobile, 'phones scroll the page');

  for (const height of [500, 1200]) {
    test(`E21 page doesn't scroll; the list does, and the map fills the height (${height}px window)`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height });
      await page.goto('/');
      const doc = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      expect(doc).toBeLessThanOrEqual(0);
      const map = (await page.locator('#map').boundingBox())!;
      expect(map.y + map.height).toBeLessThanOrEqual(height); // map ends on screen…
      expect(height - (map.y + map.height)).toBeLessThan(20); // …near the bottom of the window
      expect(map.height).toBeGreaterThan(height - 300);

      if (height === 500) {
        // Short window: the list overflows and scrolls on its own, the filters stay put.
        const list = page.locator('#list');
        expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
        await list.hover();
        await page.mouse.wheel(0, 400);
        await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);

        // Custom scrollbar: native bar hidden, fading thumb shown while scrolling; edge fades.
        expect(await list.evaluate((el: HTMLElement) => el.offsetWidth - el.clientWidth)).toBe(0); // no native bar gutter
        await expect(page.locator('#list-panel .scrollthumb')).toHaveClass(/is-visible/);
        await expect(page.locator('#list-panel')).toHaveClass(/scrolled-top/);
        await expect(page.locator('.scrollthumb')).not.toHaveClass(/is-visible/, { timeout: 3000 }); // fades after
        await list.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
        await expect(page.locator('#list-panel')).not.toHaveClass(/scrollable-bottom/);
      }
    });
  }
});

test.describe('phones', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone-only behavior');

  test('E22 the map runs edge to edge, and the filters float over its bottom: chips just above search', async ({ page }) => {
    await page.goto('/');
    const input = page.locator('input[name=q]');
    await expect(input).toBeVisible();
    const box = (await input.boundingBox())!;
    const map = (await page.locator('#map').boundingBox())!;
    const vh = page.viewportSize()!.height;
    expect(box.y + box.height).toBeGreaterThan(vh - 48); // at the bottom of the screen
    expect(box.y).toBeGreaterThan(map.y);
    expect(box.y).toBeLessThan(map.y + map.height); // over the map
    expect(map.x).toBe(0); // edge to edge…
    expect(map.width).toBe(page.viewportSize()!.width);
    expect(map.y + map.height).toBeCloseTo(vh, 0); // …and down to the bottom of the screen
    expect(box.x).toBeGreaterThanOrEqual(map.x + 8); // the search sits inside the frame, clear of its edges
    expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width - 8);
    expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height - 8);
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= innerHeight)).toBe(true); // no page scroll
    const when = (await page.locator('#when-menu summary').boundingBox())!;
    expect(when.y + when.height).toBeLessThanOrEqual(box.y); // the chips sit just above search…
    expect(box.y - (when.y + when.height)).toBeLessThan(16);
    expect(when.height).toBeCloseTo(box.height, 0); // …as tall as it
    await input.fill('pizza');
    await expect(page.locator('#count')).toHaveText('1 place');
    await showList(page);
    await expect(input).toBeVisible();
    expect((await input.boundingBox())!.y).toBeCloseTo(box.y, 0);
  });

  test('E23 opens on the map, with the list tucked away to the right', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#list-panel')).toBeHidden();
    await expect(page.locator('#list-tab')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#list-tab')).toBeVisible();
    await expect(page.locator('#count')).toBeHidden(); // the count is in the list's tray
    await expect(page.locator('.maplibregl-marker.map-dot-place')).toHaveCount(8);
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= innerHeight)).toBe(true); // no page scroll
  });

  test('E24 the list slides over the map, and is dismissed by close, the dimmed map, Escape or a swipe', async ({ page }) => {
    await page.goto('/');
    const panel = page.locator('#list-panel');
    const explorer = page.locator('#explorer');
    await showList(page);
    const box = (await panel.boundingBox())!;
    const map = (await page.locator('#map').boundingBox())!;
    expect(box.x + box.width).toBeCloseTo(map.x + map.width, 0); // flush with the map's right edge
    expect(box.x).toBeGreaterThan(map.x + 20); // a strip of map still shows on the left
    await expect(page.locator('#list-close')).toBeFocused();

    await page.click('#list-close');
    await expect(explorer).toHaveAttribute('data-list', 'closed');
    await expect(page.locator('#list-tab')).toBeFocused();

    await showList(page);
    await page.mouse.click(map.x + 8, map.y + map.height / 2); // the dimmed map
    await expect(explorer).toHaveAttribute('data-list', 'closed');

    await showList(page);
    await page.keyboard.press('Escape');
    await expect(explorer).toHaveAttribute('data-list', 'closed');

    await showList(page);
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await swipe(page, mid, { x: mid.x + 30, y: mid.y }); // too short: snaps back
    await expect(explorer).toHaveAttribute('data-list', 'open');
    await swipe(page, mid, { x: mid.x + 150, y: mid.y });
    await expect(explorer).toHaveAttribute('data-list', 'closed');
    await expect(panel).toBeHidden();
  });

  test('E24b dragging the edge tab brings the list over', async ({ page }) => {
    await page.goto('/');
    const tab = (await page.locator('#list-tab').boundingBox())!;
    const from = { x: tab.x + tab.width / 2, y: tab.y + tab.height / 2 };
    await swipe(page, from, { x: from.x - 160, y: from.y });
    await expect(page.locator('#explorer')).toHaveAttribute('data-list', 'open');
    await expect(page.locator('#list-panel')).toBeVisible();
  });

  test('E24c the tray shows the count only when the list runs past the fold', async ({ page }) => {
    await page.goto('/?type=all');
    await showList(page);
    await expect(page.locator('#list-count')).toHaveText(/^\d+ places$/);
    await expect(page.locator('#list-count')).toHaveText((await page.locator('#count').textContent())!);
    await page.locator('input[name=q]').fill('pizza');
    await expect(page.locator('#list-count')).toHaveText('');
  });

  test('E24d filter menus float over a dimmed map as separate pills; switching swaps them; a tap away closes', async ({ page }) => {
    await page.goto('/');
    const explorer = page.locator('#explorer');
    const start = (await explorer.boundingBox())!.y;

    await page.locator('#when-menu summary').click();
    await expect(explorer).toHaveClass(/is-dimmed/);
    expect((await explorer.boundingBox())!.y).toBe(start); // the map stays put
    const panel = page.locator('#when-menu .menu-panel');
    expect(await panel.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)'); // no panel behind them
    const tonight = page.locator('#when-menu .pill', { hasText: 'Tonight' }).locator('span');
    expect(await tonight.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none'); // each pill floats

    // Straight to Type: its options, as pills, take the place of When's; still dimmed.
    await page.locator('.chip-menu[data-filter=type] summary').click();
    await expect(page.locator('#when-menu')).not.toHaveAttribute('open');
    await expect(page.locator('.chip-menu[data-filter=type] .menu-option').first()).toBeVisible();
    await expect(explorer).toHaveClass(/is-dimmed/);

    // A tap on the map (around the pills) closes it.
    await page.mouse.click(page.viewportSize()!.width - 100, 20); // up by the logo, where the map shows through
    await expect(page.locator('.chip-menu[data-filter=type]')).not.toHaveAttribute('open');
    await expect(explorer).not.toHaveClass(/is-dimmed/);
  });

  test('E24e a popup always fits on screen, clear of the header, the filters and the map buttons', async ({ page }) => {
    await page.goto('/?type=all');
    await waitForMap(page);
    const vw = page.viewportSize()!.width;
    const n = await page.locator('.maplibregl-marker.map-dot-place').count();
    for (let i = 0; i < n; i++) {
      const dot = page.locator('.maplibregl-marker.map-dot-place').nth(i);
      await dot.dispatchEvent('click'); // some dots overlap on the smallest screen
      const popup = page.locator('.maplibregl-popup');
      await expect(popup).toBeVisible();
      const name = await dot.getAttribute('aria-label');
      const inView = async () => {
        const p = (await popup.boundingBox())!;
        const header = (await page.locator('#toolbar').boundingBox())!;
        const filters = (await page.locator('#filter-bar').boundingBox())!; // the chips and search, at the bottom
        const btns = await page.locator('.maplibregl-ctrl-top-right > .maplibregl-ctrl').evaluateAll((els) => {
          const rs = els.map((e) => e.getBoundingClientRect());
          return { left: Math.min(...rs.map((r) => r.left)), bottom: Math.max(...rs.map((r) => r.bottom)) };
        });
        const clearOfButtons = p.x + p.width <= btns.left || p.y >= btns.bottom; // +, − and Near me
        return p.x >= 0 && p.x + p.width <= vw && p.y >= header.y + header.height && p.y + p.height <= filters.y && clearOfButtons;
      };
      await expect.poll(inView, { message: `${name}'s popup, on screen` }).toBe(true);
      await page.locator('.maplibregl-popup-close-button').click();
    }
  });

  test('E24f scrolling the list leaves no card highlighted where the thumb lifts', async ({ page }) => {
    await page.goto('/?type=all');
    await showList(page);
    // Touch browsers leave :hover on what was last touched, so hover styles must not apply.
    const card = page.locator('.card:not([hidden])').first();
    const look = () => card.evaluate((el) => [getComputedStyle(el.querySelector('h2 a')!).color, getComputedStyle(el.querySelector('.locate')!).borderColor]);
    const before = await look();
    await card.locator('h2 a').hover();
    expect(await look()).toEqual(before);
    await card.locator('.locate').hover();
    expect(await look()).toEqual(before);
  });

  test('E24g dragging the map, names stay on it and slide round their dots without jumping', async ({ page }) => {
    test.slow(); // long drags, frame by frame
    await page.goto('/?type=all');
    await waitForMap(page);
    await expect(page.locator('.map-name.is-shown').first()).toBeVisible();
    await page.evaluate(() => {
      const last = new Map<string, { x: number; y: number; t: number }>();
      const seen = { frames: 0, names: 0, moved: 0, most: 0, hidden: new Set<string>(), bad: [] as string[] };
      (window as any).seen = seen;
      const look = (t: number) => {
        seen.frames++;
        const map = document.querySelector('#map')!.getBoundingClientRect();
        for (const el of document.querySelectorAll<HTMLElement>('.map-name')) {
          const id = el.dataset.id!;
          const shown = el.classList.contains('is-shown');
          if (!shown) {
            seen.hidden.add(id);
            last.delete(id);
            continue;
          }
          seen.names++;
          const r = el.getBoundingClientRect();
          if (r.left < map.left || r.right > map.right || r.top < map.top || r.bottom > map.bottom) seen.bad.push(`${id} off the map at ${r.left}`);
          // Relative to its dot, so only the sliding counts.
          const d = document.querySelector(`.map-dot-place[data-id="${id}"]`)!.getBoundingClientRect();
          const now = { x: r.left - d.left, y: r.top - d.top, t };
          const was = last.get(id);
          if (was) {
            const step = Math.hypot(now.x - was.x, now.y - was.y);
            if (step > 1) seen.moved++;
            // A frame's slide or glide is a part of the way round; a jump is all of it.
            if (t - was.t < 34) seen.most = Math.max(seen.most, step);
            if (step > r.width * 0.5 && t - was.t < 34) seen.bad.push(`${id} jumped ${step}`);
          }
          last.set(id, now);
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const { width, height } = page.viewportSize()!;
    const y = height * 0.6;
    const far = { x: width - 110, y };
    const near = { x: 20, y };
    for (const [from, to] of [[near, far], [far, near], [far, near], [near, far]]) await swipe(page, from, to, 40);
    const seen = await page.evaluate(() => {
      const s = (window as any).seen;
      return { ...s, hidden: s.hidden.size };
    });
    expect(seen.bad, `fastest: ${seen.most}px in a frame`).toEqual([]);
    expect(seen.moved).toBeGreaterThan(0); // names did slide
    expect(seen.hidden).toBeGreaterThan(0); // and leave with their dots
  });

  test('E24h tapping a name opens its place', async ({ page }) => {
    await page.goto('/?type=all');
    await waitForMap(page);
    // Which names show changes until the map settles, and a locator is looked up afresh each
    // time: settle first, then hold on to one name by its place.
    await expect(page.locator('#map')).toHaveAttribute('data-settled', '');
    const id = (await page.locator('.map-name.is-shown').first().getAttribute('data-id'))!;
    const name = page.locator(`.map-name[data-id="${id}"]`);
    const text = (await name.textContent())!;
    await name.tap();
    await expect(page.locator('.maplibregl-popup .popup-name')).toHaveText(text);
  });

  test('E25 first result is visible without scrolling, once on the list', async ({ page }) => {
    await page.goto('/');
    await showList(page);
    const box = await page.locator('.card:not([hidden])').first().boundingBox();
    expect(box!.y + 60).toBeLessThan(page.viewportSize()!.height);
  });

  test("E26 a card's Map button closes the list and shows the place", async ({ page }) => {
    await page.goto('/');
    await showList(page);
    await expect(page.locator('#list')).toBeVisible();
    await page.locator('.card:not([hidden]) .locate').first().click();
    await expect(page.locator('#explorer')).toHaveAttribute('data-list', 'closed');
    await expect(page.locator('.maplibregl-popup')).toBeVisible();
  });

  test('E27 tapping anywhere on a card opens the place', async ({ page }) => {
    await page.goto('/');
    await showList(page);
    // Open all night, so at the end: scrolled to the middle, clear of the floating filters.
    await page.locator('.card[data-id=night-owl-diner]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const meta = await page.locator('.card[data-id=night-owl-diner] .meta').boundingBox();
    await page.mouse.click(meta!.x + 10, meta!.y + 5);
    await expect(page).toHaveURL(/\/places\/night-owl-diner\/$/);
  });
});

test('E28 desktop: a card\'s little map opens the place; hovering a card lights its dot; tooltips wait a moment', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop-only');
  await page.goto('/');
  await waitForMap(page);
  const card = page.locator('.card[data-id=night-owl-diner]');
  await card.hover();
  await expect(page.locator('#map')).toHaveAttribute('data-highlight', 'night-owl-diner');
  await card.locator('.mini-map').hover();
  const tip = page.locator('.tooltip');
  await expect(tip).toBeHidden(); // not straight away…
  await expect(tip).toHaveText('Midtown'); // …but after a pause: its neighborhood
  await expect(tip).toBeVisible();
  await card.locator('.mini-map').click();
  await expect(page).toHaveURL(/\/places\/night-owl-diner\/$/);
});
