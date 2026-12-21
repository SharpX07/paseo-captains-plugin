import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Colors } from "./kit";
import { type TaskRow, type TaskState, tasksDone } from "./task-model";

// Rows past this scroll, so a long list never pushes the composer off the screen.
const MAX_HEIGHT = 168;

const EXPANDED = { expanded: true };
const COLLAPSED = { expanded: false };

const ICONS: Record<TaskState, string> = {
  pending: "Circle",
  running: "CircleDot",
  done: "CircleCheck",
};

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function taskStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  return StyleSheet.create({
    wrap: { width: "100%", marginBottom: 8, gap: 6 },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 6,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 14,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
    },
    pillText: { color: c.foregroundMuted, fontSize: 12, lineHeight: 16 },
    panel: {
      borderRadius: 14,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
    },
    scroll: { maxHeight: MAX_HEIGHT },
    list: { padding: 10, gap: 6 },
    row: { flexDirection: "row", alignItems: "center", gap: 8 },
    pending: { flexShrink: 1, color: c.foregroundMuted, fontSize: 14, lineHeight: 19 },
    running: { flexShrink: 1, color: c.foreground, fontSize: 14, lineHeight: 19 },
    done: {
      flexShrink: 1,
      color: c.foregroundMuted,
      fontSize: 14,
      lineHeight: 19,
      textDecorationLine: "line-through",
    },
  });
}

function iconColor(colors: Colors, state: TaskState) {
  return state === "running" ? colors.accent : colors.foregroundMuted;
}

// The agent's task list above the composer, as Paseo shows it above its own: a pill with the
// progress that opens the list. Nothing renders while the agent has no list.
export function TaskPill({ colors, tasks }: { colors: Colors; tasks: readonly TaskRow[] }) {
  const styles = taskStyles(colors);
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((value) => !value), []);
  if (tasks.length === 0) return null;
  const label = `${tasksDone(tasks)}/${tasks.length} tareas`;
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={open ? EXPANDED : COLLAPSED}
        onPress={toggle}
        style={styles.pill}
      >
        <Icon name="ListChecks" size={14} color={colors.foregroundMuted} />
        <Text style={styles.pillText}>{label}</Text>
        <Icon name={open ? "ChevronDown" : "ChevronUp"} size={14} color={colors.foregroundMuted} />
      </Pressable>
      {open ? (
        <View style={styles.panel}>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
            {tasks.map((task) => (
              <View key={task.key} style={styles.row} accessibilityLabel={task.text}>
                <Icon name={ICONS[task.state]} size={16} color={iconColor(colors, task.state)} />
                <Text style={styles[task.state]}>{task.text}</Text>
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
