-- ============================================================================
--  DEINSA CRM — Esquema de base de datos (migración Firestore -> Supabase)
-- ============================================================================
--
--  Este archivo reproduce en PostgreSQL (Supabase autoalojado) la estructura
--  de las colecciones que hoy viven en Firebase/Firestore.
--
--  COLECCIONES FIRESTORE  ->  TABLAS POSTGRES
--  ------------------------------------------------------------------
--    crm_pipelines       ->  crm_pipelines
--    crm_negociaciones   ->  crm_negociaciones
--    crm_alianzas        ->  crm_alianzas
--    usuarios            ->  usuarios
--    intentos_login      ->  intentos_login
--    logs_auditoria      ->  logs_auditoria
--
--  DECISIONES DE DISEÑO (ver supabase/README.md para el detalle):
--   * Una tabla por tablero (crm_negociaciones y crm_alianzas), igual que las
--     colecciones de Firebase. El id es text (como los ids de Firestore).
--   * `comments` y `contacts` se guardan como JSONB: conservan exactamente la
--     forma del documento Firestore y los tipos de lib/types.ts (Comment[],
--     Contact[]) sin tener que normalizar ni reescribir toda la app.
--   * No hay pipeline "por defecto" hardcodeado: TODOS los pipelines (incluido
--     "Deinsa Global") son filas normales en crm_pipelines. `pipeline_id` en
--     las tarjetas es el id de su pipeline. Se deja anulable y SIN FOREIGN KEY
--     para no romper el orden de borrado (primero el pipeline, luego sus
--     tarjetas) que usa deletePipeline.
--
--  CÓMO APLICARLO (Supabase autoalojado):
--   A) Studio -> SQL Editor: pegar este archivo y ejecutar, o
--   B) psql:  psql "postgresql://postgres:<password>@<host>:5432/postgres" -f supabase/schema.sql
--
--  Es idempotente: se puede ejecutar varias veces sin error.
-- ============================================================================

-- gen_random_uuid() (equivalente al id autogenerado de Firestore)
create extension if not exists pgcrypto;


-- ----------------------------------------------------------------------------
--  crm_pipelines   (colección Firestore: crm_pipelines)
--    id del documento = slug generado del nombre (ver lib/pipeline.ts)
-- ----------------------------------------------------------------------------
create table if not exists public.crm_pipelines (
  id          text        primary key,                 -- slug (= id del doc en Firestore)
  name        text        not null,
  created_at  timestamptz not null default now(),       -- createdAt (ISO string en Firestore)
  created_by  text,                                      -- createdBy
  updated_at  timestamptz,                               -- updatedAt
  updated_by  text                                       -- updatedBy
);

comment on table public.crm_pipelines is
  'Pipelines del CRM. Todos viven aquí (incluido "Deinsa Global"); no hay default hardcodeado en la app.';


-- ----------------------------------------------------------------------------
--  crm_negociaciones / crm_alianzas   (una tabla por tablero, como en Firebase)
--    Documento de tarjeta (lib/types.ts -> CardItem). Misma estructura en ambas.
-- ----------------------------------------------------------------------------
create table if not exists public.crm_negociaciones (
  id           text        primary key default gen_random_uuid()::text,  -- id (como el id del doc en Firestore)
  name         text        not null default '',
  column_id    text        not null default '',                     -- columnId (ver BOARD_COLUMNS)
  created_at   timestamptz not null default now(),                   -- createdAt (ISO string en Firestore)
  updated_at   timestamptz,                                          -- concurrencia optimista (QA 1.3). NULL en tarjetas previas a la migración 0001.
  position     integer,                                              -- orden dentro de la columna (QA 5.8). NULL => al final. Backfill en migración 0002.
  comments     jsonb       not null default '[]'::jsonb,             -- Comment[]  { id, text, createdAt }
  contacts     jsonb       not null default '[]'::jsonb,             -- Contact[]  { name, role, email, countryCode, phone }
  contact      jsonb,                                                -- contacto único heredado (pre RF-01b); se conserva para lectura
  status       text,                                                 -- NegotiationStatus: pausada | activa | muyActiva (NULL permitido)
  pipeline_id  text                                                  -- pipelineId (id del pipeline en crm_pipelines)
);

