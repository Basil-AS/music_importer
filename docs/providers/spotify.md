# Spotify API

Официальный Web API описывает OAuth scopes, сохранённые треки/альбомы, плейлисты, поиск и каталог. Для публичного клиента применяют PKCE. Проверяйте актуальные developer restrictions по официальным источникам.

Текущий reader имеет экспериментальную интеграцию Web Player, нормализует libraryV3 и исключает неподдерживаемые типы записей, различает playlist metadata и item pagination. При сбое схемы предусмотрен REST fallback. HTTP 401/429 и rate limiting требуют ограниченных повторов; не повторяйте мутацию без проверки её результата.

- [Spotify Web API](https://developer.spotify.com/documentation/web-api)
- [OpenAPI inventory](spotify-openapi-inventory.md)
- [Source connector](../SPOTIFY_CONNECTOR.md), [target adapter](../SPOTIFY_TRANSFER.md)
- [Проверка](../LIVE_VALIDATION.md)
