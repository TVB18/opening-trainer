// ============================================================================
// Board: een eenvoudig schaakbord in HTML (geen externe bibliotheek)
// ============================================================================
// - 64 vakjes in een CSS-grid, stukken als SVG (pieces/<set>/wK.svg ...) of als
//   schaaksymbolen (♚♛♜♝♞♟) wanneer de set 'unicode' is
// - zetten met klikken (stuk, dan doelvak) of slepen
// - markeringen: laatste zet, geselecteerd vak, legale doelen, hint, fout
// - eigen pijlen en cirkels met de rechtermuisknop; ze verdwijnen bij een linkerklik
//   op het bord of zodra de stelling verandert (bewaren doet de app, zie setShapes)
//
// De app geeft callbacks mee:
//   canPick(square)        -> mag de speler dit stuk oppakken?
//   targets(square)        -> lijst met legale doelvakken
//   onMove(from, to)       -> de speler heeft een zet gedaan
//   onShapes(cleared)      -> de speler heeft getekend (false) of alles weggeklikt (true)
//   readOnly: true         -> alleen kijken: geen zetten en geen tekeningen
//
// animateMove(move, ms) laat een zet na render() over het bord glijden
// (rokade: ook de toren; geslagen stuk verdwijnt pas als de zet aankomt).

