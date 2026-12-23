# PROGRESS — Тренажёр дебютов (линия `feature/opening-trainer`)

Дата обновления: 2026-12-23. Проведён совместный цикл координатора и аналитика Qwen (`анализ → реализация → ревью → исправление`).

## Состояние репозитория

- Базовая линия: `feature/opening-trainer` (от `main` `522e1ac`, стартовый коммит цикла `7d340bf`). Ветка `main` не изменяется, `merge` в `main` не выполнялся.
- Рабочий worktree координатора: ветка `bb/thr_be4g7nuiq2` (от `feature/opening-trainer`).
- Аналитический read-only worktree Qwen (`opencode2` / `local/Qwen4`): изолированный worktree от `feature/opening-trainer`.

## Что реализовано и доработано

### Backend
- `backend/app/domains/openings/data.py` — 6 базовых дебютов × 8 SAN-полуходов (`Итальянская партия`, `Испанская партия`, `Лондонская система`, `Сицилианская защита`, `Французская защита`, `Защита Каро-Канн`). Полностью вычищены все остаточные англоязычные/иноязычные вставки в текстах идей, объяснений и подсказок (100% соблюдение инварианта #6 `AGENTS.md`).
- `backend/app/domains/chess_rules/service.py` — доменная функция `compute_legal_moves_for_fen`, вынесенная из HTTP-роутера `/api/v1/chess/legal-moves` для строгой слоистой изоляции (§3.1 `AGENTS.md`).
- `backend/app/domains/openings/service.py` + миграция `0002_openings_progress.py` — список, детали с FEN и `from_square`/`to_square`, проверка хода по SAN и по клеткам через `python-chess`, монотонное сохранение прогресса в SQLite.
- `backend/tests/test_openings.py` — добавлен автоматический тест-гард `test_no_foreign_latin_words_in_russian_texts` против латинских слов/гибридов вне шахматной нотации.

### Frontend
- `frontend/src/features/openings/OpeningsSection.tsx`:
  - исправлен критический дефект тренировки: `movableColor` теперь определяется динамически по очереди хода позиции (`activeTurnColor`), поэтому игрок может делать ответные полуходы линии и за белых, и за чёрных;
  - устранён антипаттерн побочного эффекта внутри `setDemoPly(...)` (сохранение прогресса по завершении демонстрации вынесено в обработчик события, что является осознанным UX-решением ознакомления с линией);
  - устранены все ошибки ESLint `react-hooks/set-state-in-effect` (0 ошибок `npm run lint`).
- `frontend/src/tests/openings.test.tsx` — модульные тесты Vitest на рендер тренажёра, пошаговую демонстрацию с фиксацией прогресса и смену `movableColor` с белых на чёрных в режиме тренировки.

### Документация
- `README.md` — актуализирован статус проекта (Этапы 0–4 + базовый Тренажёр дебютов, SQLite WAL, архив и импорт Chess.com/PGN, история боёв, бэкапы).

## Проверки качества

```bash
make lint-backend && make test-backend
make lint-frontend && make test-frontend
```

- `ruff check`, `ruff format --check`, `mypy app` — 0 ошибок.
- `pytest` — все тесты зелёные (включая `test_openings.py`).
- `eslint .`, `tsc --noEmit`, `vitest run` — 0 ошибок, все тесты зелёные.
