const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { bootWorker } = require('./helpers/worker-fixture.js');

const spotifySource = fs.readFileSync(path.join(__dirname, '..', 'chrome-extension', 'spotify-main-world.js'), 'utf8');

function makeSpotifyPage(handler) {
  const listeners = [];
  const messages = [];
  const win = {
    location: { origin: 'https://open.spotify.com', pathname: '/collection/tracks' },
    document: { scripts: [] },
    addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    postMessage(data) {
      messages.push(data);
      if (data?.source === 'music-importer-spotify' && data.type === 'scan-progress' && data.progressAckId) {
        queueMicrotask(() => listeners.forEach((fn) => fn({
          source: win, origin: 'https://open.spotify.com',
          data: { source: 'music-importer-spotify', type: 'scan-progress-ack', progressAckId: data.progressAckId, ok: true },
        })));
      }
      if (data?.source === 'music-importer-spotify' && ['library-snapshot', 'scan-error'].includes(data.type) && data.terminalAckId) {
        queueMicrotask(() => listeners.forEach((fn) => fn({
          source: win, origin: 'https://open.spotify.com',
          data: { source: 'music-importer-spotify', type: 'scan-terminal-ack', terminalAckId: data.terminalAckId, ok: true },
        })));
      }
    },
    fetch: async (url, init = {}) => {
      const response = await handler(String(url), init);
      const body = response.body ?? {};
      return {
        ok: (response.status ?? 200) >= 200 && (response.status ?? 200) < 300,
        status: response.status ?? 200,
        headers: new Headers(response.headers || {}),
        clone() { return this; },
        async arrayBuffer() { return new ArrayBuffer(0); },
        async json() { return body; },
        async text() { return typeof body === 'string' ? body : JSON.stringify(body); },
      };
    },
    Headers, Request, URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
  };
  win.window = win;
  vm.runInNewContext(spotifySource, {
    window: win, document: win.document, location: win.location,
    Headers, Request, URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    console, Map, Set, WeakMap, Promise, Date, Math, Number, String, Array, Object, Error, RegExp, JSON,
  });

  // Prime session headers via an intercepted Web Player request.
  const primeSession = () => win.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'client-token': 'client-tok' },
    body: JSON.stringify({ operationName: 'noop', extensions: { persistedQuery: { sha256Hash: 'abc' } } }),
  });

  const scan = async () => {
    await primeSession();
    listeners.forEach((fn) => fn({
      source: win, origin: 'https://open.spotify.com',
      data: { source: 'music-importer-spotify', type: 'start-library-scan' },
    }));
    for (let i = 0; i < 400; i += 1) {
      if (messages.some((m) => m.type === 'library-snapshot' || m.type === 'scan-error')) break;
      await new Promise((r) => setTimeout(r, 15));
    }
    return messages;
  };
  return { scan, messages };
}

