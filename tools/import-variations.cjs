// Neemt zelf genoteerde varianten uit een Obsidian-notitie over in een repertoire-PGN.
//
//   node tools/import-variations.cjs <notitie.md> <repertoire.pgn> "<Event>"            (proefdraaien)
//   node tools/import-variations.cjs <notitie.md> <repertoire.pgn> "<Event>" --write    (opslaan)
//
// Vorm van de notitie:
//   # Chapter 1: Naam   /   ## Study 2: Naam   /   ### Variation 3:   /   1. d4 d5 2. c4 e6 ...
// Met --recalc krijgen ook de bestaande lijnen van deze opening een nieuw percentage.
// Met --zonder-laatste=8.1/4,11.1/4 (studie/variatie) valt de laatste zet van die varianten weg,
// bv. als die botst met je antwoord in dezelfde stelling elders.
// Lege varianten worden overgeslagen; opnieuw draaien voegt alleen toe wat nieuw is.
// - Kortere lijnen die volledig in een nieuwe variant zitten, worden vervangen.
// - Uitleg, hints en pijlen hangen aan het pad van zetten en komen dus ook in de nieuwe lijnen.
// - Frequentie: Lichess-cijfers uit local/crawl/cache.json waar die er zijn, anders gelijk verdeeld.
// - Schrijft niets bij een illegale zet of bij twee verschillende eigen antwoorden in één stelling.
const fs = require('fs');
const path = require('path');
const R = require('../js/repertoire.js');
const { Chess } = require('../vendor/chess.js');

const args = process.argv.slice(2);
const write = args.includes('--write');
const recalc = args.includes('--recalc');
const cut = ((args.find(a => a.startsWith('--zonder-laatste=')) || '').split('=')[1] || '').split(',').filter(Boolean);
const [mdFile, pgnFile, event] = args.filter(a => !a.startsWith('--'));
if (!event) { console.error('Gebruik: node tools/import-variations.cjs <notitie.md> <repertoire.pgn> "<Event>" [--recalc] [--write]'); process.exit(1); }

const key = sans => sans.join(' ');
const startsWith = (long, short) => (key(long) + ' ').startsWith(key(short) + ' ');
const posKey = fen => fen.split(' ').slice(0, 3).join(' ');   // zonder en-passantvak en tellers
const problems = [];

