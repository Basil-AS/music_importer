const $ = (selector) => document.querySelector(selector);
const send = (type, detail = {}) => chrome.runtime.sendMessage({ type: `zvuk:${type}`, ...detail });
const providers = [
  { id: 'apple-music', statusId: '#appleStatus', origin: 'https://music.apple.com', url: 'https://music.apple.com/' },
  { id: 'spotify', statusId: '#spotifyStatus', origin: 'https://open.spotify.com', url: 'https://open.spotify.com/' },
  { id: 'yandex-music', statusId: '#yandexStatus', origin: 'https://music.yandex.ru', url: 'https://music.yandex.ru/' },
  { id: 'zvuk', statusId: '#zvukStatus', origin: 'https://zvuk.com', url: 'https://zvuk.com/favorites' },
];
const extensionAppUrl = chrome.runtime.getURL('app/index.html');
let appTargetTabId = null;
let appPermissionOrigin = null;

if ($('#extVersion')) {
  try { $('#extVersion').textContent = `v${chrome.runtime.getManifest().version}`; } catch { /* Ignore */ }
}

for (const provider of providers) {
  document.querySelector(`[data-provider="${provider.id}"]`)?.addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({});
    const existing = tabs.find((candidate) => {
      try { return new URL(candidate.url || '').origin === provider.origin; } catch { return false; }
    });
    if (existing?.id) await chrome.tabs.update(existing.id, { active: true });
    else await chrome.tabs.create({ url: provider.url });
  });
}

function localPermissionOrigin(url) {
  if (url.protocol !== 'http:') return null;
  if (url.hostname === '127.0.0.1') return 'http://127.0.0.1/*';
  if (url.hostname === 'localhost') return 'http://localhost/*';
  return null;
}

function summarizeProviderStatus(providerId, tabOpen, providerStorage, zvukStorage) {
  if (providerId === 'zvuk') {
    const scan = zvukStorage?.scan;
    if (scan?.active) return { state: 'scanning', text: 'Идёт сбор…' };
    if (scan?.phase === 'complete') {
      return { state: 'ready', text: `${zvukStorage.tracks?.length || 0} лайков · ${zvukStorage.playlists?.length || 0} пл.` };
    }
    if (zvukStorage?.favoritesScanFinished && zvukStorage?.hasMore === false && zvukStorage?.tracks?.length) {
      return { state: 'partial', text: `Только лайки: ${zvukStorage.tracks.length}` };
    }
    if (zvukStorage?.error) return { state: 'failed', text: tabOpen ? 'Ошибка сбора' : 'Нет вкладки' };
    return tabOpen ? { state: 'open', text: 'Вкладка открыта' } : { state: 'closed', text: 'Открыть вкладку' };
  }
  const scan = providerStorage?.scans?.[providerId];
  const snap = providerStorage?.snapshots?.[providerId];
  const partial = providerStorage?.partialSnapshots?.[providerId];
  if (scan?.status === 'reading') return { state: 'scanning', text: 'Идёт сбор…' };
  if (snap?.completeness?.confirmed) {
    return { state: 'ready', text: `${snap.tracks?.length || 0} лайков · ${snap.playlists?.length || 0} пл.` };
  }
  if (partial?.tracks?.length) {
    return { state: 'partial', text: `Только лайки: ${partial.tracks.length}` };
  }
  if (scan?.status === 'failed') return { state: 'failed', text: tabOpen ? 'Ошибка сбора' : 'Открыть вкладку' };
  return tabOpen ? { state: 'open', text: 'Вкладка открыта' } : { state: 'closed', text: 'Открыть вкладку' };
}

