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

test('DeepSeek supports model selection, connection test, query suggestions, error diagnosis allowlist, and debug log redaction', async () => {
  // 1. Reasoner model omits temperature/response_format and parses fenced JSON
  let reasonerBody = null;
  const conn = await deepseek.testConnection({
    apiKey: 'sk-test-123456789',
    model: 'deepseek-reasoner',
    fetchImpl: async (_url, init) => {
      reasonerBody = JSON.parse(init.body);
      return {
        ok: true, status: 200, headers: new Headers(),
        async json() { return { model: 'deepseek-reasoner', choices: [{ message: { content: '```json\n{"ok":true}\n```' } }] }; },
      };
    },
  });
  assert.equal(conn.ok, true);
  assert.equal(reasonerBody.model, 'deepseek-reasoner');
  assert.equal('temperature' in reasonerBody, false);

  // 2. Query suggestions for missing tracks
  const suggested = await deepseek.suggestSearchQueries({
    sourceTrack: { title: 'Звезда по имени Солнце (Remastered 2012)', artist: 'Кино' },
    apiKey: 'sk-test-123456789',
    model: 'deepseek-chat',
    fetchImpl: async () => ({
      ok: true, status: 200, headers: new Headers(),
      async json() { return { choices: [{ message: { content: JSON.stringify({ queries: ['Kino Zvezda po imeni Solntse', 'Кино Звезда по имени Солнце', 'Extra ignored'] }) } }] }; },
    }),
  });
  assert.deepEqual(suggested.queries, ['Kino Zvezda po imeni Solntse', 'Кино Звезда по имени Солнце']);

  // 3. Error diagnosis filters actions to allowlist and strips secrets from diagnostics
  let diagBody = null;
  const diag = await deepseek.diagnoseErrors({
    diagnostics: {
      providers: { spotify: { status: 'failed', message: 'Bearer secretToken12345 failed' } },
      apiKey: 'sk-supersecretkey999',
      authorization: 'Bearer abcdef123456',
    },
    apiKey: 'sk-test-123456789',
    fetchImpl: async (_url, init) => {
      diagBody = JSON.parse(init.body);
      return {
        ok: true, status: 200, headers: new Headers(),
        async json() {
          return {
            choices: [{
              message: {
                content: JSON.stringify({
                  summary: 'Spotify отклонил сессию',
                  causes: ['Истёк токен вкладки'],
                  actions: [
                    { id: 'recheck_spotify', label: 'Перепроверить Spotify', detail: 'Обновит сессию' },
                    { id: 'evil_shell_exec', label: 'Bad', detail: 'Should be stripped' },
                  ],
                }),
              },
            }],
          };
        },
      };
    },
  });
  assert.equal(diag.summary, 'Spotify отклонил сессию');
  assert.equal(diag.actions.length, 1);
  assert.equal(diag.actions[0].id, 'recheck_spotify');
  const sentStr = JSON.stringify(diagBody);
  assert.doesNotMatch(sentStr, /secretToken12345|sk-supersecretkey999|abcdef123456/);
});
