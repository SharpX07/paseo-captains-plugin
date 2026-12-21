import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";
import { ROLE_LABELS } from "../shared/settings";
import { type CaptainsStatus, statusRpc } from "../shared/status";
import { type Colors, Meter, Panel, stylesFor, type Tone, toneColor } from "./kit";
import { errorText } from "./overview";

export const STATUS_QUERY_KEY = ["captains", "status"] as const;

export function useStatus() {
  const fetchStatus = useRpc(statusRpc);
  return useQuery({
    queryKey: STATUS_QUERY_KEY,
    queryFn: () => fetchStatus({}),
    refetchInterval: 15_000,
  });
}

const local = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  gauge: { gap: 6 },
  gaugeTop: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  gauges: { flexDirection: "row", flexWrap: "wrap", gap: 20 },
  gaugeCell: { flexGrow: 1, flexBasis: 200 },
  kv: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 4 },
  kvKey: { width: 130 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  storage: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 4 },
  columns: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  column: { flexGrow: 1, flexBasis: 320, gap: 16 },
});

const tinted = new Map<string, { borderColor: string; backgroundColor: string }>();
function bannerTint(color: string, surface: string) {
  const key = `${color}:${surface}`;
  let style = tinted.get(key);
  if (!style) {
    style = { borderColor: color, backgroundColor: surface };
    tinted.set(key, style);
  }
  return style;
}

const dots = new Map<string, { backgroundColor: string }>();
function dotColor(color: string) {
  let style = dots.get(color);
  if (!style) {
    style = { backgroundColor: color };
    dots.set(color, style);
  }
  return style;
}

const WAKE_LABELS: Record<string, string> = {
  native: "Paseo avisa al Capitán de cada evento de sus Marineros",
  vigia:
    "La Vigía agrupa los resultados y despierta al Capitán por lote o de inmediato si algo falla",
};

const PAYMENT_LABELS: Record<string, string> = {
  subscription: "Suscripción (el gasto en US$ es estimado)",
  api: "API (se cobra por token)",
};

function Gauge({
  colors,
  label,
  value,
  ratio,
  tone,
  hint,
}: {
  colors: Colors;
  label: string;
  value: string;
  ratio: number;
  tone: Tone;
  hint: string;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={StyleSheet.compose(local.gauge, local.gaugeCell)}>
      <View style={local.gaugeTop}>
        <Text style={styles.muted}>{label}</Text>
        <Text style={styles.title}>{value}</Text>
      </View>
      <Meter colors={colors} ratio={ratio} tone={tone} />
      <Text style={styles.muted}>{hint}</Text>
    </View>
  );
}

function formatMb(mb: number) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

// Free space as a gauge: full when there is plenty, warning once it nears the minimum.
function freeTone(free: number, min: number): Tone {
  if (free < min) return "danger";
  if (free < min * 1.5) return "warning";
  return "success";
}

function Capacity({
  colors,
  capacity,
}: {
  colors: Colors;
  capacity: NonNullable<CaptainsStatus["capacity"]>;
}) {
  const used = capacity.captains + capacity.marineros;
  const left = Math.max(0, capacity.limit - used);
  const slotsTone: Tone = left === 0 ? "warning" : "accent";
  return (
    <View style={local.gauges}>
      <Gauge
        colors={colors}
        label="Agentes a la vez"
        value={`${used} de ${capacity.limit}`}
        ratio={capacity.limit > 0 ? used / capacity.limit : 0}
        tone={slotsTone}
        hint={`${capacity.captains} Capitanes en turno · ${capacity.marineros} Marineros trabajando · ${left === 0 ? "no cabe otro Marinero" : `caben ${left} más`}`}
      />
      <Gauge
        colors={colors}
        label="Memoria libre"
        value={formatMb(capacity.freeMemoryMb)}
        ratio={Math.min(1, capacity.freeMemoryMb / (capacity.minFreeMemoryMb * 4))}
        tone={freeTone(capacity.freeMemoryMb, capacity.minFreeMemoryMb)}
        hint={`Un Marinero nuevo debe dejar ${formatMb(capacity.minFreeMemoryMb)} libres`}
      />
      <Gauge
        colors={colors}
        label="Disco libre"
        value={`${capacity.freeDiskGb} GB`}
        ratio={Math.min(1, capacity.freeDiskGb / (capacity.minFreeDiskGb * 4))}
        tone={freeTone(capacity.freeDiskGb, capacity.minFreeDiskGb)}
        hint={`Mínimo ${capacity.minFreeDiskGb} GB para worktrees y builds`}
      />
    </View>
  );
}

