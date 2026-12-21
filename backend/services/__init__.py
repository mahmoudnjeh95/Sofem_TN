"""Business logic that is not an HTTP route.

Route modules (``routes/``) parse the request, check access and shape the response; what they *do* lives here, so it can be
reused by other routes, jobs and tests without importing a router. Services never import a router, ``Request`` or ``main`` (they may raise ``HTTPException``, the app's error type); a route module may re-export a service name so older imports keep working.
"""
