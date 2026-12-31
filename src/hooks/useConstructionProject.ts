import { useQuery } from "@tanstack/react-query";
import { automationService, type ConstructionMaterial, type ConstructionProject } from "../api/automationService";
import { ApiError } from "../api/client";
import { retryOnce } from "../api/retry";
import { queryKeys } from "./queryKeys";

const PROJECT_POLL_MS = 60_000;

export interface ConstructionView {
  /** The project of the last answer: what is built and where. Its numbers are `materials`, not these. */
  project: ConstructionProject;
  /** `null` when the last read did not answer: an old number is not shown. */
  materials: readonly ConstructionMaterial[] | null;
  ships: number | null;
  /** The last read was answered "ask later" (503): the numbers are the earlier answer's. */
  stale: boolean;
}

/**
 * The construction project of a system (meta#590), from one public read per system and poll. `null` without a project:
 * no system, no site, a service without the route, or no answer yet. A 503 is "ask later" and keeps the last answer;
 * any other failure of a later read keeps only which project there is.
 */
export function useConstructionProject(systemSymbol: string | null): ConstructionView | null {
  const query = useQuery({
    queryKey: queryKeys.constructionProject(systemSymbol),
    queryFn: () => automationService.getConstructionProject(systemSymbol ?? ""),
    enabled: systemSymbol !== null,
    refetchInterval: PROJECT_POLL_MS,
    retry: retryOnce,
  });
  const project = query.data?.project;
  if (!project) return null;
  const stale = query.isError && query.error instanceof ApiError && query.error.status === 503;
  const failed = query.isError && !stale;
  return { project, materials: failed ? null : project.materials, ships: failed ? null : (query.data?.ships ?? null), stale };
}