async function renderConnections() {
  const [tabs, stored] = await Promise.all([
    chrome.tabs.query({}),
    chrome.storage.local.get(['providerLibraryBridge', 'zvukFavoriteCapture']).catch(() => ({})),
  ]);
  for (const provider of providers) {
    const tab = tabs.find((candidate) => {
      try { return new URL(candidate.url || '').origin === provider.origin; } catch { return false; }
    });
    const card = document.querySelector(`[data-provider="${provider.id}"]`);
    const summary = summarizeProviderStatus(provider.id, Boolean(tab), stored?.providerLibraryBridge, stored?.zvukFavoriteCapture);
    card.dataset.state = summary.state;
    $(provider.statusId).textContent = summary.text;
  }

  const appTabs = tabs.filter((candidate) => {
    try {
      const url = new URL(candidate.url || '');
      return candidate.url === extensionAppUrl
        || (['http://127.0.0.1:8000', 'http://127.0.0.1:8001', 'http://localhost:8000', 'http://localhost:8001', 'https://basil-as.github.io'].includes(url.origin)
          && (url.pathname === '/' || url.pathname === '/music_importer/' || url.pathname === '/music_importer/index.html'));
    } catch { return false; }
  });
  const appPriority = (candidate) => {
    if (candidate.url === extensionAppUrl) return 5;
    const url = new URL(candidate.url);
    if (url.origin === 'http://127.0.0.1:8001' || url.origin === 'http://localhost:8001') return 4;
    if (url.origin === 'https://basil-as.github.io') return 3;
    return 1;
  };
  appTabs.sort((left, right) => appPriority(right) - appPriority(left));
  const appTab = appTabs[0];
  appTargetTabId = appTab?.id || null;
  appPermissionOrigin = null;
  $('#connectAppBtn').hidden = true;
  if (!appTab) {
    $('#appConnectionStatus').textContent = 'Приложение не открыто';
    $('#appConnectionHelp').textContent = 'Нажмите «Открыть Music Importer», чтобы запустить встроенное приложение.';
    return;
  }
  const appUrl = new URL(appTab.url);
  appPermissionOrigin = localPermissionOrigin(appUrl);
  if (appTab.url === extensionAppUrl) {
    $('#appConnectionStatus').textContent = 'Music Importer запущен из расширения';
    $('#appConnectionHelp').textContent = 'Открытые авторизованные вкладки будут проверены автоматически.';
    $('#connectAppBtn').hidden = true;
    return;
  }
  try {
    const health = await chrome.tabs.sendMessage(appTab.id, { type: 'music-importer:bridge-health' });
    $('#appConnectionStatus').textContent = health?.ok ? `Приложение подключено · расширение ${health.version}` : 'Страница найдена, расширение не ответило';
    $('#appConnectionHelp').textContent = health?.ok ? 'После входа в сервисы приложение начнёт собирать библиотеки.' : 'Нажмите ниже, чтобы выдать доступ и перезагрузить страницу.';
    $('#connectAppBtn').hidden = Boolean(health?.ok) || !appPermissionOrigin;
    $('#connectAppBtn').textContent = 'Разрешить доступ и подключить';
  } catch {
    $('#appConnectionStatus').textContent = 'Расширение не подключено к странице';
    $('#appConnectionHelp').textContent = appPermissionOrigin
      ? 'Одним нажатием разрешите доступ к локальному приложению и перезагрузите страницу.'
      : 'Обновите расширение и перезагрузите страницу приложения.';
    $('#connectAppBtn').hidden = !appPermissionOrigin;
    $('#connectAppBtn').textContent = 'Разрешить доступ и подключить';
  }
}

$('#connectAppBtn').addEventListener('click', () => {
  const tabId = appTargetTabId;
  const origin = appPermissionOrigin;
  if (!tabId || !origin) return;
  const button = $('#connectAppBtn');
  button.disabled = true;
  button.textContent = 'Запрашиваем разрешение…';
  // Keep request() directly inside the click handler so Chrome can show its permission prompt.
  chrome.permissions.request({ origins: [origin] }, (granted) => {
    if (chrome.runtime.lastError || !granted) {
      $('#appConnectionStatus').textContent = 'Доступ к приложению не выдан';
      $('#appConnectionHelp').textContent = 'Нажмите кнопку ещё раз и подтвердите запрос Chrome.';
      button.textContent = 'Повторить запрос доступа';
      button.disabled = false;
      return;
    }
    button.textContent = 'Перезагружаем страницу…';
    chrome.tabs.reload(tabId, () => {
      if (chrome.runtime.lastError) {
        $('#appConnectionStatus').textContent = 'Не удалось перезагрузить страницу';
        $('#appConnectionHelp').textContent = 'Обновите вкладку Music Importer вручную.';
        button.textContent = 'Повторить подключение';
        button.disabled = false;
        return;
      }
      $('#appConnectionStatus').textContent = 'Проверяем подключение…';
      $('#appConnectionHelp').textContent = 'Страница обновлена. Проверяем ответ расширения.';
      setTimeout(() => void renderConnections(), 700);
    });
  });
});

