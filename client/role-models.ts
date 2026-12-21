// What Ajustes offers for each role: the providers Paseo has available and enabled on this host,
// and the models of each. Pure, so the choices are tested without a daemon.

export interface ChoiceOption {
  label: string;
  value: string;
}

export interface ProviderEntry {
  provider: string;
  label?: string;
  enabled?: boolean;
  status?: string;
}

export interface ModelEntry {
  id: string;
  label: string;
  isDefault?: boolean;
  isSelectable?: boolean;
  legacy?: boolean;
}

// The harness's own profiles are what the roles run on, never a choice for them.
const HARNESS_PROFILE = /^captains-/;

// A saved value the host no longer offers stays listed: a catalogue that fails must not erase what
// the user chose.
function keepCurrent(options: ChoiceOption[], current: string): ChoiceOption[] {
  if (!current || options.some((option) => option.value === current)) return options;
  return [...options, { value: current, label: `${current} (no disponible)` }];
}

export function providerChoices(
  entries: readonly ProviderEntry[],
  available: readonly { provider: string; available: boolean }[] | null,
  current: string,
): ChoiceOption[] {
  const usable = available
    ? new Set(available.filter((entry) => entry.available).map((entry) => entry.provider))
    : null;
  const options = entries
    .filter((entry) => !HARNESS_PROFILE.test(entry.provider))
    .filter((entry) => entry.enabled !== false && entry.status !== "unavailable")
    .filter((entry) => usable === null || usable.has(entry.provider))
    .map((entry) => ({ value: entry.provider, label: entry.label ?? entry.provider }));
  return keepCurrent(options, current);
}

export function selectableModels(models: readonly ModelEntry[]): ModelEntry[] {
  return models.filter((model) => model.isSelectable !== false && !model.legacy);
}

export function modelChoices(models: readonly ModelEntry[], current: string): ChoiceOption[] {
  const options = selectableModels(models).map((model) => ({
    value: model.id,
    label: model.label,
  }));
  return keepCurrent(options, current);
}

// The model a role keeps after its provider changes: the same one if the new provider has it,
// otherwise the provider's default, otherwise its first. Null when the provider listed none.
export function modelAfterProviderChange(
  models: readonly ModelEntry[],
  current: string,
): string | null {
  const selectable = selectableModels(models);
  if (selectable.some((model) => model.id === current)) return current;
  return (selectable.find((model) => model.isDefault) ?? selectable[0])?.id ?? null;
}

// The Marineros' allowed models that the Marinero's new provider still has.
export function allowedWithin(allowed: readonly string[], models: readonly ModelEntry[]): string[] {
  const ids = new Set(selectableModels(models).map((model) => model.id));
  return allowed.filter((model) => ids.has(model));
}
