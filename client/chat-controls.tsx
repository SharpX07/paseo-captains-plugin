import { useComposers, usePaseo } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Colors } from "./kit";
import { type GroupableModel, groupModels, type ModelGroups } from "./model-groups";
import { errorText } from "./overview";

interface Option {
  value: string;
  label: string;
  description?: string;
}

const sheets = new WeakMap<Colors, ReturnType<typeof buildStyles>>();
function controlStyles(colors: Colors) {
  let sheet = sheets.get(colors);
  if (!sheet) {
    sheet = buildStyles(colors);
    sheets.set(colors, sheet);
  }
  return sheet;
}

function buildStyles(c: Colors) {
  const pill = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
  };
  return StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 4, flex: 1 },
    anchor: { position: "relative" },
    pill,
    pillOpen: { ...pill, backgroundColor: c.surface2 },
    pillText: { color: c.foregroundMuted, fontSize: 12, fontWeight: "500" },
    pillTextOpen: { color: c.foreground, fontSize: 12, fontWeight: "500" },
    panel: {
      position: "absolute",
      bottom: 36,
      left: 0,
      minWidth: 240,
      maxHeight: 320,
      paddingVertical: 6,
      borderRadius: 12,
      backgroundColor: c.surface1,
      borderWidth: 1,
      borderColor: c.border,
      zIndex: 20,
      shadowColor: "#000",
      shadowOpacity: 0.25,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 8,
    },
    panelTitle: {
      color: c.foregroundMuted,
      fontSize: 11,
      fontWeight: "600",
      letterSpacing: 0.6,
      textTransform: "uppercase",
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    option: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 7,
      paddingHorizontal: 12,
    },
    optionText: { flex: 1, gap: 1 },
    optionLabel: { color: c.foreground, fontSize: 13 },
    optionDescription: { color: c.foregroundMuted, fontSize: 11 },
    check: { width: 14 },
    scroll: { flexShrink: 1 },
    search: {
      marginHorizontal: 10,
      marginBottom: 4,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface2,
      color: c.foreground,
      fontSize: 13,
    },
    groupRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 7,
      paddingHorizontal: 12,
    },
    groupLabel: { color: c.foregroundMuted, fontSize: 12, fontWeight: "500" },
    empty: { color: c.foregroundMuted, fontSize: 12, paddingHorizontal: 12, paddingVertical: 7 },
  });
}

type Styles = ReturnType<typeof controlStyles>;

