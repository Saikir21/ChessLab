# PROGRESS — Тренажёр дебютов (ветка `feature/opening-trainer`)

Дата фиксации: 2026-12-23. Код ещё не изменялся — зафиксированы результаты изучения архитектуры и план реализации.

## Состояние репозитория

- Ветка: `feature/opening-trainer` (от main, commit `522e1ac` «этапы 3 и 4»).
- `main` не тронута; никаких merge/rebase не выполнялось.
- Изменений в коде нет; этот файл — единственный артефакт.

## Что изучено

### Backend (FastAPI, Python 3.12+)

- **`backend/app/main.py`** — `create_app()` создаёт в lifespan: `DatabaseManager`, `ProfileStatsService`, `ArchiveService`, `StockfishManager`, `GameSessionManager`, `BackupService`; все кладутся в `app.state`. CORS только для `127.0.0.1|localhost`. SPA раздаётся из `frontend/dist` catch-all роутом (его надо регистрировать **последним**, поэтому новые роутеры добавлять в `api_router`, а не отдельным роутером после SPA).
- **`backend/app/api/v1/router.py`** — единый `api_router = APIRouter(prefix="/api/v1")`. Паттерн: роутеры тонкие, через `_*_svc(request)` хелперы достают сервисы из `app.state`; ошибки — `HTTPException(400/404/503, detail=<русский текст>)`. Точка добавления: новый блок «Дебюты» здесь + сервис в `app/domains/openings/service.py`.
- **`backend/app/models/db_models.py`** — SQLAlchemy 2.0 (`Mapped[...]`), `Base` из `app.db.base`, `utcnow()`. Таблицы: `app_settings`, `player_profile` (singleton id=1), `rating_history`, `games`, `game_moves`. Шаблон для новой таблицы прогресса дебютов (например `opening_progress`: opening_id PK, best_ply, completed_at, attempts и т.п.).
- **`backend/alembic/versions/0001_stage4_initial.py`** — единственная миграция, revision `0001_stage4_initial`, `down_revision = None`. Новая миграция: `down_revision = "0001_stage4_initial"`, обязательно `render_as_batch=True` (SQLite). **Перед созданием миграции перепроверить актуальный head** (`alembic heads` или grep по versions).
- **`backend/app/db/session.py`** — `DatabaseManager(data_dir)`: WAL, `foreign_keys=ON`, автозапуск Alembic при инициализации.
- **`backend/app/domains/chess_rules/openings_eco.py`** — уже есть справочник `OPENING_BOOK_UCI`: список `(UCI-префикс, ECO-код, русское название)` включая Итальянскую (C50), Испанскую (C60), Французскую, Сицилианскую и др. Можно переиспользовать для классификации, но **данных с объяснениями ходов там нет** — нужен новый домен.
- **`backend/app/schemas/stage4.py`** — образец Pydantic v2 схем (`Literal` типы, `Field(default_factory=...)`).
- **`backend/tests/test_stage3_and_stage4.py`** — образец: классы тестов с русскими докстрингами, интеграционные через `httpx` + `create_app`, юнит-тесты домена напрямую.

### Frontend (React 19 + TS + Vite + Tailwind v4 + Zustand)

- **`frontend/src/App.tsx`** — секции переключаются через `activeSection: NavSectionId`; `openings` сейчас рендерит `InDevelopmentSection`. Точка интеграции: заменить ветку на новый `OpeningsSection`, обновить `PAGE_TITLES.openings` (убрать «(в разработке)»).
- **`frontend/src/components/layout/Sidebar.tsx`** — `NAV_ITEMS`: у `openings` стоит `ready: false, stageBadge: 'Эт. 6'` → перевести в `ready: true`.
- **`frontend/src/features/placeholder/InDevelopmentSection.tsx`** — убрать `openings` из `SECTION_META` и из типа `PendingSectionId` после реализации.
- **`frontend/src/api/client.ts`** — `apiClient` объект с `requestJson<T>`; добавить методы `getOpenings()`, `getOpeningDetail(id)`, `checkOpeningMove(...)`, `getOpeningProgress()` и т.п.
- **`frontend/src/components/board/ChessgroundBoard.tsx`** — переиспользуемая доска (Chessground): props `fen, orientation, legalDests, lastMove, interactive, autoShapes, onMoveAttempt(orig, dest)` и др. Пригодится для демонстрации и тренировки без написания своей доски.
- **`frontend/src/stores/gameStore.ts`** — Zustand store игры; для дебютов нужен **отдельный** store (`openingsStore.ts`), чтобы не смешивать с игровыми состояниями.
- **`frontend/src/types/chess.ts`** — общие типы; добавить типы дебютов там или в `features/openings/types.ts`.
- **`frontend/src/utils/chessHelpers.ts`** — `playChessSound(kind, enabled)` для звуков ходов.

