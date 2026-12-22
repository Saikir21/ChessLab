"""Горячее резервное копирование и атомарное восстановление SQLite через sqlite3.backup()."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import sqlite3
import tarfile
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from app.db.session import DatabaseManager
from app.domains.archive.service import ArchiveService
from app.domains.profile_stats.service import ProfileStatsService
from app.schemas.stage4 import BackupInfoSchema, BackupRestoreResponse

BACKUP_NAME_RE = re.compile(r"^chesslab-backup-\d{8}-\d{6}(?:-\d+)?\.tar\.gz$")
APP_VERSION = "0.4.0"


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fp:
        for chunk in iter(lambda: fp.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


class BackupService:
    """Создаёт и восстанавливает архивы резервных копий ChessLab (.tar.gz)."""

    def __init__(
        self,
        db: DatabaseManager,
        archive_svc: ArchiveService,
        stats_svc: ProfileStatsService,
        on_after_restore: Callable[[], None] | None = None,
    ) -> None:
        self._db = db
        self._archive = archive_svc
        self._stats = stats_svc
        self._on_after_restore = on_after_restore
        self.backups_dir = db.data_dir / "backups"
        self.backups_dir.mkdir(parents=True, exist_ok=True)

    def _allocate_backup_path(self) -> Path:
        stamp = dt.datetime.now(dt.UTC).strftime("%Y%m%d-%H%M%S")
        base = self.backups_dir / f"chesslab-backup-{stamp}.tar.gz"
        if not base.exists():
            return base
        idx = 1
        while True:
            candidate = self.backups_dir / f"chesslab-backup-{stamp}-{idx}.tar.gz"
            if not candidate.exists():
                return candidate
            idx += 1

    def create_backup(self) -> BackupInfoSchema:
        """Выполняет онлайн-копию SQLite через sqlite3.Connection.backup() и упаковывает с all_games.pgn."""
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        archive_path = self._allocate_backup_path()
        now_iso = dt.datetime.now(dt.UTC).isoformat()

        with tempfile.TemporaryDirectory(prefix="chesslab-bkp-") as tmp_str:
            tmp_dir = Path(tmp_str)
            snapshot_db = tmp_dir / "chesslab.db"
            pgn_file = tmp_dir / "all_games.pgn"
            manifest_file = tmp_dir / "manifest.json"

            with (
                sqlite3.connect(self._db.db_path) as src_conn,
                sqlite3.connect(snapshot_db) as dst_conn,
            ):
                src_conn.backup(dst_conn)

            all_pgn = self._archive.export_games_pgn()
            pgn_file.write_text(all_pgn, encoding="utf-8")

            games_count = self._archive.count_games()
            revision = self._db.get_current_revision()

            manifest: dict[str, Any] = {
                "app": "ChessLab",
                "app_version": APP_VERSION,
                "alembic_revision": revision,
                "created_at": now_iso,
                "games_count": games_count,
                "files": {
                    "chesslab.db": {
                        "sha256": _sha256_file(snapshot_db),
                        "size_bytes": snapshot_db.stat().st_size,
                    },
                    "all_games.pgn": {
                        "sha256": _sha256_file(pgn_file),
                        "size_bytes": pgn_file.stat().st_size,
                    },
                },
            }
            manifest_file.write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )

            tmp_tar = archive_path.with_suffix(".tmp.tar.gz")
            with tarfile.open(tmp_tar, "w:gz") as tar:
                tar.add(manifest_file, arcname="manifest.json")
                tar.add(snapshot_db, arcname="chesslab.db")
                tar.add(pgn_file, arcname="all_games.pgn")
            tmp_tar.replace(archive_path)

        return BackupInfoSchema(
            filename=archive_path.name,
            created_at=now_iso,
            size_bytes=archive_path.stat().st_size,
            games_count=games_count,
            alembic_revision=revision,
        )

    def list_backups(self) -> list[BackupInfoSchema]:
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        items: list[BackupInfoSchema] = []
        for path in sorted(self.backups_dir.glob("chesslab-backup-*.tar.gz"), reverse=True):
            if not BACKUP_NAME_RE.match(path.name):
                continue
            created_at = dt.datetime.fromtimestamp(path.stat().st_mtime, tz=dt.UTC).isoformat()
            games_count: int | None = None
            revision: str | None = None
            try:
                with tarfile.open(path, "r:gz") as tar:
                    if "manifest.json" in tar.getnames():
                        extracted = tar.extractfile("manifest.json")
                        if extracted is not None:
                            meta = json.loads(extracted.read().decode("utf-8"))
                            created_at = str(meta.get("created_at") or created_at)
                            if isinstance(meta.get("games_count"), int):
                                games_count = meta["games_count"]
                            if meta.get("alembic_revision"):
                                revision = str(meta["alembic_revision"])
            except (tarfile.TarError, OSError, ValueError):
                pass

            items.append(
                BackupInfoSchema(
                    filename=path.name,
                    created_at=created_at,
                    size_bytes=path.stat().st_size,
                    games_count=games_count,
                    alembic_revision=revision,
                )
            )
        return items

    def resolve_backup_file(self, filename: str) -> Path:
        if not BACKUP_NAME_RE.match(filename):
            raise ValueError("Некорректное имя файла резервной копии.")
        target = (self.backups_dir / filename).resolve()
        if not target.is_relative_to(self.backups_dir.resolve()) or not target.is_file():
            raise KeyError(f"Резервная копия '{filename}' не найдена.")
        return target

    def restore_from_archive_path(self, archive_path: Path) -> BackupRestoreResponse:
        """Проверяет manifest.json, SHA-256 и PRAGMA integrity_check, затем атомарно заменяет БД."""
        if not archive_path.is_file():
            raise KeyError("Архив резервной копии не найден.")

        with tempfile.TemporaryDirectory(prefix="chesslab-restore-") as tmp_str:
            tmp_dir = Path(tmp_str)
            try:
                with tarfile.open(archive_path, "r:gz") as tar:
                    allowed = {"manifest.json", "chesslab.db", "all_games.pgn"}
                    for member in tar.getmembers():
                        if member.name not in allowed or not member.isfile():
                            raise ValueError(f"Архив содержит недопустимый элемент: {member.name}")
                    tar.extractall(path=tmp_dir, filter="data")
            except tarfile.TarError as exc:
                raise ValueError(f"Повреждённый архив резервной копии: {exc}") from exc

            manifest_file = tmp_dir / "manifest.json"
            extracted_db = tmp_dir / "chesslab.db"
            if not manifest_file.is_file() or not extracted_db.is_file():
                raise ValueError(
                    "В архиве отсутствуют обязательные файлы manifest.json и chesslab.db."
                )

            try:
                manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
            except ValueError as exc:
                raise ValueError("Повреждён manifest.json в архиве резервной копии.") from exc

            expected_sha = (
                manifest.get("files", {}).get("chesslab.db", {}).get("sha256")
                if isinstance(manifest, dict)
                else None
            )
            if not expected_sha or _sha256_file(extracted_db) != expected_sha:
                raise ValueError("Контрольная сумма SHA-256 файла базы данных не совпадает.")

            with sqlite3.connect(extracted_db) as check_conn:
                integrity = check_conn.execute("PRAGMA integrity_check;").fetchone()
                if not integrity or str(integrity[0]).lower() != "ok":
                    raise ValueError(f"Проверка целостности SQLite не пройдена: {integrity}")

            # Создаём чистый staging-файл в каталоге данных и атомарно заменяем активную БД
            staging_db = self._db.data_dir / "chesslab.restore-staging.db"
            if staging_db.exists():
                staging_db.unlink()
            with (
                sqlite3.connect(extracted_db) as src_conn,
                sqlite3.connect(staging_db) as stg_conn,
            ):
                src_conn.backup(stg_conn)

            self._db.engine.dispose()
            for wal_ext in ("-wal", "-shm"):
                aux = Path(f"{self._db.db_path}{wal_ext}")
                if aux.exists():
                    aux.unlink()
            staging_db.replace(self._db.db_path)

            # Сбрасываем устаревший JSON-кэш Этапа 2, чтобы активная партия загрузилась строго из SQLite
            legacy_json = self._db.data_dir / "current_game.json"
            if legacy_json.exists():
                legacy_json.unlink()

            self._db.reload_engine()
            if self._on_after_restore is not None:
                self._on_after_restore()

        games_count = self._archive.count_games()
        rating = self._stats.get_profile().bot_rating_elo
        return BackupRestoreResponse(
            restored_filename=archive_path.name,
            games_count=games_count,
            player_rating=rating,
            message_ru=f"База данных успешно восстановлена из {archive_path.name} (партий: {games_count}).",
        )

    def restore_backup_by_name(self, filename: str) -> BackupRestoreResponse:
        target = self.resolve_backup_file(filename)
        return self.restore_from_archive_path(target)
