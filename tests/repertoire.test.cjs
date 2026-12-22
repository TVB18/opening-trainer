const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/repertoire.js');

const SAMPLE = `[Event "Caro-Kann"]
[Site "Chessly: Caro-Kann Defense"]
[White "Repertoire"]
[Black "Ik"]
[Result "*"]
[ChesslyStudie "3.1 The Early Sidelines"]
[Frequentie "13.9%"]

1. e4 c6 2. Nf3 d5 3. exd5 cxd5 4. d4 { Via een andere zetvolgorde. } 4... Nf6 *

[Event "Caro-Kann"]
[White "Repertoire"]
[Black "Ik"]
[Result "*"]
[ChesslyStudie "-"]
[Frequentie "5,9%"]
[Gat "ja"]

1. e4 c6 2. Nf3 d5 3. e5 { Niet in de cursus. } *

[Event "Weense opening"]
[White "Ik"]
[Black "Repertoire"]
[Result "*"]

1.e4 e5 2.Nc3 Nf6! 3.f4 *
`;

test('leest lijnen, kant, studie, frequentie en gaten', () => {
	const { lines, errors } = R.parsePgn(SAMPLE, 'test.pgn');
	assert.deepEqual(errors, []);
	assert.equal(lines.length, 3);
	const [a, b, c] = lines;
	assert.equal(a.side, 'b');
	assert.equal(a.event, 'Caro-Kann');
	assert.equal(a.studie, '3.1 The Early Sidelines');
	assert.equal(a.freq, 13.9);
	assert.deepEqual(a.sans, ['e4', 'c6', 'Nf3', 'd5', 'exd5', 'cxd5', 'd4', 'Nf6']);
	assert.equal(b.freq, 5.9);
	assert.equal(b.gap, true);
	assert.equal(b.studie, '');
	assert.equal(c.side, 'w');
	assert.equal(c.freq, 1, 'ontbrekende frequentie wordt 1');
	assert.deepEqual(c.sans, ['e4', 'e5', 'Nc3', 'Nf6', 'f4'], 'zetnummers zonder spatie en !-tekens worden goed gelezen');
});

test('meldt een illegale zet en slaat die lijn over', () => {
	const { lines, errors } = R.parsePgn('[Event "X"]\n\n1. e4 e5 2. Ke3 *\n', 'fout.pgn');
	assert.equal(lines.length, 0);
	assert.equal(errors.length, 1);
	assert.match(errors[0], /fout\.pgn.*zet 3 "Ke3"/);
});

test('uitleg wordt per positie bewaard en gedeeld tussen lijnen', () => {
	const { lines } = R.parsePgn(SAMPLE, 'test.pgn');
	const notes = R.collectNotes(lines);
	assert.equal(notes['e4 c6 Nf3 d5 exd5 cxd5 d4'], 'Via een andere zetvolgorde.');
	assert.equal(notes['e4 c6 Nf3 d5 e5'], 'Niet in de cursus.');

	// Uitleg bij een gedeelde zet komt in beide Caro-lijnen terecht.
	notes['e4 c6 Nf3'] = 'Twee paarden-idee';
	const out = R.toPgn(lines.slice(0, 2), notes);
	assert.equal((out.match(/Twee paarden-idee/g) || []).length, 2);
});

test('wegschrijven en opnieuw inlezen geeft hetzelfde repertoire', () => {
	const { lines } = R.parsePgn(SAMPLE, 'test.pgn');
	const notes = R.collectNotes(lines);
	notes['e4'] = 'Centrum {met accolades}';
	const again = R.parsePgn(R.toPgn(lines, notes), 'test.pgn');
	assert.deepEqual(again.errors, []);
	assert.deepEqual(again.lines.map(l => l.sans), lines.map(l => l.sans));
	assert.deepEqual(again.lines.map(l => l.headers), lines.map(l => l.headers));
	assert.equal(R.collectNotes(again.lines)['e4'], 'Centrum met accolades');
});

test('na commentaar bij een witte zet krijgt zwart een zetnummer met ...', () => {
	const { lines } = R.parsePgn(SAMPLE, 'test.pgn');
	const out = R.lineToPgn(lines[0], R.collectNotes(lines));
	assert.match(out, /4\. d4 \{ Via een andere zetvolgorde\. \} 4\.\.\. Nf6 \*/);
});

test('hints staan als [%hint ...] in het commentaar, los van de uitleg', () => {
	const pgn = '[Event "T"]\n[White "Ik"]\n\n1. e4 { [%hint Neem het centrum.] Centrum } e5 2. Nf3 { [%hint  De pion op e5   hangt. ] } Nc6 *';
	const { lines, errors } = R.parsePgn(pgn, 't.pgn');
	assert.deepEqual(errors, []);
	assert.deepEqual(lines[0].comments, { 0: 'Centrum' });
	const hints = R.collectHints(lines);
	assert.equal(hints['e4'], 'Neem het centrum.');
	assert.equal(hints['e4 e5 Nf3'], 'De pion op e5 hangt.');
	assert.equal(R.collectNotes(lines)['e4 e5 Nf3'], undefined);
});