test('Spotify libraryV3 handles non-playlist entries, legacy user playlist URIs, and non-track playlist items', async () => {
  const page = makeSpotifyPage((url, init) => {
    if (url.includes('/v1/me/albums')) return { body: { items: [], total: 0, offset: 0 } };
    const req = JSON.parse(init.body || '{}');
    if (req.operationName === 'noop') return { body: { data: {} } };
    if (req.operationName === 'fetchLibraryTracks') {
      return {
        body: {
          data: {
            me: {
              library: {
                tracks: {
                  totalCount: 1,
                  pagingInfo: { offset: 0 },
                  items: [{
                    track: {
                      _uri: 'spotify:track:1111111111111111111111',
                      data: {
                        uri: 'spotify:track:1111111111111111111111',
                        name: 'Liked Song',
                        artists: { items: [{ uri: 'spotify:artist:1', profile: { name: 'Artist A' } }] },
                        albumOfTrack: { name: 'Album A' },
                        duration: { totalMilliseconds: 200000 },
                      },
                    },
                  }],
                },
              },
            },
          },
        },
      };
    }
    if (req.operationName === 'libraryV3') {
      return {
        body: {
          data: {
            me: {
              libraryV3: {
                totalCount: 3,
                items: [
                  { item: { _uri: 'spotify:user:demo:collection', data: { __typename: 'PseudoPlaylist', name: 'Liked Songs' } } },
                  { item: { _uri: 'spotify:folder:123', data: { __typename: 'Folder', name: 'My Folder' } } },
                  { item: { _uri: 'spotify:user:demo:playlist:2222222222222222222222', data: { name: 'Road Trip', totalLength: 3 } } },
                ],
              },
            },
          },
        },
      };
    }
    if (req.operationName === 'fetchPlaylistContents') {
      return {
        body: {
          data: {
            playlistV2: {
              content: {
                totalCount: 3,
                pagingInfo: { offset: 0 },
                items: [
                  {
                    itemV2: {
                      data: {
                        uri: 'spotify:track:3333333333333333333333',
                        name: 'Highway Song',
                        artists: { items: [{ uri: 'spotify:artist:2', profile: { name: 'Artist B' } }] },
                        albumOfTrack: { name: 'Album B' },
                        duration: { totalMilliseconds: 180000 },
                      },
                    },
                  },
                  { itemV2: { data: { __typename: 'Episode', uri: 'spotify:episode:4444444444444444444444', name: 'Podcast Ep' } } },
                  { itemV2: { data: { __typename: 'LocalTrack', uri: 'spotify:local:Artist:Album:Track:180', name: 'Local File' } } },
                ],
              },
            },
          },
        },
      };
    }
    return { status: 404, body: {} };
  });

  const messages = await page.scan();
  assert.ok(messages.some((m) => m.type === 'favorites-snapshot'), 'should emit partial favorites snapshot');
  const snapshot = messages.find((m) => m.type === 'library-snapshot')?.payload;
  assert.ok(snapshot, `expected library-snapshot, got: ${JSON.stringify(messages.find((m) => m.type === 'scan-error'))}`);
  assert.equal(snapshot.completeness.confirmed, true);
  assert.equal(snapshot.tracks.length, 1);
  assert.equal(snapshot.playlists.length, 1);
  assert.equal(snapshot.playlists[0].id, 'spotify:playlist:2222222222222222222222');
  assert.equal(snapshot.playlists[0].tracks.length, 1);
  assert.equal(snapshot.playlists[0].skippedNonTrackCount, 2);
});

test('Spotify falls back to REST /v1/me/playlists when libraryV3 returns unrecognized items', async () => {
  let restPlaylistsCalled = false;
  const page = makeSpotifyPage((url, init) => {
    if (url.includes('/v1/me/albums')) return { body: { items: [], total: 0, offset: 0 } };
    if (url.includes('/v1/me/playlists')) {
      restPlaylistsCalled = true;
      return {
        body: {
          total: 1,
          items: [{ id: '5555555555555555555555', uri: 'spotify:playlist:5555555555555555555555', name: 'REST Playlist', tracks: { total: 0 } }],
        },
      };
    }
    const req = JSON.parse(init.body || '{}');
    if (req.operationName === 'noop') return { body: { data: {} } };
    if (req.operationName === 'fetchLibraryTracks') {
      return { body: { data: { me: { library: { tracks: { totalCount: 0, pagingInfo: { offset: 0 }, items: [] } } } } } };
    }
    if (req.operationName === 'libraryV3') {
      return { body: { data: { me: { libraryV3: { totalCount: 2, items: [{ unknown: true }, { unknown: true }] } } } } };
    }
    if (req.operationName === 'fetchPlaylistContents') {
      return { body: { data: { playlistV2: { content: { totalCount: 0, pagingInfo: { offset: 0 }, items: [] } } } } };
    }
    return { status: 404, body: {} };
  });

  const messages = await page.scan();
  assert.equal(restPlaylistsCalled, true);
  const snapshot = messages.find((m) => m.type === 'library-snapshot')?.payload;
  assert.ok(snapshot);
  assert.equal(snapshot.playlists.length, 1);
  assert.equal(snapshot.playlists[0].title, 'REST Playlist');
});

