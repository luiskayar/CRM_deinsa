-- ============================================================================
--  Migración de datos: pipelines (Firestore crm_pipelines -> Supabase)
-- ----------------------------------------------------------------------------
--  Ya NO hay pipeline por defecto hardcodeado en la app: "Deinsa Global"
--  ahora es una fila normal en la tabla, como cualquier otro pipeline.
--
--  El `id` es el mismo slug que usaba Firestore como id del documento.
--  `created_at` se trae tal cual de Firebase (campo createdAt).
--
--  El pipeline de aterrizaje de la app (/, /negociaciones, /alianzas) es el
--  MÁS ANTIGUO por created_at. Por eso "Deinsa Global" lleva una fecha
--  temprana: así sigue siendo el que se abre por defecto, igual que antes.
-- ============================================================================

insert into public.crm_pipelines (id, name, created_at)
values
  ('deinsa',           'Deinsa Global',    '2020-01-01T00:00:00.000Z'),
  ('la-plaza-digital', 'La Plaza Digital', '2026-10-27T21:03:24.426Z')
on conflict (id) do nothing;

-- Comprobar:
-- select id, name, created_at from public.crm_pipelines order by created_at;
