# Матрица переноса

Статусы: F — реализован и проверен на синтетических fixtures; L — независимый live transfer с записью и read-back. F не подразумевает L.

| Источник ↓ / цель → | Apple Music | Spotify | Яндекс Музыка | Звук |
| --- | --- | --- | --- | --- |
| Apple Music | — | F | F | F |
| Spotify | F | — | F | F |
| Яндекс Музыка | F | F | — | F |
| Звук | F | F | F | — |

Все 12 направлений проверены на fixtures для треков и плейлистов. Ни один маршрут нельзя объявлять L без независимой проверки. Альбомы реализованы экспериментально; поддержка идентификаторов и read-back отличается по провайдерам.

## Контракты

| Сервис | Чтение | Поиск и запись | Ограничение |
| --- | --- | --- | --- |
| Apple Music | Пагинация песен, favorites, плейлистов | Catalog search, favorites, создание и наполнение плейлистов | Авторизация MusicKit, storefront, неполные метаданные |
| Spotify | Liked songs, каталог и содержимое плейлистов | Catalog search, library/playlist adapters | Частный Web Player API, REST fallback, лимиты и изменение схем |
| Яндекс Музыка | Likes refs и metadata hydration, каталог и kinds, детали | Поиск, favorites и playlist mutations | Недокументированный API, revision/pagination |
| Звук | GraphQL collection sections и независимые IDs | Каталог, избранное, плейлисты | Недокументированный API, cursor и downstream failures |

При сбое не считать частичную коллекцию полной, не заменять подтверждённый снимок неподтверждённым, не повторять неидемпотентную мутацию без независимой сверки. См. [проверки](LIVE_VALIDATION.md) и [детали API](API_MATRIX.md).