function KeyValue({
  colors,
  label,
  value,
  mono,
}: {
  colors: Colors;
  label: string;
  value: string;
  mono?: boolean;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={local.kv}>
      <Text style={StyleSheet.compose(styles.muted, local.kvKey)}>{label}</Text>
      <Text style={StyleSheet.compose(mono ? styles.mono : styles.body, styles.grow)}>{value}</Text>
    </View>
  );
}

function StorageRow({
  colors,
  title,
  ok,
  detail,
  path,
}: {
  colors: Colors;
  title: string;
  ok: boolean;
  detail: string;
  path: string;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={local.storage}>
      <View
        style={StyleSheet.compose(
          local.dot,
          dotColor(ok ? colors.statusSuccess : colors.statusDanger),
        )}
      />
      <View style={styles.grow}>
        <Text style={styles.title}>{title}</Text>
        <Text style={ok ? styles.body : styles.danger} numberOfLines={2}>
          {detail}
        </Text>
        <Text style={styles.mono} numberOfLines={1}>
          {path}
        </Text>
      </View>
    </View>
  );
}

function problems(data: CaptainsStatus) {
  const found: string[] = [];
  if (!data.bitacora.ok) found.push("la Bitácora");
  if (!data.bodega.ok) found.push("la Bodega");
  if (!data.state.ok) found.push("el estado");
  if (data.privacy && data.privacy.bitacoraRemotes.length > 0) found.push("la privacidad");
  if (data.privacy?.foreignHosts.some((host) => host.severity === "danger")) {
    found.push("los hosts de otra flota");
  }
  const capacity = data.capacity;
  if (capacity) {
    if (capacity.freeMemoryMb < capacity.minFreeMemoryMb) found.push("la memoria");
    if (capacity.freeDiskGb < capacity.minFreeDiskGb) found.push("el disco");
  }
  return found;
}

function Banner({ colors, data }: { colors: Colors; data: CaptainsStatus }) {
  const styles = stylesFor(colors);
  const found = problems(data);
  const ok = found.length === 0;
  const color = toneColor(colors, ok ? "success" : "danger");
  return (
    <View style={StyleSheet.compose(local.banner, bannerTint(color, colors.surface1))}>
      <Icon name={ok ? "CircleCheck" : "TriangleAlert"} size={22} color={color} />
      <View style={styles.grow}>
        <Text style={styles.title}>{ok ? "Todo en orden" : `Revisa ${found.join(", ")}`}</Text>
        <Text style={styles.muted}>
          {ok
            ? "La Capitanía puede lanzar Marineros y el harness guarda su estado sin errores."
            : "Mientras esto falle, la Capitanía puede rechazar Marineros nuevos."}
        </Text>
      </View>
    </View>
  );
}

