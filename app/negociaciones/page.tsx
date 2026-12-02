import { redirect } from "next/navigation";
import { getFirstPipelineId } from "@/lib/server/pipelines";

// Ruta anterior a los pipelines (5.2.2): se conserva para enlaces guardados.
// Redirige al primer pipeline de la base de datos.
export default async function NegociacionesPage() {
  const pipelineId = await getFirstPipelineId();
  redirect(pipelineId ? `/${pipelineId}/negociaciones` : "/login");
}
