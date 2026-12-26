const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../js/finder.js');
const T = require('../js/trainer.js');

const line = (event, hoofdstuk, studie, moves, extra) =>
	Object.assign({ id: event + '|' + moves, event, side: 'b', hoofdstuk, studie, sans: moves.split(' '), freq: 1, gap: false }, extra);
const QGD = "Queen's Gambit Declined";
const cat1 = line(QGD, '4 White ONLY Plays Nf3', '4.1 The Catalan', 'd4 d5 c4 e6 Nf3 Nf6 g3 dxc4 Ne5');
const cat2 = line(QGD, '4 White ONLY Plays Nf3', '4.1 The Catalan', 'd4 d5 c4 e6 Nf3 Nf6 g3 dxc4 Bg2');
const eng = line(QGD, '9 The English Opening (Part 2)', '9.1 White Plays Nf3 and Bg2', 'c4 e6 Nf3 d5 g3');
const reti = line(QGD, '11 White Plays The Reti (1.Nf3)', '11.1 Reverse London', 'Nf3 d5 g3 Bf5 O-O');
const two = line('Caro-Kann', '1 Advance / 3 Exchange', '1.1 4. c3 The Good French / 3.1 The Early Sidelines', 'e4 c6 d4 d5 e5');
const none = line('Caro-Kann', '', '', 'e4 c6 Nf3 d5 exd5+', { gap: true });
const ALL = [cat1, cat2, eng, reti, two, none];
const find = q => F.uniqueLines(F.search(ALL, q));

test('zoeken op naam: woorden in om het even welke volgorde, zonder accenten of apostrof', () => {
	assert.deepEqual(find('catalan'), [cat1, cat2]);
	assert.deepEqual(find('  CÁTALAN queens '), [cat1, cat2]);
	assert.deepEqual(find('caro kann'), [two, none]);
	assert.deepEqual(find('bestaat-niet'), []);
	assert.equal(find('').length, ALL.length);
});

test('zoeken op nummer: 1.1 is niet 11.1, en 1 is alleen hoofdstuk 1', () => {
	assert.deepEqual(find('1.1'), [two]);
	assert.deepEqual(find('11.1'), [reti]);
	assert.deepEqual(find('9'), [eng]);
	assert.deepEqual(find('9.'), [eng]);
	assert.deepEqual(find('1'), [two]);
});

test('zetten vanaf het begin, met en zonder nummers', () => {
	for (const q of ['1.c4 e6 2.Nf3', '1. c4 e6 2. Nf3', 'c4 e6 Nf3', 'c4 e6 nf3 ', '1.c4', '1. c4 e6 2.']) assert.deepEqual(find(q), [eng], q);
	assert.deepEqual(find('e4 c6 Nf3 d5 exd5'), [none]);
	assert.deepEqual(find('Nf3 d5 g3 Bf5 0-0'), [reti]);
});

test('een zet die nog niet af is, telt al mee', () => {
	assert.deepEqual(find('c4 e6 N'), [eng]);
	assert.deepEqual(find('d4 d5 c4 e6 Nf3 Nf6 g3 dxc4 B'), [cat2]);
	assert.deepEqual(find('1.c'), [eng]);
});

test('zet met nummer, losse zet, en reeks midden in de lijn', () => {
	assert.deepEqual(find('4...dxc4'), [cat1, cat2]);
	assert.deepEqual(find('3...dxc4'), []);
	assert.deepEqual(find('Ne5'), [cat1]);
	assert.deepEqual(find('dxc4 Bg2'), [cat2]);
	assert.deepEqual(find('1.d4 5.Bg2'), [cat2]);
});

test('combinatie van naam en zet', () => {
	assert.deepEqual(find('catalan Ne5'), [cat1]);
	assert.deepEqual(find('Ne5 catalan'), [cat1]);
	assert.deepEqual(find('english Ne5'), []);
});

test('een lijn van twee studies staat bij beide, en bij zoeken alleen bij de juiste', () => {
	assert.deepEqual(F.search([two], '').map(e => e.study.code), ['1.1', '3.1']);
	assert.deepEqual(F.search([two], 'sidelines').map(e => e.study.code), ['3.1']);
	assert.equal(F.uniqueLines(F.search([two], '')).length, 1);
});

test('groeperen: op nummer, zonder studie achteraan', () => {
	const g = F.group(F.search([reti, eng, cat1, cat2, none, two], ''));
	assert.deepEqual(g.map(e => e.event), [QGD, 'Caro-Kann']);
	assert.deepEqual(g[0].chapters.map(c => c.nr), ['4', '9', '11']);
	assert.deepEqual(g[1].chapters.map(c => c.nr), ['1', '3', '']);
	assert.deepEqual(g[0].chapters[0].studies[0].lines, [cat1, cat2]);
	assert.equal(g[1].chapters[1].title, 'Exchange');
});

test('gemeenschappelijke beginzetten laten elke lijn een eigen zet', () => {
	assert.equal(F.commonPlies([cat1, cat2]), 8);
	assert.equal(F.commonPlies([cat1]), 0);
	const short = { sans: cat1.sans.slice(0, 5) };
	assert.equal(F.commonPlies([cat1, short]), 4);
});

test('alleen deze oefenen gaat voor op kleur, openingen en vinkjes; gaten blijven weg', () => {
	const settings = { side: 'w', events: ['Vienna'], excluded: [eng.id], includeGaps: false, set: 'all', focus: { ids: [eng.id, none.id], label: 'x' } };
	assert.deepEqual(T.buildPool(ALL, settings, T.emptyProgress()).pool, [eng]);
	assert.deepEqual(T.buildPool(ALL, { ...settings, includeGaps: true }, T.emptyProgress()).pool, [eng, none]);
	assert.deepEqual(T.buildPool(ALL, { ...settings, focus: null }, T.emptyProgress()).pool, []);
});
