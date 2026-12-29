/**
 * The calendar: a tile for every day of the month, filled from the bottom with the time spent, in the
 * colors of the activities or anchors; the whole year as twelve small months, and the zoom between the
 * two, as in Scale. And the move between the calendar and the graph, where the tiles stand in a row.
 */
import { NONE } from './activity-log.js';

export const LEAST = 4 * 3_600_000; // the least time that fills a tile, so a first short timer doesn't
const make = (tag, className, html = '') => Object.assign(document.createElement(tag), { className, innerHTML: html });

/** Keeps the children of `box` from one drawing to the next, so that a move goes on. */
function fitChildren(box, count, create) {
  while (box.children.length > count) box.lastChild.remove();
  while (box.children.length < count) box.append(create(box.children.length));
}

function makeTile() {
  // The number is there twice: over the fill it is black, and the fill cuts one off where the other begins
  const tile = make('button', 'tile', '<b></b><span></span><u><b></b></u>');
  tile.type = 'button';
  return tile;
}

/**
 * Draws the days of a month, `items` ({ label, words, pile, isNow, isAhead }), into `box`, after `lead`
 * empty places. A tile is full at `most`. `alone` is the activity or anchor shown by itself.
 */
export function drawTiles(box, items, { lead, most, alone }) {
  fitChildren(box, items.length, makeTile);
  items.forEach((item, i) => {
    const tile = box.children[i];
    const [number, fill, over] = tile.children;
    tile.dataset.position = i;
    tile.disabled = item.isAhead;
    tile.className = `tile${item.isAhead ? ' is-ahead' : ''}${item.isNow ? ' is-now' : ''}`;
    tile.setAttribute('aria-label', item.words);
    tile.style.gridColumnStart = i === 0 ? lead + 1 : '';
    number.textContent = over.firstChild.textContent = item.label;
    over.hidden = alone !== null; // the fill is faint then, and the white number shows through it
    over.style.height = `${(item.pile.reduce((total, { ms }) => total + ms, 0) / most) * 100}%`;

    fitChildren(fill, item.pile.length, () => document.createElement('i'));
    item.pile.forEach(({ id, ms, color }, n) => {
      const { style } = fill.children[n];
      fill.children[n].className = id === NONE ? 'is-loose' : '';
      style.backgroundColor = color;
      style.height = `${(ms / most) * 100}%`;
      style.opacity = alone && alone !== id ? 0.12 : 1;
    });
  });
}

/** A day's pile as the background of its small tile. */
function pileImage(pile, most, alone) {
  let from = 0;
  const stops = pile.map(({ id, ms, color }) => {
    const to = from + (ms / most) * 100;
    const stop = `${alone && alone !== id ? `color-mix(in srgb, ${color} 12%, transparent)` : color} ${from}% ${to}%`;
    from = to;
    return stop;
  });
  return stops.length ? `linear-gradient(to top, ${stops.join(', ')}, transparent ${from}%)` : '';
}

/**
 * Draws the year into `grid`: `months` ({ name, words, lead, days, isAhead, isViewed }), each a small copy
 * of what drawTiles makes of it in `tiles`. The copy is exact, so that the zoom lands on it.
 */
export function drawYear(grid, months, { tiles, most, alone }) {
  fitChildren(grid, months.length, (m) => {
    const month = make('button', 'year-month', '<b></b><span class="year-days"></span>');
    month.type = 'button';
    month.dataset.position = m;
    return month;
  });
  const { clientWidth: width, clientHeight: height } = tiles;
  const room = grid.parentElement;
  const k = Math.min((room.clientWidth - 30) / 4 / width, ((room.clientHeight - 16) / 3 - 18) / height);
  grid.style.setProperty('--k', k);
  grid.style.setProperty('--days-w', `${width * k}px`);
  grid.style.setProperty('--days-h', `${height * k}px`);
  months.forEach(({ name, words, lead, days, isAhead, isViewed }, m) => {
    const month = grid.children[m];
    const [label, box] = month.children;
    month.disabled = isAhead;
    month.classList.toggle('is-viewed', isViewed);
    month.setAttribute('aria-label', words);
    label.textContent = name;
    fitChildren(box, days.length, () => document.createElement('i'));
    days.forEach((day, d) => {
      const one = box.children[d];
      one.className = `${day.isAhead ? 'is-ahead' : ''}${day.isNow ? ' is-now' : ''}`;
      one.style.gridColumnStart = d === 0 ? lead + 1 : '';
      one.style.backgroundImage = pileImage(day.pile, most, alone);
    });
  });
}

