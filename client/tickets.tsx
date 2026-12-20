import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { ExternalLink, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { createTicketRpc, type MarineroView, type Overview, type TicketView } from "../shared/rpc";
import { CaptainAvatar, lookFor } from "./character";
import {
  Button,
  Card,
  Chip,
  Choice,
  type Colors,
  Empty,
  Field,
  SectionTitle,
  stylesFor,
  type Tone,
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

const MARINERO_TONES: Record<string, Tone> = {
  trabajando: "accent",
  hecho: "success",
  bloqueado: "warning",
  cambio_contrato: "warning",
  sin_reporte: "danger",
};

function statusLabel(status: string) {
  return status.replace(/_/g, " ");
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
    <View style={styles.rowBetween}>
      <View style={styles.grow}>
        <View style={styles.row}>
          <Chip
            colors={colors}
            label={statusLabel(marinero.status)}
            tone={MARINERO_TONES[marinero.status] ?? "neutral"}
          />
          <Text style={styles.body} numberOfLines={1}>
            {marinero.title ?? `Marinero ${marinero.agentId.slice(0, 8)}`}
          </Text>
          {marinero.serverId ? <Chip colors={colors} label="estación" /> : null}
        </View>
        {marinero.summary ? (
          <Text style={styles.muted} numberOfLines={2}>
            {marinero.summary}
          </Text>
        ) : null}
      </View>
      {navigation ? <Button colors={colors} label="Abrir chat" onPress={open} /> : null}
    </View>
  );
}

export function TicketCard({
  colors,
  ticket,
  data,
  navigation,
}: {
  colors: Colors;
  ticket: TicketView;
  data: Overview;
  navigation: Navigation;
}) {
  const styles = stylesFor(colors);
  const captain = data.captains.find((item) => item.id === ticket.captainId);
  const crew = data.marineros.filter((marinero) => marinero.ticketId === ticket.id);
  return (
    <Card colors={colors}>
      <View style={styles.rowBetween}>
        <View style={styles.rowWrap}>
          <Chip
            colors={colors}
            label={statusLabel(ticket.status)}
            tone={TICKET_TONES[ticket.status] ?? "neutral"}
          />
          <Text style={styles.mono}>{ticket.id}</Text>
          {ticket.kind === "spike" ? <Chip colors={colors} label="spike" /> : null}
        </View>
        <View style={styles.row}>
          {captain ? <CaptainAvatar {...lookFor(captain, data.asks)} size={22} /> : null}
          <Text style={styles.muted}>
            {captain ? shortName(captain.id) : "sin Capitán"} · {relativeTime(ticket.updatedAt)}
          </Text>
        </View>
      </View>
      <Text style={styles.title}>{ticket.title}</Text>
      {ticket.summary ? <Text style={styles.body}>{ticket.summary}</Text> : null}
      {ticket.inspection ? (
        <View style={styles.callout}>
          <Text style={styles.sectionTitle}>
            Inspector · ronda {ticket.inspection.round} · {statusLabel(ticket.inspection.status)}
          </Text>
          {ticket.inspection.summary ? (
            <Text style={styles.body}>{ticket.inspection.summary}</Text>
          ) : null}
          {ticket.inspection.reportPath ? (
            <Text style={styles.mono}>{ticket.inspection.reportPath}</Text>
          ) : null}
        </View>
      ) : null}
      {ticket.prs.length > 0 ? (
        <View style={styles.stackTight}>
          {ticket.prs.map((pr) => (
            <ExternalLink key={pr.url} href={pr.url}>
              <Text style={styles.link}>{pr.title ?? pr.url}</Text>
            </ExternalLink>
          ))}
        </View>
      ) : null}
      {crew.length > 0 ? (
        <View style={styles.stackTight}>
          <SectionTitle colors={colors}>Marineros</SectionTitle>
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
    </Card>
  );
}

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
    <Card colors={colors}>
      <Text style={styles.title}>Nuevo ticket</Text>
      <View style={styles.rowWrap}>
        <Choice
          colors={colors}
          label="Ticket: termina en PR"
          value="ticket"
          onChoose={setKind}
          primary={kind === "ticket"}
        />
        <Choice
          colors={colors}
          label="Spike: termina en RFC"
          value="spike"
          onChoose={setKind}
          primary={kind === "spike"}
        />
      </View>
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
      <Field colors={colors} label="Id" value={id} onChangeText={setId} placeholder="ENG-412" />
      <Field colors={colors} label="Título" value={title} onChangeText={setTitle} />
      <Field colors={colors} label="Descripción" value={body} onChangeText={setBody} multiline />
      <Field
        colors={colors}
        label="Etiquetas"
        value={labels}
        onChangeText={setLabels}
        placeholder="Separadas por comas"
      />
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
    </Card>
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
  const compose = useCallback(() => setComposing(true), []);
  const close = useCallback(() => setComposing(false), []);
  const active = data.tickets.filter((ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status));
  const closed = data.tickets.filter((ticket) => CLOSED_TICKET_STATUSES.has(ticket.status));
  if (data.captains.length === 0) {
    return <Empty colors={colors} title="Sin Capitanes" hint="Primero da de alta un Capitán." />;
  }
  return (
    <View style={styles.stack}>
      {composing ? (
        <NewTicketForm colors={colors} data={data} onDone={close} />
      ) : (
        <View style={styles.row}>
          <Button colors={colors} label="Nuevo ticket" primary onPress={compose} />
        </View>
      )}
      <SectionTitle colors={colors}>En curso · {active.length}</SectionTitle>
      {active.length === 0 ? <Empty colors={colors} title="Ningún ticket en curso" /> : null}
      {active.map((ticket) => (
        <TicketCard
          key={ticket.id}
          colors={colors}
          ticket={ticket}
          data={data}
          navigation={navigation}
        />
      ))}
      {closed.length > 0 ? (
        <SectionTitle colors={colors}>Cerrados · {closed.length}</SectionTitle>
      ) : null}
      {closed.map((ticket) => (
        <TicketCard
          key={ticket.id}
          colors={colors}
          ticket={ticket}
          data={data}
          navigation={navigation}
        />
      ))}
    </View>
  );
}
