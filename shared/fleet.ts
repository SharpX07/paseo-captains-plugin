// Privacy between fleets. A fleet is one whole harness on one host; data does not cross fleets.
// These functions are pure so the rules can be tested without a daemon.

// Host metadata key a station carries to say which fleet it serves.
export const FLEET_KEY = "captains.fleet";

export const GENERIC_ASK_BODY = "Abre el Buzón del Puente para leerla.";
export const GENERIC_BUDGET_BODY = "Abre Consumo en el Puente para ver el motivo.";

// With hideBody the push (it leaves through the Expo push service) carries no harness text.
export function pushBody(hideBody: boolean, generic: string, text: string): string {
  return hideBody ? generic : text;
}

// null when the station may serve this fleet. Without a fleet name nothing is checked.
export function stationFleetError(
  fleet: string | undefined,
  station: { label: string; fleet: string | null },
): string | null {
  if (!fleet) return null;
  if (!station.fleet) {
    return `La estación ${station.label} no declara flota (metadata ${FLEET_KEY}) y esta flota es «${fleet}». Agrégale ${FLEET_KEY}=${fleet} o usa otra.`;
  }
  if (station.fleet !== fleet) {
    return `La estación ${station.label} es de la flota «${station.fleet}», no de «${fleet}». Las flotas no comparten estaciones.`;
  }
  return null;
}

// A serverId the agent may address: one of this fleet's stations. Omitted means this host.
export function serverIdAllowed(serverId: string | undefined, stationIds: readonly string[]) {
  return !serverId || stationIds.includes(serverId);
}

// A connected host that is not a station of this fleet. `danger` when it declares another fleet;
// `warning` when it is not a station at all (for example a personal host on a work daemon).
export interface ForeignHost {
  label: string;
  reason: string;
  severity: "warning" | "danger";
}

export function foreignHosts(
  fleet: string | undefined,
  hosts: readonly { label: string; metadata: Record<string, string> }[],
): ForeignHost[] {
  return hosts.flatMap((host): ForeignHost[] => {
    if (host.metadata["captains.station"] !== "true") {
      return [
        {
          label: host.label,
          reason: "no es una estación (falta captains.station=true)",
          severity: "warning",
        },
      ];
    }
    const other = host.metadata[FLEET_KEY];
    if (fleet && other !== fleet) {
      return [
        {
          label: host.label,
          reason: other ? `es una estación de la flota «${other}»` : `no declara ${FLEET_KEY}`,
          severity: other ? "danger" : "warning",
        },
      ];
    }
    return [];
  });
}
