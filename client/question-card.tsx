import { Markdown, TextInput } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Colors } from "./kit";
import type { ChatPermission, PermissionResponse } from "./permission-types";
import {
  buildAnswers,
  isAnswered,
  type OtherTexts,
  parseQuestions,
  type QuestionItem,
  type Selections,
  takesText,
} from "./question-model";

// The AskUserQuestion form, one question at a time. It replicates Paseo's
// packages/app/src/components/question-form-card.tsx and answers through the same
// `respondToPermission` call: `allow` with the input plus `answers`, or `deny`.

type Styles = ReturnType<typeof buildStyles>;

const CHECKED = { checked: true };
const UNCHECKED = { checked: false };

interface RowProps {
  styles: Styles;
  option: QuestionItem["options"][number];
  index: number;
  selected: boolean;
  multiple: boolean;
  disabled: boolean;
  onToggle: (index: number) => void;
}

function OptionRow({ styles, option, index, selected, multiple, disabled, onToggle }: RowProps) {
  const toggle = useCallback(() => onToggle(index), [onToggle, index]);
  const mark = multiple ? styles.checkbox : styles.radio;
  return (
    <Pressable
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={selected ? CHECKED : UNCHECKED}
      accessibilityLabel={option.label}
      disabled={disabled}
      onPress={toggle}
      style={selected ? styles.optionSelected : styles.option}
    >
      <View style={selected ? styles.markOn : mark}>
        {selected ? <View style={styles.markDot} /> : null}
      </View>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{option.label}</Text>
        {option.description ? <Text style={styles.optionHint}>{option.description}</Text> : null}
      </View>
    </Pressable>
  );
}

interface FormProps {
  colors: Colors;
  permission: ChatPermission;
  questions: QuestionItem[];
  onRespond: (id: string, response: PermissionResponse) => Promise<void>;
}

