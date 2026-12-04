const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/trainer.js');

function line(id, side, sans, extra) {
	return Object.assign({ id, event: side === 'w' ? 'Weens' : 'Caro', side, sans, freq: 1, gap: false, studie: '' }, extra);
}

const WHITE = line('w1', 'w', ['e4', 'e5', 'Nc3', 'Nf6', 'f4']);
const BLACK = line('b1', 'b', ['e4', 'c6', 'd4', 'd5']);
const GAP = line('b2', 'b', ['e4', 'c6', 'Nf3', 'd5', 'e5'], { gap: true });

test('drill met wit: jij speelt eerst, de tegenstander antwoordt', () => {
	const d = new T.Drill(WHITE);
	assert.equal(d.isUserTurn, true);
	assert.equal(d.playOpponent(), null, 'tegenstander speelt niet als jij aan zet bent');
	assert.deepEqual(d.tryMove('e2', 'e4'), { ok: true, legal: true, san: 'e4' });
	assert.equal(d.isUserTurn, false);
	assert.equal(d.playOpponent().san, 'e5');
	assert.equal(d.expectedSan, 'Nc3');
});

test('foute maar legale zet wordt teruggedraaid en telt één keer als fout per zet', () => {
	const d = new T.Drill(WHITE);
	const r = d.tryMove('d2', 'd4');
	assert.equal(r.ok, false);
	assert.equal(r.legal, true);
	assert.equal(r.expected, 'e4');
	assert.equal(d.ply, 0, 'de foute zet staat niet meer op het bord');
	d.tryMove('g1', 'f3');
	assert.equal(d.wrongHere, 2);
	assert.deepEqual(d.mistakes, [0]);
	assert.equal(d.tryMove('e2', 'e4').ok, true);
	assert.equal(d.wrongHere, 0);
});

test('illegale zet telt niet als fout', () => {
	const d = new T.Drill(WHITE);
	assert.deepEqual(d.tryMove('e2', 'e5'), { ok: false, legal: false });
	assert.deepEqual(d.mistakes, []);
});

test('drill met zwart: de tegenstander begint en de lijn eindigt na jouw zet', () => {
	const d = new T.Drill(BLACK);
	assert.equal(d.isUserTurn, false);
	d.playOpponent();
	assert.equal(d.tryMove('c7', 'c6').ok, true);
	d.playOpponent();
	assert.equal(d.tryMove('d7', 'd5').ok, true);
	assert.equal(d.done, true);
});

test('Toon zet geeft van/naar en telt als fout', () => {
	const d = new T.Drill(WHITE);
	assert.deepEqual(d.reveal(), { from: 'e2', to: 'e4', san: 'e4' });
	assert.deepEqual(d.mistakes, [0]);
});

test('resultaten: foutloos, met fouten en geschiedenis van maximaal 10', () => {
	const p = T.emptyProgress();
	T.recordResult(p, 'w1', [], 1);
	T.recordResult(p, 'w1', [2, 4], 2);
	const s = p.lines.w1;
	assert.equal(s.attempts, 2);
	assert.equal(s.clean, 1);
	assert.deepEqual(s.history, [1, 0]);
	assert.deepEqual(s.errorsByPly, { 2: 1, 4: 1 });
	assert.equal(T.errorRate(s), 0.5);
	for (let i = 0; i < 12; i++) T.recordResult(p, 'w1', [], 3);
	assert.equal(s.history.length, T.HISTORY_LEN);
	assert.equal(T.errorRate(s), 0);
});

test('pool: filter op kleur, opening, uitgesloten lijnen en gaten', () => {
	const lines = [WHITE, BLACK, GAP];
	const p = T.emptyProgress();
	assert.deepEqual(T.buildPool(lines, { side: 'w' }, p).pool.map(l => l.id), ['w1']);
	assert.deepEqual(T.buildPool(lines, { side: 'both' }, p).pool.map(l => l.id), ['w1', 'b1']);
	assert.deepEqual(T.buildPool(lines, { side: 'both', includeGaps: true }, p).pool.map(l => l.id), ['w1', 'b1', 'b2']);
	assert.deepEqual(T.buildPool(lines, { side: 'both', events: ['Caro'] }, p).pool.map(l => l.id), ['b1']);
	assert.deepEqual(T.buildPool(lines, { side: 'both', excluded: ['w1'] }, p).pool.map(l => l.id), ['b1']);
});

test('oefensets: gemist, zwakste en nieuw, met terugval op alles', () => {
	const lines = [WHITE, BLACK];
	const p = T.emptyProgress();
	let r = T.buildPool(lines, { side: 'both', set: 'missed' }, p);
	assert.equal(r.fallback, true);
	assert.equal(r.pool.length, 2);

	p.lastMissed = ['b1'];
	assert.deepEqual(T.buildPool(lines, { side: 'both', set: 'missed' }, p).pool.map(l => l.id), ['b1']);

	T.recordResult(p, 'w1', [1], 1);
	T.recordResult(p, 'b1', [], 1);
	assert.deepEqual(T.buildPool(lines, { side: 'both', set: 'weakest' }, p).pool.map(l => l.id), ['w1']);

	const fresh = T.emptyProgress();
	T.recordResult(fresh, 'w1', [], 1);
	assert.deepEqual(T.buildPool(lines, { side: 'both', set: 'new' }, fresh).pool.map(l => l.id), ['b1']);
});

test('keuze is gewogen: zwakke en vaak gespeelde lijnen komen vaker', () => {
	const p = T.emptyProgress();
	const strong = line('s', 'w', ['e4'], { freq: 5 });
	const weak = line('z', 'w', ['d4'], { freq: 5 });
	T.recordResult(p, 's', [], 1);
	T.recordResult(p, 'z', [0], 1);
	assert.equal(T.lineWeight(strong, p), 5);
	assert.equal(T.lineWeight(weak, p), 25);
	assert.equal(T.lineWeight(line('n', 'w', ['c4'], { freq: 5 }), p), 10, 'nooit geoefend telt dubbel');

	// rng net onder de grens kiest de eerste, erboven de tweede
	assert.equal(T.pickLine([strong, weak], p, () => 4.9 / 30).id, 's');
	assert.equal(T.pickLine([strong, weak], p, () => 5.1 / 30).id, 'z');
	// de vorige lijn wordt vermeden als er een alternatief is
	assert.equal(T.pickLine([strong, weak], p, () => 0, 's').id, 'z');
	assert.equal(T.pickLine([strong], p, () => 0, 's').id, 's');
});
