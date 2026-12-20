import type { CaptainsStatus } from "../shared/status";
import { hostResources } from "./capitania";
import type { Crew, PaseoApi } from "./crew";
import { type Started, status } from "./harness";

// The Puente's Sistema view: the storage checks, plus what the Capitanía measures and how the
// harness is set to work.
export async function systemStatus(
  crew: Crew,
  paseo: PaseoApi,
  started: Started,
): Promise<CaptainsStatus> {
  const settings = await crew.settings();
  const [base, running, stations] = await Promise.all([
    status(started),
    crew.runningAgents(paseo),
    crew.stations.list(paseo).catch(() => []),
  ]);
  const resources = hostResources(settings.root, running);
  return {
    ...base,
    capacity: {
      captains: resources.runningCaptains,
      marineros: resources.runningMarineros,
      limit: settings.budget.maxConcurrentAgents,
      freeMemoryMb: resources.freeMemoryMb,
      minFreeMemoryMb: settings.budget.minFreeMemoryMb,
      freeDiskGb: resources.freeDiskGb,
      minFreeDiskGb: settings.budget.minFreeDiskGb,
    },
    stations: stations.map((station) => ({
      serverId: station.serverId,
      label: station.label,
      busy: station.busy,
      maxMarineros: station.maxMarineros,
    })),
    config: {
      wakeMode: settings.wake.mode,
      heartbeatMinutes: settings.wake.heartbeatMinutes,
      inspector: settings.verification.inspector,
      payment: settings.payment,
      roles: Object.entries(settings.roles).map(([role, value]) => ({
        role,
        provider: value.provider,
        model: value.model,
      })),
    },
  };
}
