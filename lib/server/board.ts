import { supabaseAdmin } from "@/lib/supabase-admin";
import { BOARD_COLLECTION, COUNTRY_CODES } from "@/lib/constants";
import { normalizeText } from "@/lib/search";
import { BoardType, CardItem } from "@/lib/types";

// Único punto de acceso a la BD (Supabase) para las tarjetas. Migrado desde
// Firestore manteniendo la misma estructura: una tabla por tablero
// (crm_negociaciones y crm_alianzas), igual que las colecciones de Firebase.
//
// Las tablas usan snake_case (convención Postgres); la app usa camelCase
// (CardItem). Estos helpers traducen en ambos sentidos para no tocar el resto
// del código ni el cliente.

// Tabla de Supabase que corresponde a cada tablero.
function boardTable(boardType: BoardType) {
  return BOARD_COLLECTION[boardType];
}

// Fila tal como la devuelven las tablas crm_negociaciones / crm_alianzas.
type CardRow = {
  id: string;
  pipeline_id: string | null;
  name: string;
  column_id: string;
  status: string | null;
  created_at: string;
  updated_at: string | null;
  comments: unknown;
  contacts: unknown;
  contact: unknown;
};

// Fila -> CardItem (snake_case -> camelCase).
function rowToCard(row: CardRow): CardItem {
  const card: CardItem = {
    id: row.id,
    name: row.name,
    columnId: row.column_id,
    createdAt: row.created_at,
    comments: Array.isArray(row.comments) ? row.comments : [],
    contacts: Array.isArray(row.contacts) ? row.contacts : [],
    pipelineId: row.pipeline_id ?? undefined,
  };
  if (row.status) card.status = row.status as CardItem["status"];
  if (row.contact) card.contact = row.contact as CardItem["contact"];
  if (row.updated_at) card.updatedAt = row.updated_at;
  return card;
}

// Traduce las claves camelCase del payload a columnas snake_case. LISTA BLANCA:
// solo estas claves son editables desde add/update. Se ignoran a propósito:
//   - id, pipelineId  -> no se pueden cambiar (evita la "tarjeta bloqueada").
//   - createdAt       -> lo fija el servidor/BD (default now()); el cliente no
//                        puede forjar fechas (QA 2.4). La carga masiva (import)
//                        sí conserva la fecha original, pero por su propia ruta
//                        (bulkAddCards), no por aquí.
//   - contact (único heredado) -> solo lectura; las escrituras usan contacts[].
const COLUMN_BY_FIELD: Record<string, string> = {
  name: "name",
  columnId: "column_id",
  comments: "comments",
  contacts: "contacts",
  status: "status",
};

function payloadToRow(payload: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    const column = COLUMN_BY_FIELD[key];
    if (!column) continue; // id, pipelineId u otras claves no editables
    row[column] = value;
  }
  return row;
}

// Filtro de pipeline: una tarjeta pertenece al pipeline indicado por su
// pipeline_id. No hay pipeline por defecto ni tarjetas sin pipeline.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyPipelineFilter<T extends { eq: (c: string, v: unknown) => any }>(
  query: T,
  pipelineId: string
) {
  return query.eq("pipeline_id", pipelineId);
}

// Supabase/PostgREST devuelve como máximo 1000 filas por consulta. Para traer
// TODO el pipeline (RF 1.2) paginamos con .range() hasta agotar las filas. El
// orden es estable (created_at, id) para que no se repita ni se salte ninguna
// fila entre páginas aunque varias compartan created_at (datos migrados).
const PAGE_SIZE = 1000;

export async function listCards(boardType: BoardType, pipelineId: string): Promise<CardItem[]> {
  // Orden: position (si existe la columna, QA 5.8), luego created_at, id. El
  // tiebreaker por id ya hace el orden estable entre cargas aunque no haya
  // position. Si la columna "position" no existe todavía, se reintenta sin ella.
  const withPosition = positionAvailable !== false;
  const all: CardRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabaseAdmin.from(boardTable(boardType)).select("*");
    if (withPosition) {
      query = query.order("position", { ascending: true, nullsFirst: false });
    }
    query = query
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    const { data, error } = await applyPipelineFilter(query, pipelineId);
    if (error) {
      if (withPosition && isMissingColumn(error, "position")) {
        positionAvailable = false;
        return listCards(boardType, pipelineId); // reintento sin position
      }
      throw error;
    }
    const rows = (data as CardRow[]) ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  if (withPosition && positionAvailable === null) positionAvailable = true;
  return all.map(rowToCard);
}

