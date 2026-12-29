/**
 * The calendar: a tile for every day of the month, or every month of the year, filled from the bottom
 * with the time spent, in the colors of the activities or anchors. And the move between the calendar and
 * the graph, where the tiles stand in a row.
 */
import { NONE } from './activity-log.js';

/**
 * Draws `items` ({ label, words, pile, isNow, isAhead }) into `box`, `columns` wide, after `lead` empty
 * places. All tiles share one scale, and `least` is the least time that fills one. `alone` is the
 * activity or anchor shown by itself.
 */
export function drawTiles(box, items, { columns, lead, least, alone }) {
  const totalOf = ({ pile }) => pile.reduce((total, { ms }) => total + ms, 0);
  const most = Math.max(least, ...items.map(totalOf));
  box.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;

  // The same tiles are kept from one drawing to the next, so that a move goes on
  while (box.children.length > items.length) box.lastChild.remove();
  while (box.children.length < items.length) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.innerHTML = '<span></span><b></b>';
    box.append(tile);
  }
  items.forEach((item, i) => {
    const tile = box.children[i];
    const [fill, label] = tile.children;
    tile.dataset.position = i;
    tile.disabled = item.isAhead;
    tile.className = `tile${item.isAhead ? ' is-ahead' : item.pile.length ? '' : ' is-empty'}${item.isNow ? ' is-now' : ''}`;
    tile.setAttribute('aria-label', item.words);
    tile.style.gridColumnStart = i === 0 ? lead + 1 : '';
    label.textContent = item.label;

    while (fill.children.length > item.pile.length) fill.lastChild.remove();
    while (fill.children.length < item.pile.length) fill.append(document.createElement('i'));
    item.pile.forEach(({ id, ms, color }, n) => {
      const { style } = fill.children[n];
      fill.children[n].className = id === NONE ? 'is-loose' : '';
      style.backgroundColor = color;
      style.height = `${(ms / most) * 100}%`;
      style.opacity = alone && alone !== id ? 0.12 : 1;
    });
  });
}

const SIDEWAYS = { ms: 300, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)' }; // gathers speed, and
const UPRIGHT = { ms: 340, easing: 'cubic-bezier(0.2, 0.55, 0.2, 1)' }; // carries it around the corner
const BACK = { sideways: 'cubic-bezier(0.2, 0.55, 0.2, 1)', upright: 'cubic-bezier(0.5, 0, 0.75, 0.6)' };

/**
 * The move of `tiles` from the calendar to a row on the graph, or back (`toCalendar`). `x(i)` is the middle
 * of tile i in the row, `top` and `height` are the row's, all on the screen. Gives the animations.
 *
 * No tile ever passes over another. First they only go sideways and narrow, each week in its own row:
 * they keep their order and all move alike, so tiles that are apart at both ends are apart on the way.
 * Then every tile has its own place across, and the weeks grow into one row.
 */
export function lineUp(tiles, { x, top, height, toCalendar, delay = 0 }) {
  const line = Math.min(8, (x(1) - x(0)) * 0.72);
  const total = SIDEWAYS.ms + UPRIGHT.ms;
  const options = { duration: total, delay, fill: 'both' };
  return tiles.flatMap((tile, i) => {
    const box = tile.getBoundingClientRect();
    const dx = x(i) - line / 2 - box.left;
    const narrow = line / box.width;
    const frames = [
      { transform: 'none', easing: SIDEWAYS.easing },
      { transform: `translate(${dx}px, 0) scale(${narrow}, 1)`, offset: SIDEWAYS.ms / total, easing: UPRIGHT.easing },
      { transform: `translate(${dx}px, ${top - box.top}px) scale(${narrow}, ${height / box.height})`, offset: 1 },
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
