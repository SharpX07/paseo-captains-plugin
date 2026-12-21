// Adaptado de paseo-bots (MIT): client/chat/stream/InteractionCard.tsx
import { useRpc } from "@getpaseo/plugin/client";
import { Markdown, TextInput } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  answerSummary,
  type CardField,
  type CardResponse,
  type CardSpec,
  cardGetRpc,
  cardRespondRpc,
  initialResponse,
} from "../shared/cards";
import { Button, Choice, type Colors } from "./kit";
import { errorText } from "./overview";

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function cardStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  const box = { padding: 10, borderRadius: 12, borderWidth: 1, borderColor: c.border };
  return StyleSheet.create({
    card: {
      marginTop: 10,
      marginLeft: 38, // the avatar column plus its gap
      padding: 14,
      gap: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.accent,
      backgroundColor: c.surface1,
      maxWidth: 520,
    },
    done: { borderColor: c.border },
    title: { color: c.foreground, fontSize: 14, fontWeight: "600" },
    muted: { color: c.foregroundMuted, fontSize: 12, lineHeight: 17 },
    preview: { ...box, maxHeight: 260 },
    input: { ...box, color: c.foreground, fontSize: 14 },
    draft: { ...box, color: c.foreground, fontSize: 14, minHeight: 120 },
    label: { color: c.foreground, fontSize: 13, fontWeight: "500" },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    error: { color: c.statusDanger, fontSize: 12 },
  });
}

function FieldInput(props: {
  colors: Colors;
  field: CardField;
  value: string;
  onChange: (id: string, value: string) => void;
}) {
  const { colors, field, value, onChange } = props;
  const styles = cardStyles(colors);
  const change = useCallback((text: string) => onChange(field.id, text), [onChange, field.id]);
  return (
    <View>
      <Text style={styles.label}>
        {field.label}
        {field.required ? " *" : ""}
      </Text>
      {field.kind === "select" ? (
        <View style={styles.row}>
          {field.options.map((option) => (
            <Choice
              key={option}
              colors={colors}
              label={option}
              value={option}
              primary={option === value}
              onChoose={change}
            />
          ))}
        </View>
      ) : (
        <TextInput
          accessibilityLabel={field.label}
          value={value}
          onChangeText={change}
          multiline={field.kind === "textarea"}
          placeholder={field.placeholder}
          placeholderTextColor={colors.foregroundMuted}
          style={styles.input}
        />
      )}
    </View>
  );
}

function PendingCard({
  colors,
  spec,
  busy,
  onAnswer,
}: {
  colors: Colors;
  spec: CardSpec;
  busy: boolean;
  onAnswer: (response: CardResponse) => void;
}) {
  const styles = cardStyles(colors);
  const [answer, setAnswer] = useState(() => initialResponse(spec));
  const setValue = useCallback(
    (id: string, value: string) =>
      setAnswer((current) => ({ ...current, values: { ...current.values, [id]: value } })),
    [],
  );
  const setText = useCallback((text: string) => setAnswer((current) => ({ ...current, text })), []);
  const toggle = useCallback(
    (id: string) =>
      setAnswer((current) => {
        const on = current.selected.includes(id);
        const many = spec.kind === "choice" && spec.multiple;
        const rest = many ? current.selected.filter((entry) => entry !== id) : [];
        return { ...current, selected: on ? rest : [...rest, id] };
      }),
    [spec],
  );
  const act = useCallback((action: string) => onAnswer({ ...answer, action }), [onAnswer, answer]);
  const fields = spec.kind === "form" || spec.kind === "draft" ? spec.fields : [];
  return (
    <>
      {spec.kind === "confirm" && spec.preview ? (
        <View style={styles.preview}>
          <Markdown>{spec.preview}</Markdown>
        </View>
      ) : null}
      {spec.kind === "draft" ? (
        <TextInput
          accessibilityLabel="Borrador"
          value={answer.text}
          onChangeText={setText}
          multiline
          style={styles.draft}
        />
      ) : null}
      {spec.kind === "choice" ? (
        <View style={styles.row}>
          {spec.options.map((option) => (
            <Choice
              key={option.id}
              colors={colors}
              label={option.label}
              value={option.id}
              primary={answer.selected.includes(option.id)}
              onChoose={toggle}
            />
          ))}
        </View>
      ) : null}
      {fields.map((field) => (
        <FieldInput
          key={field.id}
          colors={colors}
          field={field}
          value={answer.values[field.id] ?? ""}
          onChange={setValue}
        />
      ))}
      <View style={styles.row}>
        {spec.kind === "confirm" ? (
          spec.actions.map((action) => (
            <Choice
              key={action.id}
              colors={colors}
              label={action.label}
              value={action.id}
              primary={action.primary}
              disabled={busy}
              onChoose={act}
            />
          ))
        ) : (
          <Choice
            colors={colors}
            label={spec.kind === "draft" ? "Aprobar borrador" : "Enviar"}
            value="submit"
            primary
            disabled={busy}
            onChoose={act}
          />
        )}
        <Choice colors={colors} label="Descartar" value="dismiss" disabled={busy} onChoose={act} />
      </View>
    </>
  );
}

// A card the Capitán showed with show_card. Its state comes from the daemon, so an answer given
// on another device shows here too.
export function CardView({ colors, cardId }: { colors: Colors; cardId: string }) {
  const styles = cardStyles(colors);
  const queryClient = useQueryClient();
  const getCard = useRpc(cardGetRpc);
  const respond = useRpc(cardRespondRpc);
  const key = ["captains", "card", cardId];
  const query = useQuery({ queryKey: key, queryFn: () => getCard({ id: cardId }) });
  const answer = useMutation({
    mutationFn: (response: CardResponse) => respond({ id: cardId, response }),
    onSuccess: (result) => queryClient.setQueryData(key, result),
  });
  const { mutate } = answer;
  const onAnswer = useCallback((response: CardResponse) => mutate(response), [mutate]);
  const retry = useCallback(() => void query.refetch(), [query]);
  const card = query.data?.card;
  if (!card) {
    return (
      <View style={styles.card}>
        <Text style={styles.muted}>
          {query.isLoading ? "Cargando la tarjeta…" : "Esta tarjeta ya no está."}
        </Text>
        {query.error ? <Button colors={colors} label="Reintentar" onPress={retry} /> : null}
      </View>
    );
  }
  const pending = card.status === "pending";
  return (
    <View style={pending ? styles.card : StyleSheet.compose(styles.card, styles.done)}>
      <Text style={styles.title}>{card.spec.title}</Text>
      {card.spec.description ? <Text style={styles.muted}>{card.spec.description}</Text> : null}
      {pending ? (
        <PendingCard colors={colors} spec={card.spec} busy={answer.isPending} onAnswer={onAnswer} />
      ) : (
        <Text style={styles.muted}>{answerSummary(card)}</Text>
      )}
      {answer.error ? <Text style={styles.error}>{errorText(answer.error)}</Text> : null}
    </View>
  );
}
