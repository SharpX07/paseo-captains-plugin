import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { ExternalLink, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { createTicketRpc, type MarineroView, type Overview, type TicketView } from "../shared/rpc";
import { CaptainAvatar, lookFor } from "./character";
import { clip, prsLabel } from "./crew-model";
import {
  Button,
  Chip,
  Choice,
  type Colors,
  Empty,
  Field,
  Panel,
  SectionTitle,
  Segment,
  stylesFor,
  type Tone,
  toneColor,
} from "./kit";
import {
  CLOSED_TICKET_STATUSES,
  errorText,
  OVERVIEW_KEY,
  relativeTime,
  shortName,
} from "./overview";

export type Navigation = PluginScreenProps["navigation"];

const TICKET_TONES: Record<string, Tone> = {
  triaje: "neutral",
  nuevo: "neutral",
  planificando: "accent",
  ejecutando: "accent",
  verificando: "accent",
  pr_abierto: "accent",
  mergeando: "success",
  bloqueado: "warning",
  hecho: "success",
  descartado: "neutral",
};

const STATUS_LABELS: Record<string, string> = {
  triaje: "En triaje",
  nuevo: "Nuevo",
  planificando: "Planificando",
  ejecutando: "Ejecutando",
  verificando: "Verificando",
  pr_abierto: "PR abierto",
  mergeando: "Mergeando",
  bloqueado: "Bloqueado",
  hecho: "Hecho",
  descartado: "Descartado",
};

// The road a ticket travels. Bloqueado and descartado are off it.
const STAGES = ["nuevo", "planificando", "ejecutando", "verificando", "pr_abierto", "hecho"];

const MARINERO_TONES: Record<string, Tone> = {
  trabajando: "accent",
  hecho: "success",
  bloqueado: "warning",
  cambio_contrato: "warning",
  sin_reporte: "danger",
};

const MARINERO_LABELS: Record<string, string> = {
  trabajando: "Trabajando",
  hecho: "Terminó",
  bloqueado: "Bloqueado",
  cambio_contrato: "Pide cambio de contrato",
  sin_reporte: "Sin reporte",
};

const local = StyleSheet.create({
  row: { paddingVertical: 12, paddingHorizontal: 16, gap: 6 },
  rowDivided: { paddingVertical: 12, paddingHorizontal: 16, gap: 6, borderTopWidth: 1 },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  titleText: { flexShrink: 1 },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 6 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  details: { paddingTop: 8, gap: 12 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
  step: { flex: 1, height: 4, borderRadius: 2 },
  stepLabels: { flexDirection: "row", justifyContent: "space-between" },
  toolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  spacer: { flex: 1 },
  marinero: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  formGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  formCell: { flexGrow: 1, flexBasis: 220 },
});

const fills = new Map<string, { backgroundColor: string }>();
function fill(color: string) {
  let style = fills.get(color);
  if (!style) {
    style = { backgroundColor: color };
    fills.set(color, style);
  }
  return style;
}

const borders = new Map<string, { borderTopColor: string }>();
function divider(color: string) {
  let style = borders.get(color);
  if (!style) {
    style = { borderTopColor: color };
    borders.set(color, style);
  }
  return style;
}

export function statusLabel(status: string) {
  return STATUS_LABELS[status] ?? status.replace(/_/g, " ");
}

export function StatusChip({ colors, status }: { colors: Colors; status: string }) {
  return (
    <Chip colors={colors} label={statusLabel(status)} tone={TICKET_TONES[status] ?? "neutral"} />
  );
}

function Stepper({ colors, status }: { colors: Colors; status: string }) {
  const styles = stylesFor(colors);
  const at = STAGES.indexOf(status === "mergeando" ? "pr_abierto" : status);
  if (at < 0) return null;
  const done = toneColor(colors, status === "hecho" ? "success" : "accent");
  return (
    <View style={styles.stackTight}>
      <View style={local.stepper}>
        {STAGES.map((stage, index) => (
          <View
            key={stage}
            style={StyleSheet.compose(local.step, fill(index <= at ? done : colors.surface2))}
          />
        ))}
      </View>
      <View style={local.stepLabels}>
        <Text style={styles.muted}>Nuevo</Text>
        <Text style={styles.muted}>{statusLabel(STAGES[at])}</Text>
        <Text style={styles.muted}>Hecho</Text>
      </View>
    </View>
  );
}

export function MarineroRow({
  colors,
  marinero,
  navigation,
}: {
  colors: Colors;
  marinero: MarineroView;
  navigation: Navigation;
}) {
  const styles = stylesFor(colors);
  const open = useCallback(
    () =>
      navigation?.openAgent({
        agentId: marinero.agentId,
        ...(marinero.serverId ? { serverId: marinero.serverId } : {}),
      }),
    [navigation, marinero.agentId, marinero.serverId],
  );
  return (
    <View style={local.marinero}>
      <Icon name="Bot" size={16} color={colors.foregroundMuted} />
      <View style={styles.grow}>
        <View style={styles.row}>
          <Text style={styles.body} numberOfLines={1}>
            {marinero.title ?? `Marinero ${marinero.agentId.slice(0, 8)}`}
          </Text>
          {marinero.serverId ? <Chip colors={colors} label="estación" /> : null}
        </View>
        {marinero.summary && marinero.status !== "trabajando" ? (
          <Text style={styles.muted} numberOfLines={2}>
            {marinero.summary}
          </Text>
        ) : null}
      </View>
      <Chip
        colors={colors}
        label={MARINERO_LABELS[marinero.status] ?? marinero.status}
        tone={MARINERO_TONES[marinero.status] ?? "neutral"}
      />
      {navigation ? <Button colors={colors} label="Abrir" onPress={open} /> : null}
    </View>
  );
}

function TicketDetails({
  colors,
  ticket,
  crew,
  navigation,
  compact,
}: {
  colors: Colors;
  ticket: TicketView;
  crew: MarineroView[];
  navigation: Navigation;
  compact: boolean;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={local.details}>
      <Stepper colors={colors} status={ticket.status} />
      {ticket.summary ? (
        <Text style={styles.body}>
          {compact ? clip(ticket.summary, SUMMARY_CLIP) : ticket.summary}
        </Text>
      ) : null}
      {!ticket.summary && ticket.body ? (
        <Text style={styles.muted} numberOfLines={6}>
          {ticket.body}
        </Text>
      ) : null}
      {ticket.inspection ? (
        <View style={styles.callout}>
          <Text style={styles.sectionTitle}>
            Inspector · ronda {ticket.inspection.round} · {statusLabel(ticket.inspection.status)}
          </Text>
          {ticket.inspection.summary ? (
            <Text style={styles.body}>
              {compact ? clip(ticket.inspection.summary, SUMMARY_CLIP) : ticket.inspection.summary}
            </Text>
          ) : null}
        </View>
      ) : null}
      {ticket.prs.length > 0 ? (
        <View style={styles.stackTight}>
          <SectionTitle colors={colors}>Pull requests</SectionTitle>
          {ticket.prs.map((pr) => (
            <ExternalLink key={pr.url} href={pr.url}>
              <Text style={styles.link} numberOfLines={compact ? 1 : undefined}>
                {pr.title ?? pr.url}
              </Text>
            </ExternalLink>
          ))}
        </View>
      ) : null}
      {crew.length > 0 ? (
        <View style={styles.stackTight}>
          <SectionTitle colors={colors}>Marineros · {crew.length}</SectionTitle>
          {crew.map((marinero) => (
            <MarineroRow
              key={marinero.agentId}
              colors={colors}
              marinero={marinero}
              navigation={navigation}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function TicketMeta({
  colors,
  ticket,
  data,
  crew,
  showCaptain,
}: {
  colors: Colors;
  ticket: TicketView;
  data: Overview;
  crew: MarineroView[];
  showCaptain: boolean;
}) {
  const styles = stylesFor(colors);
  const captain = showCaptain ? data.captains.find((item) => item.id === ticket.captainId) : null;
  const working = crew.filter((marinero) => marinero.status === "trabajando").length;
  return (
    <View style={local.meta}>
      <StatusChip colors={colors} status={ticket.status} />
      <Text style={styles.mono}>{ticket.id}</Text>
      {ticket.kind === "spike" ? <Chip colors={colors} label="spike" /> : null}
      {captain ? (
        <View style={local.metaItem}>
          <CaptainAvatar {...lookFor(captain, data.asks)} size={18} />
          <Text style={styles.muted}>{shortName(captain.id)}</Text>
        </View>
      ) : null}
      {crew.length > 0 ? (
        <View style={local.metaItem}>
          <Icon name="Bot" size={13} color={colors.foregroundMuted} />
          <Text style={styles.muted}>
            {working > 0 ? `${working} trabajando` : `${crew.length} Marineros`}
          </Text>
        </View>
      ) : null}
      {ticket.prs.length > 0 ? (
        <View style={local.metaItem}>
          <Icon name="GitPullRequest" size={13} color={colors.foregroundMuted} />
          <Text style={styles.muted}>{prsLabel(ticket.prs)}</Text>
        </View>
      ) : null}
    </View>
  );
}

// One ticket as a list row: title and status up front, details on press.
export function TicketRow({
  colors,
  ticket,
  data,
  navigation,
  first,
  showCaptain = true,
  compact = false,
}: {
  colors: Colors;
  ticket: TicketView;
  data: Overview;
  navigation: Navigation;
  first: boolean;
  showCaptain?: boolean;
  compact?: boolean;
}) {
  const styles = stylesFor(colors);
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((current) => !current), []);
  const crew = useMemo(
    () =>
      data.marineros.filter((marinero) => marinero.ticketId === ticket.id && !marinero.archivedAt),
    [data.marineros, ticket.id],
  );
  const rowStyle = first ? local.row : StyleSheet.compose(local.rowDivided, divider(colors.border));
  return (
    <View style={rowStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${ticket.id}: ${ticket.title}`}
        accessibilityState={open ? EXPANDED : COLLAPSED}
        onPress={toggle}
      >
        <View style={local.top}>
          <View style={styles.grow}>
            <Text style={styles.title} numberOfLines={open ? undefined : 1}>
              {ticket.title}
            </Text>
          </View>
          <Text style={styles.muted}>{relativeTime(ticket.updatedAt)}</Text>
          <Icon
            name={open ? "ChevronUp" : "ChevronDown"}
            size={14}
            color={colors.foregroundMuted}
          />
        </View>
        <TicketMeta
          colors={colors}
          ticket={ticket}
          data={data}
          crew={crew}
          showCaptain={showCaptain}
        />
      </Pressable>
      {open ? (
        <TicketDetails
          colors={colors}
          ticket={ticket}
          crew={crew}
          navigation={navigation}
          compact={compact}
        />
      ) : null}
    </View>
  );
}

const SUMMARY_CLIP = 320;
const EXPANDED = { expanded: true };
const COLLAPSED = { expanded: false };

type Kind = "ticket" | "spike";
const PRACTICO = "";

function NewTicketForm({
  colors,
  data,
  onDone,
}: {
  colors: Colors;
  data: Overview;
  onDone: () => void;
}) {
  const styles = stylesFor(colors);
  const create = useRpc(createTicketRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  // PRACTICO: the Práctico decides.
  const [captainId, setCaptainId] = useState(PRACTICO);
  const [kind, setKind] = useState<Kind>("ticket");
  const [labels, setLabels] = useState("");
  const [id, setId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const { mutate, isPending } = useMutation({
    mutationFn: () =>
      create({
        captainId: captainId || undefined,
        labels: labels
          .split(",")
          .map((label) => label.trim())
          .filter(Boolean),
        id,
        title,
        body,
        idempotencyKey: `manual-${id.trim()}`,
        kind,
      }),
    onSuccess: (result) => {
      toast.show(result.created ? `Ticket ${result.ticket.id} enviado` : "Ese ticket ya existía", {
        variant: result.created ? "success" : "info",
      });
      onDone();
      return queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  const submit = useCallback(() => mutate(), [mutate]);
  return (
    <Panel colors={colors} title="Nuevo ticket">
      <View style={styles.stackTight}>
        <SectionTitle colors={colors}>Tipo</SectionTitle>
        <View style={styles.rowWrap}>
          <Choice
            colors={colors}
            label="Ticket · termina en PR"
            value="ticket"
            onChoose={setKind}
            primary={kind === "ticket"}
          />
          <Choice
            colors={colors}
            label="Spike · termina en RFC"
            value="spike"
            onChoose={setKind}
            primary={kind === "spike"}
          />
        </View>
      </View>
      <View style={styles.stackTight}>
        <SectionTitle colors={colors}>Para</SectionTitle>
        <View style={styles.rowWrap}>
          <Choice
            colors={colors}
            label="Que decida el Práctico"
            value={PRACTICO}
            onChoose={setCaptainId}
            primary={captainId === PRACTICO}
          />
          {data.captains.map((captain) => (
            <Choice
              key={captain.id}
              colors={colors}
              label={shortName(captain.id)}
              value={captain.id}
              onChoose={setCaptainId}
              primary={captain.id === captainId}
            />
          ))}
        </View>
      </View>
      <View style={local.formGrid}>
        <View style={local.formCell}>
          <Field colors={colors} label="Id" value={id} onChangeText={setId} placeholder="ENG-412" />
        </View>
        <View style={local.formCell}>
          <Field
            colors={colors}
            label="Etiquetas"
            value={labels}
            onChangeText={setLabels}
            placeholder="Separadas por comas"
          />
        </View>
      </View>
      <Field colors={colors} label="Título" value={title} onChangeText={setTitle} />
      <Field colors={colors} label="Descripción" value={body} onChangeText={setBody} multiline />
      <View style={styles.row}>
        <Button
          colors={colors}
          label={captainId ? "Enviar al Capitán" : "Enviar al Práctico"}
          primary
          disabled={isPending || !id.trim() || !title.trim()}
          onPress={submit}
        />
        <Button colors={colors} label="Cancelar" onPress={onDone} />
      </View>
    </Panel>
  );
}

export function TicketList({
  colors,
  tickets,
  data,
  navigation,
  showCaptain = true,
  compact = false,
}: {
  colors: Colors;
  tickets: readonly TicketView[];
  data: Overview;
  navigation: Navigation;
  showCaptain?: boolean;
  compact?: boolean;
}) {
  const styles = stylesFor(colors);
  return (
    <View style={styles.panel}>
      {tickets.map((ticket, index) => (
        <TicketRow
          key={ticket.id}
          colors={colors}
          ticket={ticket}
          data={data}
          navigation={navigation}
          first={index === 0}
          showCaptain={showCaptain}
          compact={compact}
        />
      ))}
    </View>
  );
}

const FILTERS = [
  { id: "open", label: "En curso" },
  { id: "blocked", label: "Bloqueados" },
  { id: "closed", label: "Cerrados" },
  { id: "all", label: "Todos" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];
const ALL_CAPTAINS = "";

function matches(filter: Filter, ticket: TicketView) {
  const closed = CLOSED_TICKET_STATUSES.has(ticket.status);
  switch (filter) {
    case "open":
      return !closed;
    case "blocked":
      return ticket.status === "bloqueado";
    case "closed":
      return closed;
    default:
      return true;
  }
}

export function newestFirst(a: TicketView, b: TicketView) {
  return b.updatedAt.localeCompare(a.updatedAt);
}

function CaptainFilter({
  colors,
  data,
  value,
  onChange,
}: {
  colors: Colors;
  data: Overview;
  value: string;
  onChange: (captainId: string) => void;
}) {
  const styles = stylesFor(colors);
  if (data.captains.length < 2) return null;
  return (
    <View style={styles.rowWrap}>
      <Choice
        colors={colors}
        label="Todos los Capitanes"
        value={ALL_CAPTAINS}
        onChoose={onChange}
        primary={value === ALL_CAPTAINS}
      />
      {data.captains.map((captain) => (
        <Choice
          key={captain.id}
          colors={colors}
          label={shortName(captain.id)}
          value={captain.id}
          onChoose={onChange}
          primary={captain.id === value}
        />
      ))}
    </View>
  );
}

export function Tickets({
  colors,
  data,
  navigation,
}: {
  colors: Colors;
  data: Overview;
  navigation: Navigation;
}) {
  const styles = stylesFor(colors);
  const [composing, setComposing] = useState(false);
  const [filter, setFilter] = useState<Filter>("open");
  const [captainId, setCaptainId] = useState(ALL_CAPTAINS);
  const compose = useCallback(() => setComposing(true), []);
  const close = useCallback(() => setComposing(false), []);
  if (data.captains.length === 0) {
    return <Empty colors={colors} title="Sin Capitanes" hint="Primero da de alta un Capitán." />;
  }
  const mine = data.tickets.filter((ticket) => !captainId || ticket.captainId === captainId);
  const shown = mine.filter((ticket) => matches(filter, ticket)).sort(newestFirst);
  const blocked = mine.filter((ticket) => matches("blocked", ticket)).length;
  return (
    <View style={styles.stack}>
      <View style={local.toolbar}>
        <View accessibilityRole="tablist" style={styles.segments}>
          {FILTERS.map((item) => (
            <Segment
              key={item.id}
              colors={colors}
              label={item.label}
              value={item.id}
              active={item.id === filter}
              count={item.id === "blocked" ? blocked : 0}
              urgent
              onChoose={setFilter}
            />
          ))}
        </View>
        <View style={local.spacer} />
        {composing ? null : (
          <Button colors={colors} label="Nuevo ticket" primary onPress={compose} />
        )}
      </View>
      <CaptainFilter colors={colors} data={data} value={captainId} onChange={setCaptainId} />
      {composing ? <NewTicketForm colors={colors} data={data} onDone={close} /> : null}
      {shown.length === 0 ? (
        <Empty
          colors={colors}
          title="Ningún ticket aquí"
          hint={
            filter === "open"
              ? "Crea uno con Nuevo ticket. También nacen de un RFC elegido o de una dependencia entre Capitanes."
              : undefined
          }
        />
      ) : (
        <TicketList
          colors={colors}
          tickets={shown}
          data={data}
          navigation={navigation}
          showCaptain={!captainId}
        />
      )}
    </View>
  );
}
