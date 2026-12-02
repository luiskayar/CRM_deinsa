/**
 * Auditoría de SOLO LECTURA (QA Fase 2).
 *
 * Lista las tarjetas con `status`, `column_id` o `name` inválidos en TODOS los
 * pipelines y tableros, para revisarlas a mano. NO corrige ni escribe nada.
 *
 * Cómo ejecutarlo (necesita SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY; las lee
 * del entorno o del archivo .env en la raíz del proyecto):
 *
 *     npx tsx scripts/audit-invalid-cards.ts
 *
 * (No altera la base: solo hace SELECT.)
 */

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

// Carga mínima de .env si las variables no están ya en el entorno.
function loadEnvFallback() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const content = readFileSync(".env", "utf8");
    for (const line of content.split("\n")) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match) continue;
      const key = match[1];
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    // Sin .env: se asume que las variables ya vienen del entorno.
  }
}

loadEnvFallback();

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno/.env.");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Debe coincidir con lib/constants.ts (BOARD_COLUMNS) y los estados válidos.
const VALID_COLUMNS: Record<string, Set<string>> = {
  crm_negociaciones: new Set([
    "identificacion",
    "primeros_contactos",
    "reunion_agendada",
    "seguimiento",
    "venta",
    "rechazo",
  ]),
  crm_alianzas: new Set([
    "identificacion",
    "reunion_agendada",
    "seguimiento",
    "aliados",
    "rechazo",
  ]),
};
const VALID_STATUS = new Set(["pausada", "activa", "muyActiva"]);

type Row = {
  id: string;
  pipeline_id: string | null;
  name: string | null;
  column_id: string | null;
  status: string | null;
};

const PAGE_SIZE = 1000;

async function fetchAll(table: string): Promise<Row[]> {
  const all: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select("id, pipeline_id, name, column_id, status")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data as Row[]) ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

async function auditTable(table: string) {
  const validColumns = VALID_COLUMNS[table];
  const rows = await fetchAll(table);

  const problems = rows.flatMap((row) => {
    const issues: string[] = [];
    if (!row.name || !row.name.trim()) issues.push("nombre vacío");
    if (!row.column_id || !validColumns.has(row.column_id)) {
      issues.push(`columna inválida: "${row.column_id ?? ""}"`);
    }
    if (row.status !== null && !VALID_STATUS.has(row.status)) {
      issues.push(`estado inválido: "${row.status}"`);
    }
    return issues.length
      ? [{ id: row.id, pipeline: row.pipeline_id ?? "(sin pipeline)", issues }]
      : [];
  });

  console.log(`\n=== ${table} === (${rows.length} tarjetas, ${problems.length} con problemas)`);
  for (const p of problems) {
    console.log(`  [${p.pipeline}] ${p.id} -> ${p.issues.join("; ")}`);
  }
}

async function main() {
  console.log("Auditoría de tarjetas inválidas (solo lectura). No se modifica nada.");
  for (const table of Object.keys(VALID_COLUMNS)) {
    await auditTable(table);
  }
  console.log("\nListo. Revisa los registros listados a mano antes de decidir qué hacer.");
}

main().catch((err) => {
  console.error("Error durante la auditoría:", err);
  process.exit(1);
});
