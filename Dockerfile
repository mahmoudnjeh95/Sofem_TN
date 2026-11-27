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

RUN apt-get update \
	&& apt-get install -y --no-install-recommends postgresql-client \
	&& rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY frontend/ ../frontend/
COPY --from=web /frontend/app ../frontend/app
COPY sql/ ../sql/

EXPOSE 8000

CMD ["sh", "-c", "python -m uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