function getCompleteness(state) {
  const parts = [];
  const phases = { favorites: 'собираем избранное', playlists: 'собираем каталог плейлистов', playlists_items: 'собираем содержимое плейлистов' };
  if (state.scan?.active) parts.push(`Автосбор: ${phases[state.scan.phase] || state.scan.phase}.`);
  else if (state.scan?.phase === 'complete') parts.push('Полная библиотека собрана и сверена.');
  else if (state.scan?.phase === 'needs_review') parts.push(state.scan.error || 'Сбор остановился; проверьте полноту.');
  else if (state.scan?.phase === 'stopped') parts.push('Сбор остановлен вручную.');
  if (state.tracks.length) {
    if (state.hasMore === false && state.expectedCount === state.tracks.length) parts.push(`Избранное подтверждено: ${state.tracks.length} из ${state.expectedCount}.`);
    else if (state.hasMore === true) parts.push(`Избранное: ${state.tracks.length} треков; прокрутите «Любимое» дальше.`);
    else parts.push(`Избранное: ${state.tracks.length} треков; полнота не подтверждена (контроль: ${state.expectedCount ?? 'нет данных'}).`);
  }
  if (state.playlistPagesSeen) {
    if (state.playlistListHasMore === false && state.expectedPlaylistCount === state.playlists.length) parts.push(`Список плейлистов подтверждён: ${state.playlists.length}.`);
    else if (state.playlistListHasMore) parts.push(`Список плейлистов: ${state.playlists.length}; прокрутите «Коллекция» дальше.`);
    else parts.push(`Список плейлистов: ${state.playlists.length}; полнота не подтверждена (контроль: ${state.expectedPlaylistCount ?? 'нет данных'}).`);
  }
  if (state.automation?.active) parts.push(`Автосбор плейлистов выполняется: ${state.playlists.filter((playlist) => playlist.complete).length} из ${state.playlists.length} подтверждено.`);
  const completePlaylists = state.playlists.filter((playlist) => playlist.complete).length;
  const playlistsWithItems = state.playlists.filter((playlist) => playlist.pagesSeen).length;
  if (playlistsWithItems) parts.push(`Треки собраны для ${completePlaylists} из ${state.playlists.length} плейлистов.`);
  return parts.join(' ') || 'Откройте «Любимое» или «Коллекция» в Сбер.Звуке.';
}

async function render() {
  await renderConnections();
  const state = await send('state').catch(() => null);
  if (!state) return;
  $('#trackCount').textContent = String(state.tracks.length);
  $('#playlistCount').textContent = String(state.playlists.length);
  $('#completeness').textContent = getCompleteness(state);
  $('#startBtn').disabled = Boolean(state.scan?.active);
  $('#startBtn').textContent = state.scan?.active ? 'Собираем библиотеку…' : 'Собрать библиотеку целиком';
  $('#stopBtn').disabled = !state.scan?.active && !state.automation?.active;
  $('#exportFavoritesBtn').disabled = state.tracks.length === 0;
  $('#exportPlaylistsBtn').disabled = state.playlists.length === 0;
  $('#runPlaylistsBtn').disabled = state.automation?.active || !state.playlistPagesSeen || state.playlistListHasMore !== false || state.expectedPlaylistCount !== state.playlists.length || state.playlists.length === 0;
  $('#runPlaylistsBtn').textContent = state.automation?.active ? 'Сбор плейлистов выполняется…' : 'Собрать треки всех плейлистов';
  $('#exportLibraryBtn').disabled = state.scan?.phase !== 'complete';
  $('#clearBtn').disabled = state.tracks.length === 0 && state.playlists.length === 0;
  $('#error').hidden = !state.error;
  $('#error').textContent = state.error || '';
}

$('#openAppBtn').addEventListener('click', async () => {
  const tabs = await chrome.tabs.query({});
  const appTab = tabs.find((candidate) => candidate.url === extensionAppUrl);
  if (appTab?.id) await chrome.tabs.update(appTab.id, { active: true });
  else await chrome.tabs.create({ url: extensionAppUrl });
});

$('#refreshAllBtn')?.addEventListener('click', async () => {
  const button = $('#refreshAllBtn');
  button.disabled = true;
  button.textContent = 'Запускаем обновление…';
  try {
    await chrome.runtime.sendMessage({ type: 'music-importer:get-all-libraries', refresh: true });
    await render();
  } catch {
    $('#appConnectionHelp').textContent = 'Не удалось запустить обновление. Откройте Music Importer.';
  } finally {
    button.disabled = false;
    button.textContent = 'Обновить все библиотеки';
  }
});

