-- ============================================================================
--  Crear usuarios del CRM en Supabase
-- ----------------------------------------------------------------------------
--  La columna `password` guarda un HASH bcrypt (la app usa bcrypt.compare).
--  crypt(..., gen_salt('bf', 10)) genera un hash bcrypt compatible (coste 10,
--  igual que bcrypt.hash(password, 10) en el código).
--
--  Requiere la extensión pgcrypto (ya se crea en schema.sql).
--
--  Roles válidos: 'administrador' | 'usuario' | 'visualizador'
--  `usuario` es único. `id` y `fecha_creacion` se generan solos.
-- ============================================================================

insert into public.usuarios (usuario, password, rol, creado_por)
values
  ('Diego Prueba', crypt('12345',    gen_salt('bf', 10)), 'visualizador',  'supervisor'),
  ('Super',        crypt('12345',    gen_salt('bf', 10)), 'usuario',       'supervisor'),
  ('admin',        crypt('admin123', gen_salt('bf', 10)), 'administrador', 'supervisor');

-- Comprobar (NO muestra las claves, solo el prefijo del hash):
-- select usuario, rol, left(password, 7) as hash_prefix, fecha_creacion
-- from public.usuarios order by fecha_creacion desc;

-- Cambiar la clave de un usuario existente:
-- update public.usuarios
--   set password = crypt('NuevaClave', gen_salt('bf', 10))
-- where usuario = 'admin';
