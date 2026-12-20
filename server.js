const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PAGE = path.join(__dirname, 'public', 'index.html');
const rooms = new Map();
const rank = c => c % 13, suit = c => Math.floor(c / 13);

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function isMeld(m) {
  if (m.length < 3) return false;
  if (m.every(c => rank(c) === rank(m[0]))) return true;
  const r = m.map(rank).sort((a, b) => a - b);
  return m.every(c => suit(c) === suit(m[0])) && r.every((v, i) => !i || v === r[i - 1] + 1);
}
function isGin([first, ...rest]) {
  if (first === undefined) return true;
  for (let mask = 0; mask < 1 << rest.length; mask++) {
    const meld = [first], others = [];
    rest.forEach((c, i) => ((mask >> i) & 1 ? meld : others).push(c));
    if (isMeld(meld) && isGin(others)) return true;
  }
  return false;
}
function deal(g) {
  const d = shuffle([...Array(52).keys()]);
  g.round++;
  g.hands = [d.splice(0, 7), d.splice(0, 7)];
  g.pile = [d.pop()];
  g.stock = d;
  g.turn = g.round % 2;
  g.drew = null;
  g.winner = null;
}
function move(g, seat, { type, card, gin }) {
  if (type === 'next' && g.winner !== null) return deal(g);
  if (g.winner !== null || seat !== g.turn) return;
  const hand = g.hands[seat];
  if ((type === 'deck' || type === 'pile') && !g.drew) {
    if (type === 'deck' && !g.stock.length) { const top = g.pile.pop(); g.stock = shuffle(g.pile); g.pile = [top]; }
    const c = type === 'deck' ? g.stock.pop() : g.pile.pop();
    if (c === undefined) return;
    hand.push(c);
    g.drew = { c, type };
  } else if (type === 'discard' && g.drew && hand.includes(card)) {
    if (g.drew.type === 'pile' && g.drew.c === card) return;
    const left = hand.filter(c => c !== card);
    if (gin && !isGin(left)) return;
    g.hands[seat] = left;
    g.pile.push(card);
    g.drew = null;
    if (gin) { g.winner = seat; g.wins[seat]++; } else g.turn = 1 - seat;
  }
}
// Each player only ever receives their own cards.
function view(g, seat) {
  if (g.players.length < 2) return { waiting: true };
  const mine = g.turn === seat && g.winner === null;
  const hand = g.hands[seat];
  return {
    hand, mine, wins: [g.wins[seat], g.wins[1 - seat]],
    top: g.pile.at(-1) ?? null,
    other: g.winner === null ? null : g.hands[1 - seat],
    result: g.winner === null ? null : g.winner === seat ? 'You win with gin!' : 'Your opponent got gin.',
    drew: mine ? g.drew : null,
    ginCards: mine && g.drew ? hand.filter(x => isGin(hand.filter(c => c !== x))) : []
  };
}
function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
http.createServer((req, res) => {
  if (req.method === 'GET' && new URL(req.url, 'http://x').pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(PAGE).pipe(res);
  }
  if (req.method !== 'POST' || req.url !== '/api') return send(res, 404, { error: 'Not found' });
  let body = '';
  req.on('data', d => { body += d; if (body.length > 1000) req.destroy(); });
  req.on('end', () => {
    try {
      const m = JSON.parse(body);
      if (typeof m.room !== 'string' || typeof m.id !== 'string') throw new Error();
      let g = rooms.get(m.room);
      if (!g) {
        if (rooms.size >= 500) rooms.delete(rooms.keys().next().value);
        rooms.set(m.room, (g = { players: [], wins: [0, 0], round: 0 }));
      }
      if (!g.players.includes(m.id) && g.players.length < 2) {
        g.players.push(m.id);
        if (g.players.length === 2) deal(g);
      }
      const seat = g.players.indexOf(m.id);
      if (seat < 0) return send(res, 403, { error: 'This table is full.' });
      if (m.type && g.players.length === 2) move(g, seat, m);
      send(res, 200, view(g, seat));
    } catch { send(res, 400, { error: 'Bad request' }); }
  });
}).listen(process.env.PORT || 3000, () => console.log('Gin is running on port ' + (process.env.PORT || 3000)));
