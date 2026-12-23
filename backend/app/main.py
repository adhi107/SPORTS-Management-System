import asyncio
import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError
from redis.exceptions import RedisError

from .core.config import settings
from .core.database import clients, new_id
from .migrations.schema import migrate
from .modules import analytics, auth, bookings, catalog, management
from .seeds.development import seed

logger = logging.getLogger("sportiva")


@asynccontextmanager
async def lifespan(instance):
    mongo, instance.state.db, instance.state.redis = clients()
    try:
        hello = await mongo.admin.command("hello")
        if not hello.get("setName") or not hello.get("isWritablePrimary"):
            raise RuntimeError("A writable MongoDB replica set is required.")
        await instance.state.redis.ping()
        await migrate(instance.state.db)
        if settings().development_seed:
            await seed(instance.state.db)
        yield
    finally:
        await mongo.close()
        await instance.state.redis.aclose()


app = FastAPI(
    title="Sportiva API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
catalog.routes(Request)
for router in (auth.router, catalog.router, bookings.router, management.router, analytics.router):
    app.include_router(router, prefix="/api/v1")


@app.middleware("http")
async def request_context(request: Request, call_next):
    supplied = request.headers.get("x-request-id", "")
    request_id = supplied if re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", supplied) else new_id()
    request.state.request_id = request_id
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        origin = request.headers.get("origin")
        same_site = request.headers.get("sec-fetch-site")
        if (origin and origin != settings().public_origin) or same_site == "cross-site":
            return JSONResponse(
                {"error": {"code": "ORIGIN_FORBIDDEN", "message": "Invalid request origin."}},
                status_code=403,
                headers={"X-Request-ID": request_id},
            )
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(HTTPException)
async def handle_http(request, exc):
    detail = (
        exc.detail if isinstance(exc.detail, dict) else {"code": "HTTP_ERROR", "message": str(exc.detail)}
    )
    return JSONResponse({"error": detail}, status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def handle_validation(request, exc):
    details = [{"field": ".".join(map(str, entry["loc"])), "message": entry["msg"]} for entry in exc.errors()]
    return JSONResponse(
        {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Check the highlighted information.",
                "details": details,
            }
        },
        status_code=422,
    )


@app.exception_handler(PyMongoError)
@app.exception_handler(RedisError)
async def handle_storage(request, exc):
    logger.warning(
        "Storage request failed request_id=%s error=%s", request.state.request_id, type(exc).__name__
    )
    return JSONResponse(
        {"error": {"code": "STORAGE_UNAVAILABLE", "message": "Please retry shortly."}}, status_code=503
    )


@app.get("/health/live")
async def live():
    return {"status": "ok"}


@app.get("/health/ready")
async def ready(request: Request):
    hello = await request.app.state.db.client.admin.command("hello")
    if not hello.get("setName") or not hello.get("isWritablePrimary"):
        raise HTTPException(503, detail="MongoDB replica set is unavailable.")
    await request.app.state.redis.ping()
    return {"status": "ready"}


@app.websocket("/api/v1/public/venues/{venue_id}/events")
async def public_events(socket: WebSocket, venue_id: str):
    if socket.headers.get("origin") not in {None, settings().public_origin}:
        await socket.close(code=1008)
        return
    try:
        venue = await catalog.public_venue(socket.app.state.db, venue_id)
    except HTTPException:
        await socket.close(code=1008)
        return
    channel = f"sportiva:availability:{venue['tenant_id']}:{venue_id}"
    await socket.accept()
    async with socket.app.state.redis.pubsub() as pubsub:
        await pubsub.subscribe(channel)
        try:
            while True:
                try:
                    message = await asyncio.wait_for(socket.receive(), timeout=1)
                    if message["type"] == "websocket.disconnect":
                        return
                except TimeoutError:
                    pass
                event = await pubsub.get_message(ignore_subscribe_messages=True, timeout=0.1)
                if event:
                    await socket.send_json({"type": "availability.changed"})
        except WebSocketDisconnect:
            return
