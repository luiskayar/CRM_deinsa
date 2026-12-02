import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  PIPELINE_COLLECTION,
  PIPELINE_NAME_MAX_LENGTH,
  PROTECTED_PIPELINE_ID,
  RESERVED_PIPELINE_SLUGS,
} from "@/lib/constants";
import { pipelineSlug } from "@/lib/pipeline";
import { deletePipelineCards } from "@/lib/server/board";
import { Pipeline } from "@/lib/types";

// Único punto de acceso a la BD (Supabase) para pipelines. Migrado desde
// Firestore. PIPELINE_COLLECTION ("crm_pipelines") es ahora el nombre de la
// tabla. Ya NO existe un pipeline "por defecto" hardcodeado: todos los
// pipelines viven en la base de datos.
//
// Eliminar un pipeline lo borra por completo junto con sus tarjetas; queda
// constancia en logs_auditoria.

// Código de violación de restricción UNIQUE en Postgres (id duplicado).
const UNIQUE_VIOLATION = "23505";

const PIPELINES_TABLE = PIPELINE_COLLECTION;

type PipelineRow = { id: string; name: string; created_at: string | null };

function toPipeline(row: PipelineRow): Pipeline {
  return { id: row.id, name: row.name, createdAt: row.created_at ?? undefined };
}

export async function listPipelines(): Promise<Pipeline[]> {
  const { data, error } = await supabaseAdmin
    .from(PIPELINES_TABLE)
    .select("id, name, created_at")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data as PipelineRow[]).map(toPipeline);
}

// Pipeline de aterrizaje: el más antiguo. Se usa para las rutas raíz
// (/, /negociaciones, /alianzas) en lugar de un id hardcodeado. null si no hay
// ninguno.
export async function getFirstPipelineId(): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from(PIPELINES_TABLE)
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

// cache(): las consultas repetidas dentro de un mismo request se hacen una vez.
export const getPipeline = cache(async (id: string): Promise<Pipeline | null> => {
  const { data, error } = await supabaseAdmin
    .from(PIPELINES_TABLE)
    .select("id, name, created_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return toPipeline(data as PipelineRow);
});

export type PipelineResult =
  | { ok: true; pipeline: Pipeline }
  | { ok: false; status: number; error: string };

type Failure = Extract<PipelineResult, { ok: false }>;

const DUPLICATE_NAME: Failure = {
  ok: false,
  status: 409,
  error: "Ya existe un pipeline con ese nombre.",
};

// Mismo slug pero nombre distinto (QA 5.6): el mensaje aclara que es "similar".
const SIMILAR_NAME: Failure = {
  ok: false,
  status: 409,
  error: "Ya existe un pipeline con un nombre muy similar.",
};

const NOT_FOUND: Failure = { ok: false, status: 404, error: "Pipeline no encontrado." };

const PROTECTED: Failure = {
  ok: false,
  status: 403,
  error: "El pipeline Deinsa Global no se puede eliminar.",
};

// Devuelve el nombre limpio y su slug, o el error de validación.
function validateName(rawName: unknown): { name: string; slug: string } | Failure {
  const name = typeof rawName === "string" ? rawName.trim() : "";
  if (!name) {
    return { ok: false, status: 400, error: "El nombre del pipeline es obligatorio." };
  }
  if (name.length > PIPELINE_NAME_MAX_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `El nombre no puede superar ${PIPELINE_NAME_MAX_LENGTH} caracteres.`,
    };
  }
  const slug = pipelineSlug(name);
  if (!slug) {
    return { ok: false, status: 400, error: "El nombre debe incluir letras o números." };
  }
  return { name, slug };
}

// Tipo de conflicto de nombre: "name" = ya existe el mismo nombre; "slug" = el
// nombre es distinto pero genera el mismo slug (o choca con una ruta reservada).
// null = sin conflicto. Distinguirlos permite dar el mensaje correcto (QA 5.6).
type NameConflict = "name" | "slug" | null;

async function nameConflict(
  name: string,
  slug: string,
  exceptId?: string
): Promise<NameConflict> {
  if (RESERVED_PIPELINE_SLUGS.has(slug)) return "slug";

  const { data, error } = await supabaseAdmin.from(PIPELINES_TABLE).select("id, name");
  if (error) throw error;

  const target = name.trim().toLowerCase();
  let slugClash = false;
  for (const row of data as { id: string; name: string }[]) {
    if (row.id === exceptId) continue;
    if (row.name.trim().toLowerCase() === target) return "name";
    if (row.id === slug || pipelineSlug(row.name) === slug) slugClash = true;
  }
  return slugClash ? "slug" : null;
}

export async function createPipeline(rawName: unknown, createdBy: string): Promise<PipelineResult> {
  const validated = validateName(rawName);
  if ("ok" in validated) return validated;
  const conflict = await nameConflict(validated.name, validated.slug);
  if (conflict === "name") return DUPLICATE_NAME;
  if (conflict === "slug") return SIMILAR_NAME;

  const pipeline: Pipeline = {
    id: validated.slug,
    name: validated.name,
    createdAt: new Date().toISOString(),
  };

  const { error } = await supabaseAdmin.from(PIPELINES_TABLE).insert({
    id: pipeline.id,
    name: pipeline.name,
    created_at: pipeline.createdAt,
    created_by: createdBy,
  });
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return DUPLICATE_NAME;
    throw error;
  }
  return { ok: true, pipeline };
}

// Solo cambia el nombre: el id (y por lo tanto la URL y el pipelineId de las
// tarjetas) se mantiene.
export async function renamePipeline(
  id: string,
  rawName: unknown,
  updatedBy: string
): Promise<PipelineResult> {
  const current = await getPipeline(id);
  if (!current) return NOT_FOUND;

  const validated = validateName(rawName);
  if ("ok" in validated) return validated;
  const conflict = await nameConflict(validated.name, validated.slug, id);
  if (conflict === "name") return DUPLICATE_NAME;
  if (conflict === "slug") return SIMILAR_NAME;

  const { error } = await supabaseAdmin
    .from(PIPELINES_TABLE)
    .update({
      name: validated.name,
      updated_at: new Date().toISOString(),
      updated_by: updatedBy,
    })
    .eq("id", id);
  if (error) throw error;
  return { ok: true, pipeline: { ...current, name: validated.name } };
}

// Irreversible. Primero se borra el pipeline para que /api/board rechace
// nuevas tarjetas en él, y después sus tarjetas; así el nombre queda libre
// sin que un pipeline nuevo con el mismo id herede datos.
export async function deletePipeline(id: string, deletedBy: string): Promise<PipelineResult> {
  // El pipeline con datos comerciales reales no se puede eliminar (QA 5.7).
  if (id === PROTECTED_PIPELINE_ID) return PROTECTED;

  const current = await getPipeline(id);
  if (!current) return NOT_FOUND;

  const { error: deleteError } = await supabaseAdmin
    .from(PIPELINES_TABLE)
    .delete()
    .eq("id", id);
  if (deleteError) throw deleteError;

  const deletedCards = await deletePipelineCards(id);

  const { error: logError } = await supabaseAdmin.from("logs_auditoria").insert({
    evento: "PIPELINE_ELIMINADO",
    fecha: new Date().toISOString(),
    usuario: deletedBy,
    pipeline_id: id,
    pipeline_nombre: current.name,
    tarjetas_eliminadas: deletedCards,
  });
  if (logError) throw logError;

  return { ok: true, pipeline: current };
}
