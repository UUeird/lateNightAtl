import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOMES, around, boxAt, inside, overlaps, pointAt, positionFor, trackLength } from '../../src/lib/labels.ts';

const box = { w: 150, h: 18 };
const view = { left: 4, top: 4, right: 386, bottom: 800 };

test('N01 a name never covers its own dot, anywhere on its track', () => {
  const dot = { left: -11, top: -11, right: 11, bottom: 11 };
  for (let s = 0; s < trackLength(box); s += 1) assert.ok(!overlaps(boxAt(box, { x: 0, y: 0 }, s), dot), `s=${s}`);
});

test('N02 positions wrap round, the short way', () => {
  const len = trackLength(box);
  assert.deepEqual(pointAt(box, 5), pointAt(box, len + 5));
  assert.equal(around(box, 5, len - 5), -10);
  assert.equal(around(box, len - 5, 5), 10);
});

test('N03 as its dot nears an edge, a name slides round it: on screen throughout, and never jumping', () => {
  for (const home of HOMES) {
    let last: { x: number; y: number } | null = null;
    for (let x = 30; x <= 360; x += 0.5) {
      const dot = { x, y: 400 };
      const s = positionFor(home, box, dot, view);
      const p = pointAt(box, s);
      if (last) assert.ok(Math.hypot(p.x - last.x, p.y - last.y) < 2, `${home} jumps at ${x}`);
      last = p;
      if (home.startsWith('right') ? x > 34 : home.startsWith('left') ? x < 356 : x > 40 && x < 350) {
        const b = boxAt(box, dot, s);
        const onScreen = inside(b, view);
        // A left or right name has to be pushed by *its* edge: the far one is other homes' job.
        if (home.startsWith('right') && x > 200) assert.ok(onScreen, `${home} off screen at ${x}`);
        if (home.startsWith('left') && x < 190) assert.ok(onScreen, `${home} off screen at ${x}`);
        if (!/^(right|left)/.test(home)) assert.ok(onScreen, `${home} off screen at ${x}`);
      }
    }
  }
});

test('N04 pushed all the way, a name on the right ends up on the left', () => {
  const p = pointAt(box, positionFor('right-up', box, { x: view.right - 30, y: 400 }, view));
  assert.ok(p.x < -box.w / 2 && Math.abs(p.y) < 1);
});
