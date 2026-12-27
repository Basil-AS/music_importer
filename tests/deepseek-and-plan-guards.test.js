const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const deepseek = require('../demo/deepseek-matcher.js');

function loadTransferCore() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'demo', 'transfer-core.js'), 'utf8');
  const win = {};
  vm.runInNewContext(source, { window: win, Set, Map, Date, Number, String, Array, Object, Error });
  return win.MusicTransferCore;
}

test('createTransferPlan excludes non-empty playlists with 0 matched tracks but preserves confirmed empty playlists', () => {
  const core = loadTransferCore();
  const snapshot = core.createSnapshot({
    provider: 'yandex-music',
    completeness: { confirmed: true, favoritesConfirmed: true, catalogConfirmed: true, playlistItemsConfirmed: true },
    collections: [
      {
        id: 'pl-nonempty',
        type: 'playlists',
        name: 'Nonempty Unmatched',
        itemCount: 1,
        completeness: { confirmed: true, totalCount: 1 },
        items: [{ position: 0, track: { id: '1', title: 'Track 1', artist: 'Artist', position: 0 } }],
      },
      {
        id: 'pl-empty',
        type: 'playlists',
        name: 'Truly Empty',
        itemCount: 0,
        completeness: { confirmed: true, totalCount: 0 },
        items: [],
      },
    ],
  });

  const plan = core.createTransferPlan({
    sourceSnapshot: snapshot,
    targetProvider: 'apple-music',
    targetCollectionType: 'library',
    storefront: 'TR',
    tracks: [
      { id: '1', title: 'Track 1', artist: 'Artist', sourceCollectionType: 'playlist', sourceCollectionId: 'pl-nonempty', sourceCollectionName: 'Nonempty Unmatched', selected: false, match: null },
    ],
  });

  assert.equal(plan.operations.length, 0);
  assert.equal(plan.collectionMappings.length, 1);
  assert.equal(plan.collectionMappings[0].sourceId, 'pl-empty');
  assert.equal(plan.target.storefront, 'TR');
});

test('DeepSeek matcher validates candidate ID, sends minimal metadata only, and rejects version conflicts', async () => {
  let capturedBody = null;
  const mockFetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      async json() {
        return {
          choices: [{ message: { content: JSON.stringify({ selectedId: 'cand-2', confidence: 0.91, reason: 'transliteration' }) } }],
        };
      },
    };
  };

  const result = await deepseek.rerankAmbiguousTrack({
    sourceTrack: { title: 'Группа крови', artist: 'Кино', album: 'Группа крови', durationMs: 280000, secretAccountId: 'MUST-NOT-LEAK' },
    candidates: [
      { trackId: 'cand-1', trackName: 'Gruppa Krovi (Live)', artistName: 'Kino', collectionName: 'Live', trackTimeMillis: 300000 },
      { trackId: 'cand-2', trackName: 'Gruppa Krovi', artistName: 'Kino', collectionName: 'Gruppa Krovi', trackTimeMillis: 281000 },
    ],
    apiKey: 'sk-test-key',
    fetchImpl: mockFetch,
  });

  assert.equal(result.selectedId, 'cand-2');
  assert.equal(result.confidence, 0.91);
  assert.doesNotMatch(JSON.stringify(capturedBody), /MUST-NOT-LEAK/);

  // Reject version conflict (studio source -> Live candidate picked by model)
  const conflictResult = await deepseek.rerankAmbiguousTrack({
    sourceTrack: { title: 'Группа крови', artist: 'Кино', album: 'Группа крови' },
    candidates: [
      { trackId: 'cand-live', trackName: 'Gruppa Krovi (Live)', artistName: 'Kino' },
    ],
    apiKey: 'sk-test-key',
    fetchImpl: async () => ({
      ok: true, status: 200, headers: new Headers(),
      async json() { return { choices: [{ message: { content: JSON.stringify({ selectedId: 'cand-live', confidence: 0.95 }) } }] }; },
    }),
  });
  assert.equal(conflictResult.selectedId, null);
  assert.equal(conflictResult.reason, 'rejected_version_conflict');

  // Reject invented candidate ID
  const invalidIdResult = await deepseek.rerankAmbiguousTrack({
    sourceTrack: { title: 'Song', artist: 'Artist' },
    candidates: [{ trackId: 'real-1', trackName: 'Song', artistName: 'Artist' }],
    apiKey: 'sk-test-key',
    fetchImpl: async () => ({
      ok: true, status: 200, headers: new Headers(),
      async json() { return { choices: [{ message: { content: JSON.stringify({ selectedId: 'hallucinated-999', confidence: 0.99 }) } }] }; },
    }),
  });
  assert.equal(invalidIdResult.selectedId, null);
  assert.equal(invalidIdResult.reason, 'rejected_invalid_id');
});
