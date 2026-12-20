import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { type AskView, answerAskRpc, type Overview } from "../shared/rpc";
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
} from "./kit";
import { errorText, OVERVIEW_KEY, relativeTime, shortName } from "./overview";

function AskHeader({ colors, ask, data }: { colors: Colors; ask: AskView; data: Overview }) {
  const styles = stylesFor(colors);
  const captain = data.captains.find((item) => item.id === ask.captainId);
  return (
    <View style={styles.row}>
      {captain ? <CaptainAvatar {...lookFor(captain, data.asks)} size={28} /> : null}
      <View style={styles.grow}>
        <Text style={styles.title}>{captain ? shortName(captain.id) : "Harness"}</Text>
        <Text style={styles.muted}>{relativeTime(ask.createdAt)}</Text>
      </View>
      <View style={styles.rowWrap}>
        {ask.urgent ? <Chip colors={colors} label="Urgente" tone="warning" /> : null}
        {ask.ticketId ? <Chip colors={colors} label={ask.ticketId} /> : null}
        <Chip colors={colors} label={ask.kind} />
      </View>
    </View>
  );
}

function AskCard({ colors, ask, data }: { colors: Colors; ask: AskView; data: Overview }) {
  const styles = stylesFor(colors);
  const answer = useRpc(answerAskRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [custom, setCustom] = useState("");
  const { mutate, isPending } = useMutation({
    mutationFn: (text: string) => answer({ id: ask.id, answer: text }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY }),
    onError: (error) => toast.show(errorText(error), { variant: "error" }),
  });
  const sendCustom = useCallback(() => mutate(custom.trim()), [mutate, custom]);
  const open = ask.status === "pendiente";
  return (
    <Card colors={colors} urgent={open && ask.urgent}>
      <AskHeader colors={colors} ask={ask} data={data} />
      <Text style={styles.title}>{ask.question}</Text>
      {ask.context ? <Text style={styles.body}>{ask.context}</Text> : null}
      {ask.recommendation ? (
        <View style={styles.callout}>
          <Text style={styles.sectionTitle}>Recomienda</Text>
          <Text style={styles.body}>{ask.recommendation}</Text>
        </View>
      ) : null}
      {ask.expiresAt && open ? (
        <Text style={styles.muted}>
          Vence {new Date(ask.expiresAt).toLocaleString()}
          {ask.defaultOption ? `; si no respondes: ${ask.defaultOption}` : ""}
        </Text>
      ) : null}
      {open ? (
        <View style={styles.stack}>
          <View style={styles.rowWrap}>
            {ask.options.map((option) => (
              <Choice
                key={option}
                colors={colors}
                label={option}
                value={option}
                onChoose={mutate}
                primary={option === ask.recommendation}
                disabled={isPending}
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
              disabled={isPending}
              onPress={sendCustom}
            />
          ) : null}
        </View>
      ) : (
        <Text style={styles.muted}>
          {ask.status}: {ask.answer ?? "sin respuesta"}
        </Text>
      )}
    </Card>
  );
}

function byUrgency(a: AskView, b: AskView) {
  return Number(b.urgent) - Number(a.urgent) || a.createdAt.localeCompare(b.createdAt);
}

// Pending asks first, the most urgent on top; a few closed ones below for context.
export function Buzon({
  colors,
  data,
  captainId,
}: {
  colors: Colors;
  data: Overview;
  captainId?: string;
}) {
  const styles = stylesFor(colors);
  const mine = captainId ? data.asks.filter((ask) => ask.captainId === captainId) : data.asks;
  const open = mine.filter((ask) => ask.status === "pendiente").sort(byUrgency);
  const closed = mine.filter((ask) => ask.status !== "pendiente").slice(0, captainId ? 5 : 10);
  return (
    <View style={styles.stack}>
      {open.length === 0 ? (
        <Empty
          colors={colors}
          title="Nada pendiente"
          hint="Cuando un Capitán necesite que decidas algo, aparece aquí."
        />
      ) : null}
      {open.map((ask) => (
        <AskCard key={ask.id} colors={colors} ask={ask} data={data} />
      ))}
      {closed.length > 0 ? <SectionTitle colors={colors}>Cerradas</SectionTitle> : null}
      {closed.map((ask) => (
        <AskCard key={ask.id} colors={colors} ask={ask} data={data} />
      ))}
    </View>
  );
}
