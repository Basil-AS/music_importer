const assert = require('node:assert/strict');
const test = require('node:test');
const { createAppHarness } = require('./helpers/app-fixture');

async function upload(harness, name, text) {
  const input = { files: [{ name, text: async () => text }], value: name };
  await harness.$('#fileInput').emit('change', { target: input });
  assert.equal(input.value, '');
}

test('UTF-8 BOM CSV and JSON files load into review; unsupported file types are rejected', async () => {
  const h = createAppHarness({ libraries: {}, handler: async () => ({ ok: true }) });
  await upload(h, 'fixture.csv', '\uFEFFназвание;исполнитель\nFixture song;Fixture artist');
  assert.match(h.$('#reviewSub').textContent, /fixture\.csv · 1 треков/);
  await upload(h, 'fixture.JSON', JSON.stringify([{ title: 'Fixture song', artist: 'Fixture artist' }]));
  assert.match(h.$('#reviewSub').textContent, /fixture\.JSON · 1 треков/);
  await upload(h, 'ignored.txt', 'title,artist\nOther,Artist');
  assert.match(h.$('#reviewSub').textContent, /fixture\.JSON/);
  assert.match(h.$('#toast').textContent, /CSV или JSON/);
});

test('confirmed album-only library JSON can be imported without tracks', async () => {
  const h = createAppHarness({ libraries: {}, handler: async () => ({ ok: true }) });
  await upload(h, 'library.json', JSON.stringify({
    service: 'apple-music', collection: { type: 'library', name: 'Fixture library' }, tracks: [], playlists: [],
    completeness: { confirmed: true, albumsConfirmed: true, albumsCount: 1 },
    albumsCollection: { type: 'albums', completeness: { confirmed: true }, items: [{ id: 'fixture-album', title: 'Fixture album', artists: ['Fixture artist'] }] },
  }));
  assert.match(h.$('#reviewSub').textContent, /0 треков · 1 альбомов/);
});
