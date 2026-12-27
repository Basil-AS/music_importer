# Apple Music API / MusicKit

Официальные REST/MusicKit interfaces требуют корректной авторизации и storefront. По каталогу доступен поиск и lookup ISRC; личная библиотека и операции записи зависят от авторизованного пользователя и допустимых операций. Для reader необходимо пагинировать песни и плейлисты, отличать membership favorites от сохранённой библиотеки, проверять полноту каждого раздела. При записи перечитывайте фактический результат.

- [Официальная Apple Music API документация](https://developer.apple.com/documentation/applemusicapi)
- [Официальный MusicKit](https://developer.apple.com/musickit/)
- [Инвентарь REST endpoints](apple-openapi-inventory.md)
- [Source connector](../APPLE_CONNECTOR.md), [target adapter](../APPLE_TRANSFER.md)

Используйте [процедуру проверки](../LIVE_VALIDATION.md). Fixture coverage не подтверждает доступность реальных аккаунтов.
