-- Systivex local-dev PostgreSQL bootstrap (D51).
--
-- Ensures the control-plane database/role match
-- backend/src/main/resources/application.example.properties:
--   spring.datasource.url=jdbc:postgresql://localhost:5432/systivex
--   spring.datasource.username=systivex_app
--
-- The postgres image entrypoint already creates the database named by
-- POSTGRES_DB (systivex) owned by POSTGRES_USER (systivex_app) before running
-- scripts in /docker-entrypoint-initdb.d/, so every statement below is
-- idempotent and safe on re-runs against an existing volume.
--
-- No password is set here: the role password always comes from the
-- SYSTIVEX_DB_PASSWORD environment variable (see root .env.example).

-- Ensure the application role exists (no-op when the entrypoint created it).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'systivex_app') THEN
        CREATE ROLE systivex_app LOGIN;
    END IF;
END
$$;

-- Ensure systivex_app owns the control-plane database (Flyway needs this).
ALTER DATABASE systivex OWNER TO systivex_app;

GRANT ALL PRIVILEGES ON DATABASE systivex TO systivex_app;