function OptionRow({
  styles,
  colors,
  option,
  selected,
  onChoose,
}: {
  styles: Styles;
  colors: Colors;
  option: Option;
  selected: boolean;
  onChoose: (value: string) => void;
}) {
  const press = useCallback(() => onChoose(option.value), [onChoose, option.value]);
  return (
    <Pressable accessibilityRole="menuitem" onPress={press} style={styles.option}>
      <View style={styles.check}>
        {selected ? <Icon name="Check" size={14} color={colors.accent} /> : null}
      </View>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{option.label}</Text>
        {option.description ? (
          <Text style={styles.optionDescription} numberOfLines={2}>
            {option.description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

// A quiet pill that opens a short list above the composer.
function Picker({
  styles,
  colors,
  title,
  icon,
  value,
  options,
  onChange,
}: {
  styles: Styles;
  colors: Colors;
  title: string;
  icon: string;
  value: string | null;
  options: readonly Option[];
  onChange: (value: string) => Promise<void>;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((current) => !current), []);
  const choose = useCallback(
    (next: string) => {
      setOpen(false);
      if (next === value) return;
      onChange(next).catch((error: unknown) => toast.show(errorText(error), { variant: "error" }));
    },
    [onChange, toast, value],
  );
  const current = options.find((option) => option.value === value);
  if (options.length === 0) return null;
  return (
    <View style={styles.anchor}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${current?.label ?? "por defecto"}`}
        onPress={toggle}
        style={open ? styles.pillOpen : styles.pill}
      >
        <Icon name={icon} size={13} color={open ? colors.foreground : colors.foregroundMuted} />
        <Text style={open ? styles.pillTextOpen : styles.pillText} numberOfLines={1}>
          {current?.label ?? "Por defecto"}
        </Text>
        <Icon name="ChevronDown" size={12} color={colors.foregroundMuted} />
      </Pressable>
      {open ? (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>{title}</Text>
          {options.map((option) => (
            <OptionRow
              key={option.value}
              styles={styles}
              colors={colors}
              option={option}
              selected={option.value === value}
              onChoose={choose}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const EXPANDED = { expanded: true } as const;
const COLLAPSED = { expanded: false } as const;

function toOption(model: GroupableModel): Option {
  return { value: model.id, label: model.label, description: model.description };
}

// The model pill, like Paseo's own selector: a search box, the current models, and the legacy
// ones folded under «Modelos anteriores (N)». The group opens on its own when the agent already
// runs on a legacy model, or while a search is typed.
function ModelPicker({
  styles,
  colors,
  value,
  catalog,
  onChange,
}: {
  styles: Styles;
  colors: Colors;
  value: string | null;
  catalog: ModelGroups<GroupableModel>;
  onChange: (value: string) => Promise<void>;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [legacyToggled, setLegacyToggled] = useState<boolean | null>(null);
  const models = useMemo(() => [...catalog.current, ...catalog.legacy], [catalog]);
  const groups = useMemo(() => groupModels(models, query, value), [models, query, value]);
  const legacyOpen = legacyToggled ?? (groups.legacyOpen || query.trim() !== "");
  const toggle = useCallback(() => {
    setOpen((current) => !current);
    setQuery("");
    setLegacyToggled(null);
  }, []);
  const toggleLegacy = useCallback(() => setLegacyToggled(!legacyOpen), [legacyOpen]);
  const choose = useCallback(
    (next: string) => {
      setOpen(false);
      if (next === value) return;
      onChange(next).catch((error: unknown) => toast.show(errorText(error), { variant: "error" }));
    },
    [onChange, toast, value],
  );
  const current = models.find((model) => model.id === value);
  if (models.length === 0) return null;
  const row = (model: GroupableModel) => (
    <OptionRow
      key={model.id}
      styles={styles}
      colors={colors}
      option={toOption(model)}
      selected={model.id === value}
      onChoose={choose}
    />
  );
  return (
    <View style={styles.anchor}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Modelo: ${current?.label ?? "por defecto"}`}
        onPress={toggle}
        style={open ? styles.pillOpen : styles.pill}
      >
        <Icon name="Sparkles" size={13} color={open ? colors.foreground : colors.foregroundMuted} />
        <Text style={open ? styles.pillTextOpen : styles.pillText} numberOfLines={1}>
          {current?.label ?? value ?? "Por defecto"}
        </Text>
        <Icon name="ChevronDown" size={12} color={colors.foregroundMuted} />
      </Pressable>
      {open ? (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Modelo</Text>
          <TextInput
            accessibilityLabel="Buscar modelos"
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar modelos…"
            placeholderTextColor={colors.foregroundMuted}
            autoCorrect={false}
            autoCapitalize="none"
            style={styles.search}
          />
          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
            {groups.current.map(row)}
            {groups.legacy.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={legacyOpen ? EXPANDED : COLLAPSED}
                onPress={toggleLegacy}
                style={styles.groupRow}
              >
                <Icon
                  name={legacyOpen ? "ChevronDown" : "ChevronRight"}
                  size={12}
                  color={colors.foregroundMuted}
                />
                <Text style={styles.groupLabel}>
                  {`Modelos anteriores (${groups.legacy.length})`}
                </Text>
              </Pressable>
            ) : null}
            {legacyOpen ? groups.legacy.map(row) : null}
            {groups.current.length === 0 && groups.legacy.length === 0 ? (
              <Text style={styles.empty}>Ningún modelo coincide.</Text>
            ) : null}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

// The agent's model, reasoning level and mode, changed through the same composer Paseo's own
// controls use, so the choice sticks to the agent like it does there.
export function useAgentControls(agentId: string) {
  const paseo = usePaseo();
  const selector = useMemo(() => ({ agentId }), [agentId]);
  const composer = useComposers(selector)[0];
  const provider = composer?.agent.provider ?? null;
  const models = useQuery({
    queryKey: ["captains", "models", provider],
    queryFn: () => paseo.providers.listModels(provider ?? ""),
    enabled: provider !== null,
    staleTime: 5 * 60_000,
  });
  const modes = useQuery({
    queryKey: ["captains", "modes", provider],
    queryFn: () => paseo.providers.listModes(provider ?? ""),
    enabled: provider !== null,
    staleTime: 5 * 60_000,
  });
  const model = composer?.agent.model ?? null;
  // Current and legacy models, both selectable; the chat pill searches and folds them.
  const modelGroups = useMemo(
    () => groupModels(models.data?.models ?? [], "", model),
    [models.data, model],
  );
  const modelOptions = useMemo<Option[]>(() => modelGroups.current.map(toOption), [modelGroups]);
  const thinkingOptions = useMemo<Option[]>(() => {
    const current = models.data?.models?.find((item) => item.id === model);
    return (current?.thinkingOptions ?? []).map((option) => ({
      value: option.id,
      label: option.label,
      description: option.description,
    }));
  }, [models.data, model]);
  const modeOptions = useMemo<Option[]>(
    () =>
      (modes.data?.modes ?? []).map((mode) => ({
        value: mode.id,
        label: mode.label,
        description: mode.description,
      })),
    [modes.data],
  );
  const setModel = useCallback(async (value: string) => composer?.setModel(value), [composer]);
  const setThinking = useCallback(
    async (value: string) => composer?.setThinking(value),
    [composer],
  );
  const setMode = useCallback(async (value: string) => composer?.setMode(value), [composer]);
  return {
    ready: composer !== undefined,
    model,
    thinking: composer?.agent.thinking ?? null,
    mode: composer?.agent.mode ?? null,
    modelGroups,
    modelOptions,
    thinkingOptions,
    modeOptions,
    setModel,
    setThinking,
    setMode,
  };
}

export type AgentOption = Option;

export function ChatControls({ colors, agentId }: { colors: Colors; agentId: string }) {
  const styles = controlStyles(colors);
  const controls = useAgentControls(agentId);
  if (!controls.ready) return <View style={styles.row} />;
  return (
    <View style={styles.row}>
      <ModelPicker
        styles={styles}
        colors={colors}
        value={controls.model}
        catalog={controls.modelGroups}
        onChange={controls.setModel}
      />
      <Picker
        styles={styles}
        colors={colors}
        title="Razonamiento"
        icon="Brain"
        value={controls.thinking}
        options={controls.thinkingOptions}
        onChange={controls.setThinking}
      />
      <Picker
        styles={styles}
        colors={colors}
        title="Modo"
        icon="ShieldCheck"
        value={controls.mode}
        options={controls.modeOptions}
        onChange={controls.setMode}
      />
    </View>
  );
}
