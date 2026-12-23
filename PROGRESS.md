# PROGRESS — Тренажёр дебютов (ветка `feature/opening-trainer`)

Дата фиксации: 2026-12-23. Раздел «Дебюты» реализован (backend + frontend), сессия завершена.

## Состояние репозитория

- Ветка: `feature/opening-trainer` (от main, commit `522e1ac`). `main` не тронута.
- Реализовано как часть Этапа 6 ROADMAP в урезанном объёме: 6 фиксированных дебютов (без SRS и EPD-дерева).

## Что реализовано

### Backend (коммиты 7ad8558 … 88f368e)

- `backend/app/domains/openings/data.py` — 6 дебютов × 8 SAN-полуходов (Итальянская C50, Испанская, Лондонская система, Сицилианская, Французская, Каро-Канн), каждый ход с объяснением и подсказкой; валидированы python-chess.
- `backend/app/domains/openings/service.py` — список, детайл (включая FEN-позиции после каждого полухода и from/to клетки), проверка хода по SAN и по клеткам (`parse_square` → `chess.Move` → сверка через `board.san`), сохранение прогресса без регресса.
- `OpeningProgressModel` в `db_models.py` + миграция `0002_openings_progress.py` (`down_revision=0001_stage4_initial`, `render_as_batch=True`).
- Схемы `backend/app/schemas/openings.py` (Pydantic v2).
- Эндпоинты в `router.py`: `GET /api/v1/openings`, `GET /openings/{id}`, `POST /openings/{id}/check`, `POST /openings/{id}/check-square`, `POST /openings/{id}/progress`; плюс `POST /api/v1/chess/legal-moves` (легальные ходы из FEN). Сервис зарегистрирован в `app.state` через lifespan.
- Тесты `backend/tests/test_openings.py` — 10 тестов; полный backend-набор: 25 passed; ruff/mypy чистые.

### Frontend (коммит в этой сессии)

- `frontend/src/types/chess.ts` — типы `OpeningListItem`, `OpeningMove`, `OpeningDetail`, `CheckOpeningMoveResponse`, `LegalMovesResponse`, `OpeningProgress`.
- `frontend/src/api/client.ts` — методы `getOpenings`, `getOpeningDetail`, `checkOpeningMove`, `checkOpeningMoveBySquares`, `saveOpeningProgress`, `getLegalMoves`.
- `frontend/src/features/openings/OpeningsSection.tsx` — раздел: список 6 дебютов с прогрессом, режим «Демонстрация» (шаги вперёд/назад по линии с объяснениями), режим «Тренировка» (перетаскивание фигур, проверка через `/check-square`, подсказки, сброс, отметка «Линия освоена»); доска — переиспользуемый `ChessgroundBoard`.
- Интеграция: `App.tsx` (рендер `OpeningsSection`, `PAGE_TITLES.openings` без «в разработке»), `Sidebar.tsx` (`ready: true`), чистка `InDevelopmentSection` (openings удалён из заглушки).
- Проверка: `npm run typecheck` — чисто.

## Осталось (не сделано в этой сессии)

1. Актуализация README.md (заявлены этапы 0–2, реально реализованы 0–4 + дебюты) — отдельным коммитом.
2. `make lint-frontend` (eslint) и `npm test` (vitest) для фронтенда — в этой сессии не запускались по требованию пользователя.
3. Push в `origin/feature/opening-trainer` — не выполнялся.
4. E2E-проверка раздела вживую (backend + frontend одновременно).

## Замечания / инварианты

- Все ходы проверяются через `python-chess` (единственный источник истины); LLM в разделе не используется.
- Только `127.0.0.1`, без внешних CDN; UI и ошибки на русском.
- python-chess 2.0.0: у `chess.Move` нет `.san` — использовать `board.san(move)`; `chess.Square` — просто `int`, имена клеток через `chess.parse_square`.
- Окружение: Python 3.14.4 — использовать `backend/.venv/bin/python`; dev-инструменты (`ruff`, `mypy`, `pytest`) установлены в `backend/.venv`.

## Команды окружения

```bash
git branch --show-current   # всегда проверять перед коммитом
cd backend && .venv/bin/ruff check app/ tests/ && .venv/bin/mypy app/ && .venv/bin/pytest -q
cd frontend && npm run lint && npm run typecheck && npm test
```