// What the chat's model pill lists: the current models first and, folded underneath, the legacy
// ones, the way Paseo's own selector shows them. Pure, so the grouping is tested without a daemon.

export interface GroupableModel {
  id: string;
  label: string;
  description?: string;
  aliases?: readonly string[];
  isSelectable?: boolean;
  legacy?: boolean;
}

export interface ModelGroups<Model extends GroupableModel> {
  current: Model[];
  legacy: Model[];
  // The legacy group starts open when the agent already runs on one of its models, so the check
  // mark is visible.
  legacyOpen: boolean;
}

function matches(model: GroupableModel, needle: string): boolean {
  if (!needle) return true;
  return [model.label, model.id, model.description ?? ""].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

function isActive(model: GroupableModel, activeId: string | null): boolean {
  if (!activeId) return false;
  return model.id === activeId || (model.aliases ?? []).includes(activeId);
}

export function groupModels<Model extends GroupableModel>(
  models: readonly Model[],
  query: string,
  activeId: string | null,
): ModelGroups<Model> {
  const selectable = models.filter((model) => model.isSelectable !== false);
  const needle = query.trim().toLowerCase();
  const shown = selectable.filter((model) => matches(model, needle));
  return {
    current: shown.filter((model) => !model.legacy),
    legacy: shown.filter((model) => model.legacy === true),
    legacyOpen: selectable.some((model) => model.legacy === true && isActive(model, activeId)),
  };
}
