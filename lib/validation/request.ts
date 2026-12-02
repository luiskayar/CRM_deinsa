// Defensa básica contra CSRF en métodos de escritura (QA 2.10).
export type RequestCheck = { ok: true } | { ok: false; status: number; error: string };

// 1) Content-Type debe ser application/json. Un formulario cross-site NO puede
//    fijar ese header sin disparar un preflight CORS (que el servidor no
//    permite), así que esto bloquea el CSRF por formulario con text/plain. La
//    app siempre envía application/json en sus escrituras, así que no rompe nada.
//
// 2) Comprobación de Origin contra el host propio. Se deja OPT-IN
//    (CRM_ENFORCE_ORIGIN=1) porque, detrás de nginx, el Host que ve Next puede
//    no coincidir con el dominio público según cómo esté configurado el proxy;
//    activarlo a ciegas podría rechazar escrituras legítimas. Se habilita junto
//    con la config de nginx de la Fase 6 (que preserva Host/X-Forwarded-Host).
export function checkWriteRequest(req: Request): RequestCheck {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return {
      ok: false,
      status: 415,
      error: "El tipo de contenido debe ser application/json.",
    };
  }

  if (process.env.CRM_ENFORCE_ORIGIN === "1") {
    const origin = req.headers.get("origin");
    if (origin) {
      let originHost: string;
      try {
        originHost = new URL(origin).host;
      } catch {
        return { ok: false, status: 403, error: "Origen inválido." };
      }
      const host =
        req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
      if (host && originHost !== host) {
        return { ok: false, status: 403, error: "Origen no permitido." };
      }
    }
  }

  return { ok: true };
}
