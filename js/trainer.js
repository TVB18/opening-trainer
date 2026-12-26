// ============================================================================
// Trainer: lijnen kiezen, een lijn drillen, voortgang bijhouden
// ============================================================================
// Pure logica zonder DOM, zodat de tests ze rechtstreeks kunnen gebruiken.
//
// Werking van één opdracht:
// - de app kiest een lijn (gewogen naar frequentie en naar hoe zwak je ze kent)
// - de tegenstander speelt de zetten van die lijn
// - jij speelt jouw zetten; een foute zet wordt teruggedraaid en telt als fout
// - de opdracht is klaar als het einde van de lijn bereikt is
//
// Voortgang per lijn: aantal keer geoefend, aantal keer foutloos, de laatste
// 10 resultaten (1 = foutloos, 0 = met fouten) en fouten per zet.

(function (root, factory) {
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = factory(require('../vendor/chess.js').Chess);
	} else {
		root.Trainer = factory(root.Chess);
	}
})(typeof self !== 'undefined' ? self : this, function (Chess) {

	const HISTORY_LEN = 10;

	// ------------------------------------------------------------------
	// 1) Voortgang
	// ------------------------------------------------------------------

	function emptyProgress() {
		return { lines: {}, runs: [], lastMissed: [] };
	}

	function lineStats(progress, id) {
		if (!progress.lines[id]) progress.lines[id] = { attempts: 0, clean: 0, history: [], errorsByPly: {}, last: 0 };
		return progress.lines[id];
	}

	/** Foutpercentage over de laatste resultaten (0..1); null als nooit geoefend. */
	function errorRate(stats) {
		if (!stats || !stats.history.length) return null;
		const fails = stats.history.filter(x => x === 0).length;
		return fails / stats.history.length;
	}

	/** Registreer het resultaat van één afgewerkte lijn. */
	function recordResult(progress, id, mistakePlies, now) {
		const s = lineStats(progress, id);
		s.attempts++;
		const clean = mistakePlies.length === 0;
		if (clean) s.clean++;
		s.history.push(clean ? 1 : 0);
		if (s.history.length > HISTORY_LEN) s.history.splice(0, s.history.length - HISTORY_LEN);
		for (const ply of mistakePlies) s.errorsByPly[ply] = (s.errorsByPly[ply] || 0) + 1;
		s.last = now || Date.now();
		return s;
	}

	// ------------------------------------------------------------------
	// 2) Lijnen selecteren en kiezen
	// ------------------------------------------------------------------

	/**
	 * Filter de lijnen volgens de instellingen.
	 * settings: { side: 'w'|'b'|'both', events: [..] (leeg = alle),
	 *             excluded: [ids], focus: { ids } (alleen deze lijnen; gaat voor op
	 *             kleur, openingen en excluded), includeGaps: bool, set: 'all'|'weakest'|'missed'|'new' }
	 */
	function buildPool(lines, settings, progress) {
		const events = settings.events || [];
		const excluded = new Set(settings.excluded || []);
		const focus = settings.focus ? new Set(settings.focus.ids) : null;
		const selected = l => focus ? focus.has(l.id) :
			(settings.side === 'both' || !settings.side || l.side === settings.side) &&
			(!events.length || events.includes(l.event)) &&
			!excluded.has(l.id);
		let pool = lines.filter(l =>
			selected(l) &&
			(settings.includeGaps || !l.gap)
		);

		const set = settings.set || 'all';
		let narrowed = pool;
		if (set === 'weakest') {
			narrowed = pool
				.filter(l => progress.lines[l.id] && progress.lines[l.id].attempts > 0)
				.sort((a, b) => (errorRate(progress.lines[b.id]) - errorRate(progress.lines[a.id])) || (b.freq - a.freq))
				.filter(l => errorRate(progress.lines[l.id]) > 0)
				.slice(0, 5);
		} else if (set === 'missed') {
			const missed = new Set(progress.lastMissed || []);
			narrowed = pool.filter(l => missed.has(l.id));
		} else if (set === 'new') {
			narrowed = pool.filter(l => !progress.lines[l.id] || !progress.lines[l.id].attempts);
		}
		// Niets gevonden? Dan alle lijnen, zoals in de Guitar-trainer.
		return { pool: narrowed.length ? narrowed : pool, fallback: set !== 'all' && !narrowed.length };
	}

	/**
	 * Gewicht van een lijn: frequentie × zwakte.
	 * Nooit geoefend telt dubbel; elke fout in de laatste resultaten verhoogt de kans.
	 */
	function lineWeight(line, progress) {
		const rate = errorRate(progress.lines[line.id]);
		const weakness = rate === null ? 2 : 1 + 4 * rate;
		return line.freq * weakness;
	}

	/** Kies een lijn; vermijd indien mogelijk de vorige. rng() geeft 0..1. */
	function pickLine(pool, progress, rng, avoidId) {
		if (!pool.length) return null;
		const candidates = pool.length > 1 ? pool.filter(l => l.id !== avoidId) : pool;
		const weights = candidates.map(l => lineWeight(l, progress));
		const total = weights.reduce((a, b) => a + b, 0);
		let r = (rng || Math.random)() * total;
		for (let i = 0; i < candidates.length; i++) {
			r -= weights[i];
			if (r < 0) return candidates[i];
		}
		return candidates[candidates.length - 1];
	}

	// ------------------------------------------------------------------
	// 3) Eén lijn drillen
	// ------------------------------------------------------------------

	class Drill {
		constructor(line) {
			this.line = line;
			this.chess = new Chess();
			this.ply = 0;               // aantal gespeelde zetten
			this.mistakes = [];         // ply-indexen waar een fout gemaakt is
			this.wrongHere = 0;         // aantal foute pogingen op de huidige zet
			this.revealed = false;      // juiste zet getoond op de huidige zet
		}

		get userColor() { return this.line.side; }
		get done() { return this.ply >= this.line.sans.length; }
		get turn() { return this.chess.turn(); }
		get isUserTurn() { return !this.done && this.chess.turn() === this.userColor; }
		get expectedSan() { return this.done ? null : this.line.sans[this.ply]; }

		/** Verwachte zet als object { from, to, san } (voor hints en de pijl). */
		expectedMove() {
			const san = this.expectedSan;
			if (!san) return null;
			const mv = this.chess.moves({ verbose: true }).find(m => m.san === san);
			return mv ? { from: mv.from, to: mv.to, san: mv.san } : null;
		}

		/** Zet van de tegenstander spelen. */
		playOpponent() {
			if (this.done || this.isUserTurn) return null;
			const mv = this.chess.move(this.expectedSan);
			this.ply++;
			this.wrongHere = 0;
			this.revealed = false;
			return mv;
		}

		/**
		 * Zet van de speler proberen.
		 * @returns {{ ok: boolean, legal: boolean, san?: string, expected?: string }}
		 */
		tryMove(from, to, promotion) {
			if (!this.isUserTurn) return { ok: false, legal: false };
			const mv = this.chess.move({ from, to, promotion: promotion || 'q' });
			if (!mv) return { ok: false, legal: false };
			if (mv.san === this.expectedSan) {
				this.ply++;
				this.wrongHere = 0;
				this.revealed = false;
				return { ok: true, legal: true, san: mv.san };
			}
			// Legaal maar niet het repertoire: terugdraaien en fout noteren.
			this.chess.undo();
			this.wrongHere++;
			if (!this.mistakes.includes(this.ply)) this.mistakes.push(this.ply);
			return { ok: false, legal: true, san: mv.san, expected: this.expectedSan };
		}

		/** Juiste zet tonen: telt als fout op deze zet. */
		reveal() {
			if (!this.isUserTurn) return null;
			this.revealed = true;
			if (!this.mistakes.includes(this.ply)) this.mistakes.push(this.ply);
			return this.expectedMove();
		}
	}

	return { emptyProgress, lineStats, errorRate, recordResult, buildPool, lineWeight, pickLine, Drill, HISTORY_LEN };
});