## Что реализовано

Ничего в этой ветке (только этот файл). Раздел «Дебюты» на фронте — заглушка `InDevelopmentSection`.

## Обнаруженные проблемы / замечания

1. **README.md устарел**: заявлены только этапы 0–2, фактически в git реализованы этапы 3–4 (боты, часы, SQLite, архив, бэкапы). Требует актуализации — но это отдельная задача, не смешивать с кодом тренажёра.
2. `openings_eco.py` содержит UCI-книгу дебютов — не дублировать эти данные, а переиспользовать/расширить.
3. Инварианты AGENTS.md, обязательные при реализации:
   - Все ходы валидировать через `python-chess` (единственный источник истины).
   - Раздел должен работать **без LLM** (это чисто локальный домен — ок).
   - Только `127.0.0.1`, без внешних CDN.
   - UI и ошибки — на русском.
   - Миграция Alembic с `render_as_batch=True`; рабочую БД `data/chesslab.db` не пересоздавать.
   - Слои: логика в `app/domains/openings/`, роутер тонкий, схемы в `app/schemas/`.

## План реализации (с чего продолжить)

Объём по заданию: 6 дебютов (Итальянская, Испанская, Лондонская система, Сицилианская, Французская, Защита Каро-Канн), каждый с SAN-ходами, объяснениями, идеями, демонстрацией и тренировкой воспроизведения; прогресс в SQLite. Ориентир игрока ~460 Elo.

### Шаг 1 — Backend
1. `backend/app/domains/openings/data.py` — данные 6 дебютов: `id, name_ru, eco, description_ru, ideas_ru[], moves: [{san, uci, explanation_ru, hint_ru}]` (ходы проверить `python-chess` при импорте/тесте).
2. `backend/app/domains/openings/service.py` — `OpeningTrainerService(db)`: список, детайл, проверка хода (`chess.Board.push_san` / сравнение UCI), сохранение прогресса.
3. Модель `OpeningProgressModel` в `db_models.py` + миграция `0002_openings_progress` (`down_revision="0001_stage4_initial"`, `render_as_batch=True`).
4. Схемы `app/schemas/openings.py`.
5. Роуты в `router.py`: `GET /api/v1/openings`, `GET /api/v1/openings/{id}`, `POST /api/v1/openings/{id}/check` (или тренировочная сессия), `GET/POST /api/v1/openings/progress`. Сервис — в `app.state` через lifespan `main.py`.
6. Тесты `backend/tests/test_openings.py`: валидность всех SAN-ходов всех 6 дебютов python-chess, API-контракты, прогресс.

### Шаг 2 — Frontend
1. Типы + методы `apiClient` для `/openings`.
2. `frontend/src/features/openings/`: список карточек, экран дебюта (доска + пошаговая демонстрация вперёд/назад с объяснениями), режим тренировки (игрок повторяет ходы, проверка через API, подсказки, отметка «пройдено»).
3. `openingsStore.ts` (Zustand), интеграция в `App.tsx`, `Sidebar.tsx` (`ready: true`), чистка `InDevelopmentSection`.

### Шаг 3 — Проверки и документация
- `make lint-backend && make test-backend`, `make lint-frontend && make test-frontend`.
- Актуализировать README.md (этапы 3–4 + дебюты) — отдельным коммитом.
- Промежуточные коммиты в `feature/opening-trainer`; push только в `origin/feature/opening-trainer`.

## Команды окружения

```bash
git branch --show-current   # всегда проверять перед коммитом
make lint-backend test-backend lint-frontend test-frontend
```