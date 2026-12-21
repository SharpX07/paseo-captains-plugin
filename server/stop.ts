import { serverIdAllowed } from "../shared/fleet";
import { stopAgent } from "../shared/stop-agent";
import type { Crew, PaseoApi } from "./crew";

const STATION_READ_MS = 4_000;

// A station that does not answer in time reads as no live view, like one Paseo does not find.
export function withTimeout<T>(work: Promise<T>, ms = STATION_READ_MS): Promise<T | null> {
  return Promise.race([
    work.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

// The Paseo API that reaches the Marinero: this daemon's, or its station's while the station still
// belongs to this fleet.
export async function marineroApi(crew: Crew, paseo: PaseoApi, serverId: string | null) {
  if (!serverId) return paseo;
  const stations = await crew.stations.list(paseo);
  if (
    !serverIdAllowed(
      serverId,
      stations.map((station) => station.serverId),
    )
  ) {
    throw new Error("La estación de ese Marinero ya no es de esta flota.");
  }
  return crew.stations.api(paseo, serverId);
}

// Miguel's Stop on a Marinero, from the crew track. A station Marinero is stopped through the
// daemon, since the app has no client for the fleet's stations.
export async function stopMarinero(crew: Crew, paseo: PaseoApi, agentId: string) {
  const marinero = (await crew.state()).marinero(agentId);
  if (!marinero) throw new Error(`${agentId} no es un Marinero del harness.`);
  if (marinero.archivedAt) throw new Error(`${agentId} está archivado.`);
  const api = await marineroApi(crew, paseo, marinero.serverId ?? null);
  await stopAgent(api.agents.ref(agentId));
}
