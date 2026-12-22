# Схема базы данных и хранение данных (DATABASE.md)

Документ описывает архитектуру хранения данных **ChessLab** на базе **SQLite** и **SQLAlchemy 2.0**, предварительную реляционную схему, индексы, полнотекстовый поиск памяти ИИ (`FTS5`), стратегию миграций и механизм резервного копирования.

---

## 1. Принципы проектирования хранилища

1. **Однопользовательская модель без лишних сущностей:**
   - В базе нет таблиц `users`, `sessions`, `roles`, `oauth_tokens` или паролей. Единственная запись профиля игрока (`player_profile` с фиксированным `id = 1`) инициализируется автоматически при первом запуске со стартовым рейтингом `450 Elo`.
2. **Настройка SQLite для параллельной работы UI и анализа:**
   При каждом открытии соединения SQLAlchemy через `event.listens_for(Engine, "connect")` применяются параметры:
   ```sql
   PRAGMA journal_mode = WAL;          -- Чтение не блокируется во время фоновой записи анализа
   PRAGMA synchronous = NORMAL;        -- Высокая скорость записи при сохранении надёжности в WAL
   PRAGMA foreign_keys = ON;           -- Строгая ссылочная целостность и каскадное удаление
   PRAGMA busy_timeout = 5000;         -- Ожидание до 5 с при кратковременной конкуренции транзакций
   PRAGMA temp_store = MEMORY;
   PRAGMA cache_size = -32000;         -- ~32 МБ кэша страниц SQLite в ОЗУ
   ```
3. **Разделение неизменяемого контента и пользовательского прогресса:**
   - Декларативные тексты интерактивных уроков могут обновляться из файлов `data/content/lessons/*.json`, тогда как личный прогресс, партии, репертуар, история задач, диалоги и память тренера надёжно хранятся в таблицах SQLite.
4. **Отсутствие внешней векторной БД на базовом этапе:**
   - Встроенное в Python 3.12 расширение **SQLite FTS5** в сочетании со структурированными тегами тактических мотивов, фаз партии и дебютных индексов ECO обеспечивает мгновенный (`< 5 мс`) поиск релевантных прошлых ошибок и заметок тренера без запуска дополнительных сервисов.

---

## 2. ER-диаграмма основных сущностей

```mermaid
erDiagram
    PLAYER_PROFILE ||--o{ RATING_HISTORY : "tracks"
    PLAYER_PROFILE ||--o{ TRAINING_PLAN_ITEMS : "follows"

    GAMES ||--o{ GAME_MOVES : "contains"
    GAMES ||--o| GAME_ANALYSES : "analyzed_by"
    GAMES ||--o{ MISTAKE_RECORDS : "produces"
    GAMES ||--o{ PUZZLES : "generates_personal"

    PUZZLES ||--o{ PUZZLE_ATTEMPTS : "solved_in"

    LESSON_PROGRESS }o--|| PLAYER_PROFILE : "belongs_to"

    OPENING_REPERTOIRES ||--o{ OPENING_NODES : "tree_of"
    OPENING_NODES ||--o| OPENING_SRS_CARDS : "scheduled_by"

    COACH_SESSIONS ||--o{ COACH_MESSAGES : "log_of"
    GAMES ||--o{ COACH_SESSIONS : "discussed_in"
    MISTAKE_RECORDS }o--|| PLAYER_PROFILE : "profile_memory"
```

---

## 3. Предварительная схема таблиц

### 3.1. Профиль, настройки и история рейтинга

#### `app_settings`
Ключ-значение конфигурация приложения с типизацией JSON (пути к Stockfish, настройки LLM, тема доски, нотация).
- `key` (`TEXT PRIMARY KEY`) — например: `'engine.stockfish_path'`, `'llm.provider'`, `'ui.notation_style'`.
- `value_json` (`TEXT NOT NULL`) — сериализованное JSON-значение.
- `updated_at` (`DATETIME NOT NULL`).

