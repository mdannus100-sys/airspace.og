# Production image: slim base, non-root user, no build tools at runtime.
FROM python:3.13-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY alembic.ini .
COPY alembic ./alembic
COPY app ./app

RUN useradd --system --uid 10001 --home-dir /app airspace && chown -R airspace /app
USER airspace

EXPOSE 8000
# Migrations run as a separate release step with ASO_MIGRATION_DATABASE_URL:
#   docker run --rm -e ASO_... image python -m alembic upgrade head
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--no-server-header"]
