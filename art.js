// All artwork is drawn here as SVG: printed-looking cards, and wobbly pen strokes for faces and icons.
const INK = '#141210';
/** How long moves take on screen. Higher is slower. */
export const PACE = 1.4;
/** How long the color wheel shows before the table changes color, in the same unhurried units. */
export const WHEEL_TIME = 900;
/** Time between two cards leaving the deck. */
export const drawGap = (count) => Math.min(150, 1000 / count);

export const HEX = {
  red: '#dd2418', yellow: '#f9cd0a', green: '#36962f', blue: '#0d5fc0',
  pink: '#e8147c', teal: '#0fa081', orange: '#f5871c', purple: '#6b1c7c', // the dark side of the Flip cards
};
export const DARK = ['pink', 'teal', 'orange', 'purple'];
/** The four colors to pick from, as they sit on the wheel: top, right, bottom, left. */
export const wheelColors = (dark) => (dark ? ['teal', 'orange', 'pink', 'purple'] : ['green', 'yellow', 'red', 'blue']);
export const NAMES = {
  skip: 'skip', reverse: 'reverse', draw2: 'plus 2', wild: 'Wild', wild4: 'Wild plus 4',
  draw4: 'plus 4', discard: 'discard all', skipall: 'skip everyone',
  draw1: 'plus 1', wild2: 'Wild plus 2', draw5: 'plus 5', flip: 'flip', wildcolor: 'Wild draw color',
  rdraw4: 'Wild reverse plus 4', draw6: 'Wild plus 6', draw10: 'Wild plus 10', roulette: 'Wild color roulette',
};

const stroke = (d, color, width) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

// ---------- cards: 100 wide, 150 high ----------

