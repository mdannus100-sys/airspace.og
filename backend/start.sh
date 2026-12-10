#!/bin/sh
# Container entrypoint for single-instance hosts without a separate release step (e.g. Render's
# free plan): apply migrations, seed the fictional schedule if the database is empty, then serve.
set -eu
python -m alembic upgrade head
python -m app.seed
exec uvicorn app.main:create_app --factory --host 0.0.0.0 --port "${PORT:-8000}" \
  --proxy-headers --forwarded-allow-ips '*' --no-server-header
