const test = require('node:test');
const assert = require('node:assert/strict');
const { Board } = require('../js/board.js');

test('dezelfde pijl nog eens tekenen wist hem, een andere kleur vervangt hem', () => {
	const arrow = { from: 'g1', to: 'f3', color: 'green' };
	const circle = { from: 'f3', to: 'f3', color: 'green' };
	let shapes = Board.toggleShape(Board.toggleShape([], arrow), circle);
	assert.equal(shapes.length, 2);
	shapes = Board.toggleShape(shapes, { ...arrow, color: 'red' });
	assert.deepEqual(shapes, [circle, { ...arrow, color: 'red' }]);
	assert.deepEqual(Board.toggleShape(shapes, { ...arrow, color: 'red' }), [circle]);
});

test('kleur van een tekening volgt de ingedrukte toetsen', () => {
	assert.equal(Board.shapeColor({}), 'green');
	assert.equal(Board.shapeColor({ shiftKey: true }), 'red');
	assert.equal(Board.shapeColor({ ctrlKey: true }), 'red');
	assert.equal(Board.shapeColor({ altKey: true }), 'blue');
	assert.equal(Board.shapeColor({ shiftKey: true, altKey: true }), 'yellow');
});

test('verschillen tussen twee stellingen: ander stuk, extra stuk en leeg veld', () => {
	const w = type => ({ type, color: 'w' }), b = type => ({ type, color: 'b' });
	const one = { e4: w('p'), f3: w('n'), c6: b('p'), a1: w('r') };
	const two = { e4: w('p'), g1: w('n'), c6: b('n'), a1: b('r') };
	assert.deepEqual(Board.diffSquares(one, two), ['a1', 'c6', 'f3', 'g1']);
	assert.deepEqual(Board.diffSquares(one, { ...one }), []);
});