// Outlines of the printed numbers: [width, path], 100 high, centred on 0,0. From the font Cabin Bold Italic.
const TYPE = {
  '0': [85, 'M-9.2 52Q-19.6 52 -27.1 47.2Q-34.6 42.4 -38.5 33.6Q-42.5 24.9 -42.5 12.9Q-42.5 0.4 -38.9 -11.2Q-35.2 -22.8 -28.4 -32Q-21.6 -41.2 -12.1 -46.6Q-2.6 -52 9.1 -52Q19.6 -52 27.1 -47.2Q34.6 -42.5 38.5 -33.9Q42.5 -25.3 42.5 -13.7Q42.5 -1.3 38.8 10.5Q35.1 22.2 28.3 31.6Q21.4 40.9 11.9 46.5Q2.4 52 -9.2 52ZM-6.4 35.6Q1.2 35.6 6.9 31.1Q12.6 26.7 16.4 19.5Q20.2 12.3 22.1 3.9Q24.1 -4.5 24.1 -12.4Q24.1 -24.4 19.1 -30.1Q14.1 -35.9 6.2 -35.9Q-1.4 -35.9 -7.1 -31.5Q-12.9 -27.2 -16.6 -20.2Q-20.4 -13.1 -22.3 -4.7Q-24.2 3.7 -24.2 12Q-24.2 24.3 -19.2 29.9Q-14.3 35.6 -6.4 35.6Z'],
  '1': [36, 'M-17.8 50 -3.2 -32.2 -0.1 -27.1Q-2.8 -25.2 -5.7 -23.6Q-8.6 -21.9 -11.7 -20.8Q-14.8 -19.6 -18.2 -19L-17.1 -34.4Q-13.9 -35.1 -9.6 -37.5Q-5.4 -39.9 -1.6 -43.2Q2.2 -46.6 4.2 -50H18.2L0.5 50Z'],
  '2': [71, 'M-35.7 50 -2.3 9.6Q3.9 2.1 8.2 -3.5Q12.5 -9.1 14.8 -13.9Q17.1 -18.6 17.1 -23.4Q17.1 -28.8 14.4 -31.8Q11.6 -34.9 6.4 -34.9Q-0.7 -34.9 -6.9 -31.4Q-13.1 -27.9 -19.4 -22.7L-18.4 -41.1Q-11.4 -46.3 -3.8 -49.1Q3.7 -52 12.6 -52Q24.4 -52 30 -45.5Q35.7 -39 35.7 -29.6Q35.7 -20.9 31.9 -12.8Q28.1 -4.7 22 3.1Q15.9 11 9 19L-8.4 39.1L-11.2 32.9H29.3L26.3 50Z'],
  '3': [72, 'M-6 52Q-15 52 -22.4 49.6Q-29.9 47.3 -36 43.4L-28.9 28Q-23.9 31.6 -18.1 34Q-12.2 36.3 -5.6 36.3Q2.5 36.3 7.6 32.1Q12.6 27.9 12.7 19.9Q12.8 13.1 8.7 9.8Q4.6 6.4 -3.3 6.4H-12.1L-9.1 -10.7H-0.6Q7.9 -10.7 13.1 -14.7Q18.3 -18.8 18.3 -25.3Q18.3 -30.2 15 -33.2Q11.6 -36.3 5.4 -36.3Q-0.6 -36.3 -6.4 -34.2Q-12.2 -32.2 -18.1 -28.9L-18 -45Q-12.5 -47.9 -5.4 -50Q1.7 -52 9.9 -52Q22.4 -52 29.2 -45.7Q36 -39.4 36 -29.3Q36 -22.6 32.9 -17Q29.8 -11.4 24.2 -7.4Q18.6 -3.4 11.3 -1.9L11.7 -5.1Q20.6 -3.4 25.9 2.9Q31.1 9.1 31.1 19.3Q31.1 29.3 26.2 36.6Q21.2 44 12.8 48Q4.4 52 -6 52Z'],
  '4': [81, 'M1 50 5 28H-41L-38 10 13 -50H38L27.5 11H40L37 28H24L20 50ZM7.5 11 14 -27 -19 11Z'], // redrawn with an open middle
  '5': [74, 'M-9.5 51.9Q-18.3 51.9 -25 49.6Q-31.6 47.4 -36.9 43.6L-28.5 28.1Q-24.1 31.4 -19.1 33.4Q-14.2 35.4 -8.2 35.4Q-2.8 35.4 1.6 33.2Q6.1 31.1 8.7 27Q11.4 23 11.4 17.4Q11.4 10.2 6.9 6.2Q2.4 2.1 -6.5 2.1Q-11.1 2.1 -15.9 2.6Q-20.7 3.1 -25.4 4.1L-9.4 -50H36.9L32.6 -32.3H-7L3.6 -40.1L-7.4 -4.6L-12.8 -10.9Q-9.6 -11.9 -6.1 -12.4Q-2.7 -12.9 1.2 -12.9Q14.1 -12.9 21.8 -5.7Q29.5 1.5 29.5 14.6Q29.5 25.7 24.1 34.1Q18.7 42.5 9.8 47.2Q0.9 51.9 -9.5 51.9Z'],
  '6': [69, 'M-4 52Q-13 52 -19.8 48.4Q-26.6 44.7 -30.5 38Q-34.3 31.3 -34.3 22.1Q-34.3 10.6 -29.3 -0.5Q-24.4 -11.6 -16 -21.5Q-7.6 -31.4 2.7 -39.2Q13.1 -47 24 -52L34.3 -40.6Q30.1 -38.8 24.2 -35.5Q18.3 -32.2 11.8 -27.7Q5.4 -23.1 -0.5 -17.4Q-6.4 -11.7 -10.7 -5Q-14.9 1.7 -16.3 9.3L-19.7 3.6Q-15 -2.6 -8.2 -6.4Q-1.4 -10.1 8.4 -10.1Q19.8 -10.1 26.7 -3Q33.6 4.2 33.6 16Q33.6 26.2 28.6 34.4Q23.7 42.5 15.2 47.2Q6.7 52 -4 52ZM-2.4 36.9Q3 36.9 7.3 34.4Q11.6 31.9 14.1 27.7Q16.6 23.5 16.6 18.1Q16.6 12.4 12.8 8.7Q8.9 5 3.1 5Q-2.4 5 -6.7 7.5Q-11.1 10 -13.6 14.3Q-16.1 18.6 -16 24Q-15.9 29.6 -12 33.2Q-8.1 36.9 -2.4 36.9Z'],
  '7': [77, 'M-38.4 50 13.1 -39.9 17.1 -32.9H-28.6L-25.6 -50H38.4L-19.3 50Z'],
  '8': [73, 'M2 1.4Q-5.3 1.4 -11 -1.3Q-16.8 -4 -20.1 -8.9Q-23.4 -13.8 -23.4 -20.4Q-23.4 -29.4 -18.9 -36.6Q-14.3 -43.7 -6.4 -47.9Q1.5 -52 11.3 -52Q20.2 -52 25.7 -49Q31.2 -45.9 33.8 -41Q36.3 -36 36.3 -30.1Q36.3 -20.8 31.7 -13.7Q27.1 -6.6 19.3 -2.6Q11.5 1.4 2 1.4ZM4.4 -11.9Q11.5 -11.9 15.8 -16.4Q20.1 -21 20.1 -27.3Q20.1 -32 17.4 -34.9Q14.7 -37.7 9 -37.7Q1.9 -37.7 -2.8 -33.3Q-7.4 -28.9 -7.3 -22.6Q-7.2 -17.9 -4.1 -14.9Q-1 -11.9 4.4 -11.9ZM-6 52Q-15.4 52 -22.2 48.8Q-29 45.6 -32.6 40Q-36.3 34.3 -36.3 26.7Q-36.3 18.8 -33.2 12.3Q-30.1 5.7 -24.5 0.9Q-19 -3.9 -11.7 -6.4Q-4.4 -9 3.9 -9Q17.5 -9 25.4 -2.2Q33.3 4.6 33.3 15.9Q33.3 26.4 27.9 34.6Q22.6 42.7 13.6 47.4Q4.7 52 -6 52ZM-4.1 36.3Q1.9 36.3 6.6 33.9Q11.2 31.4 13.8 27.2Q16.4 23.1 16.4 17.7Q16.4 11.8 12.6 8Q8.9 4.3 1.6 4.3Q-4.4 4.3 -9.1 6.8Q-13.7 9.2 -16.4 13.6Q-19 17.9 -19 23.6Q-19 29.4 -15.1 32.8Q-11.3 36.3 -4.1 36.3Z'],
  '9': [69, 'M4 -52Q13 -52 19.8 -48.4Q26.6 -44.7 30.5 -38Q34.3 -31.3 34.3 -22.1Q34.3 -10.6 29.3 0.5Q24.4 11.6 16 21.5Q7.6 31.4 -2.7 39.2Q-13.1 47 -24 52L-34.3 40.6Q-30.1 38.8 -24.2 35.5Q-18.3 32.2 -11.8 27.7Q-5.4 23.1 0.5 17.4Q6.4 11.7 10.7 5Q14.9 -1.7 16.3 -9.3L19.7 -3.6Q15 2.6 8.2 6.4Q1.4 10.1 -8.4 10.1Q-19.8 10.1 -26.7 3Q-33.6 -4.2 -33.6 -16Q-33.6 -26.2 -28.6 -34.4Q-23.7 -42.5 -15.2 -47.2Q-6.7 -52 4 -52ZM2.4 -36.9Q-3 -36.9 -7.3 -34.4Q-11.6 -31.9 -14.1 -27.7Q-16.6 -23.5 -16.6 -18.1Q-16.6 -12.4 -12.7 -8.7Q-8.9 -5 -3.1 -5Q2.4 -5 6.7 -7.5Q11.1 -10 13.6 -14.3Q16.1 -18.6 16 -24Q15.9 -29.6 12 -33.2Q8.1 -36.9 2.4 -36.9Z'],
  '+': [53, 'M-11.9 25.9 -2.7 -25.9H11.9L2.7 25.9ZM-26.7 6.7 -24.4 -6.7H26.7L24.4 6.7Z'],
  'O': [97, 'M-8.6 52Q-20.8 52 -29.7 46.9Q-38.7 41.7 -43.6 32.1Q-48.4 22.4 -48.4 9Q-48.4 -4.1 -43.9 -15.2Q-39.4 -26.4 -31.5 -34.6Q-23.6 -42.9 -13.3 -47.4Q-3 -52 8.6 -52Q20.8 -52 29.7 -46.9Q38.6 -41.7 43.5 -32.1Q48.4 -22.4 48.4 -9Q48.4 4.1 43.9 15.3Q39.4 26.4 31.5 34.6Q23.6 42.9 13.3 47.4Q3 52 -8.6 52ZM-5.7 34.4Q2.3 34.4 8.6 31Q14.9 27.6 19.2 21.7Q23.6 15.8 25.9 8.3Q28.1 0.8 28.1 -7.4Q28.1 -15.7 25.7 -21.8Q23.3 -27.9 18.3 -31.1Q13.3 -34.4 5.6 -34.4Q-2.4 -34.4 -8.7 -31Q-15 -27.6 -19.4 -21.7Q-23.7 -15.8 -26 -8.3Q-28.3 -0.8 -28.3 7.4Q-28.3 15.7 -25.9 21.8Q-23.4 27.9 -18.4 31.1Q-13.4 34.4 -5.7 34.4Z'],
  'U': [91, 'M-12.4 52Q-29.1 52 -37.2 43.4Q-45.4 34.8 -45.4 19.7Q-45.4 17.9 -45.1 14.3Q-44.9 10.7 -44.2 7.1L-34.1 -50H-15.9L-24.9 1Q-25.5 4.4 -26 8.2Q-26.4 12 -26.4 15Q-26.3 20.7 -24.8 25.1Q-23.2 29.5 -19.5 32Q-15.9 34.4 -9.4 34.4Q-2.5 34.4 2.2 31.7Q7 29 10.1 24.3Q13.1 19.6 15 13.6Q16.9 7.6 18.1 1L27.1 -50H45.4L35.2 7.1Q32.9 20.5 26.9 30.6Q20.9 40.7 11.1 46.4Q1.3 52 -12.4 52Z'],
  'B': [78, 'M-38.9 50 -21.4 -50H8.4Q14.6 -50 20 -48.9Q25.4 -47.9 29.5 -45.3Q33.6 -42.8 35.9 -38.4Q38.2 -34 38.2 -27.4Q38.2 -18 33.1 -10.9Q27.9 -3.9 19.4 -0.5L18.1 -4.5Q28.3 -3.1 33.6 2.4Q38.9 7.9 38.9 16.9Q38.9 24.9 35.8 31Q32.7 37.2 27.3 41.4Q21.9 45.6 14.9 47.8Q7.9 50 0.1 50ZM-16.9 -9.9H5.1Q11.1 -9.9 15.2 -13.7Q19.4 -17.6 19.4 -24.7Q19.4 -28.2 18.2 -30.4Q17.1 -32.5 14.9 -33.5Q12.7 -34.4 9.5 -34.4H-5.8L-17.9 34.4H-0.6Q4.8 34.4 9.1 32.5Q13.5 30.6 16.1 26.8Q18.6 22.9 18.6 17.3Q18.6 11.3 15.1 7.9Q11.6 4.6 4.5 4.6H-19.5Z'],
  'N': [94, 'M-46.9 50 -29.3 -50H-11.4L20.5 22.1L15.7 22.6L28.6 -50H46.9L29.1 50H14.3L-19.8 -26.1L-15 -26.6L-28.6 50Z'],
};

