const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
const script = scripts.at(-1)?.[1];
assert.ok(script, 'The game must have an inline script');

function loadGame() {
  const elements = new Map();
  const element = selector => {
    if (!elements.has(selector)) {
      elements.set(selector, {
        innerHTML: '',
        textContent: '',
        classList: { toggle() {} },
        dataset: {},
        style: { setProperty() {}, removeProperty() {} },
        setAttribute() {},
        getAttribute() { return ''; }
      });
    }
    return elements.get(selector);
  };
  const document = {
    body: {},
    documentElement: { dataset: {}, removeAttribute() {} },
    querySelector: element,
    querySelectorAll: () => [],
    createTreeWalker: () => ({ nextNode: () => null }),
    addEventListener() {},
    title: ''
  };
  const context = {
    document,
    window: { scrollTo() {} },
    navigator: { language: 'pt' },
    localStorage: { getItem() { return null; }, setItem() {} },
    NodeFilter: { SHOW_TEXT: 4 },
    MutationObserver: class { observe() {} },
    matchMedia: () => ({ matches: false }),
    setTimeout: () => 1,
    clearTimeout() {},
    requestAnimationFrame: fn => fn(),
    console,
    ...require('node:timers')
  };
  context.globalThis = context;
  vm.runInNewContext(`${script}
    globalThis.api = {
      cnt, sum, win, tenpai, score, scoreMCR, finish, exhaustiveDraw, botChoose, newGame,
      setMode, getGame: () => G, getState: () => S,
      getStartRules: () => document.querySelector('#start-rules').textContent,
      setModeValue: value => { mode = value; },
      setDifficulty: value => { DIF = value; },
      setGame: value => { G = value; },
      setState: value => { S = value; },
      setRender: value => { render = value; }
    };`, context, { filename: 'index.html' });
  return context.api;
}

const counts = (api, tiles) => api.cnt(tiles);
const makePlayer = (api, tiles, extras = {}) => ({
  c: counts(api, tiles),
  melds: [],
  flowers: [],
  riichi: false,
  disc: [],
  ...extras
});

test('Riichi and MCR deals use their documented tile sets and hand sizes', () => {
  const api = loadGame();
  for (const [mode, total] of [['jp', 136], ['cn', 144]]) {
    api.setModeValue(mode);
    api.setDifficulty('d');
    api.newGame();
    const G = api.getGame();
    const inHands = G.H.reduce((n, p) => n + api.sum(p.c) + p.flowers.length, 0);
    const visibleIndicator = G.ind == null ? 0 : 1;
    assert.equal(inHands + G.wall.length + visibleIndicator, total);
    assert.equal(api.sum(G.H[0].c), 14);
    assert.deepEqual(Array.from(G.H.slice(1), p => api.sum(p.c)), [13, 13, 13]);
    if (mode === 'cn') assert.equal(G.H.reduce((n, p) => n + p.flowers.length, 0) + G.wall.filter(t => t >= 34).length, 8);
  }
});

test('complete hands, seven pairs, and tenpai are recognized without mutating tiles', () => {
  const api = loadGame();
  const hand = counts(api, [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 28, 28, 28]);
  const original = hand.slice();
  assert.equal(api.win(hand), true);
  assert.equal(api.sum(hand), 14);
  assert.deepEqual(hand, original);
  assert.equal(api.win(hand.slice(1)), false);
  const sevenPairs = counts(api, [0, 0, 2, 2, 4, 4, 9, 9, 11, 11, 18, 18, 31, 31]);
  assert.equal(api.win(sevenPairs), true);
  const waiting = counts(api, [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 28, 28]);
  assert.equal(api.tenpai(waiting), true);
  assert.deepEqual(waiting, counts(api, [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 28, 28]));
});

test('MCR rejects a 7-fan hand and accepts a hand scoring exactly 8 fan', () => {
  const api = loadGame();
  api.setModeValue('cn');
  api.setState({ k: 0, pts: [0, 0, 0, 0] });
  const underThreshold = makePlayer(api, [
    1, 2, 3, 1, 2, 3, 4, 5, 6, 5, 6, 7, 13, 13
  ]);
  assert.equal(api.scoreMCR(underThreshold, true, 0, 13), null);

  const exactThreshold = makePlayer(api, [
    1, 2, 3, 1, 2, 3, 4, 5, 6, 5, 6, 7, 13, 13
  ], { flowers: [34] });
  const result = api.scoreMCR(exactThreshold, true, 0, 13);
  assert.equal(result.han, 8);
  assert.ok(result.ys.includes('Flores e estações (1)'));
  assert.ok(result.ys.includes('Vitória por compra (1)'));
});

