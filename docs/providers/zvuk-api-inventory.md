# Звук: API-инвентарь

Контракт исследуемого адаптера — экспериментальный. Схемы и операции стороннего сервиса могут изменяться.

| Operation | Назначение | Условие подтверждения |
| --- | --- | --- |
| getCollectionIds | Независимый каталог ID | Множество согласовано с прочитанными элементами |
| getPaginatedCollection | Чтение раздела коллекции | Cursor завершён и страницы согласованы |
| getPaginatedCollectionAll / getPaginatedCollectionAllSections | Чтение разделов | Не смешивать cursor разных разделов |
| getReleases | Метаданные сохранённых альбомов | Все ожидаемые ID найдены |
| search | Поиск кандидатов | Сопоставление метаданных и ручная проверка неоднозначностей |
| Playlist/collection mutations | Экспериментальная запись | Подтверждение пользователя, независимый read-back |

Реализация: [reader](../../chrome-extension/main-world.js), [writer](../../chrome-extension/zvuk-target-main-world.js). Источники для дальнейшего исследования — [публичные проекты](../PROJECTS.md), [матрица API](../API_MATRIX.md), [проверка](../LIVE_VALIDATION.md).
