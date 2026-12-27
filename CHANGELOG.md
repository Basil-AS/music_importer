# Changelog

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
