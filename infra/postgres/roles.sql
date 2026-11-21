-- Least-privilege roles (run once by the database owner).
--   airspace_migrator : owns the schema; used ONLY by Alembic migrations and seeding (release step)
--   airspace_app      : runtime API role; data access only (no DDL, no TRUNCATE, no role management)
-- Replace the passwords with values from your secret manager in every non-local environment.

CREATE ROLE airspace_migrator LOGIN PASSWORD 'local-migrator-password';
CREATE ROLE airspace_app LOGIN PASSWORD 'local-app-password';

GRANT CONNECT ON DATABASE airspace TO airspace_migrator, airspace_app;
CREATE SCHEMA IF NOT EXISTS public AUTHORIZATION airspace_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO airspace_migrator;
GRANT USAGE ON SCHEMA public TO airspace_app;

-- Every table/sequence the migrator creates is automatically usable (but not alterable) by the app.
ALTER DEFAULT PRIVILEGES FOR ROLE airspace_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO airspace_app;
ALTER DEFAULT PRIVILEGES FOR ROLE airspace_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO airspace_app;

-- Reference data is read-only for the application.
-- (Applied after the first migration; see docs/SECURITY.md)
-- REVOKE INSERT, UPDATE, DELETE ON airports, aircraft_types FROM airspace_app;