/** A printed shape: solid color, black outline, and a black shadow towards the lower left. */
function print(d, color, { edge = 9, drop = 6, fat = 0, turn = 0, rule = 'nonzero', ink = INK } = {}) {
  const spin = turn ? ` transform="rotate(${turn})"` : '';
  const black = `<path d="${d}"${spin} stroke-width="${fat + edge}"/>`;
  return `<g fill-rule="${rule}" stroke-linejoin="round"><g fill="${ink}" stroke="${ink}"><g transform="translate(${-drop} ${drop * 0.8})">${black}</g>${black}</g>
    <path d="${d}"${spin} fill="${color}" stroke="${color}" stroke-width="${fat}"/></g>`;
}
const at = (x, y, scale, body) => `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;

/** A line of printed type, centred on 0,0 and 100 high. */
function type(text, color, options) {
  const gap = 5;
  let x = -([...text].reduce((sum, c) => sum + TYPE[c][0] + gap, -gap)) / 2;
  return [...text].map((c) => {
    const [width, d] = TYPE[c];
    x += width + gap;
    return at((x - width / 2 - gap).toFixed(1), 0, 1, print(d, color, options));
  }).join('');
}

const NO_ENTRY = 'M50 0A50 50 0 1 1-50 0 50 50 0 1 1 50 0zM8-32.5A33.5 33.5 0 0 1 8 32.5zM-8 32.5A33.5 33.5 0 0 1-8-32.5z';
const ARROWS = 'M-46-8C-46-34-34-45-10-45H8V-62L46-33 8-4V-21H-10C-19-21-22-18-22-8zM46 8C46 34 34 45 10 45H-8V62L-46 33-8 4V21H10C19 21 22 18 22 8z';
const skip = (color, options) => print(NO_ENTRY, color, { turn: 42, rule: 'evenodd', ...options });
const reverse = (color, options) => print(ARROWS, color, { turn: -48, ...options });
const skipAll = (color, options) => at(20, -20, 0.72, skip(color, options)) + at(-20, 20, 0.72, skip(color, options));

/** Little cards drawn on a card, as [x, y, color]. */
const minis = (list, tilt = 18) =>
  list.map(([x, y, color]) => `<g transform="translate(${x} ${y}) rotate(${tilt})"><rect x="-14.5" y="-19.5" width="28" height="42" rx="4" fill="${INK}"/><rect x="-13" y="-21" width="28" height="42" rx="4" fill="#fff" stroke="${INK}" stroke-width="1.6"/><rect x="-9.8" y="-17.8" width="21.6" height="35.6" rx="2.4" fill="${color}"/></g>`).join('');

const OVAL = (fill) => `<ellipse rx="33" ry="62" transform="translate(50 75) rotate(27)" fill="${fill}"/>`;

/** The four-color oval. Once a color is picked, the other three fade. */
function fourColors(chosen, dark, bare) {
  const [a, b, c, d] = dark ? ['teal', 'orange', 'pink', 'purple'] : ['red', 'blue', 'yellow', 'green'];
  const part = (color, d) => `<path d="M0 0${d}z" fill="${HEX[color]}"${chosen && chosen !== color ? ' opacity=".22"' : ''}/>`;
  return `<g transform="translate(50 75) rotate(27)">${bare ? '' : `<ellipse rx="35.5" ry="64.5" fill="#fff"/>`}<ellipse rx="33" ry="62" fill="${INK}"/>
    ${part(a, 'V-62A33 62 0 0 0-33 0')}${part(b, 'V-62A33 62 0 0 1 33 0')}${part(c, 'H-33A33 62 0 0 0 0 62')}${part(d, 'H33A33 62 0 0 1 0 62')}</g>`;
}

const wheel = (chosen) => {
  const colors = ['red', 'yellow', 'green', 'blue'];
  const p = (i) => [Math.cos((i * Math.PI) / 4 - 1.96), Math.sin((i * Math.PI) / 4 - 1.96)].map((n) => (n * 36).toFixed(1)).join(' ');
  const wedges = Array.from({ length: 8 }, (_, i) => `<path d="M0 0 ${p(i)}A36 36 0 0 1 ${p(i + 1)}z" fill="${HEX[colors[i % 4]]}"${chosen && chosen !== colors[i % 4] ? ' opacity=".25"' : ''}/>`).join('');
  return `<circle cx="-2" cy="2" r="41" fill="${INK}"/><circle r="41" fill="#fff" stroke="${INK}" stroke-width="1.5"/><circle r="36" fill="${INK}"/><g stroke="${INK}" stroke-width="1.6">${wedges}</g>
    <circle r="8" fill="#fff" stroke="${INK}" stroke-width="2"/><path d="M-8-47H8L0-26z" fill="#fff" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>`;
};

const PLUS = { draw1: '+1', wild2: '+2', draw5: '+5', draw2: '+2', draw4: '+4', wild4: '+4', rdraw4: '+4', draw6: '+6', draw10: '+10' };
const underline = (v) => v === '6' || v === '9';
const line = 'M-30 64H22L20 75H-32z';

/** The small mark in the corner, starting at the left edge. */
function corner(value) {
  const small = { edge: 14, drop: 7 };
  if (PLUS[value]) {
    const text = PLUS[value];
    const width = [...text].reduce((sum, c) => sum + TYPE[c][0] + 5, -5) * 0.165;
    return at(10 + width / 2, 19.5, 0.165, type(text, '#fff', small));
  }
  if (TYPE[value]) return at(11 + TYPE[value][0] * 0.095, 20, 0.19, type(value, '#fff', small) + (underline(value) ? print(line, '#fff', small) : ''));
  if (value === 'skip') return at(19, 20, 0.18, skip('#fff', small));
  if (value === 'skipall') return at(20, 21, 0.22, skipAll('#fff', small));
  if (value === 'reverse') return at(19, 20.5, 0.18, reverse('#fff', small));
  if (value === 'discard') return at(19, 22, 0.42, minis([[9, -5, '#fff'], [0, 0, '#fff'], [-9, 5, '#fff']]));
  if (value === 'roulette') return at(19, 21, 0.22, wheel());
  return at(18, 20, 0.15, `<g transform="translate(-50 -75)">${fourColors()}</g>`);
}

function center(value, color, chosen) {
  const c = HEX[color];
  if (color) {
    if (value === 'draw2') return OVAL('#fff') + at(50, 75, 1.12, minis([[9, -11, c], [-9, 11, c]]));
    if (value === 'draw4') return OVAL('#fff') + at(50, 75, 1, minis([[16, -21, c], [6, -7, c], [-5, 7, c], [-15, 21, c]]));
    if (value === 'discard') return OVAL('#fff') + at(50, 75, 1, minis([[15, -23, c], [3, -10, c], [-10, 3, c]])) + at(52, 100, 0.34, print('M-17-52H17V0H46L0 52-46 0H-17z', '#fff', { edge: 16 }));
    if (value === 'skip') return OVAL('#fff') + at(50, 75, 0.58, skip(c));
    if (value === 'skipall') return OVAL('#fff') + at(50, 75, 0.62, skipAll(c, { edge: 11 }));
    if (value === 'reverse') return OVAL('#fff') + at(50.5, 74.5, 0.58, reverse(c, { edge: 7, drop: 5 }));
    return OVAL('#fff') + at(51, 75, 0.66, type(value, c, { fat: 5, edge: 7, drop: 7 }) + (underline(value) ? print(line, c, { edge: 7, drop: 7 }) : ''));
  }
  if (value === 'wild') return fourColors(chosen);
  if (value === 'wild4') {
    return OVAL(chosen ? HEX[chosen] : '#fff') + at(50, 75, 1.02, minis([[17, -20, HEX.blue], [-2, -13, HEX.green], [6, 12, HEX.red], [-15, 18, HEX.yellow]]));
  }
  if (value === 'roulette') return at(50, 77, 0.92, wheel(chosen));
  const text = at(50, 75, value === 'draw10' ? 0.36 : 0.46, type(PLUS[value], '#fff', { fat: 6, edge: 16, drop: 8 }));
  if (value === 'rdraw4') return fourColors(chosen) + at(50, 58, 0.46, reverse('#fff', { edge: 13 })) + at(50, 102, 0.27, type('+4', '#fff', { fat: 6, edge: 20, drop: 9 }));
  return fourColors(chosen) + text;
}

// ---------- Flip cards ----------

// A card with an arrow swinging around it, a round arrow, and a stack with a card on its way up
const FLIP_CARD = 'M-14-54H30Q42-54 42-42V42Q42 54 30 54H-14Q-26 54-26 42V26H-15V41Q-15 43-13 43H29Q31 43 31 41V-41Q31-43 29-43H-13Q-15-43-15-41V-24H-26V-42Q-26-54-14-54z';
const FLIP_ARROW = 'M-24-24C-50-18-64-6-58 5C-50 18-22 20-2 20V33L30 9-2-13V1C-22 1-40-1-39-7C-38-12-30-14-24-15z';
const ROUND = (() => {
  const p = (r, degrees) => [r * Math.cos((degrees * Math.PI) / 180), r * Math.sin((degrees * Math.PI) / 180)].map((n) => n.toFixed(1)).join(' ');
  return `M${p(48, 52)}A48 48 0 1 1 ${p(48, 348)}L${p(37, 348)}A37 37 0 1 0 ${p(37, 52)}zM18-10H66L43 21z`;
})();
const flipMark = (color, options) => print(FLIP_CARD, color, options) + print(FLIP_ARROW, color, options);
const stack = (color, paper) => {
  const plate = (y) => `<path d="M-46 ${y}L0 ${y - 25} 46 ${y} 0 ${y + 25}z" fill="${color}" stroke="${paper}" stroke-width="5" stroke-linejoin="round"/>`;
  return [44, 35, 26, 17, 8].map(plate).join('') + plate(-22) + `<path d="M0-68L20-44H8V-20H-8V-44H-20z" fill="${color}" stroke="${paper}" stroke-width="5" stroke-linejoin="round"/>`;
};

/** The symbol of a Flip card, about 100 high. White on the light side, black on the dark side. */
function flipSymbol(value, dark, options) {
  const color = dark ? INK : '#fff';
  const o = { ink: dark ? '#fff' : INK, ...options };
  if (value === 'flip') return flipMark(color, o);
  if (value === 'skip') return skip(color, o);
  if (value === 'skipall') return print(ROUND, color, o);
  if (value === 'reverse') return reverse(color, o);
  if (value === 'wildcolor') return stack(color, o.ink);
  return type(PLUS[value] ?? value, color, o) + (underline(value) ? print(line, color, o) : '');
}

let shades = 0;
function flipCard({ color, value, dark }, chosen) {
  const paper = dark ? INK : '#fff';
  const fill = color ? HEX[color] : dark ? '#d8d5d6' : INK;
  // Dark cards are lit from the middle. Every drawing needs its own name for the shading.
  const shade = `shade${shades++}`;
  const light = dark ? `<defs><radialGradient id="${shade}"><stop offset=".25" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${color ? 0.36 : 0.14}"/></radialGradient></defs><rect x="5.5" y="5.5" width="89" height="139" rx="8" fill="url(#${shade})"/>` : '';
  const oval = `<ellipse rx="33.5" ry="63" transform="translate(50 75) rotate(27)" fill="none" stroke="${paper}" stroke-width="4.6"/>`;
  const wide = value.length > 1 && PLUS[value];
  const big = value === 'wild' ? '' : at(50, 75, wide ? 0.5 : value === 'wildcolor' ? 0.62 : TYPE[value] ? 0.64 : 0.6, flipSymbol(value, dark, { fat: wide || TYPE[value] ? 5 : 0, edge: 9, drop: 7 }));
  const small = { edge: 14, drop: 6 };
  const mark = value === 'wild' ? at(18, 21, 0.15, `<g transform="translate(-50 -75)">${fourColors(null, dark)}</g>`)
    : at(wide ? 20 : 18.5, 21, wide ? 0.165 : value === 'wildcolor' ? 0.2 : 0.18, flipSymbol(value, dark, small));
  const name = `<path d="M61 5H95V33L88 28.500Q80 27 72 25.500 62 21 61 5z" fill="${paper}"/><g transform="translate(78 17.5) rotate(-6) scale(.86)">${at(0, -4, 0.075, type('UNO', '#fff', { edge: 26, drop: 6, fat: 8 }))}${at(0, 6, 0.12, type('BOB', HEX.yellow, { edge: 22, drop: 8, fat: 8 }))}</g>`;
  return frame(fill, dark ? 'nomercy' : 'classic', `${light}${color ? '' : fourColors(chosen, dark, true)}${oval}${big}${name}${mark}<g transform="rotate(180 50 75)">${mark}</g>`);
}

