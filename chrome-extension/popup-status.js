// Shared pure status presentation for the extension settings page.
(function (root) {
  function snapshotSummary(snapshot, stale = false) {
    const count = `${snapshot.tracks?.length || 0} лайков · ${snapshot.playlists?.length || 0} пл.`;
    return { state: stale ? 'stale' : 'ready', text: stale ? `Старый снимок: ${count}` : count };
  }

  function snapshotIsStale(snapshot, fallbackTimestamp) {
    const timestamp = Date.parse(snapshot?.snapshotCachedAt || fallbackTimestamp || snapshot?.exportedAt || '');
    const now = Date.now();
    return !Number.isFinite(timestamp) || timestamp > now || now - timestamp >= 6 * 60 * 60 * 1000;
  }

  function summarizeProviderStatus(providerId, tabOpen, providerStorage, zvukStorage) {
    if (providerId === 'zvuk') {
      const scan = zvukStorage?.scan;
      if (scan?.active) return { state: 'scanning', text: 'Идёт сбор…' };
      if (scan?.phase === 'complete') {
        const summary = snapshotSummary(zvukStorage, snapshotIsStale(zvukStorage, scan.finishedAt || zvukStorage.updatedAt));
        return zvukStorage.albumScanError ? { state: 'partial', text: summary.text + ' · альбомы не подтверждены' } : summary;
      }
      const previous = zvukStorage?.previousCompleteSnapshot;
      if (previous?.completeness?.confirmed === true) return snapshotSummary(previous, true);
      if (zvukStorage?.favoritesScanFinished && zvukStorage?.hasMore === false
        && Number.isInteger(zvukStorage?.expectedCount)
        && zvukStorage.expectedCount === zvukStorage.tracks?.length) {
        return { state: 'partial', text: `Только лайки: ${zvukStorage.tracks.length}` };
      }
      if (zvukStorage?.error || scan?.error) return { state: 'failed', text: tabOpen ? 'Ошибка сбора' : 'Нет вкладки' };
      return tabOpen ? { state: 'open', text: 'Сессия не проверена' } : { state: 'closed', text: 'Открыть вкладку' };
    }
    const scan = providerStorage?.scans?.[providerId];
    const snap = providerStorage?.snapshots?.[providerId];
    const previous = providerStorage?.previousSnapshots?.[providerId];
    const partial = providerStorage?.partialSnapshots?.[providerId];
    if (scan?.status === 'reading') return { state: 'scanning', text: 'Идёт сбор…' };
    if (snap?.completeness?.confirmed === true) {
      return snapshotSummary(snap, scan?.status === 'failed' || snapshotIsStale(snap, scan?.status === 'complete' ? scan.updatedAt : null));
    }
    if (previous?.completeness?.confirmed === true) return snapshotSummary(previous, true);
    if (partial?.completeness?.favoritesConfirmed === true && Array.isArray(partial.tracks)
      && partial.completeness.favoritesCount === partial.tracks.length) {
      return { state: 'partial', text: `Только лайки: ${partial.tracks.length}` };
    }
    if (scan?.status === 'failed') return { state: 'failed', text: tabOpen ? 'Ошибка сбора' : 'Открыть вкладку' };
    return tabOpen ? { state: 'open', text: 'Сессия не проверена' } : { state: 'closed', text: 'Открыть вкладку' };
  }

  const api = { summarizeProviderStatus };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MusicPopupStatus = api;
})(globalThis);
