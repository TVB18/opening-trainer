// ============================================================================
// Finder: lijnen zoeken en groeperen per opening, hoofdstuk en studie
// ============================================================================
// Pure logica zonder DOM, zodat de tests ze rechtstreeks kunnen gebruiken.
//
// Wat je kunt intikken:
//   catalan          woorden uit de naam van opening, hoofdstuk of studie
//   9.1              studienummer; 9 = heel hoofdstuk 9
//   1.c4 e6 2.Nf3    zetten vanaf het begin (nummers mogen weg: c4 e6 Nf3)
//   4...dxc4         precies die zet op zet 4
//   Ne5              één zet zonder nummer: ergens in de lijn
//   catalan Ne5      combinatie: alles moet kloppen

(function (root, factory) {
	if (typeof module !== 'undefined' && module.exports) module.exports = factory();
	else root.Finder = factory();
})(typeof self !== 'undefined' ? self : this, function () {

	const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '');
	// Zetten vergelijken zonder schaak-, mat- en commentaartekens of hoofdletters; 0-0 = O-O.
	const plainMove = s => s.replace(/[+#!?]/g, '').replace(/0/g, 'o').toLowerCase();

	const MOVE = /^(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[O0]-[O0](?:-[O0])?)[+#]?[!?]*$/i;
	const PART = /^(?:[KQRBN]?[a-h]?[1-8]?x?[a-h]?|[O0]-?(?:[O0]-?)?)$/i;

	// ------------------------------------------------------------------
	// 1) Studies van een lijn
	// ------------------------------------------------------------------

	/** Een lijn kan bij meer studies horen: [{ chapter, chapterTitle, code, title }]. */
	function studiesOf(line) {
		const split = s => (s || '').split(/\s\/\s(?=\d)/).filter(Boolean);
		const chapters = {};
		for (const c of split(line.hoofdstuk)) {
			const m = c.match(/^(\d+)\s+(.*)$/);
			if (m) chapters[m[1]] = m[2];
		}
		const list = split(line.studie).map(s => {
			const m = s.match(/^((\d+)\.\d+)\s+(.*)$/);
			return m
				? { chapter: m[2], chapterTitle: chapters[m[2]] || '', code: m[1], title: m[3] }
				: { chapter: '', chapterTitle: '', code: '', title: s };
		});
		return list.length ? list : [{ chapter: '', chapterTitle: '', code: '', title: '' }];
	}

	// ------------------------------------------------------------------
	// 2) Zoektekst ontleden
	// ------------------------------------------------------------------

	/**
	 * { words, codes, chapters, runs }
	 * run = { ply, moves, partial }: opeenvolgende zetten; ply = index van de eerste zet,
	 * of null als er geen zetnummer bij stond; partial = laatste zet is nog niet volledig getikt.
	 */
	function parseQuery(query) {
		const q = { words: [], codes: [], chapters: [], runs: [] };
		const text = String(query || '');
		// "1.c4" en "1. c4" worden allebei "1." + "c4"; "9.1" blijft heel.
		const tokens = text.replace(/(\d+)(\.+|…)(?=[a-zO0]-?)/gi, '$1$2 ').split(/\s+/).filter(Boolean);
		let run = null, ply = null;
		tokens.forEach((t, i) => {
			const nr = t.match(/^(\d+)(\.+|…)$/);
			const next = tokens[i + 1];
			if (nr && (run || (next && (MOVE.test(next) || PART.test(next))))) {
				ply = (Number(nr[1]) - 1) * 2 + (nr[2] === '.' ? 0 : 1);
				return;
			}
			const last = i === tokens.length - 1 && !/\s$/.test(text);
			const isMove = MOVE.test(t);
			if (isMove || (last && (run || ply !== null) && PART.test(t))) {
				// Een nummer dat niet aansluit op de vorige zet begint een nieuwe reeks.
				const follows = run && (ply === null || run.ply === null || ply === run.ply + run.moves.length);
				if (!follows) { run = { ply, moves: [], partial: false }; q.runs.push(run); }
				else if (run.ply === null && ply !== null) run.ply = ply - run.moves.length;
				run.moves.push(plainMove(t));
				run.partial = !isMove;
				ply = null;
				return;
			}
			run = null; ply = null;
			if (/^\d+\.\d+$/.test(t)) q.codes.push(t);
			else if (/^\d+\.?$/.test(t)) q.chapters.push(t.replace('.', ''));
			else q.words.push(plain(t));
		});
		return q;
	}

	// ------------------------------------------------------------------
	// 3) Zoeken
	// ------------------------------------------------------------------

	function runAt(sans, run, at) {
		if (at < 0) return false;
		return run.moves.every((m, i) => {
			const san = sans[at + i];
			if (san === undefined) return false;
			return run.partial && i === run.moves.length - 1 ? san.startsWith(m) : san === m;
		});
	}

	/** loose: een reeks zonder nummers mag ook midden in de lijn staan. */
	function matchesMoves(sans, runs, loose) {
		return runs.every(run => {
			if (run.ply !== null) return runAt(sans, run, run.ply);
			if (run.moves.length > 1 && !loose) return runAt(sans, run, 0);
			return sans.some((_, i) => runAt(sans, run, i));
		});
	}

	/**
	 * Zoek in de lijnen: [{ line, study }], één per studie waar de lijn bij hoort.
	 * Begint geen enkele lijn met de getikte zetten, dan telt de reeks ook verderop in de lijn.
	 */
	function search(lines, query) {
		const q = parseQuery(query);
		const named = [];
		for (const line of lines) {
			for (const study of studiesOf(line)) {
				if (q.codes.length && !q.codes.includes(study.code)) continue;
				if (q.chapters.length && !q.chapters.includes(study.chapter)) continue;
				const hay = plain([line.event, study.chapterTitle, study.code, study.title].join(' '));
				if (q.words.every(w => hay.includes(w))) named.push({ line, study });
			}
		}
		if (!q.runs.length) return named;
		const cache = new Map();
		const sansOf = l => {
			if (!cache.has(l)) cache.set(l, l.sans.map(plainMove));
			return cache.get(l);
		};
		const strict = named.filter(e => matchesMoves(sansOf(e.line), q.runs, false));
		return strict.length ? strict : named.filter(e => matchesMoves(sansOf(e.line), q.runs, true));
	}

	// ------------------------------------------------------------------
	// 4) Groeperen
	// ------------------------------------------------------------------

	/** Unieke lijnen uit zoekresultaten. */
	const uniqueLines = entries => [...new Set(entries.map(e => e.line))];

	/** [{ event, chapters: [{ nr, title, studies: [{ code, title, lines }] }] }], op nummer. */
	function group(entries) {
		const events = new Map();
		for (const { line, study } of entries) {
			if (!events.has(line.event)) events.set(line.event, new Map());
			const chapters = events.get(line.event);
			if (!chapters.has(study.chapter)) chapters.set(study.chapter, { nr: study.chapter, title: study.chapterTitle, studies: new Map() });
			const ch = chapters.get(study.chapter);
			if (!ch.title) ch.title = study.chapterTitle;
			const key = study.code || study.title;
			if (!ch.studies.has(key)) ch.studies.set(key, { code: study.code, title: study.title, lines: [] });
			ch.studies.get(key).lines.push(line);
		}
		const order = (a, b) => (!a - !b) || a.localeCompare(b, 'nl', { numeric: true }); // zonder nummer achteraan
		return [...events.entries()].map(([event, chapters]) => ({
			event,
			chapters: [...chapters.values()].sort((a, b) => order(a.nr, b.nr)).map(ch => ({
				nr: ch.nr, title: ch.title,
				studies: [...ch.studies.values()].sort((a, b) => order(a.code, b.code))
			}))
		}));
	}

	/** Aantal beginzetten dat alle lijnen delen; elke lijn houdt minstens één eigen zet over. */
	function commonPlies(lines) {
		if (lines.length < 2) return 0;
		const max = Math.min(...lines.map(l => l.sans.length)) - 1;
		let n = 0;
		while (n < max && lines.every(l => l.sans[n] === lines[0].sans[n])) n++;
		return n;
	}

	return { studiesOf, parseQuery, search, group, uniqueLines, commonPlies };
});
