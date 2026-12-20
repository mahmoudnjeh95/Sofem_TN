"""gzip and Server-Timing are wired into the real app (checked on the middleware stack: no database needed)."""
import os
import sys

os.environ.setdefault("SECRET_KEY", "pytest-only-not-a-real-secret")
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))


def test_gzip_and_timing_middleware_registered():
    import main
    names = [m.cls.__name__ for m in main.app.user_middleware]
    assert "GZipMiddleware" in names
    assert "TimingMiddleware" in names
    # Added last = first in the list = outermost. RequestIdMiddleware is outermost (header only, never touches
    # the body); GZipMiddleware comes right after it and wraps every other middleware's response.
    assert names[0] == "RequestIdMiddleware"
    assert names[1] == "GZipMiddleware"
