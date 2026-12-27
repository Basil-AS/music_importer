(() => {
  const STORAGE_KEY = 'music-importer:deepseek';
  const DEFAULT_MODEL = 'deepseek-chat';
  const ENDPOINT = 'https://api.deepseek.com/chat/completions';
  const DEFAULT_BUDGET = 50;
  const REQUEST_TIMEOUT_MS = 20000;
  const VERSION_TAGS = ['live', 'remix', 'karaoke', 'instrumental', 'acoustic', 'sped up', 'slowed', 'cover', 'demo', 'tribute', 'nightcore'];

  function extractVersionTags(text) {
    const lower = String(text || '').toLowerCase();
    return VERSION_TAGS.filter((tag) => {
      const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^a-zа-яё0-9])${escaped}(?:$|[^a-zа-яё0-9])`, 'i').test(lower);
    });
  }

  function hasVersionConflict(sourceTrack, candidate) {
    const sourceTags = new Set(extractVersionTags(`${sourceTrack?.title || ''} ${sourceTrack?.album || ''}`));
    const candTags = new Set(extractVersionTags(`${candidate?.trackName || candidate?.title || ''} ${candidate?.collectionName || candidate?.album || ''}`));
    for (const tag of sourceTags) if (!candTags.has(tag)) return true;
    for (const tag of candTags) if (!sourceTags.has(tag)) return true;
    return false;
  }

  function sanitizeTrackPayload(track) {
    return {
      title: String(track?.title || '').slice(0, 180),
      artist: String(track?.artist || '').slice(0, 180),
      album: String(track?.album || '').slice(0, 180),
      durationMs: Number(track?.durationMs) || 0,
      isrc: String(track?.isrc || '').slice(0, 20),
    };
  }

  function sanitizeCandidatePayload(candidate) {
    const id = String(candidate?.trackId ?? candidate?.providerId ?? candidate?.id ?? '').trim();
    if (!id) return null;
    return {
      id,
      title: String(candidate?.trackName || candidate?.title || '').slice(0, 180),
      artist: String(candidate?.artistName || '').slice(0, 180),
      album: String(candidate?.collectionName || candidate?.album || '').slice(0, 180),
      durationMs: Number(candidate?.trackTimeMillis || candidate?.durationMs) || 0,
      isrc: String(candidate?.isrc || '').slice(0, 20),
    };
  }

  function loadConfig(storage = globalThis.localStorage) {
    try {
      const raw = storage?.getItem?.(STORAGE_KEY);
      if (!raw) return { enabled: false, apiKey: '', model: DEFAULT_MODEL, budget: DEFAULT_BUDGET };
      const parsed = JSON.parse(raw);
      return {
        enabled: parsed?.enabled === true,
        apiKey: typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '',
        model: typeof parsed?.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_MODEL,
        budget: Number.isInteger(parsed?.budget) && parsed.budget > 0 && parsed.budget <= 200 ? parsed.budget : DEFAULT_BUDGET,
      };
    } catch {
      return { enabled: false, apiKey: '', model: DEFAULT_MODEL, budget: DEFAULT_BUDGET };
    }
  }

  function saveConfig(config, storage = globalThis.localStorage) {
    try {
      storage?.setItem?.(STORAGE_KEY, JSON.stringify({
        enabled: Boolean(config?.enabled),
        apiKey: String(config?.apiKey || '').trim(),
        model: String(config?.model || DEFAULT_MODEL).trim() || DEFAULT_MODEL,
        budget: Number.isInteger(config?.budget) && config.budget > 0 && config.budget <= 200 ? config.budget : DEFAULT_BUDGET,
      }));
    } catch { /* Ignore storage quota/availability errors. */ }
  }

  function clearApiKey(storage = globalThis.localStorage) {
    const current = loadConfig(storage);
    saveConfig({ ...current, enabled: false, apiKey: '' }, storage);
  }

  async function rerankAmbiguousTrack({ sourceTrack, candidates, apiKey, model = DEFAULT_MODEL, signal = null, fetchImpl = globalThis.fetch } = {}) {
    const key = String(apiKey || '').trim();
    if (!key) throw new Error('Не указан API-ключ DeepSeek.');
    if (typeof fetchImpl !== 'function') throw new Error('В среде недоступен fetch для запроса к DeepSeek.');

    const cleanCandidates = (Array.isArray(candidates) ? candidates : [])
      .map(sanitizeCandidatePayload)
      .filter(Boolean)
      .slice(0, 8);
    if (!cleanCandidates.length) return { selectedId: null, confidence: 0, reason: 'no_candidates' };

    const validIds = new Set(cleanCandidates.map((item) => item.id));
    const candidateById = new Map((candidates || []).map((item) => [String(item?.trackId ?? item?.providerId ?? item?.id ?? '').trim(), item]));
    const payload = {
      source: sanitizeTrackPayload(sourceTrack),
      candidates: cleanCandidates,
    };

    const body = JSON.stringify({
      model: String(model || DEFAULT_MODEL).trim() || DEFAULT_MODEL,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'You match a music track to the best candidate from the provided list. Handle transliteration, Cyrillic/Latin variants, featuring artists, and minor punctuation differences. Never pick a live/remix/karaoke/instrumental/cover version when the source is a studio version or vice versa. Return strict JSON: {"selectedId": "<exact candidate id or null>", "confidence": <number 0..1>, "reason": "<short reason>"}.',
        },
        {
          role: 'user',
          content: JSON.stringify(payload),
        },
      ],
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) throw Object.assign(new Error('Запрос DeepSeek отменён.'), { name: 'AbortError' });
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      signal?.addEventListener?.('abort', onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetchImpl(ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body,
          signal: controller.signal,
        });
        if (!response.ok) {
          if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
            const retryAfter = Number(response.headers?.get?.('retry-after'));
            const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 10000) : 800;
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            continue;
          }
          throw Object.assign(new Error(`DeepSeek API ответил HTTP ${response.status}.`), { status: response.status });
        }
        const data = await response.json();
        const content = String(data?.choices?.[0]?.message?.content || '').trim();
        let parsed;
        try { parsed = JSON.parse(content); } catch { return { selectedId: null, confidence: 0, reason: 'invalid_json' }; }
        const selectedId = parsed?.selectedId === null || parsed?.selectedId === undefined ? null : String(parsed.selectedId).trim();
        const confidence = Number.isFinite(Number(parsed?.confidence)) ? Math.max(0, Math.min(1, Number(parsed.confidence))) : 0;
        const reason = String(parsed?.reason || '').slice(0, 160);
        if (!selectedId || !validIds.has(selectedId)) {
          return { selectedId: null, confidence: 0, reason: 'rejected_invalid_id' };
        }
        const matchedCandidate = candidateById.get(selectedId);
        if (hasVersionConflict(sourceTrack, matchedCandidate)) {
          return { selectedId: null, confidence: 0, reason: 'rejected_version_conflict' };
        }
        return { selectedId, confidence, reason: reason || 'deepseek_rerank' };
      } catch (error) {
        if (signal?.aborted) throw Object.assign(new Error('Запрос DeepSeek отменён.'), { name: 'AbortError' });
        if (controller.signal.aborted) {
          if (attempt === 0) continue;
          throw new Error('DeepSeek API не ответил за 20 секунд.');
        }
        if (attempt === 0 && error?.name === 'TypeError') {
          await new Promise((resolve) => setTimeout(resolve, 600));
          continue;
        }
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', onAbort);
      }
    }
    return { selectedId: null, confidence: 0, reason: 'retry_exhausted' };
  }

  const api = Object.freeze({
    DEFAULT_MODEL,
    DEFAULT_BUDGET,
    hasVersionConflict,
    loadConfig,
    saveConfig,
    clearApiKey,
    rerankAmbiguousTrack,
  });

  if (typeof window !== 'undefined') window.MusicDeepSeekMatcher = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