test('service-worker preserves confirmed favorites partial snapshots for Spotify and Apple Music', async () => {
  const worker = bootWorker({}, [
    { id: 10, url: 'https://open.spotify.com/collection/tracks' },
    { id: 11, url: 'https://music.apple.com/library/songs' },
  ]);
  const spotifyFavs = {
    schemaVersion: 1,
    service: 'spotify',
    collection: { type: 'library', name: 'Только лайки' },
    partialScope: 'favorites',
    completeness: {
      confirmed: false, favoritesConfirmed: true, favoritesCount: 1,
      catalogConfirmed: false, playlistItemsConfirmed: false, playlistItemsTotal: null,
      albumsConfirmed: false, albumsCount: null,
    },
    tracks: [{ id: 'spotify:track:1111111111111111111111', title: 'Track 1', artists: [{ name: 'Artist' }], collectionType: 'favorites' }],
    playlists: [],
  };
  await worker.pageMessage({ type: 'spotify:favorites-snapshot', payload: spotifyFavs }, 10);
  await worker.pageMessage({ type: 'spotify:scan-error', error: 'Playlist catalog failed.' }, 10);

  const appleFavs = {
    schemaVersion: 1,
    service: 'apple-music',
    collection: { type: 'library', name: 'Только лайки' },
    partialScope: 'favorites',
    completeness: {
      confirmed: false, favoritesConfirmed: true, favoritesCount: 1,
      catalogConfirmed: false, librarySongsConfirmed: true, librarySongsCount: 2,
      playlistItemsConfirmed: false, playlistItemsTotal: null,
      albumsConfirmed: false, albumsCount: null,
    },
    tracks: [{ id: 'i.apple1', title: 'Apple Track', artist: 'Artist', artists: ['Artist'], collectionType: 'favorites' }],
    playlists: [],
  };
  await worker.pageMessage({ type: 'apple:favorites-snapshot', payload: appleFavs }, 11);
  await worker.pageMessage({ type: 'apple:scan-error', error: 'Playlist read failed.' }, 11);

  const response = await worker.callFrom(
    { type: 'music-importer:get-all-libraries', refresh: false },
    'chrome-extension://fixture-extension/app/index.html',
  );
  assert.equal(response.partialLibraries?.spotify?.tracks?.length, 1);
  assert.equal(response.partialLibraries?.['apple-music']?.tracks?.length, 1);
});

test('service-worker keeps confirmed playlists and isolates explicitly failed playlists', async () => {
  const worker = bootWorker({}, [
    { id: 20, url: 'https://music.yandex.ru/users/demo/playlists' },
  ]);
  const payload = {
    schemaVersion: 1,
    service: 'yandex-music',
    collection: { type: 'library', name: 'Вся библиотека' },
    completeness: {
      confirmed: true,
      favoritesConfirmed: true,
      favoritesCount: 1,
      favoritesRevision: 7,
      catalogConfirmed: true,
      playlistCatalogKindsConfirmed: true,
      playlistItemsConfirmed: false,
      playlistItemsTotal: 1,
      skippedPlaylistsCount: 1,
      albumsConfirmed: false,
      albumsCount: 0,
    },
    tracks: [{ id: '101', title: 'Liked Track', artists: [{ name: 'Artist' }], position: 0, collectionType: 'favorites' }],
    playlists: [
      {
        id: 'yandex:1:1001',
        title: 'Good Playlist',
        trackCount: 1,
        complete: true,
        tracks: [{ id: '201', title: 'Playlist Track', artists: [{ name: 'Artist' }], position: 0 }],
      },
      {
        id: 'yandex:1:1002',
        title: 'Broken Virtual Playlist',
        trackCount: 0,
        complete: false,
        error: 'Страница 2 плейлиста пуста.',
        tracks: [],
      },
    ],
  };

  await worker.pageMessage({ type: 'yandex:library-snapshot', payload }, 20);
  const response = await worker.callFrom(
    { type: 'music-importer:get-all-libraries', refresh: false },
    'chrome-extension://fixture-extension/app/index.html',
  );
  const saved = response.libraries?.['yandex-music'];
  assert.ok(saved, 'expected confirmed snapshot with isolated skipped playlist');
  assert.equal(saved.tracks.length, 1);
  assert.equal(saved.playlists.length, 1);
  assert.equal(saved.playlists[0].id, 'yandex:1:1001');
  assert.equal(saved.skippedPlaylists?.length, 1);
  assert.equal(saved.skippedPlaylists[0].title, 'Broken Virtual Playlist');
  assert.equal(saved.completeness.skippedPlaylistsCount, 1);
  assert.equal(saved.completeness.playlistItemsConfirmed, true);
});