test('hints blijven bewaard bij wegschrijven en worden gedeeld tussen lijnen', () => {
	const { lines } = R.parsePgn(SAMPLE, 'test.pgn');
	const notes = R.collectNotes(lines);
	const hints = { 'e4 c6 Nf3 d5 exd5 cxd5 d4': 'Zoek de [ontwikkelingszet].' };
	const out = R.toPgn(lines, notes, hints);
	assert.match(out, /4\. d4 \{ \[%hint Zoek de ontwikkelingszet\.\] Via een andere zetvolgorde\. \} 4\.\.\. Nf6/);
	const again = R.parsePgn(out, 'test.pgn');
	assert.equal(R.collectHints(again.lines)['e4 c6 Nf3 d5 exd5 cxd5 d4'], 'Zoek de ontwikkelingszet.');
	assert.equal(R.collectNotes(again.lines)['e4 c6 Nf3 d5 exd5 cxd5 d4'], 'Via een andere zetvolgorde.');
	// Zonder hints-map (oude aanroep) verandert er niets aan de uitvoer.
	assert.equal(R.toPgn(lines, notes), R.toPgn(lines, notes, {}));
});

test('hoofdstuk en transpositie worden ingelezen en blijven bewaard', () => {
	const pgn = `[Event "Queen's Gambit Declined"]
[White "Repertoire"]
[Black "Ik"]
[Result "*"]
[ChesslyStudie "4.1 The Catalan"]
[Frequentie "1.2%"]
[ChesslyHoofdstuk "4 White ONLY Plays Nf3"]
[Transpositie "ja"]
[TranspositieVan "6.1 The 2. Nf3 London"]
[TranspositieZet "3.c4"]

1. d4 d5 2. Nf3 e6 3. c4 a6 4. g3 dxc4 *
`;
	const { lines, errors } = R.parsePgn(pgn, 'test.pgn');
	assert.deepEqual(errors, []);
	const l = lines[0];
	assert.equal(l.hoofdstuk, '4 White ONLY Plays Nf3');
	assert.equal(l.transpose, true);
	assert.equal(l.transposeFrom, '6.1 The 2. Nf3 London');
	assert.equal(l.transposeMove, '3.c4');
	assert.match(R.toPgn(lines, {}, {}), /\[TranspositieZet "3\.c4"\]/);
	// Gewone lijnen hebben geen transpositie.
	assert.equal(R.parsePgn(SAMPLE, 't').lines[0].transpose, false);
});

test('uitleg en hint bij een gedeelde zet gelden voor alle lijnen met dezelfde zetten ervoor', () => {
	const game = moves => `[Event "T"]\n[White "Repertoire"]\n[Black "Ik"]\n\n${moves} *\n`;
	const { lines } = R.parsePgn([
		game('1. d4 d5 2. c4 e6 3. Nc3 a6 4. Nf3'),
		game('1. d4 d5 2. c4 e6 3. Nc3 a6 4. cxd5 exd5'),
		game('1. d4 d5 2. c4 e6 3. Nf3 a6'),
		game('1. d4 d5 2. Nf3 e6 3. c4 a6 4. Nc3')
	].join('\n'), 't.pgn');
	const key = 'd4 d5 c4 e6 Nc3 a6';
	const out = R.parsePgn(R.toPgn(lines, { [key]: 'Uitleg' }, { [key]: 'Hint' }), 't.pgn').lines;
	assert.deepStrictEqual(out.map(l => l.comments[5] || ''), ['Uitleg', 'Uitleg', '', '']);
	assert.deepStrictEqual(out.map(l => l.hints[5] || ''), ['Hint', 'Hint', '', '']);
});

test('pijlen en velden worden gelezen, bewaard en niet als uitleg getoond', () => {
	const pgn = '[Event "X"]\n[White "Ik"]\n\n1. e4 { [%hint Centrum] [%cal Ge2e4, Rd1h5][%csl Ye5] Mijn uitleg } e5\n2. Nf3 {\n[%cal Bf3e5]\n} *\n';
	const { lines, errors } = R.parsePgn(pgn, 't.pgn');
	assert.deepEqual(errors, []);
	assert.equal(lines.length, 1, 'een pijlregel is geen nieuwe partij');
	const read = ls => [R.collectNotes(ls), R.collectHints(ls), R.collectShapes(ls)];
	const [notes, hints, shapes] = read(lines);
	assert.deepEqual(notes, { e4: 'Mijn uitleg' });
	assert.deepEqual(hints, { e4: 'Centrum' });
	assert.deepEqual(shapes, {
		'e4': [{ from: 'e2', to: 'e4', color: 'green' }, { from: 'd1', to: 'h5', color: 'red' }, { from: 'e5', to: 'e5', color: 'yellow' }],
		'e4 e5 Nf3': [{ from: 'f3', to: 'e5', color: 'blue' }]
	});
	const out = R.toPgn(lines, notes, hints, shapes);
	assert.match(out, /\{ \[%hint Centrum\] \[%cal Ge2e4,Rd1h5\] \[%csl Ye5\] Mijn uitleg \} 1\.\.\. e5/);
	assert.deepEqual(read(R.parsePgn(out, 't.pgn').lines), [notes, hints, shapes]);
});