create table if not exists public.crm_alianzas (
  id           text        primary key default gen_random_uuid()::text,
  name         text        not null default '',
  column_id    text        not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz,                                          -- concurrencia optimista (QA 1.3). NULL en tarjetas previas a la migración 0001.
  position     integer,                                              -- orden dentro de la columna (QA 5.8). NULL => al final. Backfill en migración 0002.
  comments     jsonb       not null default '[]'::jsonb,
  contacts     jsonb       not null default '[]'::jsonb,
  contact      jsonb,
  status       text,
  pipeline_id  text
);

-- Borrado masivo de tarjetas al eliminar un pipeline (deletePipelineCards).
create index if not exists idx_negociaciones_pipeline on public.crm_negociaciones (pipeline_id);
create index if not exists idx_alianzas_pipeline      on public.crm_alianzas (pipeline_id);


-- ----------------------------------------------------------------------------
--  usuarios   (colección Firestore: usuarios)
-- ----------------------------------------------------------------------------
create table if not exists public.usuarios (
  id              uuid        primary key default gen_random_uuid(),  -- id del doc
  usuario         text        not null unique,                        -- nombre de usuario (la app ya exige unicidad)
  password        text        not null,                               -- hash bcrypt
  rol             text        not null default 'visualizador'
                              check (rol in ('administrador', 'usuario', 'visualizador')),
  creado_por      text,                                               -- creadoPor
  fecha_creacion  timestamptz not null default now()                  -- fechaCreacion (ISO string en Firestore)
);

comment on table public.usuarios is
  'Usuarios del CRM. password es un hash bcrypt (nunca texto plano). Todo acceso se valida aquí; ya no hay cuenta maestra quemada.';


-- ----------------------------------------------------------------------------
--  intentos_login   (colección Firestore: intentos_login)
--    id del documento = huella digital "ip-dispositivo" saneada
-- ----------------------------------------------------------------------------
create table if not exists public.intentos_login (
  id               text    primary key,                 -- huellaDigital (= id del doc)
  intentos         integer not null default 0,
  bloqueado_hasta  bigint  not null default 0           -- bloqueadoHasta (epoch en milisegundos, como Date.now())
);

comment on table public.intentos_login is
  'Control de fuerza bruta por huella ip-dispositivo. bloqueado_hasta es epoch en ms (Date.now()).';


-- ----------------------------------------------------------------------------
--  logs_auditoria   (colección Firestore: logs_auditoria)
--    Documentos heterogéneos según `evento`. Se guardan los campos conocidos
--    como columnas anulables y el resto (futuros eventos) en `datos` (JSONB).
-- ----------------------------------------------------------------------------
create table if not exists public.logs_auditoria (
  id                    uuid        primary key default gen_random_uuid(),
  evento                text        not null,            -- LOGIN_EXITOSO | INTENTO_FALLIDO | PIPELINE_ELIMINADO | ...
  fecha                 timestamptz not null default now(),
  ip                    text,
  dispositivo           text,
  usuario_ingresado     text,
  rol                   text,
  intento_numero        integer,
  usuario               text,
  pipeline_id           text,
  pipeline_nombre       text,
  tarjetas_eliminadas   integer,
  datos                 jsonb                             -- campos adicionales de eventos futuros
);

comment on table public.logs_auditoria is
  'Bitácora de auditoría (logins, eventos sobre pipelines, etc.). Columnas anulables por tipo de evento.';

create index if not exists logs_auditoria_fecha_idx  on public.logs_auditoria (fecha desc);
create index if not exists logs_auditoria_evento_idx on public.logs_auditoria (evento);


-- ============================================================================
--  SEGURIDAD (RLS)
-- ----------------------------------------------------------------------------
--  La app accede SIEMPRE desde el servidor con la SERVICE_ROLE key, que
--  ignora RLS. Activamos RLS sin políticas públicas: así las claves anon/
--  public NO pueden leer ni escribir nada (denegado por defecto). Es el
--  equivalente seguro a unas reglas de Firestore que bloquean el acceso
--  directo del cliente.
-- ============================================================================
alter table public.crm_pipelines   enable row level security;
alter table public.crm_negociaciones enable row level security;
alter table public.crm_alianzas      enable row level security;
alter table public.usuarios        enable row level security;
alter table public.intentos_login  enable row level security;
alter table public.logs_auditoria  enable row level security;

-- (Intencionadamente SIN políticas: solo service_role accede. Si en el futuro
--  se usa la clave anon desde el cliente, habrá que crear políticas explícitas.)
