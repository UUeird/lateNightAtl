import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOMES, boxAt, inside, nearest, offsetFor, overlaps, type Home } from '../../src/lib/labels.ts';

const box = { w: 150, h: 18 };
const view = { left: 4, top: 4, right: 386, bottom: 800 };
const at = (home: Home, x: number) => offsetFor(home, box, { x, y: 400 }, view);

test('N01 a name at rest never covers its own dot, wherever the dot is', () => {
  const dot = { left: -11, top: -11, right: 11, bottom: 11 };
  for (const home of HOMES) {
    for (let x = 0; x <= 390; x += 1) assert.ok(!overlaps(boxAt(box, { x: 0, y: 0 }, at(home, x)), dot), `${home} at ${x}`);
  }
});

test('N02 the edges push a name above or below inward: on screen throughout, never jumping', () => {
  for (const home of HOMES.filter((h) => !/^(right|left)/.test(h))) {
    let last = at(home, 20);
    for (let x = 20; x <= 370; x += 0.5) {
      const p = at(home, x);
      assert.ok(Math.hypot(p.x - last.x, p.y - last.y) < 1, `${home} jumps at ${x}`);
      assert.ok(inside(boxAt(box, { x, y: 400 }, p), view), `${home} off screen at ${x}`);
      last = p;
    }
  }
});

test('N03 a name the edge reaches on the right has the spot just above nearest, then below', () => {
  const x = view.right - box.w - 15;
  const order = nearest(HOMES, at('right', x), box, { x, y: 400 }, view);
  assert.deepEqual(order.slice(0, 3), ['right', 'above-right', 'below-right']);
});

test('N04 spots are ranked by the straight line to them, across the dot or not', () => {
  const x = 200;
  const order = nearest(['left', 'below'], at('above', x), box, { x, y: 400 }, view);
  assert.deepEqual(order, ['below', 'left']);
});