test('MCR high-fan patterns and ron/tsumo payments balance to zero', () => {
  const api = loadGame();
  api.setModeValue('cn');
  api.setState({ k: 0, pts: [0, 0, 0, 0], hon: 0, stk: 0 });
  api.setGame({ mode: 'cn', over: false, log: [], pq: [], wall: [], turn: 0, H: Array.from({ length: 4 }, () => makePlayer(api, [])) });
  const allGreen = makePlayer(api, [
    10, 10, 10, 11, 11, 11, 12, 12, 12, 14, 14, 14, 32, 32
  ]);
  assert.equal(api.scoreMCR(allGreen, false, 1, 32).han, 88);
  for (const from of [null, 2]) {
    api.setState({ k: 0, pts: [0, 0, 0, 0], hon: 0, stk: 0 });
    api.setGame({ mode: 'cn', over: false, log: [], pq: [], wall: [], turn: 0, H: Array.from({ length: 4 }, () => makePlayer(api, [])) });
    api.finish(1, from, { han: 8, ys: ['Teste'], fu: 0 });
    assert.equal(api.getGame().rs.d.reduce((a, b) => a + b, 0), 0);
  }
});

test('Riichi ron/tsumo payments balance and exhaustive-draw tenpai transfers conserve points', () => {
  const api = loadGame();
  api.setModeValue('jp');
  api.setRender(() => {});
  for (const from of [null, 2]) {
    api.setState({ k: 0, pts: [25000, 25000, 25000, 25000], hon: 0, stk: 0 });
    api.setGame({ mode: 'jp', over: false, log: [], H: Array.from({ length: 4 }, () => makePlayer(api, [])) });
    api.finish(1, from, { han: 2, fu: 30, ys: ['Teste'] });
    assert.equal(api.getGame().rs.d.reduce((sum, value) => sum + value, 0), 0);
  }

  const waiting = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 28, 28];
  const notWaiting = [0, 2, 4, 6, 9, 11, 13, 15, 18, 20, 22, 24, 27];
  assert.equal(api.tenpai(counts(api, waiting)), true);
  assert.equal(api.tenpai(counts(api, notWaiting)), false);
  api.setState({ k: 0, pts: [25000, 25000, 25000, 25000] });
  api.setGame({
    mode: 'jp',
    over: false,
    H: [
      makePlayer(api, waiting),
      makePlayer(api, waiting),
      makePlayer(api, notWaiting),
      makePlayer(api, notWaiting)
    ]
  });
  api.exhaustiveDraw();
  assert.deepEqual(Array.from(api.getState().pts), [26500, 26500, 23500, 23500]);
});

test('Riichi wins require a yaku, while dora alone never creates one', () => {
  const api = loadGame();
  api.setModeValue('jp');
  api.setState({ k: 0, pts: [25000, 25000, 25000, 25000] });
  api.setGame({ mode: 'jp', dora: 0, H: [] });
  const noYaku = makePlayer(api, [
    0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 31, 31
  ]);
  assert.equal(api.score(noYaku, false, 1, 31), null);
  const withYaku = makePlayer(api, [
    1, 2, 3, 10, 11, 12, 19, 20, 21, 28, 28, 31, 31, 31
  ]);
  assert.ok(api.score(withYaku, false, 1, 31));
});

test('bots discard a tile in hand and prefer genbutsu against riichi', () => {
  const api = loadGame();
  api.setModeValue('jp');
  api.setDifficulty('d');
  api.setState({ k: 0, pts: [25000, 25000, 25000, 25000] });
  const botHand = [
    0, 2, 4, 6, 9, 11, 13, 15, 18, 20, 22, 24, 27, 29
  ];
  const players = [0, 1, 2, 3].map(() => makePlayer(api, []));
  players[1] = makePlayer(api, botHand);
  for (const p of [0, 2, 3]) {
    players[p].riichi = true;
    players[p].disc = Array.from({ length: 34 }, (_, tile) => tile).filter(tile => tile !== 29);
  }
  api.setGame({ mode: 'jp', dora: 33, H: players, ind: null });
  const before = players[1].c.slice();
  const discard = api.botChoose(1);
  assert.ok(before[discard] > 0, 'Bot must only discard a held tile');
  assert.equal(players[1].c[discard], before[discard], 'Choosing a discard must not mutate the hand');
  assert.equal(discard, 27, 'With an equal-shanten safe option, bot should discard the genbutsu');
});

test('mode rules are available before play and absent from the active game layout', () => {
  const api = loadGame();
  api.setModeValue('jp');
  api.setMode();
  assert.match(api.getStartRules(), /at least one yaku|pelo menos um yaku/);
  api.setModeValue('cn');
  api.setMode();
  assert.match(api.getStartRules(), /8 fan/);
  assert.match(html, /id="v-start"[\s\S]*id="start-rules"/);
  assert.doesNotMatch(html, /<aside\b|id="rules"/);
});