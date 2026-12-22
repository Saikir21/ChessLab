#!/usr/bin/env bash
# Единый скрипт запуска локальной шахматной платформы ChessLab (Kubuntu / Linux)
# Все серверы слушают строго локальный интерфейс 127.0.0.1.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="${ROOT_DIR}/backend"
FRONTEND_DIR="${ROOT_DIR}/frontend"
VENV_DIR="${BACKEND_DIR}/.venv"

HOST="127.0.0.1"
PORT="${CHESSLAB_PORT:-8000}"
DATA_DIR="${CHESSLAB_DATA_DIR:-${HOME}/.local/share/chesslab}"
MODE="prod"
FORCE_BUILD=0
OPEN_BROWSER=1

for arg in "$@"; do
  case "$arg" in
    --dev)
      MODE="dev"
      ;;
    --rebuild)
      FORCE_BUILD=1
      ;;
    --no-open)
      OPEN_BROWSER=0
      ;;
    --help|-h)
      cat <<EOF
Использование: ./start.sh [опции]

Опции:
  (без опций)   Автоматическая подготовка окружения (при первом запуске), сборка UI
                и запуск единого локального сервера на http://127.0.0.1:${PORT}
  --rebuild     Принудительно пересобрать фронтенд перед запуском
  --dev         Режим разработки с горячей перезагрузкой (Backend :8000 + Vite :5173)
  --no-open     Не открывать браузер автоматически через xdg-open
  -h, --help    Показать эту справку
EOF
      exit 0
      ;;
    *)
      echo "Неизвестный параметр: $arg (используйте --help)" >&2
      exit 1
      ;;
  esac
done

echo "=== ChessLab (локальный запуск 127.0.0.1) ==="
echo "Каталог данных: ${DATA_DIR}"
mkdir -p "${DATA_DIR}"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Ошибка: python3 не найден. В Kubuntu выполните: sudo apt install python3 python3-venv" >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Ошибка: npm/Node.js не найден. Установите Node.js 20+ и npm." >&2
  exit 1
fi

if ! command -v stockfish >/dev/null 2>&1 && [ ! -x /usr/games/stockfish ]; then
  echo "Предупреждение: системный пакет stockfish не найден."
  echo "Для игры против компьютера установите его командой: sudo apt install stockfish"
  echo "(или укажите путь к бинарному файлу в разделе «Настройки» интерфейса)."
fi

# 1. Подготовка виртуального окружения Python
if [ ! -x "${VENV_DIR}/bin/python" ]; then
  echo "-> Создаю виртуальное окружение Python в backend/.venv..."
  python3 -m venv "${VENV_DIR}"
  "${VENV_DIR}/bin/pip" install -q --upgrade pip
  "${VENV_DIR}/bin/pip" install -q -e "${BACKEND_DIR}"
elif ! "${VENV_DIR}/bin/python" -c "import fastapi, chess, uvicorn" >/dev/null 2>&1; then
  echo "-> Устанавливаю Python-зависимости бэкенда..."
  "${VENV_DIR}/bin/pip" install -q -e "${BACKEND_DIR}"
fi

# 2. Установка npm-зависимостей фронтенда (при первом запуске)
if [ ! -d "${FRONTEND_DIR}/node_modules" ]; then
  echo "-> Устанавливаю зависимости фронтенда (npm install)..."
  (cd "${FRONTEND_DIR}" && npm install --no-audit --no-fund)
fi

export CHESSLAB_DATA_DIR="${DATA_DIR}"
export CHESSLAB_HOST="${HOST}"
export CHESSLAB_PORT="${PORT}"

if [ "${MODE}" = "dev" ]; then
  echo "-> Запуск в режиме разработки:"
  echo "   Backend API : http://${HOST}:${PORT}"
  echo "   Frontend UI : http://${HOST}:5173"

  cleanup() {
    echo ""
    echo "-> Останавливаю локальные процессы ChessLab..."
    kill 0 2>/dev/null || true
  }
  trap cleanup EXIT INT TERM

  (cd "${BACKEND_DIR}" && "${VENV_DIR}/bin/uvicorn" app.main:app --host "${HOST}" --port "${PORT}" --reload) &
  (cd "${FRONTEND_DIR}" && npm run dev -- --host "${HOST}" --port 5173) &

  if [ "${OPEN_BROWSER}" -eq 1 ] && command -v xdg-open >/dev/null 2>&1 && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    (sleep 2 && xdg-open "http://${HOST}:5173" >/dev/null 2>&1 || true) &
  fi

  wait
else
  if [ "${FORCE_BUILD}" -eq 1 ] || [ ! -f "${FRONTEND_DIR}/dist/index.html" ]; then
    echo "-> Собираю производственный пакет интерфейса (frontend/dist)..."
    (cd "${FRONTEND_DIR}" && npm run build)
  fi

  echo "-> Сервер ChessLab запущен: http://${HOST}:${PORT}"
  echo "   Для остановки нажмите Ctrl+C."

  if [ "${OPEN_BROWSER}" -eq 1 ] && command -v xdg-open >/dev/null 2>&1 && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    (sleep 1.2 && xdg-open "http://${HOST}:${PORT}" >/dev/null 2>&1 || true) &
  fi

  cd "${BACKEND_DIR}"
  exec "${VENV_DIR}/bin/uvicorn" app.main:app --host "${HOST}" --port "${PORT}"
fi
