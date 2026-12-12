// ============================================================================
// Engine: Stockfish in de browser (vendor/stockfish, lite, één thread)
// ============================================================================
// Stockfish praat UCI: we sturen "position fen ..." en "go depth N", en lezen
// de "info ... score cp 35 ... pv e7e6 ..."-regels terug. Een score is altijd
// gezien vanuit de speler die aan zet is; we zetten alles om naar het
// standpunt van wit, zodat posities vóór en na een zet vergelijkbaar zijn.
//
// De rekenfuncties (parseInfo, toWhite, ...) werken ook in Node voor de tests.
// De klasse Engine gebruikt een Web Worker en bestaat dus alleen in de browser.

(function (root, factory) {
	if (typeof module !== 'undefined' && module.exports) module.exports = factory();
	else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {

	const ENGINE_FILE = 'vendor/stockfish/stockfish-19-lite-single.js';
	const CACHE_KEY = 'opening-trainer-engine';
	const CACHE_MAX = 4000;
	const MATE = 100;  // een mat telt als 100 pionnen, om te kunnen vergelijken

	// ------------------------------------------------------------------
	// 1) Rekenfuncties
	// ------------------------------------------------------------------

	/** "info depth 12 multipv 2 score cp -35 ... pv e7e6 g1f3" -> object, of null */
	function parseInfo(line) {
		if (!/^info\b/.test(line) || !/\bscore\b/.test(line) || !/\bpv\b/.test(line)) return null;
		if (/\b(lowerbound|upperbound)\b/.test(line)) return null;  // tussentijdse grens, geen echte score
		const num = (re) => { const m = line.match(re); return m ? Number(m[1]) : null; };
		const score = {};
		const cp = num(/\bscore cp (-?\d+)/), mate = num(/\bscore mate (-?\d+)/);
		if (cp !== null) score.cp = cp;
		else if (mate !== null) score.mate = mate;
		else return null;
		return {
			depth: num(/\bdepth (\d+)/),
			multipv: num(/\bmultipv (\d+)/) || 1,
			score,
			pv: line.replace(/^.*\bpv\s+/, '').trim().split(/\s+/)
		};
	}

	/** Score van "speler aan zet" naar "standpunt van wit". */
	function toWhite(score, sideToMove) {
		if (sideToMove === 'w') return Object.assign({}, score);
		return 'mate' in score ? { mate: -score.mate } : { cp: -score.cp };
	}

	/** Score in pionnen vanuit een kleur ('w' of 'b'); mat = ±100. */
	function pawns(scoreWhite, color) {
		const v = 'mate' in scoreWhite
			? (scoreWhite.mate > 0 ? MATE : -MATE)
			: scoreWhite.cp / 100;
		return color === 'b' ? -v : v;
	}

	/** "+0,35" / "−1,20" / "mat in 3" / "mat tegen jou in 2" vanuit een kleur. */
	function formatScore(scoreWhite, color) {
		if ('mate' in scoreWhite) {
			const m = color === 'b' ? -scoreWhite.mate : scoreWhite.mate;
			return m > 0 ? `mat in ${m}` : `mat tegen jou in ${-m}`;
		}
		return formatPawns(pawns(scoreWhite, color));
	}

	function formatPawns(v) {
		const s = Math.abs(v).toFixed(2).replace('.', ',');
		return (v > 0.005 ? '+' : v < -0.005 ? '−' : '±') + s;
	}

	/** Woorden bij een score vanuit jouw standpunt. */
	function describe(v) {
		const a = Math.abs(v);
		const who = v > 0 ? 'voor jou' : 'voor de tegenstander';
		if (a >= MATE) return v > 0 ? 'je zet mat' : 'je wordt mat gezet';
		if (a < 0.3) return 'ongeveer gelijk';
		if (a < 0.8) return 'klein voordeel ' + who;
		if (a < 2) return 'duidelijk voordeel ' + who;
		return 'winnend ' + who;
	}

	/** Hoe groot is het verschil tussen twee scores (in pionnen, jouw standpunt)? */
	function describeDelta(d) {
		const a = Math.abs(d);
		if (a < 0.2) return 'geen echt verschil';
		if (a < 0.5) return 'klein verschil';
		if (a < 1) return 'merkbaar verschil';
		return 'groot verschil';
	}

	/** Breedte (0–100) van de evaluatiebalk voor jouw kleur. */
	function barPercent(v) {
		return Math.round(50 + 50 * Math.tanh(v / 3));
	}

	// ------------------------------------------------------------------
	// 2) De engine zelf (Web Worker)
	// ------------------------------------------------------------------

	class StockfishEngine {
		constructor(file = ENGINE_FILE, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
			this.file = file;
			this.storage = storage;
			this.worker = null;
			this.ready = null;
			this.queue = [];
			this.current = null;
			this.multipv = 1;
			this.cache = this.loadCache();
		}

		loadCache() {
			try { return JSON.parse(this.storage && this.storage.getItem(CACHE_KEY)) || {}; } catch (e) { return {}; }
		}

		saveCache() {
			if (!this.storage) return;
			const keys = Object.keys(this.cache);
			if (keys.length > CACHE_MAX) for (const k of keys.slice(0, keys.length - CACHE_MAX)) delete this.cache[k];
			try { this.storage.setItem(CACHE_KEY, JSON.stringify(this.cache)); } catch (e) { /* opslag vol: niet erg */ }
		}

		start() {
			if (this.ready) return this.ready;
			this.ready = new Promise((resolve, reject) => {
				try { this.worker = new Worker(this.file); } catch (e) { reject(e); return; }
				this.worker.onerror = (e) => reject(new Error('Stockfish kon niet laden: ' + (e.message || e)));
				this.worker.onmessage = (ev) => this.onLine(String(ev.data));
				this.onReady = resolve;
				this.send('uci');
			});
			return this.ready;
		}

		send(cmd) { this.worker.postMessage(cmd); }

		onLine(line) {
			if (line === 'uciok') { this.send('isready'); return; }
			if (line === 'readyok') { if (this.onReady) { const r = this.onReady; this.onReady = null; r(); } return; }
			const job = this.current;
			if (!job) return;
			const info = parseInfo(line);
			if (info && info.depth !== null) {
				const prev = job.lines[info.multipv - 1];
				if (!prev || info.depth >= prev.depth) job.lines[info.multipv - 1] = info;
				return;
			}
			if (/^bestmove\b/.test(line)) {
				this.current = null;
				if (job.cancelled) job.reject(new Error('cancelled'));
				else {
					const side = job.fen.split(' ')[1];
					const result = {
						depth: Math.min(...job.lines.filter(Boolean).map(l => l.depth)),
						lines: job.lines.filter(Boolean).map(l => ({ uci: l.pv[0], score: toWhite(l.score, side), pv: l.pv }))
					};
					this.cache[job.key] = result;
					this.saveCache();
					job.resolve(result);
				}
				this.next();
			}
		}

		/** Analyseer een stelling. Resultaat: { depth, lines: [{ uci, score (wit), pv }] } */
		analyse(fen, { depth = 14, multipv = 1 } = {}) {
			const key = `${depth}|${multipv}|${fen}`;
			if (this.cache[key]) return Promise.resolve(this.cache[key]);
			return new Promise((resolve, reject) => {
				this.queue.push({ key, fen, depth, multipv, resolve, reject, lines: [] });
				this.start().then(() => { if (!this.current) this.next(); }, reject);
			});
		}

		next() {
			const job = this.queue.shift();
			if (!job) return;
			this.current = job;
			if (job.multipv !== this.multipv) { this.send(`setoption name MultiPV value ${job.multipv}`); this.multipv = job.multipv; }
			this.send(`position fen ${job.fen}`);
			this.send(`go depth ${job.depth}`);
		}

		/** Laat alles vallen wat nog niet klaar is (bv. als je een andere zet aanklikt). */
		cancelAll() {
			for (const job of this.queue.splice(0)) job.reject(new Error('cancelled'));
			if (this.current && !this.current.cancelled) { this.current.cancelled = true; this.send('stop'); }
		}
	}

	return { parseInfo, toWhite, pawns, formatScore, formatPawns, describe, describeDelta, barPercent, StockfishEngine, MATE };
});
