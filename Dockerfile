# Stage 1: build the React frontend (frontend-v2 -> /frontend/app)
FROM node:22-slim AS web
WORKDIR /web
COPY frontend-v2/package.json frontend-v2/package-lock.json ./
RUN npm ci
COPY frontend-v2/ ./
RUN npm run build

# Stage 2: API + static frontends
FROM python:3.11-slim

WORKDIR /app/backend

# PostgreSQL 17 client from the official PGDG repository: pg_dump must be at least the
# server's version (Debian's default client is older and refuses newer servers).
# tzdata: Africa/Tunis time zone (APP_TIMEZONE).
RUN apt-get update \
	&& apt-get install -y --no-install-recommends curl ca-certificates gnupg tzdata \
	&& install -d /usr/share/postgresql-common/pgdg \
	&& curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
	&& . /etc/os-release \
	&& echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
	&& apt-get update \
	&& apt-get install -y --no-install-recommends postgresql-client-17 \
	&& rm -rf /var/lib/apt/lists/*
ENV TZ=Africa/Tunis

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY frontend/ ../frontend/
COPY --from=web /frontend/app ../frontend/app
COPY sql/ ../sql/

EXPOSE 8000

# Run as an unprivileged user
RUN useradd --system --uid 10001 --home /app sofem && chown -R sofem /app
USER sofem

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
	CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:' + __import__('os').environ.get('PORT','8000') + '/api/health', timeout=8).status == 200 else 1)"

CMD ["sh", "-c", "python -m uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
