// ============================================================================
// Vault: PGN-bestanden lezen en schrijven in de Obsidian-map
// ============================================================================
// Gebruikt de File System Access API (Chrome en Edge). De gebruiker kiest één
// keer de map "Schaakopeningen" in de vault. De app leest de .pgn-bestanden in
// de submap Assets (of, als die er niet is, in de gekozen map zelf) en schrijft
// daar de uitleg terug.
//
// De gekozen map wordt bewaard in IndexedDB. Bij een volgend bezoek vraagt de
// browser opnieuw toestemming; dat kan alleen na een klik ("Opnieuw verbinden").

(function (root) {
	const DB_NAME = 'opening-trainer';
	const STORE = 'handles';
	const KEY = 'vault-dir';

	function openDb() {
		return new Promise((resolve, reject) => {
			const req = indexedDB.open(DB_NAME, 1);
			req.onupgradeneeded = () => req.result.createObjectStore(STORE);
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	}

	async function idb(mode, fn) {
		const db = await openDb();
		return new Promise((resolve, reject) => {
			const tx = db.transaction(STORE, mode);
			const req = fn(tx.objectStore(STORE));
			tx.oncomplete = () => resolve(req && req.result);
			tx.onerror = () => reject(tx.error);
		});
	}

	const Vault = {
		dir: null,       // de gekozen map (FileSystemDirectoryHandle)
		pgnDir: null,    // de map met de .pgn-bestanden (Assets of de map zelf)
		known: new Map(), // naam -> tekst zoals de app ze het laatst las of schreef

		supported() {
			return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
		},

		/** Bewaarde map ophalen; geeft { handle, permission } of null. */
		async restore() {
			if (!this.supported()) return null;
			try {
				const handle = await idb('readonly', s => s.get(KEY));
				if (!handle) return null;
				const permission = await handle.queryPermission({ mode: 'readwrite' });
				return { handle, permission };
			} catch (e) {
				return null;
			}
		},

		/** Na een klik: toestemming vragen voor de bewaarde map. */
		async reconnect(handle) {
			const p = await handle.requestPermission({ mode: 'readwrite' });
			if (p !== 'granted') throw new Error('Geen toestemming gekregen voor de map.');
			await this.use(handle);
		},

		/** Na een klik: de gebruiker kiest een map. */
		async pick() {
			const handle = await window.showDirectoryPicker({ id: 'opening-trainer', mode: 'readwrite' });
			await this.use(handle);
			try { await idb('readwrite', s => s.put(handle, KEY)); } catch (e) { /* niet erg */ }
		},

		async use(handle) {
			this.dir = handle;
			this.pgnDir = handle;
			try {
				this.pgnDir = await handle.getDirectoryHandle('Assets');
			} catch (e) {
				// geen Assets-map: dan staan de PGN's in de gekozen map zelf
			}
		},

		/** Naam van de gekozen map (voor de Obsidian-link). */
		folderName() {
			return this.dir ? this.dir.name : '';
		},

		/** Alle .pgn-bestanden lezen: [{ name, text }] */
		async readPgns() {
			const out = [];
			for await (const [name, entry] of this.pgnDir.entries()) {
				if (entry.kind === 'file' && name.toLowerCase().endsWith('.pgn')) {
					const file = await entry.getFile();
					out.push({ name, text: await file.text() });
				}
			}
			out.sort((a, b) => a.name.localeCompare(b.name));
			this.known = new Map(out.map(f => [f.name, f.text]));
			return out;
		},

		/**
		 * Welke van deze bestanden zijn buiten de app gewijzigd (of verdwenen) sinds
		 * de app ze las of schreef? Die mogen niet zomaar overschreven worden.
		 */
		async changedOnDisk(names) {
			const out = [];
			for (const name of names) {
				try {
					const file = await (await this.pgnDir.getFileHandle(name)).getFile();
					if (await file.text() !== this.known.get(name)) out.push(name);
				} catch (e) {
					if (e.name !== 'NotFoundError') throw e;
					out.push(name);
				}
			}
			return out;
		},

		/** Eén bestand overschrijven. */
		async writePgn(name, text) {
			const fh = await this.pgnDir.getFileHandle(name, { create: true });
			const w = await fh.createWritable();
			await w.write(text);
			await w.close();
			this.known.set(name, text);
		},

		async forget() {
			this.dir = this.pgnDir = null;
			try { await idb('readwrite', s => s.delete(KEY)); } catch (e) { /* niet erg */ }
		}
	};

	root.Vault = Vault;
})(typeof self !== 'undefined' ? self : this);