$('#startBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let isZvuk = false;
  try { isZvuk = new URL(tab?.url || '').origin === 'https://zvuk.com'; } catch { /* No active page URL. */ }
  if (!tab?.id || !isZvuk) {
    $('#completeness').textContent = 'Откройте Сбер.Звук и войдите в свой аккаунт. Запуск не читает пароль или токены.';
    return;
  }
  const result = await send('start-library', { tabId: tab.id });
  if (!result?.ok) $('#completeness').textContent = result?.error || 'Не удалось начать сбор библиотеки.';
  else $('#completeness').textContent = 'Сбор начался: избранное и плейлисты будут загружены по очереди.';
  await render();
});

$('#runPlaylistsBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  const result = await send('run-playlists', { tabId: tab.id });
  if (!result?.ok) {
    $('#completeness').textContent = result?.error || 'Сначала завершите сбор списка плейлистов.';
    return;
  }
  $('#completeness').textContent = 'Открываются страницы плейлистов. Не закрывайте вкладку до завершения.';
  await render();
});

$('#stopBtn').addEventListener('click', async () => {
  await send('stop');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'zvuk:stop' }).catch(() => {});
  await render();
});

$('#clearBtn').addEventListener('click', async () => {
  if (!confirm('Удалить сохранённые локальные лайки и плейлисты?')) return;
  await send('clear');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'zvuk:stop' }).catch(() => {});
  await render();
});

$('#exportFavoritesBtn').addEventListener('click', async () => {
  const state = await send('state');
  const payload = {
    schemaVersion: 1,
    service: 'zvuk',
    collection: { type: 'favorites', name: 'Любимое' },
    completeness: {
      pagesSeen: state.pagesSeen,
      receivedCount: state.receivedCount,
      uniqueCount: state.tracks.length,
      expectedUniqueCount: state.expectedCount,
      lastPageHasMore: state.hasMore,
      confirmed: state.hasMore === false && state.expectedCount === state.tracks.length,
    },
    tracks: state.tracks,
  };
  downloadJSON(payload, 'zvuk-favorites.json');
});

$('#exportLibraryBtn').addEventListener('click', async () => {
  const state = await send('state');
  const favoritesConfirmed = state.favoritesScanFinished && state.hasMore === false
    && Number.isInteger(state.expectedCount) && state.expectedCount === state.tracks.length;
  const catalogConfirmed = state.playlistListHasMore === false
    && Number.isInteger(state.expectedPlaylistCount) && state.expectedPlaylistCount === state.playlists.length;
  const playlistItemsConfirmed = state.playlists.every((playlist) => playlist.complete);
  const payload = {
    schemaVersion: 1,
    service: 'zvuk',
    collection: { type: 'library', name: 'Вся библиотека' },
    completeness: {
      confirmed: state.scan?.phase === 'complete' && favoritesConfirmed && catalogConfirmed && playlistItemsConfirmed,
      favoritesConfirmed,
      favoritesCount: state.tracks.length,
      catalogConfirmed,
      playlistItemsConfirmed,
      playlistItemsTotal: state.playlists.length,
    },
    tracks: state.tracks,
    playlists: state.playlists,
  };
  downloadJSON(payload, 'zvuk-library.json');
});

$('#exportPlaylistsBtn').addEventListener('click', async () => {
  const state = await send('state');
  const catalogConfirmed = state.playlistListHasMore === false && state.expectedPlaylistCount === state.playlists.length;
  const playlistItemsConfirmed = state.playlists.every((playlist) => playlist.complete);
  const payload = {
    schemaVersion: 1,
    service: 'zvuk',
    collection: { type: 'playlists', name: 'Плейлисты' },
    completeness: {
      catalogPagesSeen: state.playlistPagesSeen,
      catalogCount: state.playlists.length,
      expectedCatalogCount: state.expectedPlaylistCount,
      catalogHasMore: state.playlistListHasMore,
      catalogConfirmed,
      playlistItemsConfirmed: state.playlists.filter((playlist) => playlist.complete).length,
      playlistItemsTotal: state.playlists.length,
      confirmed: catalogConfirmed && playlistItemsConfirmed,
    },
    playlists: state.playlists,
  };
  downloadJSON(payload, 'zvuk-playlists.json');
});

function downloadJSON(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes.zvukFavoriteCapture || changes.providerLibraryBridge) render();
});
render();
setInterval(() => void renderConnections(), 2000);
