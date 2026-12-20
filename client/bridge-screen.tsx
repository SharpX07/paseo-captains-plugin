import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { ExternalLink, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  type AskView,
  answerAskRpc,
  createCaptainRpc,
  createTicketRpc,
  type Overview,
  overviewRpc,
} from "../shared/rpc";
import { SystemChecks } from "./system-checks";

const OVERVIEW_KEY = ["captains", "overview"] as const;
const TABS = [
  { id: "buzon", label: "Buzón" },
  { id: "tickets", label: "Tickets" },
  { id: "capitanes", label: "Capitanes" },
  { id: "consumo", label: "Consumo" },
  { id: "sistema", label: "Sistema" },
] as const;
type TabId = (typeof TABS)[number]["id"];

type Colors = PluginScreenProps["theme"]["colors"];

function isTab(value: string | undefined): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

function useOverview() {
  const fetchOverview = useRpc(overviewRpc);
  return useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => fetchOverview({}),
    refetchInterval: 10_000,
  });
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function Card({ colors, children }: { colors: Colors; children: ReactNode }) {
  return (
    <View
      style={{
        padding: 12,
        borderRadius: 8,
        backgroundColor: colors.surface1,
        borderWidth: 1,
        borderColor: colors.border,
        gap: 6,
      }}
    >
      {children}
    </View>
  );
}

function Button({
  colors,
  label,
  onPress,
  primary,
  disabled,
}: {
  colors: Colors;
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 6,
        backgroundColor: primary ? colors.accent : colors.surface2,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: primary ? colors.accentForeground : colors.foreground }}>{label}</Text>
    </Pressable>
  );
}

function Field({
  colors,
  label,
  value,
  onChangeText,
  multiline,
  placeholder,
}: {
  colors: Colors;
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={colors.foregroundMuted}
        style={{
          color: colors.foreground,
          backgroundColor: colors.surface0,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: 6,
          padding: 8,
          minHeight: multiline ? 96 : undefined,
          textAlignVertical: multiline ? "top" : "center",
        }}
      />
    </View>
  );
}

function Muted({ colors, children }: { colors: Colors; children: ReactNode }) {
  return <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{children}</Text>;
}

function Title({ colors, children }: { colors: Colors; children: ReactNode }) {
  return <Text style={{ color: colors.foreground, fontWeight: "600" }}>{children}</Text>;
}

// Buzón