// Devuelve los nombres de TODAS las tarjetas del pipeline+tipo (paginado).
// Lo usa la detección de duplicados del importador: debe compararse contra la
// base completa, no contra lo que el cliente tenga cargado (antes, con >1000
// registros, reimportar creaba tarjetas repetidas).
export async function listCardNames(
  boardType: BoardType,
  pipelineId: string
): Promise<string[]> {
  const all: string[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const query = supabaseAdmin
      .from(boardTable(boardType))
      .select("name")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    const { data, error } = await applyPipelineFilter(query, pipelineId);
    if (error) throw error;
    const rows = (data as { name: string }[]) ?? [];
    for (const row of rows) all.push(row.name ?? "");
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

// --- Tolerancia a que la migración 0001 (columna updated_at) no esté aplicada ---
// Si una escritura falla porque la columna no existe todavía, se recuerda y se
// dejan de enviar las marcas de concurrencia: 1.1 y 1.2 funcionan sin tocar la
// base y el control de concurrencia (1.3) queda inactivo. Al aplicar la
// migración y reiniciar el servidor, se vuelve a detectar y 1.3 se activa solo.
const UNDEFINED_COLUMN = "42703";
let updatedAtAvailable: boolean | null = null; // null = aún no se sabe
let positionAvailable: boolean | null = null; // columna "position" (QA 5.8)

type DbError = { code?: string; message?: string } | null;

// ¿El error es "la columna <name> no existe" (migración sin aplicar)?
function isMissingColumn(error: DbError, column: string): boolean {
  return (
    !!error &&
    error.code === UNDEFINED_COLUMN &&
    new RegExp(column, "i").test(error.message ?? "")
  );
}

function isMissingUpdatedAt(error: DbError): boolean {
  return isMissingColumn(error, "updated_at");
}

// ¿Existe ya una tarjeta con ese nombre (normalizado: sin acentos ni
// mayúsculas) en el pipeline+tipo? Misma normalización que el importador, para
// que creación manual e importador sean coherentes (QA 2.9).
export async function cardNameExists(
  boardType: BoardType,
  pipelineId: string,
  name: string
): Promise<boolean> {
  const target = normalizeText(name.trim());
  if (!target) return false;
  const names = await listCardNames(boardType, pipelineId);
  return names.some((existing) => normalizeText(existing.trim()) === target);
}

export async function addCard(
  boardType: BoardType,
  pipelineId: string,
  payload: Record<string, unknown>
) {
  const base = { ...payloadToRow(payload), pipeline_id: pipelineId };
  const stamped =
    updatedAtAvailable === false
      ? base
      : { ...base, updated_at: new Date().toISOString() };

  const { error } = await supabaseAdmin.from(boardTable(boardType)).insert(stamped);
  if (!error) {
    if (updatedAtAvailable === null) updatedAtAvailable = true;
    return;
  }
  if (isMissingUpdatedAt(error)) {
    updatedAtAvailable = false;
    const { error: retryError } = await supabaseAdmin
      .from(boardTable(boardType))
      .insert(base);
    if (retryError) throw retryError;
    return;
  }
  throw error;
}

// Normaliza un contacto recibido en la carga masiva: todo dato faltante es null.
function sanitizeContact(contact: Record<string, unknown> | null | undefined) {
  const text = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  return {
    name: text(contact?.name),
    role: text(contact?.role),
    email: text(contact?.email),
    countryCode: text(contact?.countryCode) ?? COUNTRY_CODES[0].code,
    phone: text(contact?.phone),
  };
}

export async function bulkAddCards(
  boardType: BoardType,
  pipelineId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  items: any[]
) {
  const now = new Date().toISOString();
  const rows = items.map((item) => ({
    pipeline_id: pipelineId,
    name: item.name || "",
    column_id: item.columnId || "",
    created_at: item.createdAt || now,
    comments: item.comments || [],
    contacts: Array.isArray(item.contacts) ? item.contacts.map(sanitizeContact) : [],
    status: item.status || null,
  }));

  if (rows.length === 0) return;

  const stampedRows =
    updatedAtAvailable === false
      ? rows
      : rows.map((row) => ({ ...row, updated_at: now }));

  const { error } = await supabaseAdmin.from(boardTable(boardType)).insert(stampedRows);
  if (!error) {
    if (updatedAtAvailable === null) updatedAtAvailable = true;
    return;
  }
  if (isMissingUpdatedAt(error)) {
    updatedAtAvailable = false;
    const { error: retryError } = await supabaseAdmin
      .from(boardTable(boardType))
      .insert(rows);
    if (retryError) throw retryError;
    return;
  }
  throw error;
}

export type UpdateResult =
  | { status: "ok"; updatedAt: string }
  | { status: "notfound" }
  | { status: "conflict" };

// Actualiza una tarjeta con control de concurrencia optimista.
//  - Siempre renueva updated_at.
//  - Si se pasa expectedUpdatedAt (no nulo), solo actualiza cuando coincide con
//    el valor en la BD; si no coincide pero la tarjeta existe => "conflict"
//    (409). Así, si otra persona guardó mientras tanto, no se sobrescribe en
//    silencio (antes se perdían comentarios y se revertía el nombre).
//  - Tarjetas anteriores a la migración (updated_at NULL) o llamadas sin
//    expectedUpdatedAt no exigen coincidencia (compatibilidad hacia atrás).
export async function updateCard(
  boardType: BoardType,
  pipelineId: string,
  id: string,
  payload: Record<string, unknown>,
  expectedUpdatedAt?: string | null
): Promise<UpdateResult> {
  const table = boardTable(boardType);
  const newUpdatedAt = new Date().toISOString();

  // withStamp=false => sin columna updated_at: actualiza sin control de
  // concurrencia (modo compatible cuando la migración 0001 aún no se aplicó).
  function runUpdate(withStamp: boolean) {
    let query = supabaseAdmin
      .from(table)
      .update(
        withStamp
          ? { ...payloadToRow(payload), updated_at: newUpdatedAt }
          : payloadToRow(payload)
      )
      .eq("id", id)
      .eq("pipeline_id", pipelineId);

    if (withStamp && typeof expectedUpdatedAt === "string" && expectedUpdatedAt) {
      query = query.eq("updated_at", expectedUpdatedAt);
    }
    return query.select("id");
  }

  const useStamp = updatedAtAvailable !== false;
  let { data, error } = await runUpdate(useStamp);

  if (error && isMissingUpdatedAt(error)) {
    updatedAtAvailable = false;
    ({ data, error } = await runUpdate(false));
  }
  if (error) throw error;
  if (useStamp && updatedAtAvailable === null) updatedAtAvailable = true;

  if ((data?.length ?? 0) > 0) return { status: "ok", updatedAt: newUpdatedAt };

  // 0 filas: distinguir "no existe en este pipeline" (404) de "cambió desde que
  // el cliente la cargó" (409). Sin columna updated_at nunca hay conflicto, así
  // que 0 filas solo puede significar 404.
  const { data: existing, error: existsError } = await supabaseAdmin
    .from(table)
    .select("id")
    .eq("id", id)
    .eq("pipeline_id", pipelineId);
  if (existsError) throw existsError;

  return (existing?.length ?? 0) > 0 ? { status: "conflict" } : { status: "notfound" };
}

// Borra todas las tarjetas de un pipeline en AMBOS tableros (una tabla cada
// uno) y devuelve cuántas eran en total.
export async function deletePipelineCards(pipelineId: string) {
  let deleted = 0;
  for (const boardType of Object.keys(BOARD_COLLECTION) as BoardType[]) {
    const { data, error } = await supabaseAdmin
      .from(boardTable(boardType))
      .delete()
      .eq("pipeline_id", pipelineId)
      .select("id");
    if (error) throw error;
    deleted += data?.length ?? 0;
  }
  return deleted;
}

// Devuelve false si la tarjeta no existe o es de otro pipeline.
export async function deleteCard(boardType: BoardType, pipelineId: string, id: string) {
  const query = supabaseAdmin
    .from(boardTable(boardType))
    .delete()
    .eq("id", id);

  const { data, error } = await applyPipelineFilter(query, pipelineId).select("id");
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}
