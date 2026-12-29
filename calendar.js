/**
 * The calendar: a tile for every day of the month, or every month of the year, filled from the bottom
 * with the time spent, in the colors of the activities or anchors.
 */
import { NONE } from './activity-log.js';

const GAP = 5;
const LINE = 8; // how wide a tile is in the row

/**
 * Draws `items` ({ label, words, pile, isNow, isAhead }) into `box`, `columns` wide, after `lead` empty
 * places. All tiles share one scale, and `least` is the least time that fills one. `alone` is the
 * activity or anchor shown by itself. With `lineUp`, the tiles stand in a row in place of the calendar:
 * { x, top, height } gives the middle of each, and their top and height.
 */
export function drawTiles(box, items, { columns, lead, least, alone, lineUp = null }) {
  box.classList.toggle('is-lined', lineUp !== null);
  const { clientWidth, clientHeight } = box;
  if (clientWidth < 60 || clientHeight < 60) return;
  const rows = Math.ceil((lead + items.length) / columns);
  const width = (clientWidth - (columns - 1) * GAP) / columns;
  const height = (clientHeight - (rows - 1) * GAP) / rows;
  const totalOf = ({ pile }) => pile.reduce((total, { ms }) => total + ms, 0);
  const most = Math.max(least, ...items.map(totalOf));

  // The same tiles are kept from one drawing to the next, so that they can move and grow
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
    const column = (i + lead) % columns;
    const row = Math.floor((i + lead) / columns);
    tile.dataset.position = i;
    tile.disabled = item.isAhead;
    tile.className = `tile${item.isAhead ? ' is-ahead' : item.pile.length ? '' : ' is-empty'}${item.isNow ? ' is-now' : ''}`;
    tile.setAttribute('aria-label', item.words);
    tile.style.width = `${width}px`;
    tile.style.height = `${height}px`;
    tile.style.transform = lineUp
      ? `translate(${lineUp.x(i) - LINE / 2}px, ${lineUp.top}px) scale(${LINE / width}, ${lineUp.height / height})`
      : `translate(${column * (width + GAP)}px, ${row * (height + GAP)}px)`;
    tile.style.transitionDelay = `${((lineUp ? i : items.length - i) / items.length) * 150}ms`; // one after another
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
