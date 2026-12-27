const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { summarizeProviderStatus: summarize } = require('../chrome-extension/popup-status.js');

const confirmed = { completeness: { confirmed: true }, snapshotCachedAt: new Date().toISOString(), tracks: [{ id: 'fixture' }], playlists: [] };
const provider = 'spotify';

test('popup marks a failed scan with a retained snapshot as stale, not ready', () => {
  const state = { scans: { [provider]: { status: 'failed' } }, snapshots: { [provider]: confirmed } };
  assert.equal(summarize(provider, true, state).state, 'stale');
  state.scans[provider].status = 'complete';
  assert.equal(summarize(provider, true, state).state, 'ready');
  state.scans[provider].status = 'reading';
  assert.equal(summarize(provider, true, state).state, 'scanning');
});

test('popup recognizes previous and expired confirmed snapshots', () => {
  assert.equal(summarize(provider, true, { previousSnapshots: { [provider]: confirmed } }).state, 'stale');
  assert.equal(summarize(provider, true, { snapshots: { [provider]: { ...confirmed, snapshotCachedAt: '2000-01-01T00:00:00Z' } } }).state, 'stale');
  assert.equal(summarize('zvuk', true, null, { previousCompleteSnapshot: confirmed }).state, 'stale');
});

test('zero confirmed likes are a valid partial snapshot, unconfirmed counts are not', () => {
  const partial = { completeness: { favoritesConfirmed: true, favoritesCount: 0 }, tracks: [] };
  assert.deepEqual(summarize(provider, true, { partialSnapshots: { [provider]: partial } }), { state: 'partial', text: 'Только лайки: 0' });
  assert.equal(summarize('zvuk', true, null, { favoritesScanFinished: true, hasMore: false, expectedCount: 0, tracks: [] }).state, 'partial');
  assert.equal(summarize('zvuk', true, null, { favoritesScanFinished: true, hasMore: false, expectedCount: 1, tracks: [] }).state, 'open');
});

test('popup uses the least-privilege refresh message and checks the result', () => {
  const js = fs.readFileSync(require.resolve('../chrome-extension/popup.js'), 'utf8');
  const html = fs.readFileSync(require.resolve('../chrome-extension/popup.html'), 'utf8');
  assert.match(js, /sendMessage\(\{ type: 'music-importer:refresh-all-from-popup', recheckAuth \}\)/);
  assert.match(js, /response\?\.ok !== true/);
  assert.match(html, /id="recheckAuthBtn"/);
  assert.match(html, /popup-status\.js[^>]*><\/script>\s*<script src="popup\.js"/);
});
