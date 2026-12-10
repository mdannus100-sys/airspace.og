# Production image: slim base, non-root user, no build tools at runtime.
FROM python:3.13-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY alembic.ini .
COPY alembic ./alembic
COPY app ./app
COPY start.sh .
RUN sed -i 's/\r$//' start.sh && chmod 0555 start.sh

RUN useradd --system --uid 10001 --home-dir /app airspace && chown -R airspace /app
USER airspace

EXPOSE 8000
# start.sh migrates, seeds (only if empty) and serves on $PORT. Where a release step exists, run
# `python -m alembic upgrade head` there with ASO_MIGRATION_DATABASE_URL and override CMD with uvicorn.
CMD ["./start.sh"]