/** Which deck is on the table. No Mercy cards have black borders. */
let look = 'classic';
/** Only the symbol of a card, to pop up over the pile. Empty for plain numbers. */
export function symbolSvg({ color, value, dark }) {
  const fill = value === 'skipall' && !dark ? HEX[color] ?? '#fff' : color ? HEX[color] : '#fff';
  const o = { edge: 0, drop: 0 };
  const body = PLUS[value] ? type(PLUS[value], '#fff', { ...o, fat: 6 })
    : value === 'skip' ? skip(fill, o)
    : value === 'skipall' ? (dark ? print(ROUND, fill, o) : skipAll(fill, o))
    : value === 'reverse' ? reverse(fill, o)
    : value === 'flip' ? flipMark(fill, o)
    : value === '7' || value === '0' ? type(value, fill, { ...o, fat: 4 }) : '';
  return body && `<svg viewBox="-85 -85 170 170" aria-hidden="true">${body}</svg>`;
}

export const setLook = (mode) => (look = mode);

const frame = (fill, mode, body) => {
  const [paper, rim] = mode === 'nomercy' ? [INK, '#4a4642'] : ['#fff', '#cfcac2'];
  return `<svg viewBox="0 0 100 150" aria-hidden="true"><rect x=".4" y=".4" width="99.2" height="149.2" rx="10" fill="${paper}" stroke="${rim}" stroke-width=".8"/><rect x="5.5" y="5.5" width="89" height="139" rx="6" fill="${fill}"/>${body}</svg>`;
};

