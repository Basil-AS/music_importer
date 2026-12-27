# Яндекс Музыка API

Недокументированный интерфейс: community SDKs и OpenAPI описывают account status, likes refs/revision, hydration, каталог плейлистов и playlist detail. Для полноты проверяйте список kinds независимо; треки могут повторяться в плейлисте, порядок позиций важен.

При переносе используются поиск, likes и создание/наполнение плейлистов. Перед изменением плейлиста требуется актуальная revision; неполные страницы не должны создавать успешный snapshot. При ошибке каталога отдельно сохраняются подтверждённые likes, но не неподтверждённые плейлисты.

- [Community OpenAPI inventory](yandex-openapi-inventory.md)
- [Source connector](../YANDEX_CONNECTOR.md), [target adapter](../YANDEX_TRANSFER.md)
- [Публичные проекты](../PROJECTS.md), [проверка](../LIVE_VALIDATION.md)
