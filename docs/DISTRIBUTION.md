# Распространение и установка

Основной интерфейс импорта работает внутри локального расширения Chromium. Обычная статическая страница не может самостоятельно читать авторизованные вкладки других сервисов из-за изоляции origin.

| Вариант | Назначение |
| --- | --- |
| GitHub Releases | Основной бесплатный канал: ZIP с корневым `manifest.json`, отдельный архив с помощником macOS, контрольные суммы SHA-256. Обновление вручную. |
| GitHub Actions | Временные сборки для веток и PR; CI-артефакты хранятся ограниченное время. |
| GitHub Pages | Демонстрация и запасной интерфейс. Не заменяет расширение. |
| Chrome Web Store / Edge Add-ons | Публикация не выполнена: нужны отдельные проверка совместимости, регистрация разработчика, политика приватности и review. |

Скачивайте архив с [Releases](https://github.com/Basil-AS/music_importer/releases), распаковывайте в постоянную папку и загружайте через Developer Mode. Инструкция приведена в [README](../README.md). На macOS можно использовать ZIP с `INSTALL-MACOS.command`; он только открывает менеджер расширений и Finder.

Проверка SHA-256 скачанного архива:

```bash
# Linux
sha256sum -c SHA256SUMS.txt
# macOS
shasum -a 256 -c SHA256SUMS.txt
```

Выпуски до подтверждения live-переносов обозначаются prerelease. CI проверяет синтаксис, manifest, bundle parity, fixtures и упаковку до публикации. Проверяемый релиз не подразумевает сертифицированную совместимость приватных API.

Официальные справки для возможной будущей публикации: [Chrome Web Store](https://developer.chrome.com/docs/webstore/prepare), [Microsoft Edge Add-ons](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/create-dev-account). Условия магазина необходимо перепроверить перед отправкой.