export function cardSvg(card, chosen, mode = look) {
  if (card.dark || mode === 'flip') return flipCard(card, chosen);
  const mark = corner(card.value);
  // A black card in a black border needs a thin line to show its edge.
  const edge = !card.color && mode === 'nomercy' ? '<rect x="5.5" y="5.5" width="89" height="139" rx="6" fill="none" stroke="#fff" stroke-width="1"/>' : '';
  return frame(card.color ? HEX[card.color] : INK, mode, `${edge}${center(card.value, card.color, chosen)}${mark}<g transform="rotate(180 50 75)">${mark}</g>`);
}

export function backSvg(mode = look) {
  if (mode === 'flip') {
    // Flip cards have no back. This one stands for the whole deck: half light, half dark.
    return frame(HEX.red, 'nomercy', `<path d="M94.5 24V138.500Q94.500 144.500 88.500 144.500H12z" fill="${HEX.purple}"/><path d="M96 21L10 147" stroke="${INK}" stroke-width="4"/>${at(50, 62, 0.62, flipMark('#fff', { edge: 11, drop: 7 }))}<g transform="translate(50 118) rotate(-8)">${at(0, -9, 0.11, type('UNO', '#fff', { edge: 22, drop: 8, fat: 6 }))}${at(0, 8, 0.19, type('BOB', HEX.yellow, { edge: 16, drop: 10, fat: 8 }))}</g>`);
  }
  const name = `<g transform="translate(50 75) rotate(-24)">${at(-1, -20, 0.15, type('UNO', '#fff', { edge: 22, drop: 10, fat: 6 }))}${at(0, 5, 0.27, type('BOB', HEX.yellow, { edge: 16, drop: 11, fat: 8 }))}</g>`;
  if (mode !== 'nomercy') return frame(INK, mode, OVAL(HEX.red) + name);
  // An angry face looks out from the No Mercy back.
  const face = `<g transform="translate(50 75) rotate(-10)">${at(0, -8, 0.5, print('M-58-26L-8-4C-10 20-50 22-58-26zM58-26L8-4C10 20 50 22 58-26z', HEX.yellow, { edge: 10 }))}${at(0, 20, 0.5, print('M-44 16L-30-8-16 8 0-10 16 8 30-8 44 16 30 6 16 22 0 6-16 22-30 6z', '#fff', { edge: 10 }))}</g>`;
  return frame('#c4160e', mode, OVAL(INK) + face);
}

