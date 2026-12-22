// ============================================================================
// Repertoire: PGN-bestanden inlezen en terug wegschrijven
// ============================================================================
// Elke "partij" in een PGN-bestand is één lijn uit het repertoire.
// - [White "Ik"]  -> ik speel wit in deze lijn
// - [Black "Ik"]  -> ik speel zwart
// - [Event ...]   -> de opening (en de naam van de Obsidian-notitie)
// - [ChesslyStudie ...], [ChesslyHoofdstuk ...], [Frequentie "4.4%"], [Gat "ja"] -> extra info
// - [Transpositie "ja"] -> de lijn komt via een andere zetvolgorde in een positie uit de cursus;
//   [TranspositieVan "6.1 ..."] = de studie waar ze begint, [TranspositieZet "3.c4"] = de overgang
//
// Commentaar ({ ... }) na een zet is de uitleg ("waarom") bij die zet.
// Een hint staat in hetzelfde commentaar als [%hint ...]: de tekst die je te
// zien krijgt vóór je die zet moet spelen, bv. { [%hint De pion op e5 hangt.] Uitleg }.
// Pijlen en gemarkeerde velden staan daar ook, in de notatie van ChessBase en Lichess:
// [%cal Gg1f3,Rd1h5] = pijlen, [%csl Ye5] = velden (G groen, R rood, Y geel, B blauw).
// Dezelfde zet komt vaak in meerdere lijnen voor (gedeeld begin). Daarom
// bewaren we uitleg per POSITIE IN DE BOOM: de sleutel is de zetreeks tot en
// met die zet, bv. "e4 c6 d4 d5". Bij het wegschrijven krijgt elke lijn die
// door die zet gaat dezelfde uitleg.
//
// Dit bestand werkt zowel in de browser (window.Repertoire) als in Node
// (require), zodat de tests het rechtstreeks kunnen gebruiken.

