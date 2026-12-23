# PROGRESS — Тренажёр дебютов (ветка `feature/opening-trainer`)

Дата фиксации: 2026-12-23. Раздел «Дебюты» реализован и прошёл полный цикл ревью и доработки (backend + frontend + документация).

## Состояние репозитория

- Базовая линия: `feature/opening-trainer` (от `main`, commit `522e1ac`). Ветка `main` не изменялась, `merge` не выполнялся.
- Реализовано как базовый модуль Этапа 6 `ROADMAP.md`: 6 фундаментальных дебютов с демонстрацией идей, интерактивной тренировкой воспроизведения за обе стороны и сохранением прогресса в SQLite.

## Что реализовано и проверено

### Backend
- `backend/app/domains/openings/data.py` — 6 дебютов × 8 SAN-полуходов (`Итальянская партия` C50, `Испанская партия` C60, `Лондонская система` D02, `Сицилианская защита` B20, `Французская защита` C00, `Защита Каро-Канн` B12), каждый полуход с объяснением и подсказкой на чистом русском языке (валидированы `python-chess`).
- `backend/app/domains/openings/service.py` — список, детали (включая FEN-позиции после каждого полухода и `from_square`/`to_square`), проверка хода по SAN и по клеткам (`parse_square` → `chess.Move` → сверка через `board.san`), монотонное сохранение прогресса без регресса.
- `backend/app/domains/chess_rules/service.py` — чистый доменный расчёт `compute_legal_moves_for_fen` (`FenLegalMovesAnalysis` без зависимости домена от HTTP DTO `LegalMovesResponse`).
- `OpeningProgressModel` в `db_models.py` + миграция `0002_openings_progress.py` (`down_revision=0001_stage4_initial`, `render_as_batch=True`).
- Схемы `backend/app/schemas/openings.py` (Pydantic v2) и эндпоинты в `router.py`: `GET /api/v1/openings`, `GET /openings/{id}`, `POST /openings/{id}/check`, `POST /openings/{id}/check-square`, `POST /openings/{id}/progress`, `POST /api/v1/chess/legal-moves`.
- Тесты `backend/tests/test_openings.py` — 11 тестов, включая автоматический тест-гард `test_no_foreign_latin_words_in_russian_texts` на отсутствие иноязычных вставок и гибридов в русскоязычных текстах.

### Frontend
- `frontend/src/types/chess.ts` и `frontend/src/api/client.ts` — контракты и HTTP-методы тренажёра дебютов.
- `frontend/src/features/openings/OpeningsSection.tsx`:
  - список 6 дебютов с индикатором прогресса;
  - режим «Демонстрация» (шаги вперёд/назад по линии с объяснениями и сохранением прогресса по завершении демонстрации линии);
  - режим «Тренировка» (интерактивная доска `ChessgroundBoard` с динамическим `movableColor` за белых и чёрных, подсветкой шаха `isCheck`, проверкой через `/check-square`, подсказками, сбросом и обработкой сетевых ошибок загрузки списка и деталей).
- Интеграция в `App.tsx`, `Sidebar.tsx` (`ready: true`) и `InDevelopmentSection.tsx`.
- Тесты `frontend/src/tests/openings.test.tsx` — покрытие режима демонстрации, смены FEN и `movableColor` в тренировке, а также отображения ошибок API.

### Документация
- Актуализирован `README.md` (отражены Этапы 0–4 + базовый Тренажёр дебютов, SQLite WAL, архив партий, история боёв и резервное копирование).

## Замечания и технические инварианты окружения

- Все ходы проверяются исключительно через `python-chess` (источник истины); LLM в разделе не используется (100% автономность).
- Строго `127.0.0.1`, нулевая зависимость от внешних CDN; интерфейс, тексты и ошибки — на русском языке.
- Особенности `python-chess 2.0.0`: у `chess.Move` нет атрибута `.san` — использовать `board.san(move)`; `chess.Square` является `int`, имена клеток разбираются через `chess.parse_square`.
- Окружение: Python 3.14.4 — использовать `backend/.venv/bin/python`; dev-инструменты (`ruff`, `mypy`, `pytest`) установлены в `backend/.venv`.

## Команды проверки

```bash
git branch --show-current   # всегда проверять перед коммитом
cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/mypy app && .venv/bin/pytest -q
cd frontend && npm run lint && npm run typecheck && npm test
```
