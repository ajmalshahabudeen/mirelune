"""Realtime event bus bridging Dramatiq workers, PostgreSQL LISTEN/NOTIFY, Redis Pub/Sub, and WebSockets."""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

import psycopg
import redis
import redis.asyncio as aioredis
from fastapi import WebSocket
from sqlalchemy import text

from .config import get_settings
from .db import engine, ensure_realtime_triggers

logger = logging.getLogger("mirelune.realtime")

REALTIME_CHANNEL = "mirelune:events"
DB_NOTIFY_CHANNEL = "mirelune_db_changes"


def publish_event(
    event_type: str,
    source: str,
    data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Publish a structured realtime event to Redis Pub/Sub from any process (API or Dramatiq worker)."""
    settings = get_settings()
    event: dict[str, Any] = {
        "id": uuid.uuid4().hex[:12],
        "type": event_type,
        "source": source,
        "ts": datetime.now(timezone.utc).isoformat(),
        "data": data or {},
    }
    try:
        client = redis.Redis.from_url(settings.redis_url, socket_connect_timeout=2, decode_responses=True)
        client.publish(REALTIME_CHANNEL, json.dumps(event, default=str))
    except Exception as exc:
        logger.debug("Skipped Redis realtime publish (%s): %s", event_type, exc)
    return event


@dataclass
class ConnectedClient:
    """Metadata describing an active WebSocket subscriber."""

    id: str
    client_type: str
    connected_at: str
    remote: str


@dataclass
class RealtimeHub:
    """In-process FastAPI WebSocket fanout hub fed by Redis Pub/Sub and PostgreSQL LISTEN/NOTIFY."""

    clients: dict[WebSocket, ConnectedClient] = field(default_factory=dict)
    recent_events: deque[dict[str, Any]] = field(default_factory=lambda: deque(maxlen=100))
    redis_connected: bool = False
    postgres_connected: bool = False
    user_trigger_attached: bool = False
    _tasks: list[asyncio.Task[Any]] = field(default_factory=list)
    _stopping: bool = False

    def __post_init__(self) -> None:
        settings = get_settings()
        self.recent_events = deque(maxlen=settings.realtime_event_history_limit)

    def start(self) -> None:
        """Launch background Redis Pub/Sub, Postgres LISTEN, and heartbeat tasks."""
        self._stopping = False
        self._tasks = [
            asyncio.create_task(self._run_redis_subscriber(), name="mirelune-redis-pubsub"),
            asyncio.create_task(self._run_postgres_listener(), name="mirelune-postgres-listen"),
            asyncio.create_task(self._ensure_user_trigger_loop(), name="mirelune-user-trigger-watch"),
            asyncio.create_task(self._heartbeat_loop(), name="mirelune-ws-heartbeat"),
        ]

    async def stop(self) -> None:
        """Shut down background listeners and close open WebSocket connections."""
        self._stopping = True
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()

        for ws in list(self.clients.keys()):
            try:
                await ws.close(code=1001, reason="Server shutting down")
            except Exception:
                pass
            self.clients.pop(ws, None)

        self.redis_connected = False
        self.postgres_connected = False

    async def connect(self, websocket: WebSocket, client_type: str = "unknown") -> ConnectedClient:
        """Accept and register a WebSocket client."""
        await websocket.accept()
        remote = websocket.client.host if websocket.client else "unknown"
        info = ConnectedClient(
            id=uuid.uuid4().hex[:10],
            client_type=client_type or "unknown",
            connected_at=datetime.now(timezone.utc).isoformat(),
            remote=remote,
        )
        self.clients[websocket] = info
        await self._broadcast_presence()
        return info

    async def disconnect(self, websocket: WebSocket) -> None:
        """Unregister a disconnected WebSocket client."""
        removed = self.clients.pop(websocket, None)
        if removed is not None and not self._stopping:
            await self._broadcast_presence()

    async def send_json(self, websocket: WebSocket, payload: dict[str, Any]) -> bool:
        """Send JSON to a single socket without crashing if it already closed."""
        try:
            await websocket.send_text(json.dumps(payload, default=str))
            return True
        except Exception:
            self.clients.pop(websocket, None)
            return False

    async def broadcast(self, event: dict[str, Any], *, record_history: bool = True) -> None:
        """Record an event in the ring buffer and push it to all active WebSockets."""
        if record_history:
            self.recent_events.appendleft(event)
        if not self.clients:
            return
        encoded = json.dumps(event, default=str)
        sockets = list(self.clients.keys())
        results = await asyncio.gather(
            *(ws.send_text(encoded) for ws in sockets),
            return_exceptions=True,
        )
        for ws, outcome in zip(sockets, results):
            if isinstance(outcome, Exception):
                self.clients.pop(ws, None)

    async def _broadcast_presence(self) -> None:
        """Notify connected clients when client count changes."""
        event = {
            "id": uuid.uuid4().hex[:12],
            "type": "realtime.presence",
            "source": "fastapi",
            "ts": datetime.now(timezone.utc).isoformat(),
            "data": self.get_status(include_events=False),
        }
        await self.broadcast(event, record_history=False)

    def get_status(self, include_events: bool = True) -> dict[str, Any]:
        """Return live WebSocket, Redis Pub/Sub, and PostgreSQL LISTEN/NOTIFY health."""
        by_type: dict[str, int] = {}
        clients_list: list[dict[str, str]] = []
        for info in self.clients.values():
            by_type[info.client_type] = by_type.get(info.client_type, 0) + 1
            clients_list.append(
                {
                    "id": info.id,
                    "client_type": info.client_type,
                    "connected_at": info.connected_at,
                    "remote": info.remote,
                }
            )
        payload: dict[str, Any] = {
            "ok": self.redis_connected or self.postgres_connected,
            "websocket_clients": len(self.clients),
            "clients_by_type": by_type,
            "clients": clients_list,
            "redis_pubsub_connected": self.redis_connected,
            "postgres_listen_connected": self.postgres_connected,
            "user_trigger_attached": self.user_trigger_attached,
        }
        if include_events:
            payload["recent_events"] = list(self.recent_events)
        return payload

    async def _run_redis_subscriber(self) -> None:
        """Subscribe to Redis Pub/Sub events from API and Dramatiq worker processes."""
        settings = get_settings()
        while not self._stopping:
            client: aioredis.Redis | None = None
            pubsub = None
            try:
                client = aioredis.from_url(settings.redis_url, decode_responses=True)
                pubsub = client.pubsub()
                await pubsub.subscribe(REALTIME_CHANNEL)
                self.redis_connected = True
                logger.info("Subscribed to Redis Pub/Sub channel '%s'", REALTIME_CHANNEL)

                async for message in pubsub.listen():
                    if self._stopping:
                        break
                    if message.get("type") != "message":
                        continue
                    raw = message.get("data")
                    if not isinstance(raw, str):
                        continue
                    try:
                        event = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    if isinstance(event, dict):
                        await self.broadcast(event)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                self.redis_connected = False
                logger.warning("Redis Pub/Sub subscriber error, retrying in 2s: %s", exc)
                await asyncio.sleep(2.0)
            finally:
                self.redis_connected = False
                if pubsub is not None:
                    try:
                        await pubsub.close()
                    except Exception:
                        pass
                if client is not None:
                    try:
                        await client.aclose()
                    except Exception:
                        pass

    async def _run_postgres_listener(self) -> None:
        """Listen to PostgreSQL NOTIFY triggers so direct DB/Prisma writes sync in realtime."""
        settings = get_settings()
        dsn = settings.database_url.replace("postgresql+psycopg://", "postgresql://", 1)

        while not self._stopping:
            try:
                async with await psycopg.AsyncConnection.connect(dsn, autocommit=True) as conn:
                    await conn.execute(f"LISTEN {DB_NOTIFY_CHANNEL};")
                    self.postgres_connected = True
                    logger.info("Listening on PostgreSQL channel '%s'", DB_NOTIFY_CHANNEL)

                    async for notify in conn.notifies():
                        if self._stopping:
                            break
                        try:
                            payload = json.loads(notify.payload)
                        except json.JSONDecodeError:
                            payload = {"raw": notify.payload}

                        table = str(payload.get("table", "unknown"))
                        op = str(payload.get("op", "UPDATE"))
                        event_type = "db.changed"
                        if table == "user":
                            event_type = "users.updated"
                        elif table == "storage_settings":
                            event_type = "s3.updated"
                        elif table == "disabled_track_folders":
                            event_type = "tracks.updated"
                        elif table == "tracks":
                            event_type = "tracks.purged" if op == "TRUNCATE" else "tracks.db_changed"
                        elif table == "scan_jobs":
                            event_type = "scan.db_changed"
                        elif table == "user_library":
                            event_type = "library.user_updated"

                        await self.broadcast(
                            {
                                "id": uuid.uuid4().hex[:12],
                                "type": event_type,
                                "source": "postgres",
                                "ts": datetime.now(timezone.utc).isoformat(),
                                "data": payload,
                            }
                        )
            except asyncio.CancelledError:
                break
            except Exception as exc:
                self.postgres_connected = False
                logger.warning("PostgreSQL LISTEN error, retrying in 3s: %s", exc)
                await asyncio.sleep(3.0)
            finally:
                self.postgres_connected = False

    async def _ensure_user_trigger_loop(self) -> None:
        """Attach the Postgres NOTIFY trigger to Better Auth's 'user' table once Prisma pushes it."""
        while not self._stopping and not self.user_trigger_attached:
            try:
                attached = await asyncio.to_thread(self._check_and_attach_triggers)
                if attached:
                    self.user_trigger_attached = True
                    logger.info("Attached PostgreSQL NOTIFY trigger to Better Auth 'user' table")
                    return
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.debug("Deferred 'user' trigger attachment check: %s", exc)
            await asyncio.sleep(10.0)

    @staticmethod
    def _check_and_attach_triggers() -> bool:
        with engine.begin() as conn:
            has_user = bool(
                conn.execute(text("SELECT to_regclass('public.\"user\"') IS NOT NULL;")).scalar()
            )
            if not has_user:
                return False
            ensure_realtime_triggers(conn)
            return True

    async def _heartbeat_loop(self) -> None:
        """Send periodic lightweight keepalive frames to connected WebSocket clients."""
        interval = max(10, get_settings().ws_heartbeat_seconds)
        while not self._stopping:
            try:
                await asyncio.sleep(interval)
                if not self.clients:
                    continue
                await self.broadcast(
                    {
                        "id": uuid.uuid4().hex[:8],
                        "type": "heartbeat",
                        "source": "fastapi",
                        "ts": datetime.now(timezone.utc).isoformat(),
                        "data": {"ts_unix": int(time.time())},
                    },
                    record_history=False,
                )
            except asyncio.CancelledError:
                break
            except Exception:
                pass


realtime_hub = RealtimeHub()
