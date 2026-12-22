.PHONY: start dev build test test-backend test-frontend typecheck

start:
	./start.sh

dev:
	./start.sh --dev

build:
	cd frontend && npm run build

test-backend:
	cd backend && .venv/bin/pytest -v

test-frontend:
	cd frontend && npm test

typecheck:
	cd frontend && npm run typecheck

test: test-backend typecheck test-frontend