function AskCard({ colors, ask }: { colors: Colors; ask: AskView }) {
  const answer = useRpc(answerAskRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [custom, setCustom] = useState("");
  const mutation = useMutation({
    mutationFn: (text: string) => answer({ id: ask.id, answer: text }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY }),
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  const pending = ask.status === "pendiente";
  return (
    <Card colors={colors}>
      <Muted colors={colors}>
        {[
          ask.urgent ? "URGENTE" : null,
          ask.captainId,
          ask.ticketId,
          ask.kind,
          ask.expiresAt ? `vence ${new Date(ask.expiresAt).toLocaleString()}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Muted>
      <Title colors={colors}>{ask.question}</Title>
      {ask.context ? <Text style={{ color: colors.foreground }}>{ask.context}</Text> : null}
      {ask.recommendation ? <Muted colors={colors}>Recomienda: {ask.recommendation}</Muted> : null}
      {pending ? (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {ask.options.map((option) => (
              <Button
                key={option}
                colors={colors}
                label={option}
                primary={option === ask.recommendation}
                disabled={mutation.isPending}
                onPress={() => mutation.mutate(option)}
              />
            ))}
          </View>
          <Field
            colors={colors}
            label="Otra respuesta"
            value={custom}
            onChangeText={setCustom}
            placeholder="Escribe si ninguna opción sirve"
          />
          {custom.trim() ? (
            <Button
              colors={colors}
              label="Enviar respuesta"
              disabled={mutation.isPending}
              onPress={() => mutation.mutate(custom.trim())}
            />
          ) : null}
        </>
      ) : (
        <Muted colors={colors}>
          {ask.status}: {ask.answer ?? "sin respuesta"}
        </Muted>
      )}
    </Card>
  );
}

function Buzon({ colors, data }: { colors: Colors; data: Overview }) {
  const pending = data.asks.filter((ask) => ask.status === "pendiente");
  const closed = data.asks.filter((ask) => ask.status !== "pendiente").slice(0, 10);
  return (
    <View style={{ gap: 12 }}>
      {pending.length === 0 ? <Muted colors={colors}>Nada pendiente.</Muted> : null}
      {pending
        .sort((a, b) => Number(b.urgent) - Number(a.urgent))
        .map((ask) => (
          <AskCard key={ask.id} colors={colors} ask={ask} />
        ))}
      {closed.length > 0 ? <Title colors={colors}>Cerradas</Title> : null}
      {closed.map((ask) => (
        <AskCard key={ask.id} colors={colors} ask={ask} />
      ))}
    </View>
  );
}

// Tickets

function NewTicket({ colors, data }: { colors: Colors; data: Overview }) {
  const create = useRpc(createTicketRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  // Empty: the Práctico decides.
  const [captainId, setCaptainId] = useState("");
  const [kind, setKind] = useState<"ticket" | "spike">("ticket");
  const [labels, setLabels] = useState("");
  const [id, setId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const mutation = useMutation({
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
      setId("");
      setTitle("");
      setBody("");
      setLabels("");
      return queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  if (data.captains.length === 0) {
    return <Muted colors={colors}>Primero da de alta un Capitán.</Muted>;
  }
  return (
    <Card colors={colors}>
      <Title colors={colors}>Nuevo ticket</Title>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button
          colors={colors}
          label="Ticket: termina en PR"
          primary={kind === "ticket"}
          onPress={() => setKind("ticket")}
        />
        <Button
          colors={colors}
          label="Spike: termina en RFC"
          primary={kind === "spike"}
          onPress={() => setKind("spike")}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button
          colors={colors}
          label="Que decida el Práctico"
          primary={captainId === ""}
          onPress={() => setCaptainId("")}
        />
        {data.captains.map((captain) => (
          <Button
            key={captain.id}
            colors={colors}
            label={captain.id}
            primary={captain.id === captainId}
            onPress={() => setCaptainId(captain.id)}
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
      <Button
        colors={colors}
        label={captainId ? "Enviar al Capitán" : "Enviar al Práctico"}
        primary
        disabled={mutation.isPending || !id.trim() || !title.trim()}
        onPress={() => mutation.mutate()}
      />
    </Card>
  );
}

function Tickets({ colors, data }: { colors: Colors; data: Overview }) {
  return (
    <View style={{ gap: 12 }}>
      <NewTicket colors={colors} data={data} />
      {data.tickets.map((ticket) => {
        const crew = data.marineros.filter((marinero) => marinero.ticketId === ticket.id);
        return (
          <Card key={ticket.id} colors={colors}>
            <Muted colors={colors}>
              {ticket.id}
              {ticket.kind === "spike" ? " · spike" : ""} · {ticket.captainId} · {ticket.status}
            </Muted>
            <Title colors={colors}>{ticket.title}</Title>
            {ticket.summary ? (
              <Text style={{ color: colors.foreground }}>{ticket.summary}</Text>
            ) : null}
            {ticket.inspection ? (
              <Muted colors={colors}>
                Inspector, ronda {ticket.inspection.round}: {ticket.inspection.status}
                {ticket.inspection.summary ? ` · ${ticket.inspection.summary}` : ""}
                {ticket.inspection.reportPath ? ` · ${ticket.inspection.reportPath}` : ""}
              </Muted>
            ) : null}
            {ticket.prs.map((pr) => (
              <ExternalLink key={pr.url} href={pr.url}>
                <Text style={{ color: colors.accent }}>{pr.title ?? pr.url}</Text>
              </ExternalLink>
            ))}
            {crew.map((marinero) => (
              <Muted key={marinero.agentId} colors={colors}>
                Marinero {marinero.title ?? marinero.agentId.slice(0, 8)}
                {marinero.serverId ? " (estación)" : ""}: {marinero.status}
                {marinero.summary ? ` · ${marinero.summary}` : ""}
              </Muted>
            ))}
          </Card>
        );
      })}
    </View>
  );
}

// Capitanes

function NewCaptain({ colors }: { colors: Colors }) {
  const create = useRpc(createCaptainRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [id, setId] = useState("");
  const [domain, setDomain] = useState("");
  const [repo, setRepo] = useState("");
  const mutation = useMutation({
    mutationFn: () => create({ id, domain, repo }),
    onSuccess: (captain) => {
      toast.show(`Capitán ${captain.id} listo`, { variant: "success" });
      setId("");
      setDomain("");
      setRepo("");
      return queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    },
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  return (
    <Card colors={colors}>
      <Title colors={colors}>Nuevo Capitán</Title>
      <Field
        colors={colors}
        label="Nombre"
        value={id}
        onChangeText={setId}
        placeholder="capitan-pagos"
      />
      <Field
        colors={colors}
        label="Dominio"
        value={domain}
        onChangeText={setDomain}
        placeholder="pagos"
      />
      <Field
        colors={colors}
        label="Repo"
        value={repo}
        onChangeText={setRepo}
        placeholder="/ruta/al/repo"
      />
      <Button
        colors={colors}
        label="Dar de alta"
        primary
        disabled={mutation.isPending || !id.trim() || !domain.trim() || !repo.trim()}
        onPress={() => mutation.mutate()}
      />
    </Card>
  );
}

function Captains({ colors, data }: { colors: Colors; data: Overview }) {
  return (
    <View style={{ gap: 12 }}>
      {data.captains.map((captain) => (
        <Card key={captain.id} colors={colors}>
          <Title colors={colors}>{captain.id}</Title>
          <Muted colors={colors}>
            Dominio {captain.domain} · agente {captain.agentStatus ?? "sin agente"} ·{" "}
            {captain.marineros} Marineros
          </Muted>
          <Muted colors={colors}>{captain.repo}</Muted>
        </Card>
      ))}
      <NewCaptain colors={colors} />
    </View>
  );
}

// Consumo

function formatTokens(tokens: number) {
  return tokens >= 1_000_000
    ? `${(tokens / 1_000_000).toFixed(1)} M`
    : tokens >= 1_000
      ? `${Math.round(tokens / 1_000)} k`
      : String(tokens);
}

function Consumption({ colors, data }: { colors: Colors; data: Overview }) {
  const byCaptain = new Map<string, Overview["usageToday"]>();
  for (const row of data.usageToday) {
    const key = row.captainId ?? "sin Capitán";
    byCaptain.set(key, [...(byCaptain.get(key) ?? []), row]);
  }
  const limit = data.budget.perCaptainPerDay;
  return (
    <View style={{ gap: 12 }}>
      <Muted colors={colors}>
        Hoy. Presupuesto en {data.budget.mode}: {limit ?? "sin límite"} por Capitán,{" "}
        {data.budget.perDay ?? "sin límite"} en total.
      </Muted>
      {byCaptain.size === 0 ? <Muted colors={colors}>Sin turnos hoy.</Muted> : null}
      {[...byCaptain.entries()].map(([captainId, rows]) => {
        const wakes = rows.find((row) => row.role === "capitan")?.turns ?? 0;
        const cost = rows.reduce((sum, row) => sum + row.costUsd, 0);
        const tokens = rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
        return (
          <Card key={captainId} colors={colors}>
            <Title colors={colors}>{captainId}</Title>
            <Text style={{ color: colors.foreground }}>
              {wakes} despertares · {formatTokens(tokens)} tokens · US$ {cost.toFixed(2)}
            </Text>
            {rows.map((row) => (
              <Muted key={row.role} colors={colors}>
                {row.role}: {row.turns} turnos · {formatTokens(row.inputTokens)} entrada ·{" "}
                {formatTokens(row.outputTokens)} salida · US$ {row.costUsd.toFixed(2)}
              </Muted>
            ))}
          </Card>
        );
      })}
    </View>
  );
}

export function BridgeScreen({ theme, layout, params }: PluginScreenProps) {
  const { colors } = theme;
  const overview = useOverview();
  const [tab, setTab] = useState<TabId>(isTab(params.tab) ? params.tab : "buzon");
  const data = overview.data;
  const pendingAsks = data?.asks.filter((ask) => ask.status === "pendiente").length ?? 0;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 16 }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {TABS.map((item) => (
          <Button
            key={item.id}
            colors={colors}
            label={
              item.id === "buzon" && pendingAsks > 0 ? `${item.label} (${pendingAsks})` : item.label
            }
            primary={item.id === tab}
            onPress={() => setTab(item.id)}
          />
        ))}
      </View>
      {overview.error ? (
        <Text style={{ color: colors.statusDanger }}>{errorText(overview.error)}</Text>
      ) : null}
      {tab === "sistema" ? <SystemChecks colors={colors} /> : null}
      {tab !== "sistema" && !data ? <Muted colors={colors}>Cargando…</Muted> : null}
      {data && tab === "buzon" ? <Buzon colors={colors} data={data} /> : null}
      {data && tab === "tickets" ? <Tickets colors={colors} data={data} /> : null}
      {data && tab === "capitanes" ? <Captains colors={colors} data={data} /> : null}
      {data && tab === "consumo" ? <Consumption colors={colors} data={data} /> : null}
    </ScrollView>
  );
}
