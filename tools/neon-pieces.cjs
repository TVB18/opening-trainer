// Maakt de neon-schaakstukken (pieces/<set>/*.svg).
// Pas vormen of kleuren hier aan en draai opnieuw:
//   node tools/neon-pieces.cjs              -> alle sets
//   node tools/neon-pieces.cjs neon-licht   -> alleen die set
// Let op: dit overschrijft de SVG-bestanden van die set (ook handmatige aanpassingen).
const fs = require('fs');
const path = require('path');

// line = omtrek en details, fill = vulling, glow = gloed rond het stuk
const SETS = {
	// Wit en zwart verschillen alleen in kleur (cyaan / roze), allebei donker gevuld.
	neon: {
		w: { line: '#67e8f9', fill: '#0b3a4a', glow: '#22d3ee' },
		b: { line: '#f472b6', fill: '#3b0d2e', glow: '#ec4899' }
	},
	// Wit is licht gevuld, zwart donker: je ziet het verschil aan de helderheid, de gloed blijft neon.
	'neon-licht': {
		w: { line: '#0891b2', fill: '#ecfeff', glow: '#22d3ee' },
		b: { line: '#f472b6', fill: '#12060f', glow: '#ec4899' }
	}
};

// Alle stukken op een canvas van 100 x 100. 'body' wordt gevuld, 'lines' alleen getekend.
const BASE = 'M27 80 H73 V88 H27 Z';
const SHAPES = {
	p: {
		body: [BASE, 'M35 80 C35 67 42 59 44 48 H56 C58 59 65 67 65 80 Z', 'M50 21 A11 11 0 1 1 49.9 21 Z'],
		lines: ['M40 46 H60']
	},
	r: {
		body: [BASE, 'M34 80 L37 44 H63 L66 80 Z', 'M31 44 V20 H40 V28 H46 V20 H54 V28 H60 V20 H69 V44 Z'],
		lines: ['M37 54 H63', 'M35 70 H65']
	},
	b: {
		body: [BASE, 'M36 80 C36 69 42 63 44 57 H56 C58 63 64 69 64 80 Z', 'M50 15 C38 27 34 40 40 51 H60 C66 40 62 27 50 15 Z', 'M50 7 A4 4 0 1 1 49.9 7 Z'],
		lines: ['M55 25 L46 37', 'M39 56 H61']
	},
	n: {
		body: [BASE, 'M34 80 C34 67 40 59 47 52 C40 51 33 56 28 52 C23 48 25 41 31 37 C38 32 42 24 45 17 L48 9 L54 17 C68 21 75 37 73 52 C71 64 67 72 66 80 Z'],
		lines: ['M56 22 C64 32 67 45 62 59', 'M30 47 L34 46'],
		dots: [[43, 29, 2.8]]
	},
	q: {
		body: [BASE, 'M32 80 L25 34 L37 55 L38 27 L45 53 L50 22 L55 53 L62 27 L63 55 L75 34 L68 80 Z'],
		lines: ['M33 70 H67'],
		balls: [[25, 30], [38, 23], [50, 18], [62, 23], [75, 30]]
	},
	k: {
		body: [BASE, 'M34 80 C29 63 25 52 29 44 C34 35 45 38 50 48 C55 38 66 35 71 44 C75 52 71 63 66 80 Z', 'M45 31 H55 L53 41 H47 Z'],
		lines: ['M50 7 V31', 'M42 15 H58', 'M36 70 H64']
	}
};

function svg(colors, color, type) {
	const c = colors[color], s = SHAPES[type];
	const stroke = `stroke="${c.line}" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"`;
	const parts = [];
	for (const d of s.body) parts.push(`<path d="${d}" fill="${c.fill}" ${stroke}/>`);
	for (const d of s.lines || []) parts.push(`<path d="${d}" fill="none" ${stroke}/>`);
	for (const [x, y, r] of s.dots || []) parts.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${c.line}"/>`);
	for (const [x, y] of s.balls || []) parts.push(`<circle cx="${x}" cy="${y}" r="4" fill="${c.fill}" ${stroke}/>`);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
<feGaussianBlur in="SourceGraphic" stdDeviation="2.2" result="blur"/>
<feFlood flood-color="${c.glow}" flood-opacity="0.9"/><feComposite in2="blur" operator="in" result="halo"/>
<feMerge><feMergeNode in="halo"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter></defs>
<g filter="url(#glow)">
${parts.join('\n')}
</g>
</svg>
`;
}

const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : Object.keys(SETS)) {
	if (!SETS[name]) { console.error('Onbekende set:', name, '- kies uit', Object.keys(SETS).join(', ')); process.exitCode = 1; continue; }
	const outDir = path.join(__dirname, '..', 'pieces', name);
	fs.mkdirSync(outDir, { recursive: true });
	for (const color of ['w', 'b']) for (const type of Object.keys(SHAPES)) {
		fs.writeFileSync(path.join(outDir, `${color}${type.toUpperCase()}.svg`), svg(SETS[name], color, type));
	}
	console.log('12 stukken geschreven naar', outDir);
}