export function cardLabel(card) {
  const value = NAMES[card.value] ?? card.value;
  return card.color ? `${card.color[0].toUpperCase()}${card.color.slice(1)} ${value}` : value;
}

const FACE = ['#ff9f80', '#ffd45c', '#9bdc7c', '#7cc9f5', '#c3a4f3', '#ff9ccb', '#f3ead9', '#6fd8c2'];
const EYES = [
  'M33 42v7M67 41v8',
  'M27 45c3-7 10-7 13 0M60 45c3-7 10-7 13 0',
  'M27 40l13 6M73 40l-13 6M35 50v1M65 50v1',
  'M34 38c-9 0-9 14 0 14s9-14 0-14M66 38c-9 0-9 14 0 14s9-14 0-14M35 46v1M65 46v1',
  'M28 46h12M60 46h12',
  'M28 40l11 10M39 40 28 50M61 40l11 10M72 40 61 50',
  'M33 42v7M58 46h14',
  'M22 40h22c0 15-20 15-20 0M56 40h22c0 15-20 15-20 0M44 42h12',
];
const MOUTHS = [
  'M32 66c8 14 28 14 36 0',
  'M36 72h28',
  'M34 76c8-12 24-12 32 0',
  'M50 64c-9 0-9 16 0 16s9-16 0-16',
  'M31 65h38c-2 20-36 20-38 0',
  'M32 72c6-9 12 7 18-1s12 6 18-2',
  'M34 68c8 9 24 9 32 0M50 73c-2 14 14 14 11-2',
  'M40 74c8 3 18 0 24-8',
];
export function avatarSvg(code) {
  const [c, e, m] = code.split('-').map(Number);
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M15 6 86 4q10 1 10 11l-2 71q-1 9-10 9l-70 1q-9-1-9-10L4 16Q5 6 15 6z" fill="${FACE[c]}" stroke="${INK}" stroke-width="6"/>${stroke(EYES[e], INK, 7)}${stroke(MOUTHS[m], INK, 6)}</svg>`;
}
export const randomAvatar = () => [0, 0, 0].map(() => Math.floor(Math.random() * 8)).join('-');

