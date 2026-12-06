"""SQLite tables (docs/ARCHITECTURE.md §8). One short-lived connection per use."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager

SCHEMA = """
CREATE TABLE IF NOT EXISTS workspace (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_file (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL
);
-- OAuth `state` nonces: single use, bound to a workspace and shop, expire after 10 minutes.
CREATE TABLE IF NOT EXISTS oauth_state (
    state TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    shop TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
-- Tokens are Fernet-encrypted with TOKEN_ENCRYPTION_KEY. One store per workspace.
CREATE TABLE IF NOT EXISTS shopify_connection (
    workspace_id TEXT PRIMARY KEY REFERENCES workspace(id) ON DELETE CASCADE,
    shop TEXT NOT NULL,
    scope TEXT NOT NULL,
    access_token TEXT NOT NULL,
    access_expires_at INTEGER,
    refresh_token TEXT,
    refresh_expires_at INTEGER,
    connected_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS shopify_connection_shop ON shopify_connection(shop);
"""


def init(path: str) -> None:
    with connect(path) as db:
        db.executescript(SCHEMA)


@contextmanager
def connect(path: str) -> Iterator[sqlite3.Connection]:
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        with db:  # commit on success, roll back on error
            yield db
    finally:
        db.close()