#### `player_profile`
Единственная строка (`id = 1`), агрегирующая текущий уровень и педагогический портрет игрока.
- `id` (`INTEGER PRIMARY KEY CHECK (id = 1)`).
- `display_name` (`TEXT NOT NULL DEFAULT 'Игрок'`).
- `bot_rating_elo` (`INTEGER NOT NULL DEFAULT 450`) — текущий игровой рейтинг в матчах с ботами.
- `puzzle_rating` (`INTEGER NOT NULL DEFAULT 450`) — тактический рейтинг в задачах.
- `puzzle_rd` (`REAL NOT NULL DEFAULT 250.0`) — отклонение рейтинга (Glicko-2 Rating Deviation) для быстрой адаптации сложности.
- `streak_days` (`INTEGER NOT NULL DEFAULT 0`) — непрерывная серия дней тренировок.
- `last_active_date` (`DATE NULL`).
- `strengths_summary_json` (`TEXT NOT NULL DEFAULT '[]'`) — выявленные сильные стороны (JSON-массив тегов/описаний).
- `weaknesses_summary_json` (`TEXT NOT NULL DEFAULT '[]'`) — актуальные слабые темы для фокуса ИИ-тренера.
- `coach_notes_summary` (`TEXT NOT NULL DEFAULT ''`) — сжатая долговременная сводка тренера об игроке (до 300–400 токенов).
- `updated_at` (`DATETIME NOT NULL`).

#### `rating_history`
Лог изменения рейтингов для построения графиков в разделе «Статистика».
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `category` (`TEXT NOT NULL`) — `'bot_play'` | `'puzzles'`.
- `rating_before` (`INTEGER NOT NULL`).
- `rating_after` (`INTEGER NOT NULL`).
- `reference_id` (`INTEGER NULL`) — ID партии или попытки решения задачи.
- `recorded_at` (`DATETIME NOT NULL`).

---

### 3.2. Партии, ходы и компьютерный анализ

#### `games`
Архив всех сыгранных против компьютера, незавершённых и импортированных (PGN и Chess.com API профиля `Sainkir`) партий.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `source` (`TEXT NOT NULL`) — `'bot_match'` | `'opening_sparring'` | `'chesscom_import'` | `'pgn_import'` | `'custom_position'`.
- `external_game_url` (`TEXT UNIQUE NULL`) — уникальный URL/идентификатор партии из публичного архива Chess.com для идемпотентной синхронизации без дублей.
- `status` (`TEXT NOT NULL`) — `'in_progress'` | `'completed'` | `'aborted'`.
- `player_color` (`TEXT NOT NULL`) — `'white'` | `'black'` | `'both'` (для импортированных партий разбора).
- `opponent_name` (`TEXT NOT NULL`) — имя/профиль бота (например, `'Бот Новичок (450)'`) или имя соперника из PGN.
- `opponent_elo` (`INTEGER NULL`).
- `is_rated` (`BOOLEAN NOT NULL DEFAULT 0`) — рейтинговый или тренировочный режим.
- `time_control` (`TEXT NULL`) — например, `'600+5'` или `'unlimited'`.
- `initial_fen` (`TEXT NOT NULL`) — стартовый FEN (стандартный или учебный).
- `current_fen` (`TEXT NOT NULL`) — актуальный FEN для мгновенного продолжения партии.
- `result` (`TEXT NULL`) — `'1-0'` | `'0-1'` | `'1/2-1/2'` | `'*'`.
- `termination_reason` (`TEXT NULL`) — `'checkmate'`, `'stalemate'`, `'resignation'`, `'timeout'`, `'repetition'`, `'insufficient_material'`, `'fifty_moves'`.
- `eco_code` (`TEXT NULL`) — индекс дебюта (например, `'C50'`).
- `opening_name_ru` (`TEXT NULL`) — название дебюта на русском языке (*«Итальянская партия»*).
- `pgn_text` (`TEXT NOT NULL`) — актуальный полный PGN с заголовками и комментариями.
- `is_favorite` (`BOOLEAN NOT NULL DEFAULT 0`).
- `tags_json` (`TEXT NOT NULL DEFAULT '[]'`).
- `user_notes` (`TEXT NOT NULL DEFAULT ''`).
- `started_at` (`DATETIME NOT NULL`).
- `finished_at` (`DATETIME NULL`).