test('Zvuk falls back to getCollectionIds + getPlaylists when page-2 cursor returns DOWNSTREAM_SERVICE_ERROR', async () => {
  const zvukSource = fs.readFileSync(path.join(__dirname, '..', 'chrome-extension', 'main-world.js'), 'utf8');
  const listeners = [];
  const messages = [];
  let fallbackIdsCalled = false;
  let fallbackPlaylistsCalled = false;

  const win = {
    location: { origin: 'https://zvuk.com', pathname: '/collection', href: 'https://zvuk.com/collection' },
    document: { documentElement: { scrollHeight: 1000 }, body: { scrollHeight: 1000 } },
    innerHeight: 800,
    scrollY: 0,
    scrollTo() {},
    addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    postMessage(data) {
      messages.push(data);
      if (data?.source === 'music-importer-zvuk' && data.captureAckId) {
        queueMicrotask(() => listeners.forEach((fn) => fn({
          source: win, origin: 'https://zvuk.com',
          data: { source: 'music-importer-zvuk', type: 'capture-ack', captureAckId: data.captureAckId, ok: true },
        })));
      }
    },
    fetch: async (_url, init = {}) => {
      const req = JSON.parse(init.body || '{}');
      if (req.operationName === 'getCollectionIds') {
        fallbackIdsCalled = true;
        return {
          ok: true, status: 200, headers: new Headers(),
          async json() { return { data: { collection: { playlists: [{ id: 'pl-1' }, { id: 'pl-2' }] } } }; },
        };
      }
      if (req.operationName === 'getPlaylists') {
        fallbackPlaylistsCalled = true;
        return {
          ok: true, status: 200, headers: new Headers(),
          async json() {
            return {
              data: {
                playlists: [
                  { id: 'pl-1', title: 'Playlist 1', trackCount: 10 },
                  { id: 'pl-2', title: 'Playlist 2', trackCount: 5 },
                ],
              },
            };
          },
        };
      }
      if (req.variables?.after === 'cursor-2') {
        return {
          ok: true, status: 200, headers: new Headers(),
          async json() {
            return { errors: [{ message: 'Downstream failure', extensions: { code: 'DOWNSTREAM_SERVICE_ERROR' } }] };
          },
        };
      }
      return {
        ok: true, status: 200, headers: new Headers(),
        clone() { return this; },
        async json() {
          return {
            data: {
              paginatedCollection: {
                playlists: {
                  items: [{ id: 'pl-1', title: 'Playlist 1', trackCount: 10 }],
                  page: { hasNextPage: true, endCursor: 'cursor-2' },
                },
              },
            },
          };
        },
      };
    },
    XMLHttpRequest: class { open() {} send() {} setRequestHeader() {} addEventListener() {} },
    Headers, Request, URL, URLSearchParams, AbortController, setTimeout: (fn) => setTimeout(fn, 1), clearTimeout,
  };
  win.window = win;
  vm.runInNewContext(zvukSource, {
    window: win, document: win.document, location: win.location,
    XMLHttpRequest: win.XMLHttpRequest, Headers, Request, URL, URLSearchParams, AbortController,
    setTimeout: win.setTimeout, clearTimeout,
    console, Map, Set, Promise, Date, Math, Number, String, Array, Object, Error, RegExp, JSON,
  });

  // Enable capture mode
  listeners.forEach((fn) => fn({
    source: win, origin: 'https://zvuk.com',
    data: { source: 'music-importer-zvuk', type: 'start' },
  }));

  // Trigger intercepted page-1 getPaginatedCollectionAll request
  await win.fetch('https://zvuk.com/api/v1/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      operationName: 'getPaginatedCollectionAll',
      variables: { after: null, first: 20 },
    }),
  });

  for (let i = 0; i < 200; i += 1) {
    if (messages.some((m) => m.type === 'collection-scroll-end' || m.type === 'collection-read-error')) break;
    await new Promise((r) => setTimeout(r, 10));
  }

  assert.equal(fallbackIdsCalled, true);
  assert.equal(fallbackPlaylistsCalled, true);
  assert.ok(messages.some((m) => m.type === 'collection-scroll-end'), 'should finish collection scan via fallback');
  assert.ok(!messages.some((m) => m.type === 'collection-read-error'), 'should not emit collection-read-error');
  const savedPlaylists = messages.filter((m) => m.type === 'playlist-list-page').flatMap((m) => m.playlists || []);
  assert.ok(savedPlaylists.some((p) => p.id === 'pl-2'), 'should include page-2 playlist recovered via fallback');
});