function QuestionForm({ colors, permission, questions, onRespond }: FormProps) {
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const [active, setActive] = useState(0);
  const [selections, setSelections] = useState<Selections>({});
  const [others, setOthers] = useState<OtherTexts>({});
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const question = questions[Math.min(active, questions.length - 1)];
  const index = questions.indexOf(question);
  const last = index === questions.length - 1;
  const ready = last
    ? questions.every((item, at) => isAnswered(item, at, selections, others))
    : isAnswered(question, index, selections, others);

  const toggle = useCallback(
    (option: number) => {
      const current = selections[index] ?? new Set<number>();
      const next = new Set(question.multiSelect ? current : []);
      if (current.has(option)) next.delete(option);
      else next.add(option);
      setSelections((all) => ({ ...all, [index]: next }));
      // Single-select: an option and a custom answer replace each other.
      if (!question.multiSelect) setOthers((all) => ({ ...all, [index]: "" }));
    },
    [selections, index, question],
  );
  const type = useCallback(
    (value: string) => {
      setOthers((all) => ({ ...all, [index]: value }));
      if (!question.multiSelect && value) setSelections((all) => ({ ...all, [index]: new Set() }));
    },
    [index, question],
  );
  const send = useCallback(
    (response: PermissionResponse) => {
      setSending(true);
      setFailed(false);
      onRespond(permission.id, response).catch(() => {
        setSending(false);
        setFailed(true);
      });
    },
    [onRespond, permission.id],
  );
  const answers = useCallback(
    (): PermissionResponse => ({
      behavior: "allow",
      updatedInput: { ...permission.input, answers: buildAnswers(questions, selections, others) },
    }),
    [permission.input, questions, selections, others],
  );
  const primary = useCallback(() => {
    if (!ready || sending) return;
    if (last) send(answers());
    else setActive(index + 1);
  }, [ready, sending, last, send, answers, index]);
  const back = useCallback(() => setActive(index - 1), [index]);
  const dismiss = useCallback(
    () => send({ behavior: "deny", message: "Dismissed by user" }),
    [send],
  );

  const blocked = sending || !ready;
  return (
    <View style={styles.card}>
      {questions.length > 1 ? (
        <Text style={styles.step}>
          {`Pregunta ${index + 1} de ${questions.length} · ${question.header}`}
        </Text>
      ) : null}
      <Markdown>{question.question}</Markdown>
      {question.options.map((option, at) => (
        <OptionRow
          key={option.label}
          styles={styles}
          option={option}
          index={at}
          selected={selections[index]?.has(at) ?? false}
          multiple={question.multiSelect}
          disabled={sending}
          onToggle={toggle}
        />
      ))}
      {takesText(question) ? (
        <TextInput
          accessibilityLabel={question.question}
          value={others[index] ?? ""}
          onChangeText={type}
          onSubmitEditing={primary}
          editable={!sending}
          placeholder={
            question.placeholder ?? (question.options.length > 0 ? "Otro…" : "Tu respuesta")
          }
          placeholderTextColor={colors.foregroundMuted}
          style={styles.other}
        />
      ) : null}
      {failed ? <Text style={styles.error}>No se pudo enviar la respuesta. Reintenta.</Text> : null}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={sending}
          onPress={dismiss}
          style={styles.dismiss}
        >
          <Text style={styles.dismissText}>Descartar</Text>
        </Pressable>
        {index > 0 ? (
          <Pressable accessibilityRole="button" onPress={back} style={styles.dismiss}>
            <Text style={styles.dismissText}>Atrás</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          disabled={blocked}
          onPress={primary}
          style={blocked ? styles.primaryOff : styles.primary}
        >
          <Text style={styles.primaryText}>{last ? "Enviar respuestas" : "Siguiente"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function QuestionCard({
  colors,
  permission,
  onRespond,
}: {
  colors: Colors;
  permission: ChatPermission;
  onRespond: (id: string, response: PermissionResponse) => Promise<void>;
}) {
  const questions = useMemo(() => parseQuestions(permission.input), [permission.input]);
  if (!questions) return null;
  return (
    <QuestionForm
      key={permission.id}
      colors={colors}
      permission={permission}
      questions={questions}
      onRespond={onRespond}
    />
  );
}

function buildStyles(c: Colors) {
  const mark = {
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: c.border,
    marginTop: 1,
  } as const;
  const option = {
    flexDirection: "row",
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
  } as const;
  const button = { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 16 };
  return StyleSheet.create({
    card: {
      marginTop: 14,
      marginLeft: 38, // the avatar column plus its gap
      padding: 14,
      gap: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.statusWarning,
      backgroundColor: c.surface1,
      maxWidth: 520,
    },
    step: { color: c.foregroundMuted, fontSize: 12 },
    option,
    optionSelected: { ...option, borderColor: c.accent, backgroundColor: c.surface2 },
    checkbox: { ...mark, borderRadius: 4 },
    radio: { ...mark, borderRadius: 9 },
    markOn: { ...mark, borderRadius: 9, borderColor: c.accent },
    markDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent },
    optionText: { flex: 1, gap: 2 },
    optionLabel: { color: c.foreground, fontSize: 14, fontWeight: "500" },
    optionHint: { color: c.foregroundMuted, fontSize: 12, lineHeight: 17 },
    other: {
      color: c.foreground,
      fontSize: 14,
      padding: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
    error: { color: c.statusDanger, fontSize: 12 },
    actions: { flexDirection: "row", gap: 8, marginTop: 2 },
    dismiss: { ...button, backgroundColor: c.surface2 },
    dismissText: { color: c.foreground, fontSize: 13, fontWeight: "500" },
    primary: { ...button, backgroundColor: c.accent },
    primaryOff: { ...button, backgroundColor: c.accent, opacity: 0.5 },
    primaryText: { color: c.accentForeground, fontSize: 13, fontWeight: "600" },
  });
}
