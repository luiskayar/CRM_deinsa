# Despliegue y endurecimiento (QA Fase 6)

Esta carpeta contiene configuración de infraestructura **para aplicar a mano** en
el servidor. No forma parte del build de la app.

## `nginx-crm.conf`

Fragmento de referencia para el `server` de `https://crm.delphos.deinsa.com:8443`.
Añade (QA 6.1–6.3):

- Cabeceras de seguridad: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- `Content-Security-Policy` que permite los dominios de **Zadarma** (softphone) y
  **Google Fonts**. Es una CSP funcional de línea base (usa `'unsafe-inline'` por
  el bootstrap de Next y el widget de Zadarma).
- **Límite de tasa** en `/api/*` (10 req/s por IP, ráfaga 20) devolviendo 429.
- Preserva `Host`/`X-Forwarded-Host` (necesario para el punto de más abajo).

### Pasos
1. Copia `limit_req_zone` al contexto `http { }`.
2. Copia las cabeceras y los `location` dentro de tu `server { }` (ajusta el
   upstream al host/puerto reales de Next).
3. `nginx -t` y luego `systemctl reload nginx`.
4. **Prueba el softphone**: abre el CRM, haz login y realiza una llamada. Si el
   teléfono no carga, mira la consola del navegador: indicará qué dominio bloqueó
   la CSP y lo añades a la directiva correspondiente en `nginx-crm.conf`.

## Cookie de sesión (QA 6.2)

Ya está correcta en la app (`app/api/login/route.ts`): `HttpOnly`, `Secure`
(en producción) y `SameSite=Strict`. No hay que hacer nada; el `proxy_cookie_flags`
del `.conf` queda comentado como opción redundante.

## Verificación de `Origin` en la API (opcional, va con esto)

En la Fase 2 se añadió una comprobación de `Origin` contra el host propio para la
API de escritura, **desactivada por defecto** para no arriesgar romper producción
antes de confirmar que nginx preserva `Host`. El `nginx-crm.conf` de aquí **sí**
preserva `Host` y `X-Forwarded-Host`, así que, una vez aplicado y probado, puedes
activarla:

```
# en el entorno de la app (.env del servidor)
CRM_ENFORCE_ORIGIN=1
```

Con esto, una petición de escritura a `/api/*` cuyo `Origin` no coincida con el
dominio propio recibe 403 (defensa extra anti-CSRF, además del `Content-Type:
application/json` que ya se exige). Pruébalo haciendo una edición normal en el CRM
tras activarlo; si todo guarda bien, queda.

## Migraciones de base de datos (opcionales, NO aplicadas)

El código funciona sin tocar la base. Estas migraciones son **aditivas y seguras
para el pipeline `deinsa`** y solo activan funciones extra:

- `supabase/migrations/0001_card_version.sql` → activa el control de concurrencia
  (aviso "modificada por otra persona", QA 1.3).
- `supabase/migrations/0002_position.sql` → agrega `position` para poder reordenar
  tarjetas de forma persistente (QA 5.8). El orden ya es estable sin ella.

Aplícalas desde Supabase Studio (SQL Editor) pegando el archivo, o con `psql`.
Tras aplicarlas, reinicia la app para que detecte las columnas nuevas.