#### `game_moves`
Пошаговая структура ходов основной линии партии и оценок Stockfish.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `game_id` (`INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE`).
- `ply` (`INTEGER NOT NULL`) — номер полухода (`1, 2, 3...`).
- `move_uci` (`TEXT NOT NULL`) — например, `'e2e4'`.
- `move_san` (`TEXT NOT NULL`) — например, `'e4'`, `'Nf3'`.
- `fen_before` (`TEXT NOT NULL`).
- `fen_after` (`TEXT NOT NULL`).
- `clock_remaining_ms` (`INTEGER NULL`) — остаток времени на часах после хода.
- `phase` (`TEXT NULL`) — `'opening'` | `'middlegame'` | `'endgame'` (определяется автоматически по материалу и номеру хода).
- `eval_cp` (`INTEGER NULL`) — оценка позиции после хода в сантипешках (с точки зрения белых).
- `eval_mate` (`INTEGER NULL`) — количество ходов до форсированного мата (если найден).
- `win_prob_white` (`REAL NULL`) — вероятность победы белых (`0.0 .. 100.0`).
- `win_prob_delta` (`REAL NULL`) — потеря вероятности победы ходившей стороны (`>= 0`).
- `classification` (`TEXT NULL`) — `'book'` | `'best'` | `'excellent'` | `'good'` | `'inaccuracy'` | `'mistake'` | `'blunder'` | `'missed_win'`.
- `best_move_uci` (`TEXT NULL`) — лучший ход по мнению Stockfish в `fen_before`.
- `best_move_san` (`TEXT NULL`).
- `top_pv_json` (`TEXT NULL`) — JSON-массив топ-3 линий Stockfish (`MultiPV`) для мгновенного отображения в анализе без повторного пересчёта.
- `tactical_motifs_json` (`TEXT NOT NULL DEFAULT '[]'`) — обнаруженные тактические темы (например, `["hanging_piece", "fork"]`).
- *Уникальный индекс:* `UNIQUE(game_id, ply)`.

#### `game_analyses`
Итоговая сводка пакетного анализа партии.
- `game_id` (`INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE`).
- `engine_name` (`TEXT NOT NULL`) — версия Stockfish.
- `analysis_depth` (`INTEGER NOT NULL`) — глубина/лимит узлов анализа.
- `accuracy_white` (`REAL NOT NULL`).
- `accuracy_black` (`REAL NOT NULL`).
- `counts_white_json` (`TEXT NOT NULL`) — счётчики категорий ходов белых (`inaccuracies`, `mistakes`, `blunders`).
- `counts_black_json` (`TEXT NOT NULL`).
- `critical_plies_json` (`TEXT NOT NULL DEFAULT '[]'`) — список номеров ключевых полуходов партии.
- `coach_summary_ru` (`TEXT NULL`) — сохранённый текстовый разбор партии от ИИ-тренера (если запрашивался).
- `analyzed_at` (`DATETIME NOT NULL`).

---

### 3.3. Тактические задачи и интерактивные уроки

#### `puzzles`
Локальный банк тактических задач (импорт из Lichess CC0 + задачи, сгенерированные из собственных партий игрока, + задачи, созданные ИИ-тренером).
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `external_id` (`TEXT UNIQUE NULL`) — ID задачи Lichess (для защиты от дублей при импорте).
- `source` (`TEXT NOT NULL`) — `'lichess_cc0'` | `'user_blunder'` | `'coach_generated'`.
- `source_game_id` (`INTEGER NULL REFERENCES games(id) ON DELETE SET NULL`).
- `fen_setup` (`TEXT NOT NULL`) — позиция до вступительного хода соперника (или стартовый FEN задачи).
- `moves_uci` (`TEXT NOT NULL`) — строка ходов решения через пробел (как в стандарте Lichess: 1-й ход — последний ход соперника, 2-й и далее — форсированное решение игрока и ответы защиты).
- `rating` (`INTEGER NOT NULL DEFAULT 600`).
- `popularity` (`INTEGER NOT NULL DEFAULT 100`).
- `themes_json` (`TEXT NOT NULL`) — JSON-массив тем (`["mateIn1", "fork", "hangingPiece"]`).
- `opening_tags_json` (`TEXT NOT NULL DEFAULT '[]'`).
- `explanation_ru` (`TEXT NULL`) — кэшированное русскоязычное объяснение идеи задачи.

