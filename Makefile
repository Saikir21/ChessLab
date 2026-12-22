.PHONY: start dev build test test-backend test-frontend lint-backend lint-frontend typecheck test-e2e

start:
	./start.sh

dev:
	./start.sh --dev

build:
	cd frontend && npm run build

lint-backend:
	cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/mypy app

test-backend:
	cd backend && .venv/bin/pytest -v

lint-frontend:
	cd frontend && npm run lint && npm run typecheck

test-frontend:
	cd frontend && npm test

typecheck:
	cd frontend && npm run typecheck

test-e2e:
	cd frontend && npm run test:e2e

test: lint-backend test-backend lint-frontend test-frontend
