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
