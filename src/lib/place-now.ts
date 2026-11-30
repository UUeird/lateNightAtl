// What a place page says about its hours: the big line at the top, and the night chart.
import { DAYS, DAY_NAMES, NIGHT_ROLLOVER, CLOSING_SOON_MIN, formatShort, openSpanAt, opensLaterTonight, spansFor, type Hours } from './hours.ts'; // .ts: also run directly by the unit tests

export interface PlaceNow {
  state: 'open' | 'soon' | 'notyet' | 'closed' | 'allday';
  /** Above the big text, the big text, and below it. */
  status: string;
  hero: string;
  line: string;
}

/** From this minute (5 PM), what's ahead is "tonight" rather than "today". */
const EVENING = 17 * 60;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "4 hours 13 minutes", "45 minutes". */
export function formatLeft(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h && plural(h, 'hour'), m && plural(m, 'minute')].filter(Boolean).join(' ');
}

/** A time in a sentence: "2:30am", "noon", "midnight". */
const inWords = (min: number) => {
  const m = ((min % 1440) + 1440) % 1440;
  return m === 0 ? 'midnight' : m === 720 ? 'noon' : formatShort(m);
};

/** When a place closed at minute `t` of night `d` next opens, or null if it never does. */
export function nextOpening(hours: Hours, d: number, t: number): number | null {
  for (let k = 0; k <= 8; k++) {
    const starts = spansFor(hours, d + k).map(([s]) => s + k * 1440).filter((s) => s > t);
    if (starts.length) return Math.min(...starts);
  }
  return null;
}

/** "today", "tomorrow" or a weekday, for minute `at` of night `d`, seen from minute `t`. */
function dayWord(d: number, t: number, at: number): string {
  const ahead = Math.floor(at / 1440) - Math.floor(t / 1440);
  return ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : DAY_NAMES[(d + Math.floor(at / 1440)) % 7];
}

/** `d` is the night and `t` the minutes since its midnight-before (1:15 AM is 1515). */
export function placeNow(hours: Hours, d: number, t: number): PlaceNow {
  const span = openSpanAt(hours, d, t);
  if (span) {
    const [start, end] = span;
    const left = end - t;
    if (end - start >= 7 * 1440) return { state: 'allday', status: 'Open now', hero: '24h', line: 'Every day, around the clock' };
    if (left <= CLOSING_SOON_MIN) return { state: 'soon', status: 'Closing soon', hero: `${left} min`, line: `Closes at ${inWords(end)}` };
    if (left >= 1440) return { state: 'open', status: 'Open now', hero: '24h', line: `Until ${dayWord(d, t, end)} at ${inWords(end)}` };
    return { state: 'open', status: t >= EVENING ? 'Open tonight until' : 'Open until', hero: formatShort(end), line: `${formatLeft(left)} left` };
  }
  const opens = opensLaterTonight(hours, d, t);
  if (opens !== null) {
    const closes = openSpanAt(hours, d, opens)![1];
    return {
      state: 'notyet',
      status: `Not open yet. Opens ${opens >= EVENING ? 'tonight' : 'today'} at`,
      hero: formatShort(opens),
      line: `${formatLeft(opens - t)} from now${closes - opens < 1440 ? `, until ${inWords(closes)}` : ''}`,
    };
  }
  const next = nextOpening(hours, d, t);
  const wasOpen = spansFor(hours, d).some(([s]) => s < t);
  return {
    state: 'closed',
    status: wasOpen ? 'Closed for the night' : 'Not open tonight',
    hero: 'Closed',
    line: next === null ? '' : `Opens ${dayWord(d, t, next)} at ${inWords(next)}`,
  };
}

/** The night chart runs from 6 PM to 5 AM. */
export const CHART_START = 18 * 60;
export const CHART_END = 1440 + NIGHT_ROLLOVER;
/** How far across the chart a minute is, as a percentage (0 to 100). */
export const chartX = (min: number) => ((Math.min(Math.max(min, CHART_START), CHART_END) - CHART_START) / (CHART_END - CHART_START)) * 100;

export interface ChartNight {
  day: number;
  /** Each bar's left edge and width, as percentages of the chart. */
  bars: { x: number; w: number }[];
  label: string;
  /** Where the label goes: on the widest bar, or if it doesn't fit there, beside it, or
      around it (the opening time before the bar, the closing time after). */
  place: 'on' | 'after' | 'before' | 'around' | 'none';
  /** The left edge of the space the label has, and its width, as percentages. */
  x: number;
  w: number;
  /** Around its bar: the two times, and where the bar ends. */
  ends?: { from: string; to: string; x: number };
}

/** Characters of label the chart is wide on the smallest phones. */
const CHART_CHARS = 34;

export function chartNight(hours: Hours, day: number): ChartNight {
  // The day's own hours (those that end by 5 AM belong to the night before), and any
  // that start after midnight, joined where one runs straight into the next.
  const spans: [number, number][] = [];
  const own = spansFor(hours, day).filter(([s, e]) => !(s < NIGHT_ROLLOVER && e <= NIGHT_ROLLOVER));
  const late = spansFor(hours, day + 1).filter(([s]) => s < NIGHT_ROLLOVER).map(([s, e]): [number, number] => [s + 1440, e + 1440]);
  for (const [s, e] of [...own, ...late].sort((a, b) => a[0] - b[0])) {
    const last = spans[spans.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else spans.push([s, e]);
  }
  const text = (time: (m: number) => string) =>
    spans.map(([s, e]) => (e - s >= 1440 ? (s === 0 ? '24 hours' : `from ${time(s)}`) : `${time(s)} to ${time(e)}`)).join(', ');
  const bars = spans.map(([s, e]) => ({ x: chartX(s), w: chartX(e) - chartX(s) })).filter((b) => b.w > 0);
  if (!bars.length) return { day, bars, label: spans.length ? text(inWords) : 'Closed', place: 'none', x: 0, w: 100 };
  const bar = bars.reduce((a, b) => (b.w > a.w ? b : a));
  const label = text(inWords);
  if (bar.w * CHART_CHARS >= (label.length + 1) * 100) return { day, bars, label, place: 'on', x: bar.x, w: bar.w };
  const right = 100 - bar.x - bar.w;
  // Room on both sides for one time each (and only one bar, or which is which is unclear).
  if (spans.length === 1 && bar.x >= 22 && right >= 22) {
    const [[s, e]] = spans;
    return { day, bars, label, place: 'around', x: 0, w: bar.x, ends: { from: formatShort(s), to: formatShort(e), x: bar.x + bar.w } };
  }
  return right >= bar.x
    ? { day, bars, label: text(formatShort), place: 'after', x: bar.x + bar.w, w: right }
    : { day, bars, label: text(formatShort), place: 'before', x: 0, w: bar.x };
}

/** Every night's row, Sunday first. */
export const chartWeek = (hours: Hours) => DAYS.map((_, d) => chartNight(hours, d));
