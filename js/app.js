// ============================================================================
// Openingstrainer - app
// ============================================================================
// Verbindt de onderdelen:
//   Repertoire (PGN lezen/schrijven) · Trainer (lijnen kiezen, drill, voortgang)
//   Board (bord tekenen, zetten) · Vault (Obsidian-map lezen/schrijven)
//
// Opslag in de browser (localStorage):
//   opening-trainer-settings   instellingen
//   opening-trainer-progress   voortgang per lijn en top 10 runs
//   opening-trainer-notes      uitleg die nog niet in een PGN staat
//   opening-trainer-hints      hints die nog niet in een PGN staan
//   opening-trainer-shapes     pijlen en velden die nog niet in een PGN staan
//                              (alle drie alleen als je met losse PGN-bestanden werkt)

(function () {
	'use strict';

	const $ = (id) => document.getElementById(id);
	const KEYS = { settings: 'opening-trainer-settings', progress: 'opening-trainer-progress', notes: 'opening-trainer-notes', hints: 'opening-trainer-hints', shapes: 'opening-trainer-shapes', ui: 'opening-trainer-ui' };

	// ------------------------------------------------------------------
	// 1) Opslag
	// ------------------------------------------------------------------
	function load(key, fallback) {
		try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
		catch (e) { return fallback; }
	}
	function save(key, value) {
		try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* vol of geblokkeerd */ }
	}

	const DEFAULT_SETTINGS = {
		side: 'both', events: [], excluded: [], focus: null, set: 'all', runLength: 10,
		pace: 500, autoNext: false, includeGaps: false, vaultName: 'Obsidian TomVB',
		pieceSet: 'neon', boardTheme: 'neon', engine: true, animMs: 300
	};
	const settings = Object.assign({}, DEFAULT_SETTINGS, load(KEYS.settings, {}));
	let progress = Object.assign(Trainer.emptyProgress(), load(KEYS.progress, {}));
	let localNotes = load(KEYS.notes, {});
	let localHints = load(KEYS.hints, {});
	let localShapes = load(KEYS.shapes, {});

	const saveSettings = () => save(KEYS.settings, settings);
	const saveProgress = () => save(KEYS.progress, progress);

	// ------------------------------------------------------------------
	// 2) Toestand
	// ------------------------------------------------------------------
	const state = {
		source: null,        // 'vault' | 'files' | null
		files: [],           // [{ name, lines }]
		lines: [],           // alle lijnen uit alle bestanden
		notes: {},           // pad -> uitleg
		hints: {},           // pad -> hint (getoond vóór je die zet speelt)
		moveIndex: new Map(), // alle zetten, om vergelijkbare uitleg te zoeken
		similarOpen: true,   // wil je de lijst met vergelijkbare uitleg open?
		shapes: {},          // pad -> pijlen en velden [{ from, to, color }]
		shapesKey: '',       // pad van de stelling waarvoor de tekeningen geladen zijn
		shapesHidden: false, // bewaarde tekening bestaat, maar staat nu niet op het bord
		hintPly: -1,         // zet waarvoor de hint-knop al gebruikt werd
		hintStep: 0,         // 0 = nog niets, 1 = eigen tekst getoond, 2 = stuk getoond
		run: null,           // { total, done, mistakes, missed, start, results }
		drill: null,
		lastLineId: null,
		selectedPly: -1,     // zet waarvan de uitleg getoond wordt
		viewPly: null,       // terugbladeren: aantal zetten dat het bord toont (null = huidige stelling)
		marks: {},
		opponentTimer: null,
		nextTimer: null,
		pendingVault: null   // bewaarde map die nog toestemming nodig heeft
	};

	// ------------------------------------------------------------------
	// 3) Bord
	// ------------------------------------------------------------------
	const board = new Board($('board'), {
		canPick(sq) {
			const d = state.drill;
			if (!d || !d.isUserTurn || isViewing()) return false;
			const p = d.chess.get(sq);
			return !!p && p.color === d.userColor;
		},
		targets(sq) {
			const d = state.drill;
			if (!d || !d.isUserTurn || isViewing()) return [];
			return d.chess.moves({ square: sq, verbose: true }).map(m => m.to);
		},
		onMove(from, to) { userMove(from, to); },
		onShapes(cleared) {
			if (cleared) state.shapesHidden = savedShapes().length > 0; // linkerklik verbergt, maar wist niets uit het repertoire
			renderShapeRow();
		}
	});

	function drawBoard() {
		let chess = state.drill ? state.drill.chess : new Chess();
		let marks = state.marks;
		if (isViewing()) {
			// Terugbladeren: de stelling na zet viewPly opnieuw opbouwen.
			chess = new Chess();
			let last = null;
			for (const san of state.drill.line.sans.slice(0, state.viewPly)) last = chess.move(san);
			marks = last ? { lastMove: [last.from, last.to] } : {};
		}
		board.setOrientation(state.drill ? state.drill.userColor : (settings.side === 'b' ? 'b' : 'w'));
		board.setPosition(chess.board());
		syncShapes();
		board.setMarks(marks);
		board.render();
		$('board').classList.toggle('viewing', isViewing());
	}

	// ------------------------------------------------------------------
	// Bewaarde pijlen en velden
	// ------------------------------------------------------------------
	/** Pad van de stelling op het bord ('' = beginstelling). */
	function shownKey() {
		return shownPly() ? Repertoire.pathKey(state.drill.line.sans, shownPly() - 1) : '';
	}
	function savedShapes() { return (state.shapesKey && state.shapes[state.shapesKey]) || []; }
	/** Wacht de trainer op jouw zet? Dan zou een tekening het antwoord kunnen verraden. */
	function awaitingMove() { return !!state.drill && state.drill.isUserTurn && !isViewing(); }
	/** Andere stelling op het bord: de bewaarde tekening van die zet laden. */
	function syncShapes() {
		const key = shownKey();
		if (key === state.shapesKey) return;
		state.shapesKey = key;
		const saved = savedShapes();
		state.shapesHidden = saved.length > 0 && awaitingMove();
		board.setShapes(state.shapesHidden ? [] : saved);
		renderShapeRow();
	}
	/** Wat er bewaard wordt als je nu opslaat. */
	function currentShapes() {
		return state.shapesHidden ? Repertoire.mergeShapes(savedShapes(), board.shapes) : board.shapes;
	}
	function shapesChanged() {
		return Repertoire.shapeTags(currentShapes()) !== Repertoire.shapeTags(savedShapes());
	}
	function renderShapeRow() {
		const on = !!state.drill && !!state.shapesKey;
		$('shapeRow').hidden = !on;
		if (!on) return;
		const list = currentShapes(), changed = shapesChanged();
		const arrows = list.filter(s => s.from !== s.to).length, squares = list.length - arrows;
		const parts = [arrows ? `${arrows} ${arrows === 1 ? 'pijl' : 'pijlen'}` : '', squares ? `${squares} ${squares === 1 ? 'veld' : 'velden'}` : ''].filter(Boolean);
		$('shapeInfo').textContent = 'Tekening: ' + (parts.join(', ') || (changed ? 'gewist' : 'geen (teken met de rechtermuisknop)')) +
			(state.shapesHidden ? (awaitingMove() ? ' · verborgen tot je je zet speelt' : ' · verborgen') : '') +
			(changed ? ' · nog niet opgeslagen' : '');
		$('showShapes').hidden = !state.shapesHidden;
		$('clearShapes').hidden = state.shapesHidden || !list.length;
	}

	// Terugbladeren door de gespeelde zetten
	function isViewing() {
		return !!state.drill && state.viewPly !== null && state.viewPly < state.drill.ply;
	}
	function shownPly() {
		return state.drill ? (isViewing() ? state.viewPly : state.drill.ply) : 0;
	}
	/** Toon de stelling na n zetten (0 = beginstelling); n = alle gespeelde zetten is de huidige stelling. */
	function goToPly(n) {
		const d = state.drill;
		if (!d) return;
		n = Math.max(0, Math.min(n, d.ply));
		const prev = shownPly();
		state.viewPly = n >= d.ply ? null : n;
		state.selectedPly = n - 1;
		board.clearSelection();
		drawBoard();
		// Eén zet vooruit of terug: laat die zet glijden.
		if (Math.abs(n - prev) === 1) board.animateMove(moveAt(Math.min(n, prev)), settings.animMs, n < prev);
		renderMoves();
		renderNote();
	}
	/** De zet met index i van de huidige lijn als chess.js-zetobject (van, naar, rokade, slag). */
	function moveAt(i) {
		const chess = new Chess();
		const sans = state.drill.line.sans;
		for (let k = 0; k < i; k++) chess.move(sans[k]);
		return chess.move(sans[i]);
	}
	/** Terug naar de huidige stelling (de aanroeper tekent opnieuw). */
	function leaveViewing() { state.viewPly = null; }
	/** chess.js-stelling na de zetten die het bord nu toont. */
	function shownChess() {
		const chess = new Chess();
		if (state.drill) for (const san of state.drill.line.sans.slice(0, shownPly())) chess.move(san);
		return chess;
	}
	async function copyText(text, what) {
		let ok = true;
		try {
			await navigator.clipboard.writeText(text);
		} catch (e) {
			// Reserve: oude manier via een tijdelijk tekstvak.
			const ta = document.createElement('textarea');
			ta.value = text; document.body.appendChild(ta); ta.select();
			ok = document.execCommand('copy'); ta.remove();
		}
		$('copyMsg').textContent = ok ? `${what} gekopieerd` : 'Kopiëren lukte niet';
		clearTimeout(state.copyTimer);
		state.copyTimer = setTimeout(() => { $('copyMsg').textContent = ''; }, 2500);
	}
	function updateNav() {
		const d = state.drill, n = shownPly();
		$('copyFen').disabled = $('copyPgn').disabled = !d;
		$('navStart').disabled = $('navBack').disabled = !d || n === 0;
		$('navFwd').disabled = $('navEnd').disabled = !isViewing();
		if (!d) { $('navPos').textContent = ''; return; }
		const where = n === 0 ? 'Beginstelling' : `Na ${n % 2 ? `${(n + 1) / 2}.` : `${n / 2}...`}${d.line.sans[n - 1]}`;
		$('navPos').textContent = isViewing() ? `${where} · terug` : where;
	}

	// ------------------------------------------------------------------
	// 4) Repertoire laden
	// ------------------------------------------------------------------
	/** Repertoire laden en opnieuw beginnen. */
	function applyFiles(files, source) {
		setRepertoire(files, source);
		resetBoard();
	}

	/** Repertoire vervangen; een lopende training blijft staan. */
	function setRepertoire(files, source) {
		const parsed = [];
		const errors = [];
		for (const f of files) {
			const r = Repertoire.parsePgn(f.text, f.name);
			parsed.push({ name: f.name, lines: r.lines });
			errors.push(...r.errors);
		}
		state.files = parsed;
		state.lines = parsed.flatMap(f => f.lines);
		state.notes = Repertoire.collectNotes(state.lines);
		state.hints = Repertoire.collectHints(state.lines);
		state.shapes = Repertoire.collectShapes(state.lines);
		state.moveIndex = Repertoire.indexMoves(state.lines);
		if (source === 'files') { Object.assign(state.notes, localNotes); Object.assign(state.hints, localHints); Object.assign(state.shapes, localShapes); }
		state.source = source;

		const white = state.lines.filter(l => l.side === 'w').length;
		const black = state.lines.length - white;
		const where = source === 'vault' ? `Obsidian-map "${Vault.folderName()}"` : 'losse PGN-bestanden';
		setStatus(`${state.lines.length} lijnen (${white} wit, ${black} zwart) uit ${where}`, errors.length ? 'warn' : 'ok');
		if (errors.length) setFeedback(errors[0] + (errors.length > 1 ? ` (+${errors.length - 1} andere)` : ''), 'bad');
		$('downloadPgn').hidden = source !== 'files';
		// Bestaan de gekozen lijnen niet meer (ander bestand), dan geldt weer de eigen selectie.
		if (settings.focus && !state.lines.some(l => settings.focus.ids.includes(l.id))) clearFocus();
		buildSelectionUi();
		renderStats();
		updateSummary();
	}

	async function loadFromVault() {
		const files = await Vault.readPgns();
		if (!files.length) {
			setStatus('Geen PGN-bestanden gevonden in de gekozen map', 'warn');
			return;
		}
		applyFiles(files, 'vault');
	}

	function setStatus(text, kind) {
		const el = $('sourceStatus');
		el.textContent = text;
		el.className = 'pill' + (kind ? ' ' + kind : '');
	}

	// ------------------------------------------------------------------
	// 5) Selectie-UI (kleur, openingen, losse lijnen)
	// ------------------------------------------------------------------
	function eventsForSide() {
		const seen = [];
		for (const l of state.lines) {
			if ((settings.side === 'both' || l.side === settings.side) && !seen.includes(l.event)) seen.push(l.event);
		}
		return seen;
	}

	/**
	 * Chessly-info van een lijn: per studie "hoofdstuk › studie",
	 * bv. "White ONLY Plays Nf3 › 4.1 The Catalan".
	 */
	function chesslyLabel(line) {
		if (!line.studie) return '';
		const chapters = {};
		for (const c of (line.hoofdstuk || '').split(' / ')) {
			const m = c.match(/^(\d+)\s+(.*)$/);
			if (m) chapters[m[1]] = m[2];
		}
		// Studies uit hetzelfde hoofdstuk samen: "The 2 Knights Setup › 1.1 … / 1.2 …"
		const groups = new Map();
		for (const st of line.studie.split(' / ')) {
			const nr = (st.match(/^(\d+)\./) || [])[1];
			const key = chapters[nr] ? nr : st;
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(st);
		}
		return [...groups.entries()].map(([key, sts]) =>
			chapters[key] ? `${chapters[key]} › ${sts.join(' / ')}` : sts.join(' / ')
		).join(' · ');
	}

	/** Uitleg bij een transpositie, of '' als de lijn er geen is. */
	function transposeText(line) {
		if (!line.transpose) return '';
		if (!line.transposeFrom) return '↪ Transpositie: een andere zetvolgorde binnen dezelfde studie.';
		return `↪ Transpositie: begint in ${line.transposeFrom}` +
			(line.transposeMove ? `; met ${line.transposeMove} kom je in ${line.studie || 'een andere studie'}.` : '.');
	}

	function lineLabel(line, maxMoves) {
		const parts = [];
		line.sans.forEach((san, i) => {
			if (i % 2 === 0) parts.push(`${i / 2 + 1}.${san}`);
			else parts.push(san);
		});
		if (maxMoves && parts.length > maxMoves) return '… ' + parts.slice(-maxMoves).join(' ');
		return parts.join(' ');
	}

	function buildSelectionUi() {
		document.querySelectorAll('input[name="side"]').forEach(r => { r.checked = r.value === settings.side; });

		const events = eventsForSide();
		$('eventList').innerHTML = events.map(ev => {
			const on = !settings.events.length || settings.events.includes(ev);
			return `<label class="chip"><input type="checkbox" data-event="${escapeHtml(ev)}" ${on ? 'checked' : ''}/> ${escapeHtml(ev)}</label>`;
		}).join('') || '<span class="muted small-text">Nog geen repertoire geladen.</span>';

		renderLineList();
		renderFocus();
	}

	const linesForSide = () => state.lines.filter(l => settings.side === 'both' || l.side === settings.side);

	let foundEntries = [];     // wat er nu in de lijst staat: [{ line, study }]
	let shownGroups = [];      // per data-group van de lijst: { label, lines }
	let shownQuery = null;

	/** De lijst onder "Losse lijnen kiezen": per opening, hoofdstuk en studie, gefilterd op de zoektekst. */
	function renderLineList() {
		const query = $('lineSearch').value.trim();
		const own = linesForSide();
		foundEntries = Finder.search(own, $('lineSearch').value);
		const found = Finder.uniqueLines(foundEntries);

		// Zelfde zoektekst: openstaande groepen open laten. Nieuwe zoektekst: resultaten openklappen.
		const keep = query === shownQuery
			? new Set(Array.from($('lineList').querySelectorAll('details[open]')).map(d => d.dataset.key)) : null;
		const isOpen = (key, byDefault) => (keep ? keep.has(key) : byDefault) ? ' open' : '';
		shownQuery = query;
		shownGroups = [];
		const head = (label, lines) => {
			const nr = shownGroups.push({ label, lines }) - 1;
			return `<summary><input type="checkbox" data-group="${nr}" aria-label="${escapeHtml(label)} aan of uit"/>` +
				`<span class="name">${escapeHtml(label)}</span><span class="count" data-count="${nr}"></span>` +
				`<button type="button" class="small" data-focus="${nr}">Oefen alleen deze</button></summary>`;
		};

		$('lineList').innerHTML = Finder.group(foundEntries).map(ev => {
			const chapters = ev.chapters.map(ch => {
				const chLines = [...new Set(ch.studies.flatMap(st => st.lines))];
				const chLabel = ch.nr ? `${ch.nr} ${ch.title}`.trim() : 'Zonder studie';
				const key = ev.event + '|' + ch.nr;
				const studies = ch.studies.map(st => {
					if (!ch.nr && !st.title) return linesHtml(st.lines);
					const stKey = key + '|' + (st.code || st.title);
					return `<details data-key="${escapeHtml(stKey)}"${isOpen(stKey, !!query && found.length <= 40)}>` +
						head(`${st.code} ${st.title}`.trim(), st.lines) + linesHtml(st.lines) + '</details>';
				}).join('');
				return `<details data-key="${escapeHtml(key)}"${isOpen(key, !!query)}>${head(chLabel, chLines)}${studies}</details>`;
			}).join('');
			return `<h4>${escapeHtml(ev.event)} <span class="muted" data-event-off="${escapeHtml(ev.event)}">(opening staat uit)</span></h4>${chapters}`;
		}).join('');

		let info = '';
		if (query && found.length) info = found.length === 1 ? '1 lijn gevonden' : `${found.length} lijnen gevonden`;
		else if (query && state.lines.length) {
			const all = Finder.uniqueLines(Finder.search(state.lines, $('lineSearch').value)).length;
			info = all ? `Niets gevonden bij ${settings.side === 'w' ? 'wit' : 'zwart'}, wel ${all} bij ${settings.side === 'w' ? 'zwart' : 'wit'}. Kies hierboven die kleur.`
				: 'Niets gevonden. Zoek op naam (catalan), studie (9.1) of zetten (c4 e6 Nf3).';
		}
		$('searchInfo').textContent = info;
		syncLineList();
	}

	/** Lijnen van één studie; de zetten die ze allemaal delen staan er één keer boven. */
	function linesHtml(lines) {
		const n = Finder.commonPlies(lines);
		return '<div class="study-lines">' +
			(n ? `<p class="shared">${escapeHtml(lineLabel({ sans: lines[0].sans.slice(0, n) }))} …</p>` : '') +
			lines.map(l => `<label title="${escapeHtml(lineLabel(l))}"><input type="checkbox" data-line="${escapeHtml(l.id)}"/> <span>${n ? '… ' : ''}${escapeHtml(lineLabelFrom(l, n))}${l.gap ? ' <span class="gap-tag">(gat)</span>' : ''}</span></label>`).join('') +
			'</div>';
	}

	/** Zetten vanaf een bepaalde halfzet: "3...Nf6 4.g3 dxc4". */
	function lineLabelFrom(line, from) {
		return line.sans.slice(from).map((san, i) => {
			const ply = from + i;
			return ply % 2 === 0 ? `${ply / 2 + 1}.${san}` : (i === 0 ? `${(ply + 1) / 2}...${san}` : san);
		}).join(' ');
	}

	/** Vinkjes, tellers en knoppen bijwerken zonder de lijst opnieuw te tekenen (scrollstand blijft). */
	function syncLineList() {
		const excluded = new Set(settings.excluded);
		const list = $('lineList');
		list.querySelectorAll('input[data-line]').forEach(i => { i.checked = !excluded.has(i.dataset.line); });
		list.querySelectorAll('input[data-group]').forEach(i => {
			const { lines } = shownGroups[i.dataset.group];
			const on = lines.filter(l => !excluded.has(l.id)).length;
			i.checked = on === lines.length;
			i.indeterminate = on > 0 && on < lines.length;
			list.querySelector(`[data-count="${i.dataset.group}"]`).textContent = `${on}/${lines.length} aan`;
		});
		list.querySelectorAll('button[data-focus]').forEach(b => setFocusButton(b, shownGroups[b.dataset.focus].lines));
		list.querySelectorAll('[data-event-off]').forEach(s => { s.hidden = !settings.events.length || settings.events.includes(s.dataset.eventOff); });
		const found = Finder.uniqueLines(foundEntries);
		$('focusFound').hidden = !shownQuery || !found.length;
		setFocusButton($('focusFound'), found);
		const own = linesForSide();
		$('lineCount').textContent = own.length ? `(${own.filter(l => !excluded.has(l.id)).length}/${own.length} aan)` : '';
	}

	function setFocusButton(button, lines) {
		button.disabled = !settings.includeGaps && lines.every(l => l.gap);
		button.title = button.disabled ? 'Alleen gaten in de cursus. Zet "Gaten in de cursus meenemen" aan om ze te oefenen.' : 'Start meteen een run met alleen deze lijnen. Je vinkjes blijven zoals ze zijn.';
	}

	/** Alleen deze lijnen oefenen; kleur, openingen en vinkjes blijven bewaard voor later. */
	function setFocus(lines, label) {
		settings.focus = { ids: lines.map(l => l.id), label };
		saveSettings();
		refreshSelection();
		startRun();
		document.querySelector('.deck').scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	/** Terug naar de eigen selectie. Ook zodra je zelf iets aan die selectie verandert. */
	function clearFocus() {
		settings.focus = null;
		saveSettings();
	}

	function renderFocus() {
		$('focusBar').hidden = !settings.focus;
		if (!settings.focus) return;
		const n = Trainer.buildPool(state.lines, Object.assign({}, settings, { set: 'all' }), progress).pool.length;
		$('focusText').textContent = `Je oefent nu alleen: ${settings.focus.label}` + (state.lines.length ? ` (${n} ${n === 1 ? 'lijn' : 'lijnen'})` : '');
	}

	/** Na een wijziging in de selectie: vinkjes, balk, statistieken en samenvatting. */
	function refreshSelection() {
		syncLineList();
		renderFocus();
		renderStats();
		updateSummary();
	}

	/** Lijnen aan- of uitzetten in de eigen selectie. */
	function setLines(ids, on) {
		const set = new Set(settings.excluded);
		for (const id of ids) { if (on) set.delete(id); else set.add(id); }
		settings.excluded = Array.from(set);
		clearFocus();
		refreshSelection();
	}

	function selectedEvents() {
		const boxes = Array.from(document.querySelectorAll('#eventList input[data-event]'));
		const checked = boxes.filter(b => b.checked).map(b => b.dataset.event);
		return checked.length === boxes.length ? [] : checked; // leeg = alle
	}

	// ------------------------------------------------------------------
	// 6) Runs en lijnen
	// ------------------------------------------------------------------
	function currentPool() {
		return Trainer.buildPool(state.lines, settings, progress);
	}

	function startRun() {
		if (!state.lines.length) { setFeedback('Laad eerst je repertoire (Obsidian-map of PGN-bestanden).', 'info'); return; }
		const { pool, fallback } = currentPool();
		if (!pool.length) { setFeedback('Geen lijnen in je selectie. Pas de instellingen aan.', 'info'); return; }
		state.run = { total: settings.runLength, done: 0, mistakes: 0, missed: [], start: Date.now() };
		if (fallback) setFeedback('Niets gevonden voor deze oefenset; alle geselecteerde lijnen worden gebruikt.', 'info');
		$('startRun').textContent = 'Nieuwe run';
		nextLine(!fallback);
	}

	function nextLine(clearFeedback = true) {
		clearTimers();
		if (!state.run) return startRun();
		if (state.run.done >= state.run.total) return finishRun();
		const { pool } = currentPool();
		const line = Trainer.pickLine(pool, progress, Math.random, state.lastLineId);
		if (!line) return;
		state.lastLineId = line.id;
		state.drill = new Trainer.Drill(line);
		state.selectedPly = -1;
		state.viewPly = null;
		state.marks = {};
		board.clearSelection();
		if (clearFeedback) setFeedback('', '');
		renderTask();
		drawBoard();
		renderMoves();
		renderNote();
		$('nextBtn').disabled = true;
		scheduleOpponent();
	}

	function scheduleOpponent() {
		const d = state.drill;
		if (!d) return;
		if (d.done) return finishLine();
		if (d.isUserTurn) { updateButtons(); return; }
		updateButtons();
		state.opponentTimer = setTimeout(() => {
			const mv = d.playOpponent();
			if (!mv) return;
			leaveViewing();
			state.marks = { lastMove: [mv.from, mv.to] };
			state.selectedPly = d.ply - 1;
			drawBoard();
			board.animateMove(mv, settings.animMs);
			renderMoves();
			renderNote();
			scheduleOpponent();
		}, settings.pace);
	}

	function userMove(from, to) {
		const d = state.drill;
		if (!d || !d.isUserTurn || isViewing()) return;
		const res = d.tryMove(from, to);
		if (!res.legal) { drawBoard(); return; }
		if (res.ok) {
			state.marks = { lastMove: [from, to], good: [to] };
			state.selectedPly = d.ply - 1;
			setFeedback(d.revealed ? '' : 'Juist!', 'ok');
			drawBoard();
			renderMoves();
			renderNote();
			renderTask();
			scheduleOpponent();
			return;
		}
		// Legaal, maar niet jouw repertoirezet
		state.run && state.run.mistakes++;
		state.marks = { wrong: [from, to], lastMove: state.marks.lastMove };
		if (d.wrongHere >= 2) {
			const exp = d.reveal();
			state.marks.reveal = [exp.from, exp.to];
			setFeedback(`${res.san} is niet je repertoirezet. Speel ${exp.san}.`, 'bad');
		} else {
			setFeedback(`${res.san} is niet je repertoirezet. Probeer opnieuw.`, 'bad');
		}
		renderTask();
		drawBoard();
		setTimeout(() => {
			if (state.drill !== d) return;
			state.marks.wrong = [];
			drawBoard();
		}, 600);
	}

	function finishLine() {
		const d = state.drill;
		if (!d || !state.run) return;
		Trainer.recordResult(progress, d.line.id, d.mistakes);
		state.run.done++;
		if (d.mistakes.length) state.run.missed.push(d.line.id);
		saveProgress();

		let msg = d.mistakes.length ? `Lijn klaar, met ${d.mistakes.length} fout${d.mistakes.length > 1 ? 'en' : ''}.` : 'Lijn foutloos gespeeld!';
		if (d.line.gap) msg += ' Hier stopt de Chessly-cursus.';
		setFeedback(msg, d.mistakes.length ? 'info' : 'done');
		renderTask();
		renderStats();
		updateButtons();
		$('nextBtn').disabled = false;
		$('nextBtn').textContent = state.run.done >= state.run.total ? 'Run afsluiten' : 'Volgende lijn';
		if (settings.autoNext) state.nextTimer = setTimeout(() => nextLine(), 1600);
	}

	function finishRun() {
		const r = state.run;
		const seconds = Math.round((Date.now() - r.start) / 1000);
		progress.runs.push({ date: Date.now(), lines: r.done, mistakes: r.mistakes, seconds });
		progress.runs.sort((a, b) => (a.mistakes / a.lines) - (b.mistakes / b.lines) || a.seconds - b.seconds);
		progress.runs = progress.runs.slice(0, 10);
		progress.lastMissed = Array.from(new Set(r.missed));
		saveProgress();
		state.run = null;
		state.drill = null;
		state.marks = {};
		setFeedback(`Run klaar: ${r.done} lijnen, ${r.mistakes} fouten, ${formatTime(seconds)}.` +
			(progress.lastMissed.length ? ` Kies "Gemist in vorige run" om de ${progress.lastMissed.length} gemiste lijn(en) te herhalen.` : ''), 'done');
		$('startRun').textContent = 'Start run';
		$('nextBtn').disabled = true;
		$('nextBtn').textContent = 'Volgende lijn';
		renderTask();
		renderMoves();
		renderNote();
		renderStats();
		updateButtons();
		drawBoard();
	}

	function resetBoard() {
		clearTimers();
		state.run = null;
		state.drill = null;
		state.marks = {};
		$('startRun').textContent = 'Start run';
		renderTask();
		renderMoves();
		renderNote();
		updateButtons();
		drawBoard();
	}

	function clearTimers() {
		clearTimeout(state.opponentTimer);
		clearTimeout(state.nextTimer);
	}

	// ------------------------------------------------------------------
	// 7) Weergave: opdracht, zetten, uitleg
	// ------------------------------------------------------------------
	function renderTask() {
		const r = state.run, d = state.drill;
		// Tijdens een lijn: het nummer van die lijn; na afloop: het aantal afgewerkte lijnen.
		const current = r ? (d && !d.done ? r.done + 1 : r.done) : 0;
		$('runProgress').textContent = r ? `Lijn ${Math.max(current, 1)}/${r.total} · ${r.mistakes} fout${r.mistakes === 1 ? '' : 'en'}` : '';
		if (!d) {
			$('lineInfo').innerHTML = state.lines.length ? 'Klik op <b>Start run</b> om te beginnen.' : 'Laad je repertoire en klik op Start run.';
			return;
		}
		const l = d.line;
		$('lineInfo').innerHTML =
			`<b>${escapeHtml(l.event)}</b> · je speelt ${l.side === 'w' ? 'wit' : 'zwart'}<br>` +
			(l.studie ? `Chessly: ${escapeHtml(chesslyLabel(l))}<br>` : '') +
			(l.transpose ? `<span class="transpose-note">${escapeHtml(transposeText(l))}</span><br>` : '') +
			`Komt voor in ${l.freq.toString().replace('.', ',')}% van de partijen` + (l.gap ? ' · <span style="color:var(--neon-amber)">niet in de cursus</span>' : '');
	}

	function renderMoves() {
		const d = state.drill;
		const el = $('moveList');
		updateNav();
		if (!d || !d.ply) { el.innerHTML = '<span class="muted">Nog geen zetten.</span>'; return; }
		const sans = d.line.sans.slice(0, d.ply);
		let html = '';
		sans.forEach((san, i) => {
			if (i % 2 === 0) html += `<span class="no">${i / 2 + 1}.</span>`;
			const key = Repertoire.pathKey(d.line.sans, i);
			const mine = (i % 2 === 0) === (d.userColor === 'w');
			const cls = [state.notes[key] ? 'has-note' : '', state.hints[key] ? 'has-hint' : '', hasShapes(key) ? 'has-shapes' : '', i === state.selectedPly ? 'active' : '', mine ? 'mine' : ''].join(' ');
			const title = (state.notes[key] ? 'Heeft uitleg' : 'Nog geen uitleg') + (state.hints[key] ? ' · heeft een hint' : '') + (hasShapes(key) ? ' · heeft een tekening' : '');
			html += `<button type="button" class="${cls}" data-ply="${i}" title="${title}">${escapeHtml(san)}</button>`;
		});
		el.innerHTML = html;
	}

	function hasShapes(key) { return !!(state.shapes[key] && state.shapes[key].length); }

	function renderNote() {
		const d = state.drill;
		const text = $('noteText');
		const link = $('obsidianLink');
		if (!d || state.selectedPly < 0) {
			$('noteMove').textContent = '';
			text.value = '';
			text.disabled = true;
			$('hintText').value = '';
			$('hintText').disabled = true;
			$('hintField').hidden = true;
			$('saveNote').disabled = true;
			$('noteHelp').hidden = false;
			$('reloadSave').hidden = true;
			link.hidden = !d;
			if (d) setObsidianLink(d.line.event);
			$('similarBox').hidden = true;
			renderEval();
			return;
		}
		const i = state.selectedPly;
		const san = d.line.sans[i];
		const label = i % 2 === 0 ? `${i / 2 + 1}.${san}` : `${Math.floor(i / 2) + 1}...${san}`;
		$('noteMove').textContent = label;
		const key = Repertoire.pathKey(d.line.sans, i);
		text.value = state.notes[key] || '';
		text.disabled = false;
		// Een hint heeft alleen zin bij je eigen zetten.
		const mine = (i % 2 === 0) === (d.userColor === 'w');
		$('hintField').hidden = !mine;
		$('hintText').disabled = !mine;
		$('hintText').value = mine ? (state.hints[key] || '') : '';
		$('saveNote').disabled = false;
		$('noteHelp').hidden = true;
		$('noteStatus').textContent = '';
		$('reloadSave').hidden = true;
		link.hidden = false;
		setObsidianLink(d.line.event);
		$('similarSearch').value = '';
		similarOpenKey = null;
		// Ben jij aan zet in een training, dan blijft de lijst dicht: ze zou je zet kunnen verraden.
		$('similarBox').open = state.similarOpen && !awaitingMove();
		renderSimilar();
		renderEval();
	}

	// ------------------------------------------------------------------
	// Vergelijkbare uitleg (onder het tekstvak)
	// ------------------------------------------------------------------
	const SIMILAR_LABEL = { position: 'Zelfde stelling', opening: 'Zelfde zet', move: 'Zelfde zet, andere opening', search: 'Andere zet' };
	const SIMILAR_MAX = 10;
	let similarList = [];
	let similarOpenKey = null;  // pad van het resultaat waarvan het bord openstaat
	let compare = null;         // { el, board }: het kleine bord, één keer gemaakt en telkens hergebruikt

	function renderSimilar() {
		const d = state.drill;
		$('similarBox').hidden = !d || state.selectedPly < 0;
		if ($('similarBox').hidden) return;
		const key = Repertoire.pathKey(d.line.sans, state.selectedPly);
		const query = $('similarSearch').value;
		similarList = Repertoire.similarNotes(state.moveIndex, state.notes, key, d.line.event, query);
		$('similarCount').textContent = `(${similarList.length})`;
		$('similarList').innerHTML = similarList.slice(0, SIMILAR_MAX).map((s, n) => {
			const i = s.sans.length - 1;
			const move = `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}${s.sans[i]}`;
			return `<li data-n="${n}"><button type="button" class="similar-head" aria-expanded="false" title="Toon deze stelling naast de jouwe"><b>${SIMILAR_LABEL[s.kind]}</b> · ${escapeHtml(s.event)} · ${escapeHtml(move)}` +
				(s.count > 1 ? ` · staat bij ${s.count} zetten` : '') + '</button>' +
				`<div class="similar-text">${escapeHtml(s.text)}</div>` +
				`<button type="button" class="small" data-similar="${n}">Overnemen</button></li>`;
		}).join('') || `<li class="muted">${query.trim() ? 'Niets gevonden.' : 'Nog geen uitleg bij dezelfde zet. Zoek hierboven op een woord.'}</li>`;
		$('similarMore').textContent = similarList.length > SIMILAR_MAX ? `Nog ${similarList.length - SIMILAR_MAX} andere: zoek op een woord om te beperken.` : '';
		showCompare();
	}

	/** Het kleine bord onder het geopende resultaat zetten, of weghalen als er geen openstaat. */
	function showCompare() {
		const n = similarList.slice(0, SIMILAR_MAX).findIndex(s => s.key === similarOpenKey);
		$('similarList').querySelectorAll('li[data-n]').forEach(li => {
			const open = Number(li.dataset.n) === n;
			li.classList.toggle('open', open);
			li.querySelector('.similar-head').setAttribute('aria-expanded', open);
		});
		if (n < 0) { similarOpenKey = null; if (compare) compare.el.remove(); return; }
		if (!compare) {
			const el = document.createElement('div');
			el.className = 'compare';
			el.innerHTML = '<div class="mini"></div><div class="compare-info"><div class="compare-moves mono"></div><div class="compare-diff"></div></div>';
			compare = { el, board: new Board(el.querySelector('.mini'), { readOnly: true }) };
		}
		const s = similarList[n];
		const chess = new Chess();
		let last = null;
		for (const san of s.sans) last = chess.move(san);
		const mini = compare.board;
		mini.setPieceSet(settings.pieceSet);
		mini.el.classList.toggle('theme-neon', settings.boardTheme === 'neon');
		mini.setOrientation(board.orientation);
		mini.setPosition(chess.board());
		const diff = Board.diffSquares(board.position, mini.position);
		mini.setMarks({ lastMove: [last.from, last.to], diff });
		mini.render();
		compare.el.querySelector('.compare-moves').textContent = lineLabel(s);
		compare.el.querySelector('.compare-diff').innerHTML = diff.length ?
			`<span class="diff-dot"></span>${diff.length} ${diff.length === 1 ? 'veld verschilt' : 'velden verschillen'} met je stelling` :
			'De stukken staan precies zoals in je stelling.';
		$('similarList').querySelector(`li[data-n="${n}"]`).appendChild(compare.el);
	}

	/** Klik op een resultaat: bord openen, of sluiten als het al openstond. */
	function toggleCompare(n) {
		const key = similarList[n].key;
		similarOpenKey = similarOpenKey === key ? null : key;
		showCompare();
		if (similarOpenKey) compare.el.scrollIntoView({ block: 'nearest' });
	}

	/** Tekst in het vak zetten (achteraan als er al iets staat); opslaan doe je zelf. */
	function takeSimilar(text) {
		const box = $('noteText');
		const old = box.value.trim();
		if (!old.includes(text)) box.value = old ? old + ' ' + text : text;
		$('noteStatus').textContent = 'Overgenomen, nog niet opgeslagen. Pas de tekst aan en klik op Opslaan.';
		box.focus();
	}

	// ------------------------------------------------------------------
	// Stockfish bij de gekozen zet (alleen in de Waarom-kaart)
	// ------------------------------------------------------------------
	const ENGINE_DEPTH = 14;
	let engine = null;
	let evalToken = 0;

	/** UCI-zet (e7e6) -> SAN (e6) in een stelling. */
	function uciToSan(fen, uci) {
		const c = new Chess(fen);
		const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
		return m ? m.san : uci;
	}

	function renderEval() {
		const box = $('evalBox');
		const d = state.drill;
		if (!settings.engine || !d || state.selectedPly < 0 || typeof Worker === 'undefined') { box.hidden = true; return; }
		box.hidden = false;
		const i = state.selectedPly;
		const ch = new Chess();
		for (let k = 0; k < i; k++) ch.move(d.line.sans[k]);
		const fenBefore = ch.fen();
		const played = ch.move(d.line.sans[i]);
		const fenAfter = ch.fen();
		const me = d.userColor;
		const mine = (i % 2 === 0) === (me === 'w');
		const token = ++evalToken;
		if (!engine) engine = new Engine.StockfishEngine();
		engine.cancelAll();
		$('evalBody').innerHTML = '<span class="muted">Stockfish rekent…</span>';
		$('evalBar').style.width = '50%';
		Promise.all([
			engine.analyse(fenBefore, { depth: ENGINE_DEPTH, multipv: 3 }),
			engine.analyse(fenAfter, { depth: ENGINE_DEPTH, multipv: 1 })
		]).then(([before, after]) => {
			if (token !== evalToken) return;
			$('evalBody').innerHTML = evalHtml({ before, after, fenBefore, played, mine, me, label: $('noteMove').textContent });
			const now = after.lines[0] ? Engine.pawns(after.lines[0].score, me) : 0;
			$('evalBar').style.width = Engine.barPercent(now) + '%';
		}).catch(e => {
			if (token !== evalToken || e.message === 'cancelled') return;
			$('evalBody').textContent = 'Stockfish is niet beschikbaar: ' + e.message;
		});
	}

	function evalHtml({ before, after, fenBefore, played, mine, me, label }) {
		const E = Engine;
		if (!before.lines.length || !after.lines.length) return '<span class="muted">Geen analyse: de partij is hier afgelopen.</span>';
		const vBefore = E.pawns(before.lines[0].score, me);
		const vAfter = E.pawns(after.lines[0].score, me);
		const playedUci = played.from + played.to + (played.promotion || '');
		const rank = before.lines.findIndex(l => l.uci === playedUci);
		const top = before.lines.map((l, n) => {
			const san = uciToSan(fenBefore, l.uci);
			const isPlayed = n === rank;
			return `<li class="${isPlayed ? 'played' : ''}">${escapeHtml(san)} <span class="mono">${E.formatScore(l.score, me)}</span>${isPlayed ? ' ✓' : ''}</li>`;
		}).join('');
		const best = E.pawns(before.lines[0].score, me);
		const valPlayed = rank >= 0 ? E.pawns(before.lines[rank].score, me) : vAfter;
		let verdict;
		if (mine) {
			if (rank === 0) {
				const second = before.lines[1] ? E.pawns(before.lines[1].score, me) : null;
				verdict = second === null ? 'Je zet is de beste.' :
					`Je zet is de beste; de volgende keuze is ${E.formatPawns(second - best).replace(/^[−+±]/, '')} slechter (${E.describeDelta(second - best)}).`;
			} else {
				const gap = valPlayed - best;
				verdict = `${rank > 0 ? `Je zet staat op plaats ${rank + 1}` : 'Je zet staat niet in de top 3'}, ${E.formatPawns(gap).replace(/^[−+±]/, '')} onder de beste (${E.describeDelta(gap)}).`;
			}
		} else {
			const delta = vAfter - vBefore;
			verdict = Math.abs(delta) < 0.2 ? 'De tegenstander speelt een goede zet: de stelling verandert nauwelijks.' :
				delta > 0 ? `Deze zet van de tegenstander geeft je ${E.formatPawns(delta).replace(/^[−+±]/, '')} extra (${E.describeDelta(delta)}): zoek waarom hij zwakker is.` :
				`Deze zet van de tegenstander kost je ${E.formatPawns(delta).replace(/^[−+±]/, '')} (${E.describeDelta(delta)}).`;
		}
		return `<div><b>Na ${escapeHtml(label)}:</b> <span class="mono">${E.formatScore(after.lines[0].score, me)}</span> · ${E.describe(vAfter)}` +
			` <span class="muted">(ervoor ${E.formatScore(before.lines[0].score, me)})</span></div>` +
			`<div>${escapeHtml(verdict)}</div>` +
			`<div class="muted small-text">${mine ? 'Beste zetten voor jou' : 'Beste zetten voor de tegenstander'} in de stelling ervoor:</div>` +
			`<ol class="eval-top">${top}</ol>` +
			(rank < 0 ? `<div class="muted small-text">Gespeeld: ${escapeHtml(played.san)} <span class="mono">${E.formatScore(after.lines[0].score, me)}</span></div>` : '') +
			`<div class="muted small-text">Diepte ${Math.min(before.depth, after.depth)} · scores vanuit jouw standpunt (+ = goed voor jou, 1,00 ≈ een pion).</div>`;
	}

	function setObsidianLink(event) {
		const folder = Vault.folderName() || 'Schaakopeningen';
		$('obsidianLink').href = 'obsidian://open?vault=' + encodeURIComponent(settings.vaultName) +
			'&file=' + encodeURIComponent(folder + '/' + event);
	}

	function updateButtons() {
		const d = state.drill;
		const userTurn = !!d && d.isUserTurn;
		$('hintBtn').disabled = !userTurn;
		// Een stip op de knop als je voor deze zet een eigen hint hebt.
		$('hintBtn').classList.toggle('has-text', userTurn && !!state.hints[Repertoire.pathKey(d.line.sans, d.ply)]);
		$('revealBtn').disabled = !userTurn;
	}

	function setFeedback(text, kind) {
		const el = $('feedback');
		el.textContent = text;
		el.className = 'feedback' + (kind ? ' ' + kind : '');
	}

	// ------------------------------------------------------------------
	// 8) Uitleg opslaan
	// ------------------------------------------------------------------
	let saving = Promise.resolve(); // na elkaar opslaan, nooit door elkaar

	/** reload = eerst de nieuwe versie uit de map laden (het bestand is buiten de app gewijzigd). */
	function saveNote(reload) {
		const d = state.drill;
		if (!d || state.selectedPly < 0) return;
		const key = Repertoire.pathKey(d.line.sans, state.selectedPly);
		const form = {
			key,
			note: $('noteText').value.trim(),
			hint: $('hintText').disabled ? null : $('hintText').value.trim(),
			// Alleen als het bord de stelling na deze zet toont, en er iets aan de tekening veranderd is.
			shapes: key === state.shapesKey && shapesChanged() ? currentShapes().slice() : null
		};
		$('reloadSave').hidden = true;
		saving = saving.then(() => storeNote(form, reload === true)).catch(e => {
			$('noteStatus').textContent = 'Opslaan is mislukt: ' + e.message + ' Klik op "Opnieuw verbinden" en probeer opnieuw.';
		});
	}

	/** Bestanden waarin een lijn door deze zet gaat. */
	function filesWith(key) {
		return state.files.filter(f => f.lines.some(l => (l.sans.join(' ') + ' ').startsWith(key + ' ')));
	}

	async function storeNote(form, reload) {
		const key = form.key;
		const vault = state.source === 'vault';
		if (vault) {
			if (reload) {
				const problem = await mergeWithVault(form);
				if (problem) { $('noteStatus').textContent = problem; return; }
			}
			const stale = await Vault.changedOnDisk(filesWith(key).map(f => f.name));
			if (stale.length) {
				$('noteStatus').textContent = `Nog niet opgeslagen: ${stale.join(', ')} is buiten de app gewijzigd sinds je het laadde. Je tekst staat hierboven nog. ` +
					'Met de knop hieronder laadt de app de nieuwe versie en zet ze je tekst erin.';
				$('reloadSave').hidden = false;
				return;
			}
		}

		if (form.note) state.notes[key] = form.note; else delete state.notes[key];
		if (form.hint !== null) { if (form.hint) state.hints[key] = form.hint; else delete state.hints[key]; }
		if (form.shapes) {
			state.shapes[key] = form.shapes;
			if (key === state.shapesKey) {
				state.shapesHidden = false;
				board.setShapes(form.shapes);
			}
		}

		if (vault) {
			// Alleen bestanden herschrijven met een lijn die door deze zet gaat.
			const changed = filesWith(key);
			for (const f of changed) await Vault.writePgn(f.name, Repertoire.toPgn(f.lines, state.notes, state.hints, state.shapes));
			$('noteStatus').textContent = `Opgeslagen in ${changed.map(f => f.name).join(', ')}.`;
		} else {
			if (form.note) localNotes[key] = form.note; else delete localNotes[key];
			save(KEYS.notes, localNotes);
			if (form.hint !== null) {
				if (form.hint) localHints[key] = form.hint; else delete localHints[key];
				save(KEYS.hints, localHints);
			}
			if (form.shapes) { localShapes[key] = state.shapes[key]; save(KEYS.shapes, localShapes); }
			$('noteStatus').textContent = 'Opgeslagen in deze browser. Gebruik "Download PGN" of koppel de Obsidian-map om het in je PGN te zetten.';
		}
		refreshNoteViews();
	}

	function refreshNoteViews() {
		renderMoves();
		renderShapeRow();
		renderSimilar();
		updateButtons();
	}

	/**
	 * De nieuwe versie uit de map laden zonder de training af te breken, en je tekst
	 * samenvoegen met wat er nu staat. Geeft een melding terug als opslaan niet kan.
	 */
	async function mergeWithVault(form) {
		const key = form.key;
		const files = await Vault.readPgns();
		const errors = files.flatMap(f => Repertoire.parsePgn(f.text, f.name).errors);
		if (errors.length) return `Niet opgeslagen: de nieuwe versie bevat een leesfout (${errors[0]}). Je tekst staat hierboven nog.`;
		const before = { note: state.notes[key], hint: state.hints[key], shapes: Repertoire.shapeTags(state.shapes[key]) };
		const drawn = shapesChanged();
		setRepertoire(files, 'vault');
		if (!drawn && !state.shapesHidden) board.setShapes(savedShapes());
		refreshNoteViews();
		if (!filesWith(key).length) return 'Niet opgeslagen: deze zet staat niet meer in je repertoire. Je tekst staat hierboven nog.';

		const note = Repertoire.mergeText(before.note, form.note, state.notes[key]);
		const hint = form.hint === null ? null : Repertoire.mergeText(before.hint, form.hint, state.hints[key]);
		const now = Repertoire.shapeTags(state.shapes[key]);
		const other = [];
		if (note.conflict) other.push(`de uitleg "${state.notes[key] || '(leeg)'}"`);
		if (hint && hint.conflict) other.push(`de hint "${state.hints[key] || '(leeg)'}"`);
		if (form.shapes && now !== before.shapes && now !== Repertoire.shapeTags(form.shapes)) other.push('een andere tekening');
		form.note = note.value;
		if (hint) form.hint = hint.value;
		// Wat je zelf niet wijzigde, komt uit het bestand.
		const d = state.drill;
		if (d && state.selectedPly >= 0 && Repertoire.pathKey(d.line.sans, state.selectedPly) === key) {
			$('noteText').value = form.note;
			if (hint) $('hintText').value = form.hint;
		}
		return other.length ? `Nieuwe versie geladen, nog niet opgeslagen: bij deze zet staat daar ${other.join(' en ')}. Klik op Opslaan om dat te vervangen door wat jij hier hebt.` : '';
	}

	function downloadPgns() {
		for (const f of state.files) {
			const blob = new Blob([Repertoire.toPgn(f.lines, state.notes, state.hints, state.shapes)], { type: 'application/x-chess-pgn' });
			const a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = f.name;
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 1000);
		}
	}

	// ------------------------------------------------------------------
	// 9) Statistieken
	// ------------------------------------------------------------------
	function renderStats() {
		const { pool } = Trainer.buildPool(state.lines, Object.assign({}, settings, { set: 'all' }), progress);
		const rows = pool.map(l => ({ l, s: progress.lines[l.id], rate: Trainer.errorRate(progress.lines[l.id]) }));
		rows.sort((a, b) => {
			const ra = a.rate === null ? -1 : a.rate, rb = b.rate === null ? -1 : b.rate;
			return rb - ra || b.l.freq - a.l.freq;
		});
		$('lineTable').querySelector('tbody').innerHTML = rows.map(({ l, s, rate }) => {
			const dots = s ? s.history.map(h => `<span class="dot ${h ? 'g' : 'r'}"></span>`).join('') : '';
			const sub = [chesslyLabel(l), l.transpose ? '↪ transpositie' + (l.transposeMove ? ' via ' + l.transposeMove : '') : '', l.gap ? 'gat' : ''].filter(Boolean).join(' · ');
			return `<tr><td>${escapeHtml(l.event)}${sub ? `<span class="opening-sub" title="${escapeHtml(transposeText(l) || sub)}">${escapeHtml(sub)}</span>` : ''}</td>` +
				`<td class="mono">${escapeHtml(lineLabel(l, 4))}</td>` +
				`<td class="num">${s ? s.attempts : 0}</td>` +
				`<td class="num">${rate === null ? '–' : Math.round((1 - rate) * 100) + '%'}</td>` +
				`<td><span class="dots">${dots}</span></td></tr>`;
		}).join('') || '<tr><td colspan="5" class="muted">Nog geen lijnen.</td></tr>';

		$('runTable').querySelector('tbody').innerHTML = progress.runs.map(r =>
			`<tr><td>${new Date(r.date).toLocaleDateString('nl-BE')}</td><td class="num">${r.lines}</td><td class="num">${r.mistakes}</td><td class="num">${formatTime(r.seconds)}</td></tr>`
		).join('') || '<tr><td colspan="4" class="muted">Nog geen runs.</td></tr>';

		const practiced = rows.filter(r => r.s && r.s.attempts).length;
		$('statsSummary').textContent = rows.length ? `${practiced} van ${rows.length} lijnen geoefend` : '';
	}

	let resetArmed = false;
	function resetStats() {
		const btn = $('resetStats');
		if (!resetArmed) {
			resetArmed = true;
			btn.textContent = 'Klik nogmaals om te wissen';
			btn.classList.add('confirm');
			setTimeout(() => { resetArmed = false; btn.textContent = 'Reset stats'; btn.classList.remove('confirm'); }, 3000);
			return;
		}
		resetArmed = false;
		progress = Trainer.emptyProgress();
		saveProgress();
		btn.textContent = 'Reset stats';
		btn.classList.remove('confirm');
		renderStats();
	}

	// ------------------------------------------------------------------
	// 10) Instellingen
	// ------------------------------------------------------------------
	function updateSummary() {
		const side = { w: 'Wit', b: 'Zwart', both: 'Wit en zwart' }[settings.side];
		const setName = { all: 'Alles', weakest: 'Zwakste 5', missed: 'Gemist in vorige run', new: 'Nog nooit geoefend' }[settings.set];
		const { pool } = state.lines.length ? currentPool() : { pool: [] };
		$('settingsSummary').textContent = `${settings.focus ? 'Eigen keuze' : side} · ${setName} · ${settings.runLength} lijnen per run` + (state.lines.length ? ` · ${pool.length} lijnen in de selectie` : '');
		$('paceValue').textContent = (settings.pace / 1000).toFixed(1).replace('.', ',') + ' s';
		$('animValue').textContent = settings.animMs ? (settings.animMs / 1000).toFixed(2).replace('.', ',') + ' s' : 'uit';
	}

	/** Stukkenset en bordkleuren toepassen. */
	function applyLook() {
		board.setPieceSet(settings.pieceSet);
		$('board').classList.toggle('theme-neon', settings.boardTheme === 'neon');
		board.render();
		if (similarOpenKey) showCompare();
	}

	function initSettingsUi() {
		$('practiceSet').value = settings.set;
		$('runLength').value = settings.runLength;
		$('pace').value = settings.pace;
		$('animMs').value = settings.animMs;
		$('autoNext').checked = settings.autoNext;
		$('engineOn').checked = settings.engine;
		$('includeGaps').checked = settings.includeGaps;
		$('vaultName').value = settings.vaultName;
		$('pieceSet').value = settings.pieceSet;
		$('boardTheme').value = settings.boardTheme;
		applyLook();

		const ui = load(KEYS.ui, { settingsOpen: true });
		setSettingsOpen(ui.settingsOpen !== false);

		document.querySelectorAll('input[name="side"]').forEach(r => r.addEventListener('change', () => {
			settings.side = r.value;
			settings.events = [];
			clearFocus();
			buildSelectionUi();
			renderStats();
			updateSummary();
			if (!state.run) drawBoard();
		}));
		$('eventList').addEventListener('change', () => {
			settings.events = selectedEvents();
			clearFocus();
			refreshSelection();
		});
		$('lineList').addEventListener('change', (e) => {
			const { line, group } = e.target.dataset;
			if (line) setLines([line], e.target.checked);
			else if (group) setLines(shownGroups[group].lines.map(l => l.id), e.target.checked);
		});
		$('lineList').addEventListener('click', (e) => {
			const button = e.target.closest('button[data-focus]');
			if (!button) return;
			const { label, lines } = shownGroups[button.dataset.focus];
			setFocus(lines, label + (shownQuery ? `, gezocht op "${shownQuery}"` : ''));
		});
		$('lineSearch').addEventListener('input', renderLineList);
		$('focusFound').addEventListener('click', () => setFocus(Finder.uniqueLines(foundEntries), `gezocht op "${shownQuery}"`));
		$('focusBack').addEventListener('click', () => { clearFocus(); refreshSelection(); });
		// Tijdens het zoeken gelden deze twee alleen voor de gevonden lijnen.
		$('linesAll').addEventListener('click', () => setLines(foundEntries.map(e => e.line.id), true));
		$('linesNone').addEventListener('click', () => setLines(foundEntries.map(e => e.line.id), false));
		$('practiceSet').addEventListener('change', e => { settings.set = e.target.value; saveSettings(); updateSummary(); });
		$('runLength').addEventListener('change', e => {
			settings.runLength = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 10));
			e.target.value = settings.runLength;
			saveSettings(); updateSummary();
		});
		$('pace').addEventListener('input', e => { settings.pace = Number(e.target.value); saveSettings(); updateSummary(); });
		$('animMs').addEventListener('input', e => { settings.animMs = Number(e.target.value); saveSettings(); updateSummary(); });
		$('autoNext').addEventListener('change', e => { settings.autoNext = e.target.checked; saveSettings(); });
		$('engineOn').addEventListener('change', e => { settings.engine = e.target.checked; saveSettings(); renderEval(); });
		$('includeGaps').addEventListener('change', e => { settings.includeGaps = e.target.checked; saveSettings(); refreshSelection(); });
		$('pieceSet').addEventListener('change', e => { settings.pieceSet = e.target.value; saveSettings(); applyLook(); });
		$('boardTheme').addEventListener('change', e => { settings.boardTheme = e.target.value; saveSettings(); applyLook(); });
		$('vaultName').addEventListener('change', e => { settings.vaultName = e.target.value.trim() || DEFAULT_SETTINGS.vaultName; saveSettings(); renderNote(); });
		$('toggleSettings').addEventListener('click', () => {
			const open = $('settingsBody').hidden;
			setSettingsOpen(open);
			save(KEYS.ui, { settingsOpen: open });
		});
	}

	function setSettingsOpen(open) {
		$('settingsBody').hidden = !open;
		$('toggleSettings').textContent = open ? 'Inklappen' : 'Openklappen';
	}

	// ------------------------------------------------------------------
	// 11) Knoppen, sneltoetsen en opstart
	// ------------------------------------------------------------------
	function initEvents() {
		$('startRun').addEventListener('click', startRun);
		$('nextBtn').addEventListener('click', () => nextLine());
		$('hintBtn').addEventListener('click', () => {
			const d = state.drill;
			if (!d || !d.isUserTurn) return;
			if (isViewing()) goToPly(Infinity);
			// Stap 1: je eigen hinttekst (als die er is). Stap 2: het stuk dat moet bewegen.
			if (state.hintPly !== d.ply) { state.hintPly = d.ply; state.hintStep = 0; }
			const text = state.hints[Repertoire.pathKey(d.line.sans, d.ply)];
			if (text && state.hintStep === 0) {
				state.hintStep = 1;
				setFeedback('Hint: ' + text + ' (nog eens H toont het stuk)', 'info');
				return;
			}
			const exp = d.expectedMove();
			state.hintStep = 2;
			state.marks = Object.assign({}, state.marks, { hint: [exp.from] });
			setFeedback((text ? 'Hint: ' + text + ' · ' : 'Hint: ') + 'dit stuk moet bewegen.', 'info');
			drawBoard();
		});
		$('revealBtn').addEventListener('click', () => {
			const d = state.drill;
			if (!d || !d.isUserTurn) return;
			const wasMistake = d.mistakes.includes(d.ply);
			const exp = d.reveal();
			if (!wasMistake && state.run) state.run.mistakes++;
			state.marks = Object.assign({}, state.marks, { reveal: [exp.from, exp.to] });
			setFeedback(`De juiste zet is ${exp.san}. Speel hem op het bord.`, 'info');
			renderTask();
			drawBoard();
		});
		$('moveList').addEventListener('click', (e) => {
			const b = e.target.closest('button[data-ply]');
			if (!b) return;
			goToPly(Number(b.dataset.ply) + 1);
		});
		$('navStart').addEventListener('click', () => goToPly(0));
		$('navBack').addEventListener('click', () => goToPly(shownPly() - 1));
		$('navFwd').addEventListener('click', () => goToPly(shownPly() + 1));
		$('navEnd').addEventListener('click', () => goToPly(Infinity));
		$('copyFen').addEventListener('click', () => copyText(shownChess().fen(), 'FEN'));
		$('copyPgn').addEventListener('click', () => {
			const pgn = shownChess().pgn() || '';
			copyText(pgn ? pgn + ' *' : '*', 'PGN');
		});
		$('saveNote').addEventListener('click', () => saveNote());
		$('reloadSave').addEventListener('click', () => saveNote(true));
		$('similarSearch').addEventListener('input', renderSimilar);
		$('similarBox').querySelector('summary').addEventListener('click', () => {
			if (!awaitingMove()) state.similarOpen = !$('similarBox').open; // de klik zelf klapt pas hierna om
		});
		$('similarList').addEventListener('click', (e) => {
			const b = e.target.closest('button[data-similar]');
			if (b) { takeSimilar(similarList[Number(b.dataset.similar)].text); return; }
			const li = e.target.closest('li[data-n]');
			// Tekst selecteren of op het kleine bord klikken sluit het niet.
			if (li && !e.target.closest('.compare') && !String(getSelection())) toggleCompare(Number(li.dataset.n));
		});
		$('showShapes').addEventListener('click', () => {
			const all = currentShapes();
			state.shapesHidden = false;
			board.setShapes(all);
			renderShapeRow();
		});
		$('clearShapes').addEventListener('click', () => { board.setShapes([]); renderShapeRow(); });
		for (const id of ['noteText', 'hintText']) {
			$(id).addEventListener('keydown', (e) => {
				if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); }
			});
		}
		$('downloadPgn').addEventListener('click', downloadPgns);
		$('resetStats').addEventListener('click', resetStats);

		$('pickVault').addEventListener('click', async () => {
			try {
				await Vault.pick();
				$('reconnectVault').hidden = true;
				await loadFromVault();
			} catch (e) {
				if (e.name !== 'AbortError') setStatus('Kon de map niet openen: ' + e.message, 'warn');
			}
		});
		$('reconnectVault').addEventListener('click', async () => {
			try {
				await Vault.reconnect(state.pendingVault);
				$('reconnectVault').hidden = true;
				await loadFromVault();
			} catch (e) {
				setStatus(e.message, 'warn');
			}
		});
		$('pgnFiles').addEventListener('change', async (e) => {
			const files = await Promise.all(Array.from(e.target.files).map(async f => ({ name: f.name, text: await f.text() })));
			if (files.length) applyFiles(files, 'files');
			e.target.value = '';
		});

		document.addEventListener('keydown', (e) => {
			if (e.target.closest && e.target.closest('input, textarea, select, summary')) return;
			if (e.key === 'h' || e.key === 'H') $('hintBtn').click();
			const nav = { ArrowLeft: 'navBack', ArrowRight: 'navFwd', Home: 'navStart', End: 'navEnd' }[e.key];
			if (nav && state.drill) { e.preventDefault(); $(nav).click(); }
			if (e.key === ' ' && !$('nextBtn').disabled) { e.preventDefault(); $('nextBtn').click(); }
		});
	}

	async function init() {
		initSettingsUi();
		initEvents();
		buildSelectionUi();
		renderStats();
		updateSummary();
		resetBoard();

		if (!Vault.supported()) {
			$('pickVault').disabled = true;
			$('vaultHelp').textContent = 'Deze browser kan geen map koppelen. Gebruik Chrome of Edge, of open de PGN-bestanden los.';
			return;
		}
		const saved = await Vault.restore();
		if (!saved) return;
		if (saved.permission === 'granted') {
			await Vault.use(saved.handle);
			try { await loadFromVault(); } catch (e) { setStatus('Kon de bewaarde map niet lezen: ' + e.message, 'warn'); }
		} else {
			state.pendingVault = saved.handle;
			$('reconnectVault').hidden = false;
			$('reconnectVault').textContent = `Opnieuw verbinden met "${saved.handle.name}"`;
			setStatus('Klik op "Opnieuw verbinden" om je repertoire te laden', 'warn');
		}
	}

	// ------------------------------------------------------------------
	// 12) Kleine hulpjes
	// ------------------------------------------------------------------
	function escapeHtml(s) {
		return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	}
	function formatTime(sec) {
		const m = Math.floor(sec / 60), s = sec % 60;
		return `${m}:${String(s).padStart(2, '0')}`;
	}

	init();
})();