const YEAR_ZOOM = { duration: 420, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }; // Scale's

/**
 * The zoom between a month and its place in the year, from Scale (`year-grid.js` there). `month` holds
 * `tiles`, and `year` is the grid drawYear draws into, over it in the same box.
 */
export function createYearZoom({ month, tiles, year }) {
  const box = year.parentElement;
  let playing = [];
  let settle = () => {};

  function end() {
    playing.forEach((animation) => animation.cancel());
    playing = [];
    box.classList.remove('is-zooming');
    settle();
    settle = () => {};
  }

  return {
    end,
    isPlaying: () => playing.length > 0,
    /** Moves the month so that it lies over small month `m`, or the year so that the small one lies over the month. */
    play(m, isOpening, whenDone) {
      end();
      settle = whenDone;
      const big = tiles.getBoundingClientRect();
      const small = year.children[m].lastElementChild.getBoundingClientRect();
      const monthBox = month.getBoundingClientRect();
      const yearBox = year.getBoundingClientRect();
      const k = small.width / big.width;
      month.style.transformOrigin = `${big.left - monthBox.left}px ${big.top - monthBox.top}px`;
      year.style.transformOrigin = `${small.left - yearBox.left}px ${small.top - yearBox.top}px`;
      const monthFrames = [
        { transform: `translate(${small.left - big.left}px, ${small.top - big.top}px) scale(${k})`, opacity: 0 },
        { transform: 'none', opacity: 1 },
      ];
      const yearFrames = [
        { transform: 'none', opacity: 1 },
        { transform: `translate(${big.left - small.left}px, ${big.top - small.top}px) scale(${1 / k})`, opacity: 0 },
      ];
      if (isOpening) {
        monthFrames.reverse();
        yearFrames.reverse();
      }
      box.classList.add('is-zooming'); // both show while they cross
      playing = [month.animate(monthFrames, YEAR_ZOOM), year.animate(yearFrames, YEAR_ZOOM)];
      playing[0].onfinish = end;
    },
  };
}

const SIDEWAYS = { ms: 300, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)' }; // gathers speed, and
const UPRIGHT = { ms: 340, easing: 'cubic-bezier(0.2, 0.55, 0.2, 1)' }; // carries it around the corner
const BACK = { sideways: 'cubic-bezier(0.2, 0.55, 0.2, 1)', upright: 'cubic-bezier(0.5, 0, 0.75, 0.6)' };

/**
 * The move of `tiles`, days or small months, from the calendar to a row on the graph, or back
 * (`toCalendar`). `x(i)` is the middle of tile i in the row, `widest` the most it is wide there, `top` and
 * `height` are the row's, all on the screen. Gives the animations.
 *
 * No tile ever passes over another. First they only go sideways and narrow, each week in its own row:
 * they keep their order and all move alike, so tiles that are apart at both ends are apart on the way.
 * Then every tile has its own place across, and the weeks grow into one row.
 */
export function lineUp(tiles, { x, widest, top, height, toCalendar, delay = 0 }) {
  const line = Math.min(widest, (x(1) - x(0)) * 0.72);
  const total = SIDEWAYS.ms + UPRIGHT.ms;
  const options = { duration: total, delay, fill: 'both' };
  return tiles.flatMap((tile, i) => {
    tile.style.transformOrigin = '0 0';
    const box = tile.getBoundingClientRect();
    const days = (tile.querySelector('.year-days') ?? tile).getBoundingClientRect(); // without the month's name
    const narrow = line / days.width;
    const tall = height / days.height;
    const dx = x(i) - line / 2 - box.left - (days.left - box.left) * narrow;
    const dy = top - box.top - (days.top - box.top) * tall;
    const frames = [
      { transform: 'none', easing: SIDEWAYS.easing },
      { transform: `translate(${dx}px, 0) scale(${narrow}, 1)`, offset: SIDEWAYS.ms / total, easing: UPRIGHT.easing },
      { transform: `translate(${dx}px, ${dy}px) scale(${narrow}, ${tall})`, offset: 1 },
    ];
    const names = [{ opacity: 1 }, { opacity: 0, offset: 0.16 }, { opacity: 0 }];
    if (toCalendar) {
      frames.reverse();
      frames.forEach((frame, n) => (frame.offset = [0, UPRIGHT.ms / total, 1][n]));
      frames[0].easing = BACK.upright;
      frames[1].easing = BACK.sideways;
      names.reverse();
      names[1].offset = 0.7;
    }
    return [tile.animate(frames, options), ...[...tile.querySelectorAll('b')].map((name) => name.animate(names, options))];
  });
}
