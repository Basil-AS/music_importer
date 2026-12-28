# Changelog

## 0.20.0

Experimental prerelease. Live account verification is still required.

- Eliminate UI lag on large libraries (10,000+ tracks): replace 8x per-render filter passes with single-pass `updateCounts()`, precompute per-track search haystack, and debounce quick filter input (`150ms`).
- Overhaul UI/UX: widen sticky right sidebar (`340px`) so target provider dropdown never truncates, fix two-line wrapping on track status badges, replace stacked underlined links with crisp inline `[input][Искать][AI]` track controls and modern pill buttons, and improve visual hierarchy across dark and light themes.
- Make DeepSeek work everywhere automatically after entering an API key: auto-enable on key paste, show live `#deepseekTopPill` status in the header, add per-track `AI` button on every track row, and automatically assist on ambiguous/missing tracks after catalog search finishes (`autoRunAfterSearch`).

## 0.19.0

Experimental prerelease. Live account verification is still required.

- Fix Spotify session capture across `api.spotify.com` / `spclient.wg.spotify.com` and add same-origin Web Player token fallback (`open.spotify.com/get_access_token` / `#session`), eliminating false missing-header errors on already open tabs.
- Make Spotify REST fallback sticky per operation (`fetchLibraryTracks`, `libraryV3`, `fetchPlaylistContents`) so stale Pathfinder hashes are never retried on every playlist, and add adaptive request pacing after `HTTP 429` with up to 6 retries.
- Expand optional DeepSeek AI panel with model selector (`deepseek-chat`, `deepseek-reasoner`), per-run budget cap (`25`–`200`), auto-select toggle, live API key test, missing-track query repair with catalog re-search, and sanitized error diagnosis with one-click recovery actions.
- Add sanitized debug log export (download JSON and copy to clipboard) that strips all tokens, cookies, API keys, and sensitive headers.

## 0.18.0

Experimental prerelease. Live account verification is still required.

- Prevent creating empty playlists when no tracks were matched yet: exclude non-empty playlists with zero matched tracks from `createTransferPlan`, keep `#importBtn` disabled until tracks/albums are matched (or only confirmed empty playlists exist), and block resuming legacy broken zero-operation recovery jobs.
- Add Turkey (`TR`) and Russia (`RU`) to the Apple Music storefront selector.
- Mitigate Apple Music `HTTP 429` bursts during catalog search with serialized request pacing and handle empty `{ results: {} }` song search payloads without false errors.
- Add optional opt-in DeepSeek AI reranker (`#49`) for ambiguous tracks after local matching: local-only API key storage, minimal track/candidate metadata only, strict candidate ID allowlist validation, version-conflict rejection, request budget cap, timeout, cancellation, and full offline/no-key parity.

## 0.17.2

Experimental prerelease. Live account verification is still required.

- Start Spotify automatically in an existing healthy player tab without forcing a reload.
- Add an explicit authorization recheck for each provider and in the extension settings; Spotify can reload on this user-requested action.
- Recover a failed Zvuk album cursor through independently listed release IDs and verified metadata; if recovery fails, keep collecting playlists and mark albums unconfirmed.
- Preserve independent favorite counts when album-only counts arrive; fix fresh snapshot status for libraries without optional album collections.
- Show unchecked sessions distinctly from confirmed account libraries.

## 0.17.1

Experimental prerelease. Live account writes and all provider routes still need independent validation.

- Fixed the settings page's refresh-all action without granting it access to private library snapshots or transfer commands.
- Show stale or previous confirmed snapshots correctly, including zero confirmed favorites in partial snapshots.
- Accept confirmed album-only library exports and reset generic file imports to the file source; reject unsupported file extensions.
- Retain the 0.17.0 quick track filter, drag-and-drop import, responsive layout and keyboard shortcuts.
- Replace session-specific diagnostic notes with reusable validation procedures and repair documentation links.
- Package versioned install archives for Chromium and macOS, with SHA-256 checksums.
