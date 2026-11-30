import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartNight, formatLeft, nextOpening, placeNow } from '../../src/lib/place-now.ts';
import { DAYS, type Hours } from '../../src/lib/hours.ts';

const H24: Hours = Object.fromEntries(DAYS.map((d) => [d, [['00:00', '24:00']]]));
const LOUNGE: Hours = { thu: [['22:00', '03:00']], fri: [['22:00', '04:00']], sat: [['22:00', '04:00']] };
const DAYTIME: Hours = { fri: [['09:00', '15:00']], sat: [['09:00', '15:00']] };
const WEEKEND: Hours = { fri: [['18:00', '24:00']], sat: [['00:00', '24:00']], sun: [['00:00', '22:00']] };
const FRI = 5, SAT = 6, SUN = 0;
const min = (h: number, m = 0) => h * 60 + m;

test('N01 open: when it closes and how long is left', () => {
  assert.deepEqual(placeNow(LOUNGE, FRI, min(23, 47)), { state: 'open', status: 'Open tonight until', hero: '4am', line: '4 hours 13 minutes left' });
  assert.equal(placeNow(DAYTIME, FRI, min(10)).status, 'Open until');
});

test('N02 the last hour counts down', () => {
  assert.deepEqual(placeNow(LOUNGE, FRI, min(27, 20)), { state: 'soon', status: 'Closing soon', hero: '40 min', line: 'Closes at 4am' });
  assert.equal(placeNow(LOUNGE, FRI, min(27)).state, 'soon');
  assert.equal(placeNow(LOUNGE, FRI, min(26, 59)).state, 'open');
});

test('N03 not open yet: when it opens, and until when', () => {
  assert.deepEqual(placeNow(LOUNGE, FRI, min(21, 15)), { state: 'notyet', status: 'Not open yet. Opens tonight at', hero: '10pm', line: '45 minutes from now, until 4am' });
  assert.equal(placeNow(DAYTIME, FRI, min(8)).status, 'Not open yet. Opens today at');
});

test('N04 closed: when it next opens, by name of day', () => {
  assert.deepEqual(placeNow(LOUNGE, SUN, min(21)), { state: 'closed', status: 'Not open tonight', hero: 'Closed', line: 'Opens Thursday at 10pm' });
  assert.equal(placeNow(DAYTIME, FRI, min(16)).line, 'Opens tomorrow at 9am');
  // 4:30 AM Saturday is still Friday night: Saturday's opening is today.
  assert.deepEqual(placeNow(LOUNGE, FRI, min(28, 30)), { state: 'closed', status: 'Closed for the night', hero: 'Closed', line: 'Opens today at 10pm' });
  assert.equal(placeNow({}, FRI, min(21)).line, '');
  // Open one night a week, and that night is over: next week's.
  assert.equal(nextOpening({ fri: [['18:00', '23:00']] }, FRI, min(23, 30)), 7 * 1440 + min(18));
});

test('N05 around the clock', () => {
  assert.equal(placeNow(H24, FRI, min(23)).state, 'allday');
  assert.deepEqual(placeNow(WEEKEND, FRI, min(20)), { state: 'open', status: 'Open now', hero: '24h', line: 'Until Sunday at 10pm' });
});

test('N06 time left in words', () => {
  assert.equal(formatLeft(61), '1 hour 1 minute');
  assert.equal(formatLeft(120), '2 hours');
  assert.equal(formatLeft(45), '45 minutes');
});

test('N07 chart: late hours are bars on the night they started', () => {
  const fri = chartNight(LOUNGE, FRI);
  assert.equal(fri.label, '10pm to 4am');
  assert.deepEqual(fri.bars.map((b) => [Math.round(b.x), Math.round(b.w)]), [[36, 55]]);
  assert.deepEqual([chartNight(LOUNGE, SUN).label, chartNight(LOUNGE, SUN).place], ['Closed', 'none']);
});

test('N08 chart: daytime hours have no bar; short bars are labeled beside them', () => {
  const day = chartNight(DAYTIME, FRI);
  assert.deepEqual([day.bars, day.label, day.place], [[], '9am to 3pm', 'none']);
  const short = chartNight({ fri: [['10:00', '20:00']] }, FRI);
  assert.deepEqual([short.label, short.place], ['10am to 8pm', 'after']);
  const around = chartNight({ fri: [['22:30', '02:30']] }, FRI);
  assert.deepEqual([around.label, around.place, around.ends?.from, around.ends?.to], ['10:30pm to 2:30am', 'around', '10:30pm', '2:30am']);
});

test('N09 chart: hours joined or split across midnight', () => {
  assert.equal(chartNight({ fri: [['18:00', '24:00']], sat: [['00:00', '02:00']] }, FRI).label, '6pm to 2am');
  assert.equal(chartNight({ fri: [['18:00', '24:00']], sat: [['00:00', '02:00']] }, SAT).label, 'Closed');
  assert.equal(chartNight({ fri: [['11:00', '15:00'], ['17:00', '02:00']] }, FRI).label, '11am to 3pm, 5pm to 2am');
  assert.equal(chartNight({ sat: [['00:00', '24:00']] }, SAT).label, '24 hours');
  assert.equal(chartNight(WEEKEND, FRI).label, 'from 6pm');
  assert.equal(chartNight({ fri: [['18:00', '06:00']] }, FRI).label, '6pm to 6am');
});
