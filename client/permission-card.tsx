import { Markdown, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Colors } from "./kit";
import { actionsOf, type PermissionAction, planOf, summaryOf } from "./permission-model";
import type { ChatPermission, PermissionResponse } from "./permission-types";

// A permission or plan request with the actions the agent offers. It replicates Paseo's
// packages/app/src/agent-stream/view.tsx `PermissionRequestCard` and plan-card.tsx: a plan shows
// its Markdown before the buttons, and a button answers with its `selectedActionId`.

// The permission card's indent: the avatar column plus its gap.
const INDENT = 38;

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function stylesFor(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

type Styles = ReturnType<typeof stylesFor>;

function responseFor(action: PermissionAction): PermissionResponse {
  return action.behavior === "allow"
    ? { behavior: "allow", selectedActionId: action.id }
    : { behavior: "deny", selectedActionId: action.id, message: "Denied by user" };
}

function buttonStyle(styles: Styles, action: PermissionAction, busy: boolean) {
  if (busy) return styles.off;
  return action.variant === "primary" ? styles.primary : styles.secondary;
}

interface ButtonProps {
  styles: Styles;
  action: PermissionAction;
  busy: boolean;
  onPress: (action: PermissionAction) => void;
}

function ActionButton({ styles, action, busy, onPress }: ButtonProps) {
  const press = useCallback(() => onPress(action), [onPress, action]);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={press}
      style={buttonStyle(styles, action, busy)}
    >
      <Text style={action.variant === "primary" ? styles.primaryText : styles.text}>
        {action.label}
      </Text>
    </Pressable>
  );
}

export function PermissionCard({
  colors,
  permission,
  onRespond,
}: {
  colors: Colors;
  permission: ChatPermission;
  onRespond: (id: string, response: PermissionResponse) => Promise<void>;
}) {
  const styles = stylesFor(colors);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const answer = useCallback(
    (action: PermissionAction) => {
      setBusy(true);
      onRespond(permission.id, responseFor(action)).catch((error: unknown) => {
        setBusy(false);
        toast.show(error instanceof Error ? error.message : String(error), { variant: "error" });
      });
    },
    [onRespond, permission.id, toast],
  );
  // A long plan opens in full with «Ver todo», as Paseo's PlanCard expands.
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((value) => !value), []);
  const plan = planOf(permission);
  const summary = plan ? undefined : summaryOf(permission);
  const title =
    permission.kind === "plan" ? "Plan propuesto" : (permission.title ?? permission.name);
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {permission.description ? <Text style={styles.hint}>{permission.description}</Text> : null}
      {plan ? (
        <ScrollView style={expanded ? styles.planOpen : styles.plan} nestedScrollEnabled>
          <Markdown>{plan}</Markdown>
        </ScrollView>
      ) : null}
      {plan ? (
        <Pressable accessibilityRole="button" onPress={toggle}>
          <Text style={styles.toggle}>{expanded ? "Contraer el plan" : "Ver todo el plan"}</Text>
        </Pressable>
      ) : null}
      {summary ? (
        <Text style={styles.summary} numberOfLines={6}>
          {summary}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {actionsOf(permission).map((action) => (
          <ActionButton
            key={action.id}
            styles={styles}
            action={action}
            busy={busy}
            onPress={answer}
          />
        ))}
      </View>
    </View>
  );
}

function buildStyles(c: Colors) {
  const button = { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 16 };
  return StyleSheet.create({
    card: {
      marginTop: 14,
      marginLeft: INDENT,
      padding: 14,
      gap: 8,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.statusWarning,
      backgroundColor: c.surface1,
      maxWidth: 520,
    },
    title: { color: c.foreground, fontSize: 14, fontWeight: "600" },
    hint: { color: c.foregroundMuted, fontSize: 13, lineHeight: 18 },
    plan: {
      maxHeight: 320,
      padding: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
    planOpen: { padding: 10, borderRadius: 12, borderWidth: 1, borderColor: c.border },
    toggle: { color: c.accent, fontSize: 12, fontWeight: "500" },
    summary: { color: c.foreground, fontSize: 12, fontFamily: "monospace", lineHeight: 17 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
    primary: { ...button, backgroundColor: c.accent },
    secondary: { ...button, backgroundColor: c.surface2 },
    off: { ...button, backgroundColor: c.surface2, opacity: 0.5 },
    primaryText: { color: c.accentForeground, fontSize: 13, fontWeight: "600" },
    text: { color: c.foreground, fontSize: 13, fontWeight: "500" },
  });
}
