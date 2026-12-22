const test = require('node:test');
const assert = require('node:assert/strict');
const Vault = require('../js/vault.js').Vault || globalThis.Vault;

/** Nagebootste map: naam -> tekst. */
function fakeDir(files) {
	const handle = name => ({
		kind: 'file',
		getFile: async () => ({ text: async () => files[name] }),
		createWritable: async () => { let t = ''; return { write: async x => { t += x; }, close: async () => { files[name] = t; } }; }
	});
	return {
		async *entries() { for (const n of Object.keys(files)) yield [n, handle(n)]; },
		getFileHandle: async (name, opt = {}) => {
			if (!(name in files) && !opt.create) throw Object.assign(new Error('weg'), { name: 'NotFoundError' });
			return handle(name);
		}
	};
}

test('changedOnDisk merkt wijzigingen buiten de app, niet die van de app zelf', async () => {
	const files = { 'wit.pgn': 'a', 'zwart.pgn': 'b', 'lees.md': 'x' };
	Vault.pgnDir = fakeDir(files);
	assert.deepEqual((await Vault.readPgns()).map(f => f.name), ['wit.pgn', 'zwart.pgn']);
	const names = ['wit.pgn', 'zwart.pgn'];
	assert.deepEqual(await Vault.changedOnDisk(names), []);
	await Vault.writePgn('wit.pgn', 'a2');
	assert.equal(files['wit.pgn'], 'a2');
	assert.deepEqual(await Vault.changedOnDisk(names), [], 'eigen schrijfactie telt niet');
	files['zwart.pgn'] = 'van buiten';
	assert.deepEqual(await Vault.changedOnDisk(names), ['zwart.pgn']);
	delete files['wit.pgn'];
	assert.deepEqual(await Vault.changedOnDisk(names), names, 'een verdwenen bestand telt als gewijzigd');
	files['wit.pgn'] = 'nieuw';
	await Vault.readPgns();
	assert.deepEqual(await Vault.changedOnDisk(names), [], 'na opnieuw lezen is alles bekend');
});

test('changedOnDisk geeft andere fouten door', async () => {
	Vault.pgnDir = { getFileHandle: async () => { throw Object.assign(new Error('nee'), { name: 'NotAllowedError' }); } };
	await assert.rejects(Vault.changedOnDisk(['wit.pgn']), /nee/);
});