#### `puzzle_attempts`
История решения задач пользователем.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `puzzle_id` (`INTEGER NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE`).
- `is_solved` (`BOOLEAN NOT NULL`) — решена ли с первой попытки без подсказки.
- `hints_used` (`INTEGER NOT NULL DEFAULT 0`).
- `time_spent_ms` (`INTEGER NOT NULL`).
- `wrong_moves_uci_json` (`TEXT NOT NULL DEFAULT '[]'`).
- `rating_delta` (`INTEGER NOT NULL DEFAULT 0`).
- `attempted_at` (`DATETIME NOT NULL`).

#### `lesson_progress`
Прогресс прохождения интерактивных курсов и отдельных упражнений.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `course_slug` (`TEXT NOT NULL`) — например, `'basics-piece-safety'`.
- `lesson_slug` (`TEXT NOT NULL`) — например, `'undefended-pieces'`.
- `status` (`TEXT NOT NULL`) — `'not_started'` | `'in_progress'` | `'completed'`.
- `completed_steps` (`INTEGER NOT NULL DEFAULT 0`).
- `total_steps` (`INTEGER NOT NULL`).
- `mistakes_count` (`INTEGER NOT NULL DEFAULT 0`).
- `completed_at` (`DATETIME NULL`).
- *Уникальный индекс:* `UNIQUE(course_slug, lesson_slug)`.

---

### 3.4. Тренажёр дебютов (с интервальным повторением SRS)

#### `opening_repertoires`
Наборы дебютного репертуара пользователя.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `title_ru` (`TEXT NOT NULL`) — например, `'Итальянская партия за белых (Базовый)'`.
- `color` (`TEXT NOT NULL`) — `'white'` | `'black'`.
- `description_ru` (`TEXT NOT NULL DEFAULT ''`).
- `is_active` (`BOOLEAN NOT NULL DEFAULT 1`).
- `created_at` (`DATETIME NOT NULL`).

#### `opening_nodes`
Узлы дерева ходов внутри репертуара. Нормализация `epd` (первые 4 поля FEN) позволяет автоматически распознавать перестановки ходов (транспозиции).
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `repertoire_id` (`INTEGER NOT NULL REFERENCES opening_repertoires(id) ON DELETE CASCADE`).
- `parent_node_id` (`INTEGER NULL REFERENCES opening_nodes(id) ON DELETE CASCADE`).
- `epd_before` (`TEXT NOT NULL`) — позиция до хода.
- `move_uci` (`TEXT NOT NULL`).
- `move_san` (`TEXT NOT NULL`).
- `epd_after` (`TEXT NOT NULL`).
- `ply` (`INTEGER NOT NULL`).
- `is_player_move` (`BOOLEAN NOT NULL`) — ход самого игрока (требует заучивания) или ответ соперника.
- `comment_ru` (`TEXT NOT NULL DEFAULT ''`) — объяснение смысла хода и плана.
- `arrows_json` (`TEXT NOT NULL DEFAULT '[]'`) — визуальные стрелки и подсветки полей для изучения позиции.

#### `opening_srs_cards`
Карточки интервального повторения для каждого узла, где `is_player_move = 1`.
- `node_id` (`INTEGER PRIMARY KEY REFERENCES opening_nodes(id) ON DELETE CASCADE`).
- `due_at` (`DATETIME NOT NULL`) — дата и время следующего повторения.
- `interval_days` (`REAL NOT NULL DEFAULT 0.0`).
- `ease_factor` (`REAL NOT NULL DEFAULT 2.5`).
- `repetitions` (`INTEGER NOT NULL DEFAULT 0`).
- `lapses` (`INTEGER NOT NULL DEFAULT 0`) — счётчик забываний хода.
- `last_reviewed_at` (`DATETIME NULL`).