(function (root, factory) {
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = factory(require('../vendor/chess.js').Chess);
	} else {
		root.Repertoire = factory(root.Chess);
	}
})(typeof self !== 'undefined' ? self : this, function (Chess) {

	// ------------------------------------------------------------------
	// 1) Hulpfuncties
	// ------------------------------------------------------------------

	/** Een hint in een commentaar: [%hint tekst] */
	const HINT_RE = /\[%hint\s+([^\]]*)\]/g;

	/** Pijlen en velden; een lijst met iets onbekends erin blijft gewoon tekst (en gaat zo niet verloren). */
	const SHAPE_RE = /\[%(?:cal\s+([GRYB][a-h][1-8][a-h][1-8](?:\s*,\s*[GRYB][a-h][1-8][a-h][1-8])*)|csl\s+([GRYB][a-h][1-8](?:\s*,\s*[GRYB][a-h][1-8])*))\s*\]/g;
	const COLORS = { G: 'green', R: 'red', Y: 'yellow', B: 'blue' };

	/** Tekeningen samenvoegen: zelfde pijl of veld in b vervangt die in a. */
	function mergeShapes(a, b) {
		return a.filter(s => !b.some(t => t.from === s.from && t.to === s.to)).concat(b);
	}

	/** [{ from, to, color }] -> "[%cal Gg1f3] [%csl Re5]" ('' als er niets getekend is) */
	function shapeTags(shapes) {
		const letter = s => s.color[0].toUpperCase();
		const arrows = (shapes || []).filter(s => s.from !== s.to).map(s => letter(s) + s.from + s.to);
		const squares = (shapes || []).filter(s => s.from === s.to).map(s => letter(s) + s.from);
		return [arrows.length ? `[%cal ${arrows.join(',')}]` : '', squares.length ? `[%csl ${squares.join(',')}]` : ''].filter(Boolean).join(' ');
	}

	/** Sleutel van een positie in de boom: de zetten tot en met index i. */
	function pathKey(sans, i) {
		return sans.slice(0, i + 1).join(' ');
	}

	/** "4.4%" of "4,4%" -> 4.4 ; ontbrekend -> 1 (zodat de lijn toch kans maakt) */
	function parseFreq(value) {
		if (!value) return 1;
		const n = parseFloat(String(value).replace(',', '.'));
		return isFinite(n) && n > 0 ? n : 1;
	}

	/** Splits een PGN-bestand in losse partijen (header-blok + zetten). */
	function splitGames(text) {
		const games = [];
		const lines = text.replace(/\r\n?/g, '\n').split('\n');
		const isTag = line => /^\[\w.*\]$/.test(line); // niet [%cal ...] op een eigen regel
		let headers = [];
		let moves = [];
		let inMoves = false;

		function flush() {
			if (headers.length || moves.length) games.push({ headerLines: headers, moveText: moves.join('\n') });
			headers = [];
			moves = [];
			inMoves = false;
		}

		for (const raw of lines) {
			const line = raw.trim();
			if (isTag(line) && !inMoves) {
				headers.push(line);
			} else if (isTag(line) && inMoves) {
				// nieuwe partij begint zonder lege lijn ertussen
				flush();
				headers.push(line);
			} else if (line === '') {
				if (inMoves) flush();
			} else {
				inMoves = true;
				moves.push(raw);
			}
		}
		flush();
		return games;
	}

	/** Haal de tags uit de header-regels, met behoud van volgorde. */
	function parseHeaders(headerLines) {
		const headers = [];
		for (const h of headerLines) {
			const m = h.match(/^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]$/);
			if (m) headers.push([m[1], m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\')]);
		}
		return headers;
	}

	/**
	 * Zettekst -> { sans: [...], comments: { index: tekst } }
	 * index -1 = commentaar vóór de eerste zet.
	 */
	function parseMoveText(text) {
		const sans = [];
		const comments = {};
		const re = /\{([^}]*)\}|;([^\n]*)|(\d+\.(?:\.\.)?)|(\*|1-0|0-1|1\/2-1\/2)|(\$\d+)|([^\s{};]+)/g;
		let m;
		while ((m = re.exec(text)) !== null) {
			if (m[1] !== undefined || m[2] !== undefined) {
				const c = (m[1] !== undefined ? m[1] : m[2]).replace(/\s+/g, ' ').trim();
				if (!c) continue;
				const idx = sans.length - 1;
				comments[idx] = comments[idx] ? comments[idx] + ' ' + c : c;
			} else if (m[3] || m[4] || m[5]) {
				continue; // zetnummer, uitslag of NAG
			} else if (m[6]) {
				let tok = m[6].replace(/^\d+\.+/, ''); // "1.e4" -> "e4"
				tok = tok.replace(/[!?]+$/, '');
				if (tok) sans.push(tok);
			}
		}
		return { sans, comments };
	}

	// ------------------------------------------------------------------
	// 2) Inlezen
	// ------------------------------------------------------------------

	/**
	 * Lees één PGN-bestand.
	 * @returns {{ lines: Line[], errors: string[] }}
	 */
	function parsePgn(text, fileName) {
		const lines = [];
		const errors = [];
		splitGames(text).forEach((g, gameIndex) => {
			const headers = parseHeaders(g.headerLines);
			const tag = (name) => (headers.find(h => h[0] === name) || [])[1];
			const parsed = parseMoveText(g.moveText);
			if (!parsed.sans.length) return;

			// Zetten controleren met chess.js; meteen de officiële SAN overnemen.
			const chess = new Chess();
			const sans = [];
			const positions = []; // stelling na elke zet (bord, kant aan zet, rokade)
			for (let i = 0; i < parsed.sans.length; i++) {
				const mv = chess.move(parsed.sans[i], { sloppy: true });
				if (!mv) {
					errors.push(`${fileName || 'PGN'}, partij ${gameIndex + 1} (${tag('Event') || '?'}): zet ${i + 1} "${parsed.sans[i]}" is niet legaal.`);
					return;
				}
				sans.push(mv.san);
				positions.push(chess.fen().split(' ').slice(0, 3).join(' '));
			}

			// Hints en tekeningen uit het commentaar halen; de rest is de uitleg.
			const hints = {};
			const shapes = {};
			const comments = {};
			for (const [idx, text] of Object.entries(parsed.comments)) {
				const rest = text.replace(HINT_RE, (_, h) => {
					const t = h.replace(/\s+/g, ' ').trim();
					if (t) hints[idx] = hints[idx] ? hints[idx] + ' ' + t : t;
					return ' ';
				}).replace(SHAPE_RE, (_, arrows, squares) => {
					const list = (arrows || squares).split(',').map(c => c.trim())
						.map(c => ({ from: c.slice(1, 3), to: c.slice(3) || c.slice(1, 3), color: COLORS[c[0]] }));
					shapes[idx] = mergeShapes(shapes[idx] || [], list);
					return ' ';
				}).replace(/\s+/g, ' ').trim();
				if (rest) comments[idx] = rest;
			}

			const side = tag('Black') === 'Ik' ? 'b' : 'w';
			const event = tag('Event') || 'Onbekende opening';
			lines.push({
				id: event + '|' + sans.join(' '),
				file: fileName || '',
				headers,
				event,
				side,
				studie: tag('ChesslyStudie') && tag('ChesslyStudie') !== '-' ? tag('ChesslyStudie') : '',
				freq: parseFreq(tag('Frequentie')),
				gap: (tag('Gat') || '').toLowerCase() === 'ja',
				hoofdstuk: tag('ChesslyHoofdstuk') || '',
				transpose: (tag('Transpositie') || '').toLowerCase() === 'ja',
				transposeFrom: tag('TranspositieVan') || '',
				transposeMove: tag('TranspositieZet') || '',
				sans,
				positions,
				comments,
				hints,
				shapes
			});
		});
		return { lines, errors };
	}

	/**
	 * Bouw de uitleg-map uit alle lijnen: pad -> tekst.
	 * Verschillende teksten voor hetzelfde pad worden samengevoegd.
	 */
	function collectNotes(lines) {
		return collectByPath(lines, 'comments');
	}

	/** Zelfde voor de hints: pad -> hinttekst. */
	function collectHints(lines) {
		return collectByPath(lines, 'hints');
	}

	/** Zelfde voor pijlen en velden: pad -> [{ from, to, color }]. */
	function collectShapes(lines) {
		const out = {};
		for (const line of lines) {
			for (const [idx, list] of Object.entries(line.shapes || {})) {
				const i = Number(idx);
				const key = i < 0 ? '' : pathKey(line.sans, i);
				out[key] = mergeShapes(list, out[key] || []);
			}
		}
		return out;
	}

	function collectByPath(lines, field) {
		const notes = {};
		for (const line of lines) {
			for (const [idx, text] of Object.entries(line[field] || {})) {
				const i = Number(idx);
				const key = i < 0 ? '' : pathKey(line.sans, i);
				if (!notes[key]) notes[key] = text;
				else if (!notes[key].includes(text)) notes[key] += ' ' + text;
			}
		}
		return notes;
	}

	// ------------------------------------------------------------------
	// Vergelijkbare uitleg zoeken
	// ------------------------------------------------------------------

	/** Alle zetten in de boom: pad -> { key, sans, san, position, events }. */
	function indexMoves(lines) {
		const index = new Map();
		for (const line of lines) {
			line.sans.forEach((san, i) => {
				const key = pathKey(line.sans, i);
				if (!index.has(key)) index.set(key, { key, sans: line.sans.slice(0, i + 1), san, position: line.positions[i], events: [] });
				const events = index.get(key).events;
				if (!events.includes(line.event)) events.push(line.event);
			});
		}
		return index;
	}

	/**
	 * Uitleg bij andere zetten die op deze zet lijken, beste eerst:
	 *   'position' = zelfde stelling via een andere zetvolgorde
	 *   'opening'  = zelfde zet in dezelfde opening
	 *   'move'     = zelfde zet in een andere opening
	 *   'search'   = een andere zet (alleen als er een zoektekst is)
	 * Binnen een groep staat de zet met de meeste gemeenschappelijke beginzetten bovenaan.
	 * Gelijke teksten staan er één keer in; count = bij hoeveel zetten de tekst staat.
	 */
	function similarNotes(index, notes, key, event, query) {
		const me = index.get(key);
		if (!me) return [];
		const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
		const san = s => s.replace(/[+#]/g, '');
		const words = plain(query || '').split(' ').filter(Boolean);
		const kinds = ['position', 'opening', 'move', 'search'];
		const found = [];
		for (const [k, text] of Object.entries(notes)) {
			const it = index.get(k);
			if (!it || k === key || !text || plain(text) === plain(notes[key] || '')) continue;
			const hay = plain(text + ' ' + it.san);
			if (!words.every(w => hay.includes(w))) continue;
			const sameMove = san(it.san) === san(me.san) && it.sans.length % 2 === me.sans.length % 2;
			const kind = it.position === me.position ? 'position' :
				sameMove ? (it.events.includes(event) ? 'opening' : 'move') :
				words.length ? 'search' : '';
			if (!kind) continue;
			let shared = 0;
			while (shared < me.sans.length && me.sans[shared] === it.sans[shared]) shared++;
			found.push({ key: k, sans: it.sans, event: it.events.includes(event) ? event : it.events[0], text, kind, shared, count: 1 });
		}
		found.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || b.shared - a.shared || a.sans.length - b.sans.length);
		const byText = new Map();
		for (const f of found) {
			const t = plain(f.text);
			if (byText.has(t)) byText.get(t).count++; else byText.set(t, f);
		}
		return [...byText.values()];
	}

	// ------------------------------------------------------------------
	// 3) Wegschrijven
	// ------------------------------------------------------------------

	function escapeTag(v) {
		return String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
	}

	function cleanComment(text) {
		return String(text).replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
	}

	function cleanHint(text) {
		return String(text).replace(/[{}[\]]/g, '').replace(/\s+/g, ' ').trim();
	}

	/**
	 * Een tekst samenvoegen die op twee plaatsen gewijzigd kan zijn: before = wat de app
	 * kende, mine = wat nu in het tekstvak staat, disk = wat nu in het bestand staat.
	 * conflict = beide verschillend gewijzigd; dan blijft value je eigen tekst.
	 */
	function mergeText(before, mine, disk) {
		const [b, m, d] = [before, mine, disk].map(s => cleanComment(s || ''));
		if (m === b) return { value: disk || '', conflict: false };
		return { value: mine || '', conflict: d !== b && d !== m };
	}

	/** Eén lijn als PGN-tekst, met de uitleg uit de notes-map, de hints en de tekeningen. */
	function lineToPgn(line, notes, hints = {}, shapes = {}) {
		const head = line.headers.map(([k, v]) => `[${k} "${escapeTag(v)}"]`).join('\n');
		const parts = [];
		const pre = [shapeTags(shapes['']), cleanComment(notes[''] || '')].filter(Boolean).join(' ');
		if (pre) parts.push(`{ ${pre} }`);
		let afterComment = false;
		line.sans.forEach((san, i) => {
			const moveNo = Math.floor(i / 2) + 1;
			if (i % 2 === 0) parts.push(`${moveNo}. ${san}`);
			else parts.push(afterComment ? `${moveNo}... ${san}` : san);
			const key = pathKey(line.sans, i);
			const hint = hints[key] ? cleanHint(hints[key]) : '';
			const note = notes[key] ? cleanComment(notes[key]) : '';
			const comment = [hint ? `[%hint ${hint}]` : '', shapeTags(shapes[key]), note].filter(Boolean).join(' ');
			afterComment = !!comment;
			if (comment) parts.push(`{ ${comment} }`);
		});
		parts.push('*');
		return head + '\n\n' + parts.join(' ') + '\n';
	}

	/** Alle lijnen van één bestand terug als PGN-tekst. */
	function toPgn(lines, notes, hints, shapes) {
		return lines.map(l => lineToPgn(l, notes, hints, shapes)).join('\n');
	}

	return { parsePgn, collectNotes, collectHints, collectShapes, mergeShapes, shapeTags, indexMoves, similarNotes, mergeText, toPgn, lineToPgn, pathKey, parseMoveText, splitGames };
});