(function (root) {
	const FILES = 'abcdefgh';
	// Gevulde symbolen voor beide kleuren; de kleur komt uit CSS.
	const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

	const SVG_NS = 'http://www.w3.org/2000/svg';

	/** Kleur van een pijl of cirkel volgens de ingedrukte toetsen (zoals op Lichess). */
	function shapeColor(e) {
		const red = e.shiftKey || e.ctrlKey, blue = e.altKey;
		return red && blue ? 'yellow' : red ? 'red' : blue ? 'blue' : 'green';
	}

	/**
	 * Voeg een tekening toe; dezelfde nog eens = weg, andere kleur = vervangen.
	 * shape: { from, to, color }, met from === to voor een cirkel.
	 */
	function toggleShape(shapes, shape) {
		const old = shapes.find(s => s.from === shape.from && s.to === shape.to);
		const rest = shapes.filter(s => s !== old);
		return old && old.color === shape.color ? rest : rest.concat(shape);
	}

	/** Velden waar iets anders staat in twee stellingen ({ vak: stuk }), gesorteerd. */
	function diffSquares(a, b) {
		const id = p => p ? p.color + p.type : '';
		return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(sq => id(a[sq]) !== id(b[sq])).sort();
	}

	class Board {
		constructor(el, callbacks) {
			this.el = el;
			this.cb = callbacks;
			this.orientation = 'w';
			this.pieceSet = 'neon';  // map in pieces/, of 'unicode'
			this.position = {};      // { e4: { type: 'p', color: 'w' } }
			this.marks = {};         // { lastMove: [..], hint: [..], wrong: [..], good: [..], reveal: [..] }
			this.selected = null;
			this.drag = null;
			this.shapes = [];        // eigen pijlen en cirkels: [{ from, to, color }]
			this.drawing = null;     // pijl die nu getekend wordt
			this.squares = {};
			this.build();
		}

		// --------------------------------------------------------------
		// Opbouw van de 64 vakjes (één keer)
		// --------------------------------------------------------------
		build() {
			this.el.innerHTML = '';
			this.el.classList.add('board');
			for (let i = 0; i < 64; i++) {
				const sq = document.createElement('div');
				sq.className = 'sq';
				this.el.appendChild(sq);
			}
			this.overlay = document.createElementNS(SVG_NS, 'svg');
			this.overlay.setAttribute('viewBox', '0 0 8 8');
			this.overlay.setAttribute('class', 'shapes');
			this.overlay.setAttribute('aria-hidden', 'true');
			this.el.appendChild(this.overlay);
			if (this.cb.readOnly) return;
			this.el.addEventListener('contextmenu', e => e.preventDefault()); // rechtermuisknop = tekenen
			this.el.addEventListener('pointerdown', e => this.onDown(e));
			window.addEventListener('pointermove', e => this.onDragMove(e));
			window.addEventListener('pointerup', e => this.onUp(e));
			window.addEventListener('pointercancel', () => { if (this.drawing) { this.drawing = null; this.renderShapes(); } });
		}

		/** Vaknaam voor positie i in het grid, afhankelijk van de oriëntatie. */
		squareAt(i) {
			const row = Math.floor(i / 8), col = i % 8;
			return this.orientation === 'w'
				? FILES[col] + (8 - row)
				: FILES[7 - col] + (row + 1);
		}

		// --------------------------------------------------------------
		// Tekenen
		// --------------------------------------------------------------
		/** chess.js-bord (8×8 array) omzetten naar { vak: stuk }. */
		setPosition(chessBoard) {
			const pos = {};
			chessBoard.forEach((row, r) => row.forEach((p, c) => { if (p) pos[FILES[c] + (8 - r)] = p; }));
			// Andere stelling: de tekeningen horen er niet meer bij.
			const id = Object.keys(pos).sort().map(sq => sq + pos[sq].color + pos[sq].type).join(' ');
			if (id !== this.positionId) { this.shapes = []; this.drawing = null; }
			this.positionId = id;
			this.position = pos;
		}

		setOrientation(color) { this.orientation = color; }
		setMarks(marks) { this.marks = marks || {}; }
		setPieceSet(name) { this.pieceSet = name || 'neon'; }

		/** Inhoud van een stuk: een SVG-afbeelding, of het schaaksymbool. */
		pieceContent(p) {
			if (this.pieceSet === 'unicode') return GLYPH[p.type];
			return `<img src="pieces/${this.pieceSet}/${p.color}${p.type.toUpperCase()}.svg" alt="" draggable="false">`;
		}

		pieceClass(p) {
			return 'piece ' + (p.color === 'w' ? 'white' : 'black') + (this.pieceSet === 'unicode' ? '' : ' svg');
		}

		render() {
			const targets = this.selected ? new Set(this.cb.targets(this.selected)) : new Set();
			const has = (key, sq) => (this.marks[key] || []).includes(sq);
			Array.from(this.el.children).slice(0, 64).forEach((div, i) => {
				const sq = this.squareAt(i);
				const file = FILES.indexOf(sq[0]), rank = Number(sq[1]);
				const light = (file + rank) % 2 === 0;  // a1 (0+1) is donker, h1 (7+1) licht
				const p = this.position[sq];
				div.dataset.sq = sq;
				div.className = 'sq ' + (light ? 'light' : 'dark') +
					(has('lastMove', sq) ? ' last' : '') +
					(has('hint', sq) ? ' hint' : '') +
					(has('reveal', sq) ? ' reveal' : '') +
					(has('wrong', sq) ? ' wrong' : '') +
					(has('good', sq) ? ' good' : '') +
					(has('diff', sq) ? ' diff' : '') +
					(this.selected === sq ? ' selected' : '') +
					(targets.has(sq) ? (p ? ' target capture' : ' target') : '');
				const showRank = (i % 8 === 0);
				const showFile = (i >= 56);
				div.innerHTML =
					(p ? `<span class="${this.pieceClass(p)}${this.drag && this.drag.from === sq ? ' lifted' : ''}">${this.pieceContent(p)}</span>` : '') +
					(showRank ? `<span class="coord rank">${sq[1]}</span>` : '') +
					(showFile ? `<span class="coord file">${sq[0]}</span>` : '');
			});
			this.renderShapes();
		}

		// --------------------------------------------------------------
		// Eigen pijlen en cirkels
		// --------------------------------------------------------------
		/** Midden van een vak in de tekenlaag (0..8, linksboven = 0,0). */
		center(sq) {
			const x = FILES.indexOf(sq[0]), y = Number(sq[1]) - 1;
			return this.orientation === 'w' ? [x + 0.5, 7.5 - y] : [7.5 - x, y + 0.5];
		}

		renderShapes() {
			const all = this.drawing ? this.shapes.concat(this.drawing) : this.shapes;
			this.overlay.innerHTML = all.map(s => {
				const [x1, y1] = this.center(s.from);
				if (s.from === s.to) return `<circle class="shape ${s.color}" cx="${x1}" cy="${y1}" r="0.44"/>`;
				const [x2, y2] = this.center(s.to);
				const len = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / len, dy = (y2 - y1) / len;
				// Schacht tot aan de pijlpunt; de punt eindigt net voorbij het midden van het vak.
				const tx = x2 + dx * 0.1, ty = y2 + dy * 0.1;
				const bx = tx - dx * 0.42, by = ty - dy * 0.42;
				const p = [[tx, ty], [bx - dy * 0.24, by + dx * 0.24], [bx + dy * 0.24, by - dx * 0.24]];
				return `<g class="shape ${s.color}"><line x1="${x1 + dx * 0.15}" y1="${y1 + dy * 0.15}" x2="${bx}" y2="${by}"/>` +
					`<polygon points="${p.map(q => q.map(n => n.toFixed(3)).join(',')).join(' ')}"/></g>`;
			}).join('');
		}

		/** Bewaarde tekeningen tonen (vervangt wat er staat). */
		setShapes(shapes) {
			this.shapes = shapes.slice();
			this.drawing = null;
			this.renderShapes();
		}

		clearShapes() {
			if (!this.shapes.length && !this.drawing) return;
			this.shapes = [];
			this.drawing = null;
			this.renderShapes();
			if (this.cb.onShapes) this.cb.onShapes(true);
		}

		// --------------------------------------------------------------
		// Muis / touch
		// --------------------------------------------------------------
		squareFromEvent(e) {
			const el = document.elementFromPoint(e.clientX, e.clientY);
			const sq = el && el.closest ? el.closest('.sq') : null;
			return sq && this.el.contains(sq) ? sq.dataset.sq : null;
		}

		onDown(e) {
			const sq = this.squareFromEvent(e);
			if (!sq) return;
			if (e.button === 2) { // rechts: pijl of cirkel beginnen
				if (this.drag) return;
				e.preventDefault();
				this.drawing = { from: sq, to: sq, color: shapeColor(e) };
				this.renderShapes();
				return;
			}
			if (e.button) return; // middelste knop e.d.: niets doen
			this.clearShapes();
			// Tweede klik op een doelvak = zet uitvoeren
			if (this.selected && sq !== this.selected && this.cb.targets(this.selected).includes(sq)) {
				const from = this.selected;
				this.selected = null;
				this.cb.onMove(from, sq);
				return;
			}
			if (this.position[sq] && this.cb.canPick(sq)) {
				e.preventDefault();
				this.selected = sq;
				this.startDrag(e, sq);
				this.render();
			} else if (this.selected) {
				this.selected = null;
				this.render();
			}
		}

		startDrag(e, sq) {
			const p = this.position[sq];
			const ghost = document.createElement('span');
			ghost.className = this.pieceClass(p) + ' drag-ghost';
			ghost.innerHTML = this.pieceContent(p);
			const size = this.el.getBoundingClientRect().width / 8;
			ghost.style.fontSize = (size * 0.78) + 'px';
			ghost.style.width = ghost.style.height = size + 'px';
			document.body.appendChild(ghost);
			this.drag = { from: sq, ghost, size, moved: false, x0: e.clientX, y0: e.clientY };
			this.moveGhost(e);
		}

		moveGhost(e) {
			if (!this.drag) return;
			this.drag.ghost.style.left = (e.clientX - this.drag.size / 2) + 'px';
			this.drag.ghost.style.top = (e.clientY - this.drag.size / 2) + 'px';
		}

		onDragMove(e) {
			if (this.drawing) {
				const to = this.squareFromEvent(e);
				if (to !== this.drawing.to) { this.drawing.to = to || this.drawing.from; this.renderShapes(); }
				return;
			}
			if (!this.drag) return;
			if (Math.abs(e.clientX - this.drag.x0) + Math.abs(e.clientY - this.drag.y0) > 4) {
				if (!this.drag.moved) { this.drag.moved = true; this.render(); }
			}
			this.moveGhost(e);
		}

		onUp(e) {
			if (this.drawing) {
				const { from, color } = this.drawing, to = this.squareFromEvent(e);
				this.drawing = null;
				if (to) this.shapes = toggleShape(this.shapes, { from, to, color }); // naast het bord = annuleren
				this.renderShapes();
				if (to && this.cb.onShapes) this.cb.onShapes(false);
				return;
			}
			if (!this.drag) return;
			const { from, ghost, moved } = this.drag;
			ghost.remove();
			this.drag = null;
			const to = this.squareFromEvent(e);
			if (moved && to && to !== from && this.cb.targets(from).includes(to)) {
				this.selected = null;
				this.cb.onMove(from, to);
				return;
			}
			if (moved) this.selected = null; // losgelaten naast het bord of op ongeldig vak
			this.render();
		}

		clearSelection() { this.selected = null; }

		// --------------------------------------------------------------
		// Animatie
		// --------------------------------------------------------------
		/**
		 * Laat een zet glijden. Roep dit op ná render(): de stukken staan dan al op
		 * hun nieuwe vak en worden tijdelijk naar hun oude vak verschoven.
		 * @param {{from: string, to: string, flags?: string, color?: string, captured?: string}} move
		 *        chess.js-zet (verbose). Met reverse: true glijdt de zet terug (bij terugbladeren).
		 * @param {number} ms  duur in milliseconden; 0 = geen animatie
		 */
		animateMove(move, ms, reverse) {
			if (!move || !ms) return;
			const slides = [[move.from, move.to]];
			const rank = move.from[1];
			if (move.flags && move.flags.includes('k')) slides.push(['h' + rank, 'f' + rank]);
			if (move.flags && move.flags.includes('q')) slides.push(['a' + rank, 'd' + rank]);
			// Geslagen stuk tonen tot de aanvaller aankomt (bij en passant staat het naast het doelvak).
			let fade = null;
			if (move.captured && !reverse) {
				const sq = move.flags && move.flags.includes('e') ? move.to[0] + move.from[1] : move.to;
				fade = { sq, piece: { type: move.captured, color: move.color === 'w' ? 'b' : 'w' } };
			}
			for (const [a, b] of slides) {
				const from = reverse ? b : a, to = reverse ? a : b;
				const fromEl = this.el.querySelector(`[data-sq="${from}"]`);
				const toEl = this.el.querySelector(`[data-sq="${to}"]`);
				const piece = toEl && toEl.querySelector('.piece');
				if (!fromEl || !piece) continue;
				const r1 = fromEl.getBoundingClientRect(), r2 = toEl.getBoundingClientRect();
				piece.style.transition = 'none';
				piece.style.transform = `translate(${r1.left - r2.left}px, ${r1.top - r2.top}px)`;
				piece.style.zIndex = 20;
				piece.getBoundingClientRect(); // stijl toepassen vóór de overgang start
				piece.style.transition = `transform ${ms}ms ease-in-out`;
				piece.style.transform = '';
				piece.addEventListener('transitionend', () => { piece.style.zIndex = ''; piece.style.transition = ''; }, { once: true });
			}
			if (fade) {
				const sqEl = this.el.querySelector(`[data-sq="${fade.sq}"]`);
				if (sqEl) {
					const ghost = document.createElement('span');
					ghost.className = this.pieceClass(fade.piece) + ' captured';
					ghost.innerHTML = this.pieceContent(fade.piece);
					sqEl.appendChild(ghost);
					setTimeout(() => ghost.remove(), ms);
				}
			}
		}
	}

	Board.toggleShape = toggleShape;
	Board.shapeColor = shapeColor;
	Board.diffSquares = diffSquares;
	root.Board = Board;
})(typeof self !== 'undefined' ? self : this);