---

### 3.5. Персональный ИИ-тренер, память ошибок и учебный план

#### `coach_sessions`
Сессии диалогов с ИИ-тренером.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `title_ru` (`TEXT NOT NULL`).
- `context_type` (`TEXT NOT NULL`) — `'general'` | `'game_review'` | `'puzzle_help'` | `'lesson_qa'` | `'opening_study'`.
- `linked_game_id` (`INTEGER NULL REFERENCES games(id) ON DELETE SET NULL`).
- `current_fen` (`TEXT NULL`) — последняя обсуждаемая позиция сессии.
- `rolling_summary_ru` (`TEXT NOT NULL DEFAULT ''`) — сжатый конспект старых сообщений диалога для экономии контекстного окна LLM.
- `summarized_up_to_msg_id` (`INTEGER NOT NULL DEFAULT 0`).
- `created_at` (`DATETIME NOT NULL`).
- `updated_at` (`DATETIME NOT NULL`).

#### `coach_messages`
Отдельные реплики пользователя, ИИ-тренера и результаты вызова инструментов.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `session_id` (`INTEGER NOT NULL REFERENCES coach_sessions(id) ON DELETE CASCADE`).
- `role` (`TEXT NOT NULL`) — `'user'` | `'assistant'` | `'tool'`.
- `content` (`TEXT NOT NULL`) — текст сообщения на русском языке (без «сырых» внутренних блоков `<think>`).
- `reasoning_text` (`TEXT NULL`) — опционально сохранённый блок размышлений модели.
- `fen_snapshot` (`TEXT NULL`) — позиция на доске в момент отправки сообщения.
- `tool_calls_json` (`TEXT NULL`) — вызванные моделью инструменты.
- `board_commands_json` (`TEXT NULL`) — верифицированные визуальные команды доски (чтобы при прокрутке истории можно было повторно показать стрелки и комбинацию на доске!).
- `model_name` (`TEXT NULL`) — имя модели (например, `'Qwen3.5-35B-A3B'`).
- `prompt_tokens` (`INTEGER NULL`).
- `completion_tokens` (`INTEGER NULL`).
- `created_at` (`DATETIME NOT NULL`).

#### `mistake_records` (Структурированная эпизодическая память ошибок игрока)
Компактный реестр типичных промахов игрока, извлекаемый при анализе партий и решении задач. Именно эта таблица (а не весь массив PGN всех партий!) питает память ИИ-тренера.
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `game_id` (`INTEGER NULL REFERENCES games(id) ON DELETE CASCADE`).
- `ply` (`INTEGER NULL`).
- `fen_before` (`TEXT NOT NULL`).
- `played_move_san` (`TEXT NOT NULL`).
- `best_move_san` (`TEXT NOT NULL`).
- `win_prob_drop` (`REAL NOT NULL`) — тяжесть ошибки (`ΔWin%`).
- `phase` (`TEXT NOT NULL`) — `'opening'` | `'middlegame'` | `'endgame'`.
- `category` (`TEXT NOT NULL`) — например: `'hanging_piece'` (оставил фигуру под боем), `'missed_capture'` (не взял незащищённую фигуру), `'missed_mate'`, `'fork_allowed'`, `'pin_ignored'`, `'king_safety'`, `' premature_queen'`, `'endgame_king_inactive'`.
- `opening_eco` (`TEXT NULL`).
- `short_note_ru` (`TEXT NOT NULL`) — автогенерируемое или уточнённое тренером описание в 1–2 предложениях (*«На 9-м ходу в Итальянской партии оставлен без защиты конь на g5 после хода h6»*).
- `resolved_score` (`INTEGER NOT NULL DEFAULT 0`) — увеличивается, когда игрок успешно решает аналогичные тренировочные позиции.
- `created_at` (`DATETIME NOT NULL`).