export function SystemChecks({
  colors,
  onOpenSettings,
}: {
  colors: Colors;
  onOpenSettings?: () => void;
}) {
  const styles = stylesFor(colors);
  const status = useStatus();
  const data = status.data;
  if (status.error) return <Text style={styles.danger}>{errorText(status.error)}</Text>;
  if (!data) return <Text style={styles.muted}>Cargando…</Text>;
  return (
    <View style={styles.stack}>
      <Banner colors={colors} data={data} />
      {data.capacity ? (
        <Panel colors={colors} title="Esta máquina">
          <Capacity colors={colors} capacity={data.capacity} />
        </Panel>
      ) : null}
      <View style={local.columns}>
        <View style={local.column}>
          {data.config ? (
            <Panel
              colors={colors}
              title="Cómo trabaja"
              actionLabel={onOpenSettings ? "Abrir ajustes" : undefined}
              onAction={onOpenSettings}
            >
              <KeyValue
                colors={colors}
                label="Despertar"
                value={WAKE_LABELS[data.config.wakeMode] ?? data.config.wakeMode}
              />
              <KeyValue
                colors={colors}
                label="Latido"
                value={`Cada ${data.config.heartbeatMinutes} min revisa a los Capitanes con tickets en curso`}
              />
              <KeyValue
                colors={colors}
                label="Inspector"
                value={data.config.inspector ? "Revisa cada PR antes del Buzón" : "Desactivado"}
              />
              <KeyValue
                colors={colors}
                label="Pago"
                value={PAYMENT_LABELS[data.config.payment] ?? data.config.payment}
              />
            </Panel>
          ) : null}
          {data.config ? (
            <Panel colors={colors} title="Modelos por rol">
              {data.config.roles.map((role) => (
                <KeyValue
                  key={role.role}
                  colors={colors}
                  label={ROLE_LABELS[role.role as keyof typeof ROLE_LABELS] ?? role.role}
                  value={role.model}
                  mono
                />
              ))}
            </Panel>
          ) : null}
        </View>
        <View style={local.column}>
          <Panel colors={colors} title="Estaciones">
            {data.stations && data.stations.length > 0 ? (
              data.stations.map((station) => (
                <KeyValue
                  key={station.serverId}
                  colors={colors}
                  label={station.label}
                  value={`${station.busy} de ${station.maxMarineros} Marineros trabajando`}
                />
              ))
            ) : (
              <Text style={styles.muted}>
                Sin estaciones conectadas: todos los Marineros corren en esta máquina.
              </Text>
            )}
            {data.privacy ? (
              <>
                <KeyValue
                  colors={colors}
                  label="Flota"
                  value={
                    data.privacy.fleet ?? "sin nombre (no se comprueba la flota de las estaciones)"
                  }
                />
                <KeyValue
                  colors={colors}
                  label="Push"
                  value={
                    data.privacy.hideBody
                      ? "cuerpo genérico (hideBody activo)"
                      : "con el texto de la pregunta o la respuesta (hideBody apagado)"
                  }
                />
              </>
            ) : null}
            {data.privacy?.foreignHosts.map((host) => (
              <View key={host.label} style={local.storage}>
                <View
                  style={StyleSheet.compose(local.dot, dotColor(toneColor(colors, host.severity)))}
                />
                <Text style={host.severity === "danger" ? styles.danger : styles.body}>
                  {host.label} {host.reason}: no es de esta flota y el daemon puede llegar a él.
                </Text>
              </View>
            ))}
          </Panel>
          <Panel colors={colors} title="Almacenamiento">
            <StorageRow
              colors={colors}
              title="Bitácora"
              ok={data.bitacora.ok}
              detail={data.bitacora.head ?? data.bitacora.detail}
              path={data.bitacora.path}
            />
            {data.privacy && data.privacy.bitacoraRemotes.length > 0 ? (
              <Text style={styles.danger}>
                La Bitácora tiene un remoto git ({data.privacy.bitacoraRemotes.join(", ")}): su
                historial, con tickets y decisiones, sale de esta máquina. Quítalo con git remote
                remove si la flota debe quedar aislada.
              </Text>
            ) : null}
            <StorageRow
              colors={colors}
              title="Bodega"
              ok={data.bodega.ok}
              detail={data.bodega.detail}
              path={data.bodega.path}
            />
            <StorageRow
              colors={colors}
              title="Estado"
              ok={data.state.ok}
              detail={data.state.ok ? `esquema v${data.state.schemaVersion}` : data.state.detail}
              path={data.state.path}
            />
          </Panel>
        </View>
      </View>
    </View>
  );
}