// ------------------------------------------------------------------ 1) Notitie lezen
const variations = [];
const at = { ch: null, st: null, v: null };
fs.readFileSync(mdFile, 'utf8').split(/\r?\n/).forEach((raw, i) => {
	const line = raw.replace(/\\/g, '').trim();
	let m;
	if ((m = line.match(/^# Chapter (\d+):\s*(.*)/))) { at.ch = m; at.st = at.v = null; }
	else if ((m = line.match(/^## Study (\d+):\s*(.*)/))) { at.st = m; at.v = null; }
	else if ((m = line.match(/^### Variation (\d+)/))) at.v = m;
	else if (/^1\.\s*\S/.test(line)) {
		const where = `regel ${i + 1}`;
		if (!at.ch || !at.st || !at.v) { problems.push(`${where}: zetten zonder Chapter/Study/Variation erboven`); return; }
		const code = `${at.ch[1]}.${at.st[1]}`;
		const id = `${code} variatie ${at.v[1]}`;
		const chess = new Chess();
		const sans = [];
		for (const san of R.parseMoveText(line).sans) {
			const mv = chess.move(san);
			if (!mv) { problems.push(`${id} (${where}): zet ${Math.floor(sans.length / 2) + 1} "${san}" is niet legaal`); return; }
			sans.push(mv.san);
		}
		if (cut.includes(`${code}/${at.v[1]}`)) sans.pop();
		variations.push({ id, sans, studie: `${code} ${at.st[2]}`, hoofdstuk: `${at.ch[1]} ${at.ch[2]}` });
	} else if (line && !line.startsWith('#')) problems.push(`regel ${i + 1}: niet herkend: ${line.slice(0, 60)}`);
});

// ------------------------------------------------------------------ 2) Samenvoegen
const text = fs.readFileSync(pgnFile, 'utf8');
const parsed = R.parsePgn(text, path.basename(pgnFile));
problems.push(...parsed.errors);
const notes = R.collectNotes(parsed.lines), hints = R.collectHints(parsed.lines), shapes = R.collectShapes(parsed.lines);
const own = parsed.lines.filter(l => l.event === event);
if (!own.length) { console.error(`Geen lijnen met Event "${event}" in ${pgnFile}`); process.exit(1); }
const side = own[0].side;

const added = [], covered = [];
for (const v of variations) {
	// Een lijn met [Gat] telt niet mee: die wordt standaard niet geoefend.
	if (own.concat(added).some(l => !l.gap && startsWith(l.sans, v.sans))) { covered.push(v); continue; }
	if (variations.some(o => o !== v && o.sans.length > v.sans.length && startsWith(o.sans, v.sans))) { covered.push(v); continue; }
	const headers = own[0].headers.filter(h => ['Event', 'Site', 'White', 'Black', 'Result'].includes(h[0])).map(h => h.slice());
	const today = new Date();
	const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map(n => String(n).padStart(2, '0')).join('.');
	headers.splice(2, 0, ['Date', date]);
	headers.push(['ChesslyStudie', v.studie], ['Frequentie', '0%'], ['ChesslyHoofdstuk', v.hoofdstuk]);
	added.push({ headers, sans: v.sans, event, id: v.id });
}
const replaced = own.filter(l => added.some(a => startsWith(a.sans, l.sans)));
const mine = own.filter(l => !replaced.includes(l)).concat(added);

// Zelfde stelling, verschillend eigen antwoord? Dan weet de trainer niet wat juist is.
const answers = {};
for (const l of mine) {
	if (l.gap) continue;
	const chess = new Chess();
	for (const san of l.sans) {
		const k = posKey(chess.fen());
		if (chess.turn() === side) (answers[k] = answers[k] || {})[san] = key(l.sans);
		chess.move(san);
	}
}
for (const [k, a] of Object.entries(answers)) if (Object.keys(a).length > 1) problems.push(`verschillende antwoorden in ${k}: ${Object.entries(a).map(([s, l]) => `${s} (${l})`).join(' / ')}`);

// ------------------------------------------------------------------ 3) Frequentie
const lichess = {};
const cacheFile = path.join(__dirname, '..', 'local', 'crawl', 'cache.json');
if (fs.existsSync(cacheFile)) {
	for (const [url, v] of Object.entries(JSON.parse(fs.readFileSync(cacheFile, 'utf8')))) {
		if (!url.includes('explorer.lichess.org') || !v.moves) continue;
		const total = v.white + v.draws + v.black;
		if (total < 200) continue;
		lichess[posKey(decodeURIComponent(url.split('fen=')[1]))] = Object.fromEntries(v.moves.map(m => [m.san, (m.white + m.draws + m.black) / total]));
	}
}
let known = 0, guessed = 0;
// In de eerste zetten telt het echte aandeel: wat de cursus niet volgt (bv. 1.Nf3 d5 2.d4, dat elders
// terechtkomt), gaat niet naar de zijtakken die er wel staan. Daarna wordt het gewicht van een tak
// volledig verdeeld over haar vervolgen, zodat diepe lijnen niet wegsmelten.
const REAL_SHARE_PLIES = 6;
const mass = (function spread(lines, ply, chess, prob) {
	const ending = lines.filter(l => l.sans.length === ply), going = lines.filter(l => l.sans.length > ply);
	for (const l of ending) l.prob = prob;
	const moves = [...new Set(going.map(l => l.sans[ply]))];
	if (!moves.length) return prob;
	let w = moves.map(() => 1);
	if (chess.turn() !== side) {
		const s = lichess[posKey(chess.fen())];
		if (moves.length > 1) { if (s) known++; else guessed++; }
		if (s) w = moves.map(m => Math.max(s[m] || 0, 0.001));
	}
	const real = chess.turn() !== side && ply < REAL_SHARE_PLIES && lichess[posKey(chess.fen())];
	const sum = real ? 1 : w.reduce((a, b) => a + b, 0);
	let total = 0;
	moves.forEach((m, i) => {
		const next = new Chess(chess.fen());
		next.move(m);
		total += spread(going.filter(l => l.sans[ply] === m), ply + 1, next, prob * w[i] / (chess.turn() === side ? 1 : sum));
	});
	return total;
})(mine, 0, new Chess(), 1);
for (const l of mine) l.prob /= mass; // samen weer 100%
const fmt = p => { const v = p * 100; return (v >= 1 ? v.toFixed(1) : v >= 0.1 ? v.toFixed(2) : v.toFixed(3)) + '%'; };
// Standaard alleen de nieuwe lijnen: bestaande percentages blijven zoals ze zijn.
const shifts = [];
for (const l of recalc ? mine : added) {
	let h = l.headers.find(x => x[0] === 'Frequentie');
	if (!h) l.headers.push(h = ['Frequentie', '0%']);
	if (!added.includes(l)) shifts.push(`  ${h[1]} -> ${fmt(l.prob)}  ${key(l.sans)}`);
	h[1] = fmt(l.prob);
}

// ------------------------------------------------------------------ 4) Verslag en schrijven
console.log(`${variations.length} varianten in de notitie: ${added.length} nieuw, ${covered.length} stonden er al in.`);
for (const a of added) console.log(`  + ${a.id.padEnd(17)} ${fmt(a.prob).padStart(7)}  ${key(a.sans)}`);
for (const l of replaced) console.log(`  vervangen door een langere lijn: ${key(l.sans)}`);
for (const v of variations) if ((v.sans.length % 2 === 1) !== (side === 'w')) console.log(`  let op: ${v.id} eindigt op een zet van de tegenstander (${v.sans[v.sans.length - 1]})`);
console.log(`Frequentie: ${known} splitsingen met Lichess-cijfers, ${guessed} gelijk verdeeld.`);
if (recalc) console.log(`Bestaande lijnen opnieuw berekend: ${shifts.length}`);
if (recalc && !write) console.log(shifts.join('\n'));
if (problems.length) { console.error('\nNiet opgeslagen, eerst oplossen:\n- ' + problems.join('\n- ')); process.exit(1); }
if (!write) { console.log('Proefdraaien: er is niets opgeslagen (gebruik --write).'); process.exit(0); }

const firstOwn = parsed.lines.indexOf(own[0]);
const others = parsed.lines.filter(l => l.event !== event);
const before = parsed.lines.slice(0, firstOwn).filter(l => l.event !== event).length;
const result = others.slice(0, before).concat(mine, others.slice(before));
const out = R.toPgn(result, notes, hints, shapes);
const check = R.parsePgn(out, 'controle');
const n2 = R.collectNotes(check.lines), h2 = R.collectHints(check.lines), s2 = R.collectShapes(check.lines);
const lost = Object.keys(notes).filter(k => n2[k] !== notes[k]).concat(Object.keys(hints).filter(k => h2[k] !== hints[k]))
	.concat(Object.keys(shapes).filter(k => R.shapeTags(s2[k]) !== R.shapeTags(shapes[k])));
if (check.errors.length || lost.length || check.lines.length !== result.length) { console.error('Controle mislukt, niets opgeslagen', check.errors, lost); process.exit(1); }
fs.writeFileSync(pgnFile, text.includes('\r\n') ? out.replace(/\r?\n/g, '\r\n') : out);
console.log(`Opgeslagen: ${check.lines.length} lijnen in ${path.basename(pgnFile)}; alle ${Object.keys(notes).length} notities, ${Object.keys(hints).length} hints en ${Object.keys(shapes).length} tekeningen behouden.`);