const ICONS = {
  bot: 'M24 40l53-2-1 41-51 1zM50 38V22M50 18v1M39 55v5M62 54v5M41 70h19M14 54v13M87 52v13',
  friends: 'M34 22c-14 0-14 22 0 22s14-22 0-22M12 80c1-32 43-33 44-1M68 30c-11 0-11 18 0 18s11-18 0-18M68 60c12 0 20 8 20 20',
  door: 'M28 86l1-71 43-1 1 72M16 87l69-1M60 49v5',
  globe: 'M50 14C26 13 14 32 15 51c1 22 17 35 36 35 21-1 34-17 34-37C84 28 71 14 50 14M16 50h68M50 15c-22 20-21 51 1 70 20-21 20-51-1-70',
  gear: 'M50 13l7 11 13-4 2 13 13 4-5 12 8 9-10 8 1 14-14 1-5 11-11-6-12 6-6-12-14-1 1-13-10-8 8-10-4-12 13-4 2-13 13 4zM50 40c-13 0-13 20 0 20s13-20 0-20',
  help: 'M31 34c1-24 40-23 39 1-1 16-20 14-20 31M50 83v1',
  eye: 'M9 51c22-40 62-40 82 0-20 38-60 38-82 0M50 39c-15 0-15 23 0 23s15-23 0-23',
  back: 'M62 18 29 50l34 33',
  chat: 'M17 22l67-2-1 47-40 1-18 17 1-17-10-1z',
};
export const iconSvg = (name) => `<svg viewBox="0 0 100 100" aria-hidden="true">${stroke(ICONS[name], 'currentColor', 10)}</svg>`;

export const ringSvg = `<svg viewBox="0 0 200 200">${[0, 180].map((a) => `<g transform="rotate(${a} 100 100)"><path d="M22 112C16 62 48 24 92 17" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity=".55"/><path d="M80 4l16 13-14 16" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/></g>`).join('')}</svg>`;
