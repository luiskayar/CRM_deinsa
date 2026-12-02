import { redirect } from "next/navigation";
import { getFirstPipelineId } from "@/lib/server/pipelines";

export default async function Home() {
  // El pipeline de aterrizaje sale de la base de datos (el más antiguo).
  const pipelineId = await getFirstPipelineId();
  redirect(pipelineId ? `/${pipelineId}/negociaciones` : "/login");
}
