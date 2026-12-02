-- ============================================================================
--  0002 — Orden persistente de tarjetas (position)
-- ----------------------------------------------------------------------------
--  Da a cada tarjeta un `position` para poder fijar y persistir el orden dentro
--  de su columna (QA 5.8). El código ordena por (position, created_at, id); el
--  tiebreaker por id ya hace el orden ESTABLE entre cargas aunque esta columna
--  no exista, así que esta migración es opcional para la estabilidad y necesaria
--  solo para reordenar manualmente en el futuro.
--
--  SEGURA PARA EL PIPELINE `deinsa`:
--   * Agrega una columna NUEVA, anulable, sin default (no reescribe la tabla).
--   * El backfill SOLO AGREGA un valor donde position es NULL, según el orden
--     actual (created_at, id) por pipeline. No altera ningún otro dato ni cambia
--     el orden existente.
--
--  Idempotente (`if not exists`; el backfill solo toca filas con position NULL).
--  Reversible (ver "ROLLBACK" al final).
--
--  Aplicar (Supabase autoalojado):
--    Studio -> SQL Editor: pegar y ejecutar, o
--    psql "postgresql://postgres:<password>@<host>:5432/postgres" \
--         -f supabase/migrations/0002_position.sql
-- ============================================================================

alter table public.crm_negociaciones add column if not exists position integer;
alter table public.crm_alianzas      add column if not exists position integer;

-- Backfill según el orden actual (created_at, id), numerado por pipeline.
with ordered as (
  select id, row_number() over (partition by pipeline_id order by created_at, id) as rn
  from public.crm_negociaciones
)
update public.crm_negociaciones c
set position = ordered.rn
from ordered
where c.id = ordered.id and c.position is null;

with ordered as (
  select id, row_number() over (partition by pipeline_id order by created_at, id) as rn
  from public.crm_alianzas
)
update public.crm_alianzas c
set position = ordered.rn
from ordered
where c.id = ordered.id and c.position is null;

create index if not exists idx_negociaciones_pipeline_position
  on public.crm_negociaciones (pipeline_id, position);
create index if not exists idx_alianzas_pipeline_position
  on public.crm_alianzas (pipeline_id, position);

comment on column public.crm_negociaciones.position is
  'Orden dentro de la columna (QA 5.8). NULL => va al final (ordenado por created_at, id).';
comment on column public.crm_alianzas.position is
  'Orden dentro de la columna (QA 5.8). NULL => va al final (ordenado por created_at, id).';

-- ----------------------------------------------------------------------------
--  ROLLBACK (ejecutar manualmente si hace falta revertir):
--
--    drop index if exists public.idx_negociaciones_pipeline_position;
--    drop index if exists public.idx_alianzas_pipeline_position;
--    alter table public.crm_negociaciones drop column if exists position;
--    alter table public.crm_alianzas      drop column if exists position;
-- ----------------------------------------------------------------------------
