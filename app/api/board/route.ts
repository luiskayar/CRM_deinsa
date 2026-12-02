import { NextResponse } from "next/server";
import { BOARD_COLLECTION } from "@/lib/constants";
import { BoardType } from "@/lib/types";
import { getPipeline } from "@/lib/server/pipelines";
import {
  addCard,
  bulkAddCards,
  cardNameExists,
  deleteCard,
  listCards,
  updateCard,
} from "@/lib/server/board";
import { validateBulkPayload, validateCardPayload } from "@/lib/validation/board";
import { checkWriteRequest } from "@/lib/validation/request";

function isBoardType(type: unknown): type is BoardType {
  return typeof type === "string" && type in BOARD_COLLECTION;
}

// Devuelve el id si el pipeline existe; null en caso contrario.
async function resolvePipelineId(pipelineId: unknown): Promise<string | null> {
  if (typeof pipelineId !== "string") return null;
  return (await getPipeline(pipelineId))?.id ?? null;
}

// 1. Maneja las lecturas (GET)
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type");

  if (!isBoardType(type)) {
    return NextResponse.json({ error: "Tipo de tablero inválido" }, { status: 400 });
  }

  try {
    const pipelineId = await resolvePipelineId(searchParams.get("pipeline"));
    if (!pipelineId) {
      return NextResponse.json({ error: "Pipeline no encontrado" }, { status: 404 });
    }
    return NextResponse.json(await listCards(type, pipelineId));
  } catch (error) {
    console.error("Error GET /api/board:", error);
    return NextResponse.json({ error: "Error al obtener datos" }, { status: 500 });
  }
}

// 2. Maneja las escrituras (POST, PUT, DELETE, BULKADD)
export async function POST(req: Request) {
  // Content-Type application/json obligatorio (+ Origin opcional) antes de nada.
  const guard = checkWriteRequest(req);
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  // JSON mal formado => 400 claro, no 500 (QA 2.8).
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON mal formado." }, { status: 400 });
  }

  try {
    const { action, type, id, payload } = body as {
      action?: string;
      type?: unknown;
      id?: string;
      payload?: unknown;
    };

    if (!isBoardType(type)) {
      return NextResponse.json({ error: "Tipo de tablero inválido" }, { status: 400 });
    }
    const pipelineId = await resolvePipelineId(body.pipelineId);
    if (!pipelineId) {
      return NextResponse.json({ error: "Pipeline no encontrado" }, { status: 404 });
    }

    // 🔥 CARGA MASIVA (Requerimiento de Brenda para importaciones)
    if (action === "bulkAdd") {
      const validated = validateBulkPayload(payload, type);
      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 });
      }
      await bulkAddCards(type, pipelineId, validated.value);
      return NextResponse.json({ success: true, count: validated.value.length });
    }

    // Acciones individuales
    if (action === "add") {
      const validated = validateCardPayload(payload, type, "add");
      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 });
      }
      // Rechazo de nombre duplicado (coherente con el importador, QA 2.9).
      if (await cardNameExists(type, pipelineId, validated.value.name as string)) {
        return NextResponse.json(
          { error: "Ya existe una tarjeta con ese nombre en este tablero." },
          { status: 409 }
        );
      }
      await addCard(type, pipelineId, validated.value);
      return NextResponse.json({ success: true });
    }

    if (action === "move" || action === "update") {
      if (typeof id !== "string" || !id) {
        return NextResponse.json({ error: "Falta el id de la tarjeta." }, { status: 400 });
      }
      const validated = validateCardPayload(payload, type, "update");
      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 });
      }
      const expectedUpdatedAt =
        typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : null;
      const result = await updateCard(type, pipelineId, id, validated.value, expectedUpdatedAt);
      if (result.status === "notfound") {
        return NextResponse.json(
          { error: "Tarjeta no encontrada en este pipeline" },
          { status: 404 }
        );
      }
      if (result.status === "conflict") {
        return NextResponse.json(
          {
            error:
              "Esta tarjeta fue modificada por otra persona. Recarga para ver los cambios.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ success: true, updatedAt: result.updatedAt });
    }

    if (action === "delete") {
      if (typeof id !== "string" || !id) {
        return NextResponse.json({ error: "Falta el id de la tarjeta." }, { status: 400 });
      }
      const found = await deleteCard(type, pipelineId, id);
      if (!found) {
        return NextResponse.json(
          { error: "Tarjeta no encontrada en este pipeline" },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Acción no reconocida" }, { status: 400 });
  } catch (error) {
    console.error("Error POST /api/board:", error);
    return NextResponse.json({ error: "Error al modificar datos" }, { status: 500 });
  }
}
