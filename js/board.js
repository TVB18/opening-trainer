// ============================================================================
// Board: een eenvoudig schaakbord in HTML (geen externe bibliotheek)
// ============================================================================
// - 64 vakjes in een CSS-grid, stukken als SVG (pieces/<set>/wK.svg ...) of als
//   schaaksymbolen (♚♛♜♝♞♟) wanneer de set 'unicode' is
// - zetten met klikken (stuk, dan doelvak) of slepen
// - markeringen: laatste zet, geselecteerd vak, legale doelen, hint, fout
//
// De app geeft callbacks mee:
//   canPick(square)        -> mag de speler dit stuk oppakken?
//   targets(square)        -> lijst met legale doelvakken
//   onMove(from, to)       -> de speler heeft een zet gedaan
//
// animateMove(move, ms) laat een zet na render() over het bord glijden
// (rokade: ook de toren; geslagen stuk verdwijnt pas als de zet aankomt).

(function (root) {
	const FILES = 'abcdefgh';
	// Gevulde symbolen voor beide kleuren; de kleur komt uit CSS.
	const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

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
			this.el.addEventListener('pointerdown', e => this.onDown(e));
			window.addEventListener('pointermove', e => this.onDragMove(e));
			window.addEventListener('pointerup', e => this.onUp(e));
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
			Array.from(this.el.children).forEach((div, i) => {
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
					(this.selected === sq ? ' selected' : '') +
					(targets.has(sq) ? (p ? ' target capture' : ' target') : '');
				const showRank = (i % 8 === 0);
				const showFile = (i >= 56);
				div.innerHTML =
					(p ? `<span class="${this.pieceClass(p)}${this.drag && this.drag.from === sq ? ' lifted' : ''}">${this.pieceContent(p)}</span>` : '') +
					(showRank ? `<span class="coord rank">${sq[1]}</span>` : '') +
					(showFile ? `<span class="coord file">${sq[0]}</span>` : '');
			});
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
			if (!this.drag) return;
			if (Math.abs(e.clientX - this.drag.x0) + Math.abs(e.clientY - this.drag.y0) > 4) {
				if (!this.drag.moved) { this.drag.moved = true; this.render(); }
			}
			this.moveGhost(e);
		}

		onUp(e) {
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

	root.Board = Board;
})(typeof self !== 'undefined' ? self : this);
