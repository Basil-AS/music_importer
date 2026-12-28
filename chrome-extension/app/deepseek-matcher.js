(() => {
  const STORAGE_KEY = 'music-importer:deepseek';
  const API_URL = 'https://api.deepseek.com/chat/completions';
  const SUPPORTED_MODELS = Object.freeze(['deepseek-chat', 'deepseek-reasoner']);
  const DEFAULT_MODEL = 'deepseek-chat';
  const DEFAULT_TIMEOUT_MS = 25000;
  const REASONER_TIMEOUT_MS = 45000;
  const DEFAULT_BUDGET = 50;
  const MAX_BUDGET = 200;
  const DEFAULT_MIN_CONFIDENCE = 0.78;
  const MAX_CANDIDATES = 8;

  const ALLOWED_DIAGNOSIS_ACTIONS = new Set([
    'recheck_spotify',
    'recheck_zvuk',
    'recheck_yandex',
    'recheck_apple',
    'recheck_all',
    'retry_missing_ai',
    'clear_match_cache',
    'download_debug_log',
  ]);

  const VERSION_TOKENS = [
    { key: 'live', pattern: /\b(live|концерт|лайв|unplugged)\b/i },
    { key: 'remix', pattern: /\b(remix|ремикс|club mix|dub mix|vip mix)\b/i },
    { key: 'acoustic', pattern: /\b(acoustic|акустик|акустическая)\b/i },
    { key: 'karaoke', pattern: /\b(karaoke|караоке|instrumental|инструментал|minus|минус)\b/i },
    { key: 'sped_slowed', pattern: /\b(sped up|slowed|reverb|nightcore|8d)\b/i },
    { key: 'cover', pattern: /\b(cover|кавер|tribute|трибьют)\b/i },
  ];

  function extractVersionFlags(text) {
    const value = String(text || '');
    const flags = new Set();
    for (const { key, pattern } of VERSION_TOKENS) {
      if (pattern.test(value)) flags.add(key);
    }
    return flags;
  }

  function hasVersionConflict(sourceTrack, candidate) {
    const sourceFlags = extractVersionFlags(`${sourceTrack?.title || ''} ${sourceTrack?.album || ''}`);
    const candidateFlags = extractVersionFlags(`${candidate?.trackName || candidate?.title || ''} ${candidate?.collectionName || candidate?.album || ''}`);
    for (const flag of candidateFlags) {
      if (!sourceFlags.has(flag)) return true;
    }
    for (const flag of sourceFlags) {
      if (!candidateFlags.has(flag)) return true;
    }
    return false;
  }

  function normalizeModel(model) {
    const clean = String(model || '').trim();
    return SUPPORTED_MODELS.includes(clean) ? clean : DEFAULT_MODEL;
  }

  function normalizeBudget(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULT_BUDGET;
    return Math.max(1, Math.min(MAX_BUDGET, Math.round(n)));
  }

  function normalizeMinConfidence(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULT_MIN_CONFIDENCE;
    return Math.max(0.5, Math.min(0.98, Number(n.toFixed(2))));
  }

  function loadConfig(storage = globalThis.localStorage) {
    try {
      const raw = storage?.getItem?.(STORAGE_KEY);
      if (!raw) {
        return {
          enabled: false,
          apiKey: '',
          model: DEFAULT_MODEL,
          budget: DEFAULT_BUDGET,
          minConfidence: DEFAULT_MIN_CONFIDENCE,
          autoSelect: false,
          autoRunAfterSearch: true,
        };
      }
      const parsed = JSON.parse(raw);
      return {
        enabled: parsed?.enabled === true,
        apiKey: typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '',
        model: normalizeModel(parsed?.model),
        budget: normalizeBudget(parsed?.budget),
        minConfidence: normalizeMinConfidence(parsed?.minConfidence),
        autoSelect: parsed?.autoSelect === true,
        autoRunAfterSearch: parsed?.autoRunAfterSearch !== false,
      };
    } catch {
      return {
        enabled: false,
        apiKey: '',
        model: DEFAULT_MODEL,
        budget: DEFAULT_BUDGET,
        minConfidence: DEFAULT_MIN_CONFIDENCE,
        autoSelect: false,
        autoRunAfterSearch: true,
      };
    }
  }

  function saveConfig(config, storage = globalThis.localStorage) {
    try {
      const normalized = {
        enabled: Boolean(config?.enabled),
        apiKey: typeof config?.apiKey === 'string' ? config.apiKey.trim() : '',
        model: normalizeModel(config?.model),
        budget: normalizeBudget(config?.budget),
        minConfidence: normalizeMinConfidence(config?.minConfidence),
        autoSelect: Boolean(config?.autoSelect),
        autoRunAfterSearch: config?.autoRunAfterSearch !== false,
      };
      storage?.setItem?.(STORAGE_KEY, JSON.stringify(normalized));
      return normalized;
    } catch {
      return null;
    }
  }

  function clearApiKey(storage = globalThis.localStorage) {
    const current = loadConfig(storage);
    return saveConfig({ ...current, apiKey: '', enabled: false }, storage);
  }

  function minimizeTrack(track) {
    return {
      title: String(track?.title || '').slice(0, 160),
      artist: String(track?.artist || (Array.isArray(track?.artists) ? track.artists.map((a) => a?.name || a).filter(Boolean).join(', ') : '') || '').slice(0, 160),
      album: String(track?.album?.name || track?.album || '').slice(0, 160),
      durationSec: Number.isFinite(Number(track?.durationMs)) && Number(track.durationMs) > 0
        ? Math.round(Number(track.durationMs) / 1000)
        : null,
    };
  }

  function minimizeCandidate(candidate) {
    const id = String(candidate?.trackId ?? candidate?.providerId ?? candidate?.id ?? '').trim();
    if (!id) return null;
    const rawDuration = Number(candidate?.trackTimeMillis ?? candidate?.durationMs ?? 0);
    return {
      id,
      title: String(candidate?.trackName || candidate?.title || '').slice(0, 160),
      artist: String(candidate?.artistName || (Array.isArray(candidate?.artists) ? candidate.artists.map((a) => a?.name || a).filter(Boolean).join(', ') : '') || '').slice(0, 160),
      album: String(candidate?.collectionName || candidate?.album?.name || candidate?.album || '').slice(0, 160),
      durationSec: Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration / 1000) : null,
    };
  }

  function parseJsonFromContent(rawContent) {
    const text = String(rawContent || '').trim();
    if (!text) return null;
    try { return JSON.parse(text); } catch { /* Try fenced/embedded JSON extraction below. */ }
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try { return JSON.parse(fenced[1].trim()); } catch { /* Fall through. */ }
    }
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(text.slice(start, end + 1)); } catch { /* Fall through. */ }
    }
    return null;
  }

  async function callDeepSeek({ apiKey, model = DEFAULT_MODEL, messages, maxTokens = 256, timeoutMs, signal, fetchImpl = globalThis.fetch }) {
    const key = String(apiKey || '').trim();
    if (!key) throw Object.assign(new Error('Не указан API-ключ DeepSeek.'), { code: 'missing_api_key' });
    const selectedModel = normalizeModel(model);
    const effectiveTimeoutMs = Number(timeoutMs) || (selectedModel === 'deepseek-reasoner' ? REASONER_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);

    const requestBody = {
      model: selectedModel,
      messages,
      max_tokens: maxTokens,
    };
    if (selectedModel !== 'deepseek-reasoner') {
      requestBody.temperature = 0;
      requestBody.response_format = { type: 'json_object' };
    }

    let attempt = 0;
    while (true) {
      if (signal?.aborted) throw Object.assign(new Error('Запрос DeepSeek отменён.'), { name: 'AbortError' });
      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      signal?.addEventListener?.('abort', onExternalAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);
      try {
        const response = await fetchImpl(API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });
        if (response.status === 401) {
          throw Object.assign(new Error('DeepSeek отклонил API-ключ (HTTP 401). Проверьте ключ.'), { status: 401, code: 'invalid_api_key' });
        }
        if (response.status === 402) {
          throw Object.assign(new Error('Недостаточно средств на балансе DeepSeek (HTTP 402).'), { status: 402, code: 'insufficient_balance' });
        }
        if ((response.status === 429 || response.status >= 500) && attempt < 1) {
          attempt += 1;
          const retryAfter = Number(response.headers?.get?.('retry-after'));
          const delayMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 10000) : 1500;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        if (!response.ok) {
          throw Object.assign(new Error(`DeepSeek API вернул HTTP ${response.status}.`), { status: response.status, code: 'http_error' });
        }
        const data = await response.json();
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw Object.assign(new Error('DeepSeek вернул пустой ответ.'), { code: 'empty_response' });
        }
        return { content, model: data?.model || selectedModel, usage: data?.usage || null };
      } catch (error) {
        if (signal?.aborted) throw Object.assign(new Error('Запрос DeepSeek отменён.'), { name: 'AbortError' });
        if (controller.signal.aborted) throw Object.assign(new Error('Таймаут запроса к DeepSeek API.'), { code: 'timeout' });
        if (attempt < 1 && !error?.status && error?.code !== 'empty_response') {
          attempt += 1;
          await new Promise((resolve) => setTimeout(resolve, 1000));
          continue;
        }
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', onExternalAbort);
      }
    }
  }

  async function testConnection({ apiKey, model = DEFAULT_MODEL, signal, fetchImpl = globalThis.fetch } = {}) {
    const startedAt = Date.now();
    const response = await callDeepSeek({
      apiKey,
      model,
      maxTokens: 32,
      timeoutMs: 15000,
      signal,
      fetchImpl,
      messages: [
        { role: 'system', content: 'Respond only with JSON: {"ok":true}' },
        { role: 'user', content: 'ping' },
      ],
    });
    const parsed = parseJsonFromContent(response.content);
    return {
      ok: Boolean(parsed?.ok !== false),
      model: response.model,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  }

  async function rerankAmbiguousTrack({
    sourceTrack,
    candidates,
    apiKey,
    model = DEFAULT_MODEL,
    minConfidence = DEFAULT_MIN_CONFIDENCE,
    timeoutMs,
    signal,
    fetchImpl = globalThis.fetch,
  }) {
    const minimizedSource = minimizeTrack(sourceTrack);
    const minimizedCandidates = (Array.isArray(candidates) ? candidates : [])
      .map(minimizeCandidate)
      .filter(Boolean)
      .slice(0, MAX_CANDIDATES);

    if (!minimizedCandidates.length) {
      return { selectedId: null, confidence: 0, reason: 'no_candidates' };
    }

    const validById = new Map();
    for (const raw of Array.isArray(candidates) ? candidates : []) {
      const id = String(raw?.trackId ?? raw?.providerId ?? raw?.id ?? '').trim();
      if (id && !validById.has(id)) validById.set(id, raw);
    }

    const systemPrompt = [
      'You are a strict music track matcher. Pick the exact matching candidate ID for the source track, or null if none is a confident match.',
      'Handle Cyrillic/Latin transliterations, alternative punctuation, featuring artists, and remaster tags.',
      'NEVER match a studio track to a live, remix, karaoke, instrumental, acoustic, cover, or sped-up/slowed version (or vice versa).',
      'Respond ONLY with JSON: {"selectedId": string|null, "confidence": number (0..1), "reason": string}.',
      'selectedId MUST be one of the provided candidate IDs or null.',
    ].join(' ');

    const response = await callDeepSeek({
      apiKey,
      model,
      timeoutMs,
      signal,
      fetchImpl,
      maxTokens: 200,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify({ source: minimizedSource, candidates: minimizedCandidates }) },
      ],
    });

    const parsed = parseJsonFromContent(response.content);
    if (!parsed) return { selectedId: null, confidence: 0, reason: 'invalid_json' };
    const selectedId = typeof parsed?.selectedId === 'string' ? parsed.selectedId.trim() : null;
    const confidence = Number.isFinite(Number(parsed?.confidence)) ? Math.max(0, Math.min(1, Number(parsed.confidence))) : 0;
    const reason = String(parsed?.reason || '').slice(0, 120);

    if (!selectedId) return { selectedId: null, confidence, reason: reason || 'no_match' };
    if (!validById.has(selectedId)) return { selectedId: null, confidence: 0, reason: 'rejected_invalid_id' };
    if (hasVersionConflict(sourceTrack, validById.get(selectedId))) {
      return { selectedId: null, confidence: 0, reason: 'rejected_version_conflict' };
    }
    if (confidence < normalizeMinConfidence(minConfidence)) {
      return { selectedId: null, confidence, reason: 'below_threshold' };
    }
    return { selectedId, confidence, reason: reason || 'deepseek_match' };
  }

  async function suggestSearchQueries({
    sourceTrack,
    apiKey,
    model = DEFAULT_MODEL,
    timeoutMs,
    signal,
    fetchImpl = globalThis.fetch,
  }) {
    const minimizedSource = minimizeTrack(sourceTrack);
    if (!minimizedSource.title && !minimizedSource.artist) return { queries: [] };

    const systemPrompt = [
      'You help find missing music tracks in streaming catalogs (Apple Music, Spotify, Yandex Music, Zvuk).',
      'Given source track metadata, generate up to 2 short alternative search queries that fix transliteration, Cyrillic/Latin spelling, featuring clutter, or remaster suffixes.',
      'Respond ONLY with JSON: {"queries": ["Artist Title", ...]}. Each query must be 2..120 characters.',
    ].join(' ');

    const response = await callDeepSeek({
      apiKey,
      model,
      timeoutMs,
      signal,
      fetchImpl,
      maxTokens: 160,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify({ source: minimizedSource }) },
      ],
    });

    const parsed = parseJsonFromContent(response.content);
    const rawQueries = Array.isArray(parsed?.queries) ? parsed.queries : [];
    const seen = new Set();
    const queries = [];
    for (const item of rawQueries) {
      const q = String(item || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (q.length < 2) continue;
      const key = q.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      queries.push(q);
      if (queries.length >= 2) break;
    }
    return { queries };
  }

  function sanitizeDebugValue(value, depth = 0) {
    if (depth > 6) return '[truncated]';
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      return value
        .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
        .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[REDACTED]')
        .slice(0, 500);
    }
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 100).map((item) => sanitizeDebugValue(item, depth + 1));
    if (typeof value === 'object') {
      const clean = {};
      for (const [k, v] of Object.entries(value)) {
        if (/token|cookie|secret|password|auth|apikey|api_key|bearer/i.test(k)) {
          clean[k] = '[REDACTED]';
        } else {
          clean[k] = sanitizeDebugValue(v, depth + 1);
        }
      }
      return clean;
    }
    return String(value).slice(0, 200);
  }

  function buildSanitizedDebugLog(raw) {
    return sanitizeDebugValue({
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      ...raw,
    });
  }

  async function diagnoseErrors({
    diagnostics,
    apiKey,
    model = DEFAULT_MODEL,
    timeoutMs,
    signal,
    fetchImpl = globalThis.fetch,
  }) {
    const safeDiagnostics = buildSanitizedDebugLog(diagnostics || {});
    const systemPrompt = [
      'You are an engineering assistant for the Music Importer Chrome extension.',
      'Analyze the sanitized diagnostics JSON (provider statuses, HTTP errors, rate limits, search/transfer stats) and reply in Russian.',
      'Respond ONLY with JSON: {"summary": string, "causes": string[], "actions": [{"id": string, "label": string, "detail": string}]}.',
      'Each action.id MUST be chosen ONLY from: "recheck_spotify", "recheck_zvuk", "recheck_yandex", "recheck_apple", "recheck_all", "retry_missing_ai", "clear_match_cache", "download_debug_log".',
      'Keep summary under 260 chars, max 4 causes, max 4 actions.',
    ].join(' ');

    const response = await callDeepSeek({
      apiKey,
      model,
      timeoutMs,
      signal,
      fetchImpl,
      maxTokens: 512,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(safeDiagnostics) },
      ],
    });

    const parsed = parseJsonFromContent(response.content);
    if (!parsed) throw Object.assign(new Error('DeepSeek вернул некорректный JSON диагностики.'), { code: 'invalid_json' });
    const summary = String(parsed.summary || '').trim().slice(0, 320);
    const causes = (Array.isArray(parsed.causes) ? parsed.causes : [])
      .map((item) => String(item || '').trim().slice(0, 220))
      .filter(Boolean)
      .slice(0, 5);
    const actions = (Array.isArray(parsed.actions) ? parsed.actions : [])
      .filter((action) => action && ALLOWED_DIAGNOSIS_ACTIONS.has(String(action.id || '')))
      .map((action) => ({
        id: String(action.id),
        label: String(action.label || action.id).trim().slice(0, 80),
        detail: String(action.detail || '').trim().slice(0, 180),
      }))
      .slice(0, 4);

    return { summary, causes, actions, model: response.model };
  }

  const api = Object.freeze({
    API_URL,
    SUPPORTED_MODELS,
    DEFAULT_MODEL,
    DEFAULT_BUDGET,
    MAX_BUDGET,
    DEFAULT_MIN_CONFIDENCE,
    ALLOWED_DIAGNOSIS_ACTIONS: Object.freeze([...ALLOWED_DIAGNOSIS_ACTIONS]),
    loadConfig,
    saveConfig,
    clearApiKey,
    hasVersionConflict,
    minimizeTrack,
    minimizeCandidate,
    testConnection,
    rerankAmbiguousTrack,
    suggestSearchQueries,
    diagnoseErrors,
    buildSanitizedDebugLog,
  });

  if (typeof window !== 'undefined') window.MusicDeepSeekMatcher = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
