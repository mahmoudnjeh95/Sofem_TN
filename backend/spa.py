"""Serve the built React app (frontend/app) at /app with a single-page-app fallback."""
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles

_NO_CACHE = {"Cache-Control": "no-cache, no-store, must-revalidate"}
_IMMUTABLE = {"Cache-Control": "public, max-age=31536000, immutable"}


class _ImmutableAssets(StaticFiles):
    """Vite emits content-hashed file names, so assets can be cached forever."""

    def file_response(self, *args, **kwargs):
        resp = super().file_response(*args, **kwargs)
        resp.headers.update(_IMMUTABLE)
        return resp


def register_spa(app: FastAPI, dist: Path, prefix: str = "/app") -> None:
    dist = Path(dist)
    index = dist / "index.html"

    if (dist / "assets").is_dir():
        app.mount(f"{prefix}/assets", _ImmutableAssets(directory=str(dist / "assets")), name="app-assets")

    def _index() -> Response:
        if not index.is_file():
            return HTMLResponse(
                "<p>Frontend not built. Run <code>npm run build</code> in frontend-v2.</p>",
                status_code=503,
            )
        return FileResponse(str(index), headers=_NO_CACHE)

    @app.get(prefix, include_in_schema=False)
    @app.get(prefix + "/", include_in_schema=False)
    def spa_root():
        return _index()

    @app.get(prefix + "/{path:path}", include_in_schema=False)
    def spa_fallback(path: str):
        # Real files at the dist root (favicon, icons); anything else is a client-side route.
        try:
            candidate = (dist / path).resolve()
            candidate.relative_to(dist.resolve())
        except (ValueError, OSError):
            return _index()
        if path and candidate.is_file():
            if path == "sw.js":
                # The service worker must never be cached, or a deploy would not reach installed apps.
                return FileResponse(str(candidate), media_type="text/javascript",
                                    headers={**_NO_CACHE, "Service-Worker-Allowed": prefix + "/"})
            if candidate.suffix == ".webmanifest":
                return FileResponse(str(candidate), media_type="application/manifest+json", headers=_NO_CACHE)
            return FileResponse(str(candidate))
        return _index()