#### Виртуальная таблица `coach_memory_fts` (SQLite FTS5)
Обеспечивает мгновенный лексический и тематический поиск по заметкам об ошибках и выжимкам сессий:
```sql
CREATE VIRTUAL TABLE coach_memory_fts USING fts5(
    source_type UNINDEXED,   -- 'mistake' | 'session_summary'
    source_id UNINDEXED,
    tags,                    -- Категория ошибки, фаза, индекс ECO
    content_ru,              -- Краткое описание на русском языке
    tokenize = 'unicode61'
);
```

#### `training_plan_items`
Активная персональная программа обучения (формируется и обновляется совместно статистическим анализатором и ИИ-тренером).
- `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- `priority` (`INTEGER NOT NULL DEFAULT 1`).
- `topic_code` (`TEXT NOT NULL`) — например, `'piece_safety_1ply'`, `'mate_in_1'`, `'italian_game_basics'`.
- `title_ru` (`TEXT NOT NULL`).
- `target_action_type` (`TEXT NOT NULL`) — `'lesson'` | `'puzzle_theme'` | `'opening_drill'` | `'bot_practice'`.
- `target_params_json` (`TEXT NOT NULL`) — параметры упражнения (например, `{"theme": "hangingPiece", "count": 10}`).
- `progress_current` (`INTEGER NOT NULL DEFAULT 0`).
- `progress_target` (`INTEGER NOT NULL DEFAULT 10`).
- `status` (`TEXT NOT NULL DEFAULT 'active'`) — `'active'` | `'completed'` | `'archived'`.
- `updated_at` (`DATETIME NOT NULL`).

---

## 4. Ключевые индексы производительности

Чтобы запросы аналитики, фильтрации архива и подбора задач из десятков тысяч записей выполнялись за `< 5 мс`:

- `idx_games_started_at` на `games(started_at DESC)` — быстрая пагинация архива партий.
- `idx_games_eco_result` на `games(eco_code, result, player_color)` — дебютная статистика игрока.
- `idx_game_moves_classification` на `game_moves(classification, phase)` — быстрый подсчёт неточностей и зевков по фазам партии.
- `idx_puzzles_rating_source` на `puzzles(source, rating, popularity DESC)` — мгновенный подбор задачи под текущий рейтинг пользователя.
- `idx_opening_nodes_epd` на `opening_nodes(repertoire_id, epd_before)` — O(1) поиск позиции и учёт перестановок ходов в тренажёре дебютов.
- `idx_opening_srs_due` на `opening_srs_cards(due_at)` — выборка карточек к повторению на сегодня.
- `idx_mistake_records_cat_phase` на `mistake_records(category, phase, created_at DESC)` — выборка типичных ошибок для контекста ИИ-тренера.

---

## 5. Миграции и резервное копирование

### 5.1. Миграции схемы (Alembic)
- Поскольку разработка разбита на этапы 1–10, база данных эволюционирует инкрементально без удаления накопленных партий пользователя.
- Для совместимости с ограничениями `ALTER TABLE` в SQLite в `alembic/env.py` обязательно включается режим `render_as_batch=True`.
- Перед автоматическим накатом новой ревизии Alembic при обновлении версии приложения скрипт запуска автоматически создаёт страховочный снимок `chesslab.pre-migration.db`.

### 5.2. Механизм резервного копирования и восстановления
Простое копирование файла `chesslab.db` утилитой `cp` во время активной работы WAL-журнала может привести к повреждённой копии, поэтому резервное копирование реализуется строго через встроенный **SQLite Online Backup API** (`sqlite3.Connection.backup()`):

1. Создаётся временная консистентная копия базы данных через `source_conn.backup(backup_conn)`.
2. Формируется файл `manifest.json` (версия приложения, ревизия Alembic, дата создания, SHA-256 контрольные суммы файлов, количество партий).
3. Все партии дополнительно экспортируются в человекочитаемый `all_games.pgn` внутри архива (даже без самого приложения пользователь всегда сможет открыть свои партии в любой шахматной программе).
4. Архив упаковывается в `data/backups/chesslab-backup-YYYYMMDD-HHMMSS.tar.gz`.
5. При восстановлении из архива проверяются `manifest.json` и `PRAGMA integrity_check` во временном файле, после чего выполняется атомарная подмена рабочей БД.
