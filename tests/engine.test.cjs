const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');

test('info-regels van Stockfish worden gelezen', () => {
	const i = E.parseInfo('info depth 14 seldepth 20 multipv 2 score cp -35 nodes 12345 nps 1000 time 12 pv e7e6 g1f3 g8f6');
	assert.deepEqual(i, { depth: 14, multipv: 2, score: { cp: -35 }, pv: ['e7e6', 'g1f3', 'g8f6'] });
	assert.deepEqual(E.parseInfo('info depth 9 score mate 3 pv d1h5').score, { mate: 3 });
	// Zonder multipv = lijn 1; grenzen en regels zonder pv tellen niet.
	assert.equal(E.parseInfo('info depth 5 score cp 10 pv e2e4').multipv, 1);
	assert.equal(E.parseInfo('info depth 5 score cp 10 lowerbound pv e2e4'), null);
	assert.equal(E.parseInfo('info string NNUE evaluation enabled'), null);
	assert.equal(E.parseInfo('bestmove e2e4 ponder e7e5'), null);
});

test('scores worden omgezet naar het standpunt van wit en van jouw kleur', () => {
	// Zwart aan zet en zwart staat +0,35 -> voor wit is dat -0,35.
	assert.deepEqual(E.toWhite({ cp: 35 }, 'b'), { cp: -35 });
	assert.deepEqual(E.toWhite({ cp: 35 }, 'w'), { cp: 35 });
	assert.deepEqual(E.toWhite({ mate: 2 }, 'b'), { mate: -2 });
	assert.equal(E.pawns({ cp: -35 }, 'b'), 0.35);
	assert.equal(E.pawns({ cp: -35 }, 'w'), -0.35);
	assert.equal(E.pawns({ mate: -2 }, 'b'), E.MATE);
});

test('scores en verschillen worden in woorden gezet', () => {
	assert.equal(E.formatScore({ cp: 35 }, 'w'), '+0,35');
	assert.equal(E.formatScore({ cp: 35 }, 'b'), '−0,35');
	assert.equal(E.formatScore({ cp: 0 }, 'w'), '±0,00');
	assert.equal(E.formatScore({ mate: -3 }, 'b'), 'mat in 3');
	assert.equal(E.formatScore({ mate: 2 }, 'b'), 'mat tegen jou in 2');
	assert.equal(E.describe(0.1), 'ongeveer gelijk');
	assert.equal(E.describe(-0.5), 'klein voordeel voor de tegenstander');
	assert.equal(E.describe(1.2), 'duidelijk voordeel voor jou');
	assert.equal(E.describe(3), 'winnend voor jou');
	assert.equal(E.describeDelta(-0.1), 'geen echt verschil');
	assert.equal(E.describeDelta(0.7), 'merkbaar verschil');
	assert.equal(E.barPercent(0), 50);
	assert.ok(E.barPercent(2) > 50 && E.barPercent(-2) < 50);
});
