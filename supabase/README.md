# Migración Firestore → Supabase (solo estructura)

Este directorio contiene el **esquema de la base de datos** del CRM traducido de
Firebase/Firestore a PostgreSQL (Supabase autoalojado). Por ahora es **solo la
estructura**: el código de la app sigue usando Firebase. El siguiente paso
(reescribir la capa de datos) está pendiente — ver "Qué falta".

## Aplicar el esquema

En tu Supabase autoalojado, cualquiera de las dos opciones:

- **Studio → SQL Editor**: pegar el contenido de [`schema.sql`](./schema.sql) y ejecutar.
- **psql**:
  ```bash
  psql "postgresql://postgres:<password>@<host>:5432/postgres" -f supabase/schema.sql
  ```

El script es idempotente (`create ... if not exists`): se puede ejecutar varias veces.

## Correspondencia colección → tabla

| Firestore (colección) | Postgres (tabla) | Notas |
|---|---|---|
| `crm_pipelines` | `crm_pipelines` | El `id` del doc (slug) pasa a ser la PK. El pipeline por defecto `deinsa` **no** se almacena (la app lo añade como constante). |
| `crm_negociaciones` + `crm_alianzas` | `crm_cards` | Unificadas en una tabla con columna `board_type` (`negociaciones` \| `alianzas`). |
| `usuarios` | `usuarios` | `password` sigue siendo hash bcrypt. `usuario` con índice único. |
| `intentos_login` | `intentos_login` | El `id` del doc (huella `ip-dispositivo`) pasa a ser la PK. |
| `logs_auditoria` | `logs_auditoria` | Campos conocidos como columnas; extra en `datos` (JSONB). |

### Mapeo de campos (camelCase Firestore → snake_case Postgres)

En Postgres se usa `snake_case` (convención del motor). La correspondencia de la
tarjeta (`CardItem` de [`lib/types.ts`](../lib/types.ts)):

| Documento Firestore | Columna `crm_cards` |
|---|---|
| `columnId` | `column_id` |
| `createdAt` | `created_at` |
| `pipelineId` | `pipeline_id` |
| `comments[]` | `comments` (JSONB) |
| `contacts[]` | `contacts` (JSONB) |
| `contact` (heredado) | `contact` (JSONB) |
| `name`, `status` | `name`, `status` |

`comments` y `contacts` se guardan como **JSONB** para conservar exactamente la
forma de los tipos `Comment[]` y `Contact[]`, sin normalizarlos en tablas aparte.

## Decisiones de diseño

- **`pipeline_id` anulable y sin FOREIGN KEY.** En Firestore el pipeline por
  defecto no existía como documento y las tarjetas antiguas no traían
  `pipelineId`. `NULL` = pipeline por defecto, igual que antes. Además, el borrado
  de un pipeline elimina primero el pipeline y después sus tarjetas; una FK con
  `RESTRICT` rompería ese orden. Se deja sin FK para no alterar el comportamiento.
- **RLS activado sin políticas.** La app accede desde el servidor con la
  `SERVICE_ROLE` key (ignora RLS). Sin políticas públicas, las claves anon/public
  quedan bloqueadas por defecto — el equivalente seguro a unas reglas de Firestore
  que impiden el acceso directo del cliente.

## Variables de entorno

Se añadieron en `.env` (vacías, **las rellenas tú**):

```
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
```

> Nota: `SUPABASE_SERVICE_ROLE_KEY` es una credencial de administrador que ignora
> RLS. Úsala **solo en el servidor**; nunca con prefijo `NEXT_PUBLIC_` ni en el
> cliente. `.env` ya está en `.gitignore`.

## Qué falta (siguiente paso, aún no hecho)

Esto es solo la estructura. Para que la app use Supabase hay que:

1. Instalar el cliente: `npm install @supabase/supabase-js`.
2. Crear `lib/supabase-admin.ts` (equivalente a `lib/firebase-admin.ts`).
3. Reescribir la capa de datos — está concentrada en:
   - [`lib/server/board.ts`](../lib/server/board.ts) (tarjetas)
   - [`lib/server/pipelines.ts`](../lib/server/pipelines.ts) (pipelines)
   - [`app/api/login/route.ts`](../app/api/login/route.ts) y
     [`app/api/usuarios/route.ts`](../app/api/usuarios/route.ts) (usuarios, intentos, auditoría)
4. Migrar los datos existentes de Firestore a las tablas (script de carga).

Avísame cuando quieras que haga este paso.
