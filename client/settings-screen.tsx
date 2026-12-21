import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { usePaseo, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import {
  type CaptainsSettings,
  captainsSettings,
  ROLE_LABELS,
  ROLES,
  type Role,
} from "../shared/settings";
import {
  allowedWithin,
  type ModelEntry,
  modelAfterProviderChange,
  modelChoices,
  providerChoices,
} from "./role-models";

const MODE_UNITS: Record<CaptainsSettings["budget"]["mode"], string> = {
  tokens: "tokens",
  usd: "USD",
  runs: "ejecuciones",
};

const SCREEN_STYLE = { gap: 24 };
const PAYMENT_OPTIONS = [
  { label: "Suscripción", value: "subscription" },
  { label: "API", value: "api" },
];
const MODE_OPTIONS = [
  { label: "Tokens", value: "tokens" },
  { label: "Dólares", value: "usd" },
  { label: "Ejecuciones", value: "runs" },
];
const WAKE_OPTIONS = [
  { label: "Aviso nativo de Paseo", value: "native" },
  { label: "Vigía", value: "vigia" },
];
const INSPECTOR_OPTIONS = [
  { label: "Activado", value: "on" },
  { label: "Desactivado", value: "off" },
];

type Draft = CaptainsSettings | null;
type RoleConfig = CaptainsSettings["roles"][Role];

const CATALOG_STALE_MS = 5 * 60_000;

// The same query key as the chat's model picker, so both share Paseo's model list.
function modelsQuery(paseo: ReturnType<typeof usePaseo>, provider: string) {
  return {
    queryKey: ["captains", "models", provider],
    queryFn: () => paseo.providers.listModels(provider),
    staleTime: CATALOG_STALE_MS,
  };
}

// The providers available and enabled on this host, from Paseo's own catalogue.
function useProviders() {
  const paseo = usePaseo();
  return useQuery({
    queryKey: ["captains", "providers"],
    queryFn: async () => {
      const [snapshot, available] = await Promise.all([
        paseo.providers.snapshot(),
        paseo.providers.listAvailable().catch(() => null),
      ]);
      return { entries: snapshot.entries, available: available?.providers ?? null };
    },
    staleTime: CATALOG_STALE_MS,
  });
}

const NO_MODELS: ModelEntry[] = [];

function useModels(provider: string): ModelEntry[] {
  const paseo = usePaseo();
  const models = useQuery(modelsQuery(paseo, provider));
  return models.data?.models ?? NO_MODELS;
}

type RoleChange = (role: Role, patch: Partial<RoleConfig>, models: ModelEntry[] | null) => void;

function RoleInputs({
  role,
  config,
  onChange,
}: {
  role: Role;
  config: RoleConfig;
  onChange: RoleChange;
}) {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const providers = useProviders();
  const models = useModels(config.provider);
  const providerOptions = useMemo(
    () =>
      providerChoices(
        providers.data?.entries ?? [],
        providers.data?.available ?? null,
        config.provider,
      ),
    [providers.data, config.provider],
  );
  const modelOptions = useMemo(() => modelChoices(models, config.model), [models, config.model]);
  // Provider and model change together: a model of the old provider never stays behind.
  const setProvider = useCallback(
    async (provider: string) => {
      const listed = await queryClient
        .fetchQuery(modelsQuery(paseo, provider))
        .then((result) => result.models ?? [])
        .catch(() => null);
      const model = listed ? modelAfterProviderChange(listed, config.model) : null;
      onChange(role, model ? { provider, model } : { provider }, listed);
    },
    [queryClient, paseo, config.model, onChange, role],
  );
  const choose = useCallback(
    (provider: string) => {
      void setProvider(provider);
    },
    [setProvider],
  );
  const setModel = useCallback(
    (model: string) => onChange(role, { model }, null),
    [onChange, role],
  );
  return (
    <View>
      <SettingsSelect
        label={`${ROLE_LABELS[role]} · proveedor`}
        hint={providers.isError ? "No pude leer los proveedores de Paseo" : undefined}
        value={config.provider}
        options={providerOptions}
        onValueChange={choose}
      />
      <SettingsSelect
        label={`${ROLE_LABELS[role]} · modelo`}
        value={config.model}
        options={modelOptions}
        onValueChange={setModel}
      />
    </View>
  );
}

function AllowedModelSwitch({
  id,
  label,
  allowed,
  onChange,
}: {
  id: string;
  label: string;
  allowed: string[];
  onChange: (allowed: string[]) => void;
}) {
  const toggle = useCallback(
    (on: boolean) => onChange(on ? [...allowed, id] : allowed.filter((item) => item !== id)),
    [allowed, id, onChange],
  );
  return (
    <SettingsSwitch
      label={label}
      hint="Permitido para Marineros"
      value={allowed.includes(id)}
      onValueChange={toggle}
    />
  );
}

// The models a Marinero may run on, from its provider's models. None checked: any model.
function AllowedModels({
  provider,
  allowed,
  onChange,
}: {
  provider: string;
  allowed: string[];
  onChange: (allowed: string[]) => void;
}) {
  const models = useModels(provider);
  const options = useMemo(() => {
    const listed = modelChoices(models, "");
    const missing = allowed
      .filter((id) => !listed.some((option) => option.value === id))
      .map((id) => ({ value: id, label: `${id} (no disponible)` }));
    return [...listed, ...missing];
  }, [models, allowed]);
  return (
    <>
      {options.map((option) => (
        <AllowedModelSwitch
          key={option.value}
          id={option.value}
          label={option.label}
          allowed={allowed}
          onChange={onChange}
        />
      ))}
    </>
  );
}

function parseLimit(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(captainsSettings);
  const [draft, setDraft] = useState<Draft>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);

  useEffect(() => {
    if (settings.status === "ready" && draft === null) {
      setDraft(settings.values);
      setRevision(settings.revision);
    }
  }, [settings, draft]);

  const styles = useMemo(
    () => ({
      muted: { color: theme.colors.foregroundMuted },
      danger: { color: theme.colors.statusDanger },
    }),
    [theme.colors.foregroundMuted, theme.colors.statusDanger],
  );

  const setBudget = useCallback(
    (patch: Partial<CaptainsSettings["budget"]>) =>
      setDraft((current) => current && { ...current, budget: { ...current.budget, ...patch } }),
    [],
  );
  const setWake = useCallback(
    (patch: Partial<CaptainsSettings["wake"]>) =>
      setDraft((current) => current && { ...current, wake: { ...current.wake, ...patch } }),
    [],
  );
  const setVerification = useCallback(
    (patch: Partial<CaptainsSettings["verification"]>) =>
      setDraft(
        (current) => current && { ...current, verification: { ...current.verification, ...patch } },
      ),
    [],
  );

  const handlers = useMemo(() => {
    const checked =
      (message: string, valid: (value: number) => boolean, apply: (value: number) => void) =>
      (text: string) => {
        const value = Number(text.trim());
        if (!valid(value)) {
          setInvalid(message);
          return;
        }
        setInvalid(null);
        apply(value);
      };
    const integerFrom = (min: number) => (value: number) => Number.isInteger(value) && value >= min;
    return {
      payment: (payment: CaptainsSettings["payment"]) =>
        setDraft((current) => current && { ...current, payment }),
      mode: (mode: CaptainsSettings["budget"]["mode"]) => setBudget({ mode }),
      wakeMode: (mode: CaptainsSettings["wake"]["mode"]) => setWake({ mode }),
      inspector: (value: string) => setVerification({ inspector: value === "on" }),
      root: (root: string) => setDraft((current) => current && { ...current, root: root.trim() }),
      allowedModels: (allowedModels: string[]) => setBudget({ allowedModels }),
      agents: checked("Agentes a la vez: escribe un entero mayor que 0", integerFrom(1), (value) =>
        setBudget({ maxConcurrentAgents: value }),
      ),
      memory: checked(
        "Memoria libre mínima: escribe un entero de 0 o más",
        integerFrom(0),
        (value) => setBudget({ minFreeMemoryMb: value }),
      ),
      disk: checked(
        "Disco libre mínimo: escribe un número de 0 o más",
        (value) => Number.isFinite(value) && value >= 0,
        (value) => setBudget({ minFreeDiskGb: value }),
      ),
      retention: checked(
        "Días de la Bodega: escribe un entero mayor que 0",
        integerFrom(1),
        (value) => setDraft((current) => current && { ...current, bodegaRetentionDays: value }),
      ),
      prLines: checked(
        "Líneas máximas por PR: escribe un entero mayor que 0",
        integerFrom(1),
        (value) => setVerification({ maxPrLines: value }),
      ),
      ciTimeout: checked(
        "Espera máxima de la CI: escribe un número mayor que 0",
        (value) => Number.isFinite(value) && value > 0,
        (value) => setVerification({ ciTimeoutMinutes: value }),
      ),
    };
  }, [setBudget, setWake, setVerification]);
  // A new Marinero provider keeps only the allowed models it still has.
  const setRole = useCallback<RoleChange>(
    (role, patch, models) =>
      setDraft((current) => {
        if (!current) return current;
        const roles = { ...current.roles, [role]: { ...current.roles[role], ...patch } };
        const budget =
          role === "marinero" && patch.provider && models?.length
            ? {
                ...current.budget,
                allowedModels: allowedWithin(current.budget.allowedModels, models),
              }
            : current.budget;
        return { ...current, roles, budget };
      }),
    [],
  );
  const save = useCallback(async () => {
    if (revision === null || draft === null) return;
    if (await settings.save(draft, revision)) {
      setDraft(null);
    }
  }, [settings, draft, revision]);

  if (settings.status === "loading" || draft === null) {
    return <Text style={styles.muted}>Cargando…</Text>;
  }
  if (settings.status === "invalid" || settings.status === "error") {
    return <Text style={styles.danger}>{String(settings.error)}</Text>;
  }

  const unit = MODE_UNITS[draft.budget.mode];
  const setLimit = (key: "perCaptainPerDay" | "perDay") => (text: string) => {
    const value = parseLimit(text);
    if (value === undefined) {
      setInvalid(`${key}: escribe un número positivo o deja vacío`);
      return;
    }
    setInvalid(null);
    setBudget({ [key]: value });
  };

  const setWakeNumber =
    (key: "batchSize" | "windowMinutes" | "heartbeatMinutes", integer: boolean) =>
    (text: string) => {
      const value = Number(text.trim());
      if (!Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value))) {
        setInvalid(`${key}: escribe un número mayor que 0`);
        return;
      }
      setInvalid(null);
      setWake({ [key]: value });
    };

  return (
    <View style={SCREEN_STYLE}>
      <SettingsSection title="Presupuesto">
        <SettingsCard>
          <SettingsSelect
            label="Forma de pago"
            value={draft.payment}
            options={PAYMENT_OPTIONS}
            onValueChange={handlers.payment}
          />
          <SettingsSelect
            label="Modo"
            hint="La unidad de los límites"
            value={draft.budget.mode}
            options={MODE_OPTIONS}
            onValueChange={handlers.mode}
          />
          <SettingsInput
            label={`Por Capitán y día (${unit})`}
            hint="Vacío: sin límite"
            initialValue={draft.budget.perCaptainPerDay?.toString() ?? ""}
            onChangeText={setLimit("perCaptainPerDay")}
          />
          <SettingsInput
            label={`Total por día (${unit})`}
            hint="Vacío: sin límite"
            initialValue={draft.budget.perDay?.toString() ?? ""}
            onChangeText={setLimit("perDay")}
          />
          <SettingsInput
            label="Agentes a la vez"
            initialValue={String(draft.budget.maxConcurrentAgents)}
            onChangeText={handlers.agents}
          />
          <SettingsInput
            label="Memoria libre mínima (MB)"
            hint="La Capitanía no lanza Marineros por debajo de esto"
            initialValue={String(draft.budget.minFreeMemoryMb)}
            onChangeText={handlers.memory}
          />
          <SettingsInput
            label="Disco libre mínimo (GB)"
            initialValue={String(draft.budget.minFreeDiskGb)}
            onChangeText={handlers.disk}
          />
          <SettingsInput
            label="Días que la Bodega guarda un ticket cerrado"
            initialValue={String(draft.bodegaRetentionDays)}
            onChangeText={handlers.retention}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Modelos permitidos para Marineros">
        <SettingsCard>
          <Text style={styles.muted}>
            Los modelos del proveedor del Marinero. Ninguno marcado: cualquiera.
          </Text>
          <AllowedModels
            provider={draft.roles.marinero.provider}
            allowed={draft.budget.allowedModels}
            onChange={handlers.allowedModels}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Despertar del Capitán">
        <SettingsCard>
          <SettingsSelect
            label="Modo"
            hint="Vigía: agrupa los resultados de rutina y despierta al instante ante fallos, bloqueos, cambios de contrato y permisos"
            value={draft.wake.mode}
            options={WAKE_OPTIONS}
            onValueChange={handlers.wakeMode}
          />
          {draft.wake.mode === "vigia" ? (
            <>
              <SettingsInput
                label="Avisos por lote"
                initialValue={String(draft.wake.batchSize)}
                onChangeText={setWakeNumber("batchSize", true)}
              />
              <SettingsInput
                label="Ventana del lote (minutos)"
                initialValue={String(draft.wake.windowMinutes)}
                onChangeText={setWakeNumber("windowMinutes", false)}
              />
              <SettingsInput
                label="Latido (minutos)"
                hint="Despierta a un Capitán inactivo con tickets en curso"
                initialValue={String(draft.wake.heartbeatMinutes)}
                onChangeText={setWakeNumber("heartbeatMinutes", false)}
              />
            </>
          ) : null}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Verificación">
        <SettingsCard>
          <SettingsSelect
            label="Inspector"
            hint="Revisa cada entrega con contexto limpio antes de pedir la orden de merge"
            value={draft.verification.inspector ? "on" : "off"}
            options={INSPECTOR_OPTIONS}
            onValueChange={handlers.inspector}
          />
          <SettingsInput
            label="Líneas máximas por PR"
            hint="Sin contar lockfiles ni snapshots"
            initialValue={String(draft.verification.maxPrLines)}
            onChangeText={handlers.prLines}
          />
          <SettingsInput
            label="Espera máxima de la CI (minutos)"
            initialValue={String(draft.verification.ciTimeoutMinutes)}
            onChangeText={handlers.ciTimeout}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Proveedor y modelo por rol">
        <SettingsCard>
          {ROLES.map((role) => (
            <RoleInputs key={role} role={role} config={draft.roles[role]} onChange={setRole} />
          ))}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Carpetas">
        <SettingsCard>
          <SettingsInput
            label="Raíz del harness"
            hint="Bitácora en kb/, Bodega en artifacts/, estado en state/"
            initialValue={draft.root}
            onChangeText={handlers.root}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsCard>
        <SettingsAction
          label="Guardar cambios"
          error={invalid ?? (settings.saveError ? String(settings.saveError) : null)}
          actionLabel={settings.saving ? "Guardando…" : "Guardar"}
          disabled={invalid !== null || settings.saving || revision === null}
          onPress={save}
        />
      </SettingsCard>
    </View>
  );
}
