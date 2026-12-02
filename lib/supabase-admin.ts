import { createClient, SupabaseClient } from "@supabase/supabase-js";

// Cliente de Supabase para el SERVIDOR. Usa la SERVICE_ROLE key, que ignora
// RLS: por eso NUNCA debe usarse en el cliente ni exponerse con NEXT_PUBLIC_.
// Reemplaza a lib/firebase-admin.ts (adminDb) como único acceso a la BD.
//
// Se inicializa de forma perezosa (en el primer uso) para no romper el
// `next build` si las variables de entorno aún no están disponibles en tiempo
// de compilación.

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (client) return client;

  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno (.env)."
    );
  }

  client = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return client;
}

// Proxy: difiere la creación del cliente hasta que se accede a un método
// (p. ej. supabaseAdmin.from(...)), no al importar el módulo.
export const supabaseAdmin: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop, receiver) {
    const real = getClient();
    const value = Reflect.get(real, prop, receiver);
    return typeof value === "function" ? value.bind(real) : value;
  },
});
