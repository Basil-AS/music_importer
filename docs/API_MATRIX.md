# Каталог API-вызовов

Имена маршрутов — документация контрактов, не гарантия доступности. В пользовательских путях применяются placeholders. Неофициальные маршруты могут изменяться.

| Провайдер | Read | Search | Write / read-back |
| --- | --- | --- | --- |
| Apple Music | `/v1/me/library/songs`, `/v1/me/library/playlists`, `/v1/me/library/albums` | `/v1/catalog/{storefront}/search`, ISRC lookup | favorites, library playlists, независимое перечитывание |
| Spotify | `/v1/me/tracks`, `/v1/me/playlists`, playlist tracks; Web Player libraryV3 | каталог и ISRC | сохранённые треки/альбомы, playlist create/append, независимое чтение |
| Яндекс Музыка | account status, likes refs, playlist list/kinds, playlist details, metadata hydration | search, albums | likes add-multiple, playlist create/change-relative с revision |
| Звук | GraphQL getCollectionIds, getPaginatedCollection и getPaginatedCollectionAllSections | GraphQL search | provider collection/playlist mutation, независимая сверка коллекции |

## Ссылки

- [Spotify: официальный OpenAPI inventory](providers/spotify-openapi-inventory.md)
- [Apple Music: официальный REST inventory](providers/apple-openapi-inventory.md)
- [Яндекс Музыка: community OpenAPI inventory](providers/yandex-openapi-inventory.md)
- [Звук: операции коннектора](providers/zvuk-api-inventory.md)
- [Матрица доказательств](TRANSFER_CAPABILITY_MATRIX.md)

Личные страницы и учётные данные не используются в публичных примерах. Для проверки предоставляйте синтетические fixtures и выполняйте [read-back](LIVE_VALIDATION.md).