test('Zvuk target retries transient HTTP 502 on read-only search without throwing', async () => {
  const targetSource = fs.readFileSync(path.join(__dirname, '..', 'chrome-extension', 'zvuk-target-main-world.js'), 'utf8');
  const listeners = [];
  const messages = [];
  let attempts = 0;

  const win = {
    location: { origin: 'https://zvuk.com', href: 'https://zvuk.com/' },
    addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    postMessage(data) { messages.push(data); },
    fetch: async () => {
      attempts += 1;
      if (attempts === 1) {
        return { ok: false, status: 502, headers: new Headers(), async json() { return {}; } };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        async json() {
          return {
            data: {
              search: {
                tracks: {
                  items: [{
                    id: '9001',
                    title: 'Recovered Track',
                    duration: 210000,
                    artists: [{ id: 'a1', title: 'Artist' }],
                    release: { id: 'r1', title: 'Album' },
                  }],
                },
              },
            },
          };
        },
      };
    },
    Headers, AbortController, setTimeout: (fn) => setTimeout(fn, 1), clearTimeout,
  };
  win.window = win;
  vm.runInNewContext(targetSource, {
    window: win, location: win.location, Headers, AbortController,
    setTimeout: win.setTimeout, clearTimeout,
    console, Map, Set, Promise, Date, Math, Number, String, Array, Object, Error, RegExp, JSON,
  });

  listeners.forEach((fn) => fn({
    source: win,
    origin: 'https://zvuk.com',
    data: { source: 'music-importer-zvuk-target', type: 'search-tracks', requestId: 'zvuk-search-req-0001', query: 'Recovered Track' },
  }));

  for (let i = 0; i < 100; i += 1) {
    if (messages.some((m) => m.type === 'command-response')) break;
    await new Promise((r) => setTimeout(r, 10));
  }

  assert.equal(attempts, 2);
  const response = messages.find((m) => m.type === 'command-response');
  assert.equal(response?.ok, true);
  assert.equal(response?.results?.length, 1);
  assert.equal(response.results[0].trackId, '9001');
});

test('local-app-bridge absorbs invalidated extension context on extension-ping', () => {
  const bridgeSource = fs.readFileSync(path.join(__dirname, '..', 'chrome-extension', 'local-app-bridge.js'), 'utf8');
  let listener = null;
  const messages = [];
  const win = {
    addEventListener(type, fn) { if (type === 'message') listener = fn; },
    postMessage(data) { messages.push(data); },
  };
  vm.runInNewContext(bridgeSource, {
    window: win,
    location: { origin: 'http://127.0.0.1:8001', pathname: '/' },
    Map, Set, String, Array, RegExp, Object,
    chrome: {
      runtime: {
        getManifest() { throw new Error('Extension context invalidated.'); },
        onMessage: { addListener() {} },
      },
    },
  });

  assert.doesNotThrow(() => {
    listener?.({
      source: win,
      origin: 'http://127.0.0.1:8001',
      data: { source: 'music-importer-local-app', type: 'extension-ping', requestId: 'ping-invalidated-0001' },
    });
  });
  assert.equal(messages.length, 0);
});