test('een tekening geldt voor alle lijnen met dezelfde zetten; onbekende codes blijven staan', () => {
	const { lines } = R.parsePgn('[Event "X"]\n\n1. e4 { [%csl Ge4] } e5 *\n\n[Event "X"]\n\n1. e4 { [%csl Re4,Gd4] [%cal Xe2e4] } c5 *\n', 't.pgn');
	const shapes = R.collectShapes(lines);
	assert.equal(R.shapeTags(shapes.e4), '[%csl Gd4,Ge4]', 'zelfde veld: de eerste lijn telt');
	assert.equal(R.collectNotes(lines).e4, '[%cal Xe2e4]');
	assert.equal((R.toPgn(lines, {}, {}, shapes).match(/\[%csl Gd4,Ge4\]/g) || []).length, 2);
	assert.ok(!R.toPgn(lines, {}, {}, { e4: [] }).includes('%'), 'lege tekening schrijft niets');
});

test('vergelijkbare uitleg: zelfde stelling eerst, dan zelfde zet, zonder dubbels', () => {
	const game = (ev, moves) => `[Event "${ev}"]\n[Black "Ik"]\n\n${moves} *\n`;
	const { lines, errors } = R.parsePgn([
		game('A', '1. d4 d5 2. c4 e6 3. Nc3 Nf6'),
		game('A', '1. c4 e6 2. Nc3 d5 3. d4 Nf6'),
		game('A', '1. d4 d5 2. Nf3 Nf6'),
		game('A', '1. d4 d5 2. e3 Nf6'),
		game('B', '1. e4 Nf6 2. e5 Nd5')
	].join('\n'), 't.pgn');
	assert.deepEqual(errors, []);
	const index = R.indexMoves(lines);
	const me = 'd4 d5 c4 e6 Nc3 Nf6';
	const notes = {
		'e4 Nf6': 'Valt e4 aan.',
		'd4 d5 Nf3 Nf6': 'Ontwikkelt.',
		'd4 d5 e3 Nf6': 'ontwikkelt. ',
		'c4 e6 Nc3 d5 d4 Nf6': 'Dekt  het centrum één keer.',
		'd4 d5': 'Neemt het centrum.',
		'pad dat niet bestaat': 'weg'
	};
	const brief = l => l.map(s => [s.kind, s.key, s.count]);
	assert.deepEqual(brief(R.similarNotes(index, notes, me, 'A')), [
		['position', 'c4 e6 Nc3 d5 d4 Nf6', 1],
		['opening', 'd4 d5 Nf3 Nf6', 2],
		['move', 'e4 Nf6', 1]
	]);
	assert.deepEqual(brief(R.similarNotes(index, notes, me, 'A', 'CENTRUM')), [
		['position', 'c4 e6 Nc3 d5 d4 Nf6', 1],
		['search', 'd4 d5', 1]
	]);
	assert.equal(R.similarNotes(index, notes, me, 'A', 'een keer').length, 1, 'accenten tellen niet');
	assert.ok(!R.similarNotes(index, { ...notes, [me]: 'Ontwikkelt.' }, me, 'A').some(s => s.kind === 'opening'), 'eigen tekst niet nog eens');
});

test('mergeText: eigen wijziging, wijziging in het bestand of allebei', () => {
	const m = R.mergeText;
	assert.deepEqual(m('oud', 'mijn', 'oud'), { value: 'mijn', conflict: false });
	assert.deepEqual(m('oud', 'oud', 'nieuw'), { value: 'nieuw', conflict: false }, 'niet gewijzigd: tekst uit het bestand');
	assert.deepEqual(m('oud', 'mijn', 'nieuw'), { value: 'mijn', conflict: true });
	assert.deepEqual(m('oud', 'zelfde', 'zelfde'), { value: 'zelfde', conflict: false });
	assert.deepEqual(m('oud', '', 'oud'), { value: '', conflict: false }, 'gewist');
	assert.deepEqual(m(undefined, 'mijn', undefined), { value: 'mijn', conflict: false });
	assert.deepEqual(m('a\nb', 'mijn', 'a b'), { value: 'mijn', conflict: false }, 'regeleinden tellen niet');
});
