(() => {
  const marker = 'music-importer-spotify';
  const accepted = new Set(['scan-progress', 'favorites-snapshot', 'library-snapshot', 'scan-error']);
  const pendingCommands = new Map();
  let reloadScheduled = false;

  function scheduleReloadAfterInvalidation() {
    if (reloadScheduled) return;
    reloadScheduled = true;
    setTimeout(() => {
      try { location.reload(); } catch { reloadScheduled = false; }
    }, 0);
  }

  function isInvalidatedContext(error) {
    return String(error?.message || error || '').toLowerCase().includes('extension context invalidated');
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'music-importer:bridge-health-check') return false;
    sendResponse({ ok: true, provider: 'spotify', bridgeProtocol: 4 });
    return false;
  });

  function sendRuntimeMessage(message) {
    try {
      if (!chrome?.runtime?.id) {
        scheduleReloadAfterInvalidation();
        return Promise.resolve(null);
      }
      return Promise.resolve(chrome.runtime.sendMessage(message)).catch((error) => {
        if (isInvalidatedContext(error)) scheduleReloadAfterInvalidation();
        return null;
      });
    } catch (error) {
      // A provider tab can outlive an extension reload and retain an invalid context.
      if (isInvalidatedContext(error)) scheduleReloadAfterInvalidation();
      return Promise.resolve(null);
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin || event.data?.source !== marker) return;
    const { type, ...detail } = event.data;
    if (type === 'command-result') {
      const respond = pendingCommands.get(String(detail.requestId || ''));
      if (!respond) return;
      pendingCommands.delete(String(detail.requestId));
      respond({
        ok: detail.ok === true,
        error: detail.error || null,
        status: detail.status || null,
        retryAfter: detail.retryAfter || null,
        results: Array.isArray(detail.result) ? detail.result : null,
        report: Array.isArray(detail.result) ? null : detail.result || detail.report || null,
      });
      return;
    }
    if (type === 'transfer-progress') {
      sendRuntimeMessage({ type: 'spotify:transfer-progress', ...detail }).then((response) => {
        if (detail.progress?.checkpointId) window.postMessage({
          source: marker, type: 'transfer-progress-ack', checkpointId: detail.progress.checkpointId, ok: response?.ok === true,
        }, location.origin);
      });
      return;
    }
    if (type === 'scan-progress' && detail.progressAckId) {
      sendRuntimeMessage({ type: `spotify:${type}`, ...detail }).then((response) => {
        window.postMessage({
          source: marker, type: 'scan-progress-ack', progressAckId: String(detail.progressAckId), ok: response?.ok === true,
        }, location.origin);
      });
      return;
    }
    if (['library-snapshot', 'scan-error'].includes(type) && detail.terminalAckId) {
      sendRuntimeMessage({ type: `spotify:${type}`, ...detail }).then((response) => {
        window.postMessage({
          source: marker, type: 'scan-terminal-ack', terminalAckId: String(detail.terminalAckId), ok: response?.ok === true,
        }, location.origin);
      });
      return;
    }
    if (!accepted.has(type)) return;
    void sendRuntimeMessage({ type: `spotify:${type}`, ...detail });
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'spotify:start-library-scan') {
      window.postMessage({ source: marker, type: 'start-library-scan' }, location.origin);
      return false;
    }
    if (message?.type !== 'spotify:command' || !/^[a-z0-9-]{16,80}$/i.test(String(message.requestId || ''))
      || !['search-tracks', 'search-album-tracks', 'search-albums', 'read-albums', 'write-albums', 'execute-transfer'].includes(message.action)) return false;
    const requestId = String(message.requestId);
    const timer = setTimeout(() => {
      pendingCommands.delete(requestId);
      sendResponse({ ok: false, error: 'Spotify не ответил на команду. Перезагрузите вкладку сервиса.' });
    }, message.action === 'execute-transfer' ? 30 * 60 * 1000 : 45000);
    pendingCommands.set(requestId, (response) => { clearTimeout(timer); sendResponse(response); });
    window.postMessage({
      source: marker,
      type: 'command',
      requestId,
      action: message.action,
      query: String(message.query || '').slice(0, 400),
      album: String(message.album || '').slice(0, 200),
      artist: String(message.artist || '').slice(0, 200),
      upc: String(message.upc || '').slice(0, 20),
      ids: Array.isArray(message.ids) ? message.ids.slice(0, 500).map((id) => String(id).slice(0, 80)) : undefined,
      targets: message.action === 'write-albums' && Array.isArray(message.targets)
        ? message.targets.slice(0, 500).map((target) => ({ provider: String(target?.provider || ''), providerId: String(target?.providerId || '').slice(0, 80) }))
        : undefined,
      plan: message.action === 'execute-transfer' ? message.plan : undefined,
    }, location.origin);
    return true;
  });
})();
