-- ============================================================================
--  0001 — Control de concurrencia optimista para tarjetas (updated_at)
-- ----------------------------------------------------------------------------
--  Corrige la pérdida de datos por edición simultánea (QA 1.3): dos personas
--  abren la misma tarjeta, una guarda y la otra (con la vista vieja) sobrescribe
--  sin aviso. Con `updated_at`, el cliente reenvía la marca que vio al cargar y
--  el servidor responde 409 si no coincide (ver lib/server/board.ts -> updateCard).
--
--  ADITIVA Y SEGURA PARA EL PIPELINE `deinsa`:
--   * Se agrega una columna NUEVA, anulable y SIN default. Postgres NO reescribe
--     la tabla ni toca las filas existentes: quedan con updated_at = NULL.
--   * NO hay UPDATE sobre filas existentes. Ningún dato comercial se altera.
--   * Las tarjetas sin updated_at (anteriores a esta migración) no exigen
--     coincidencia hasta su primera edición; la app escribe updated_at en cada
--     inserción/actualización a partir de ahora (addCard, bulkAddCards, updateCard).
--
--  Idempotente (`if not exists`). Reversible (ver bloque "ROLLBACK" al final).
--
--  Aplicar (Supabase autoalojado):
--    Studio -> SQL Editor: pegar y ejecutar, o
--    psql "postgresql://postgres:<password>@<host>:5432/postgres" \
--         -f supabase/migrations/0001_card_version.sql
-- ============================================================================

alter table public.crm_negociaciones
  add column if not exists updated_at timestamptz;

alter table public.crm_alianzas
  add column if not exists updated_at timestamptz;

comment on column public.crm_negociaciones.updated_at is
  'Marca de última modificación (concurrencia optimista). NULL en tarjetas previas a la migración.';
comment on column public.crm_alianzas.updated_at is
  'Marca de última modificación (concurrencia optimista). NULL en tarjetas previas a la migración.';

-- ----------------------------------------------------------------------------
--  ROLLBACK (ejecutar manualmente si hace falta revertir):
--
--    alter table public.crm_negociaciones drop column if exists updated_at;
--    alter table public.crm_alianzas      drop column if exists updated_at;
-- ----------------------------------------------------------------------------
