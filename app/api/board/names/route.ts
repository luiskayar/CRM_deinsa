import { NextResponse } from "next/server";
import { BOARD_COLLECTION } from "@/lib/constants";
import { BoardType } from "@/lib/types";
import { getPipeline } from "@/lib/server/pipelines";
import { listCardNames } from "@/lib/server/board";

function isBoardType(type: unknown): type is BoardType {
  return typeof type === "string" && type in BOARD_COLLECTION;
}

// Devuelve los nombres de todas las tarjetas del pipeline+tipo (RF 1.2). Lo usa
// el importador para detectar duplicados contra la base completa, no contra lo
// que el cliente tenga cargado. Mismo patrón que GET /api/board.
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type");

  if (!isBoardType(type)) {
    return NextResponse.json({ error: "Tipo de tablero inválido" }, { status: 400 });
  }

  try {
    const pipeline = await getPipeline(searchParams.get("pipeline") ?? "");
    if (!pipeline) {
      return NextResponse.json({ error: "Pipeline no encontrado" }, { status: 404 });
    }
    return NextResponse.json(await listCardNames(type, pipeline.id));
  } catch (error) {
    console.error("Error GET /api/board/names:", error);
    return NextResponse.json({ error: "Error al obtener datos" }, { status: 500 });
  }
}
