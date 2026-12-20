import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { type CaptainsSettings, captainsSettings, ROLE_LABELS, ROLES } from "../shared/settings";

const MODE_UNITS: Record<CaptainsSettings["budget"]["mode"], string> = {
  tokens: "tokens",
  usd: "USD",
  runs: "ejecuciones",
};

function parseLimit(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(captainsSettings);
  const [draft, setDraft] = useState<CaptainsSettings | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);

  useEffect(() => {
    if (settings.status === "ready" && draft === null) {
      setDraft(settings.values);
      setRevision(settings.revision);
    }
  }, [settings, draft]);

  if (settings.status === "loading" || draft === null) {
    return <Text style={{ color: theme.colors.foregroundMuted }}>Cargando…</Text>;
  }
  if (settings.status === "invalid" || settings.status === "error") {
    return <Text style={{ color: theme.colors.statusDanger }}>{String(settings.error)}</Text>;
  }

  const unit = MODE_UNITS[draft.budget.mode];
  const setBudget = (patch: Partial<CaptainsSettings["budget"]>) =>
    setDraft({ ...draft, budget: { ...draft.budget, ...patch } });
  const setLimit = (key: "perCaptainPerDay" | "perDay") => (text: string) => {
    const value = parseLimit(text);
    if (value === undefined) {
      setInvalid(`${key}: escribe un número positivo o deja vacío`);
      return;
    }
    setInvalid(null);
    setBudget({ [key]: value });
  };

  const setWake = (patch: Partial<CaptainsSettings["wake"]>) =>
    setDraft({ ...draft, wake: { ...draft.wake, ...patch } });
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
    <View style={{ gap: 24 }}>
      <SettingsSection title="Presupuesto">
        <SettingsCard>
          <SettingsSelect
            label="Forma de pago"
            value={draft.payment}
            options={[
              { label: "Suscripción", value: "subscription" },
              { label: "API", value: "api" },
            ]}
            onValueChange={(payment) => setDraft({ ...draft, payment })}
          />
          <SettingsSelect
            label="Modo"
            hint="La unidad de los límites"
            value={draft.budget.mode}
            options={[
              { label: "Tokens", value: "tokens" },
              { label: "Dólares", value: "usd" },
              { label: "Ejecuciones", value: "runs" },
            ]}
            onValueChange={(mode) => setBudget({ mode })}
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
            onChangeText={(text) => {
              const value = Number(text.trim());
              if (!Number.isInteger(value) || value < 1) {
                setInvalid("Agentes a la vez: escribe un entero mayor que 0");
                return;
              }
              setInvalid(null);
              setBudget({ maxConcurrentAgents: value });
            }}
          />
          <SettingsInput
            label="Memoria libre mínima (MB)"
            hint="La Capitanía no lanza Marineros por debajo de esto"
            initialValue={String(draft.budget.minFreeMemoryMb)}
            onChangeText={(text) => {
              const value = Number(text.trim());
              if (!Number.isInteger(value) || value < 0) {
                setInvalid("Memoria libre mínima: escribe un entero de 0 o más");
                return;
              }
              setInvalid(null);
              setBudget({ minFreeMemoryMb: value });
            }}
          />
          <SettingsInput
            label="Disco libre mínimo (GB)"
            initialValue={String(draft.budget.minFreeDiskGb)}
            onChangeText={(text) => {
              const value = Number(text.trim());
              if (!Number.isFinite(value) || value < 0) {
                setInvalid("Disco libre mínimo: escribe un número de 0 o más");
                return;
              }
              setInvalid(null);
              setBudget({ minFreeDiskGb: value });
            }}
          />
          <SettingsInput
            label="Días que la Bodega guarda un ticket cerrado"
            initialValue={String(draft.bodegaRetentionDays)}
            onChangeText={(text) => {
              const value = Number(text.trim());
              if (!Number.isInteger(value) || value < 1) {
                setInvalid("Días de la Bodega: escribe un entero mayor que 0");
                return;
              }
              setInvalid(null);
              setDraft({ ...draft, bodegaRetentionDays: value });
            }}
          />
          <SettingsInput
            label="Modelos permitidos para Marineros"
            hint="Separados por comas. Vacío: cualquiera"
            initialValue={draft.budget.allowedModels.join(", ")}
            onChangeText={(text) =>
              setBudget({
                allowedModels: text
                  .split(",")
                  .map((model) => model.trim())
                  .filter(Boolean),
              })
            }
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Despertar del Capitán">
        <SettingsCard>
          <SettingsSelect
            label="Modo"
            hint="Vigía: agrupa los resultados de rutina y despierta al instante ante fallos, bloqueos, cambios de contrato y permisos"
            value={draft.wake.mode}
            options={[
              { label: "Aviso nativo de Paseo", value: "native" },
              { label: "Vigía", value: "vigia" },
            ]}
            onValueChange={(mode) => setWake({ mode })}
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
            options={[
              { label: "Activado", value: "on" },
              { label: "Desactivado", value: "off" },
            ]}
            onValueChange={(value) =>
              setDraft({
                ...draft,
                verification: { ...draft.verification, inspector: value === "on" },
              })
            }
          />
          <SettingsInput
            label="Líneas máximas por PR"
            hint="Sin contar lockfiles ni snapshots"
            initialValue={String(draft.verification.maxPrLines)}
            onChangeText={(text) => {
              const value = Number(text.trim());
              if (!Number.isInteger(value) || value < 1) {
                setInvalid("Líneas máximas por PR: escribe un entero mayor que 0");
                return;
              }
              setInvalid(null);
              setDraft({ ...draft, verification: { ...draft.verification, maxPrLines: value } });
            }}
          />
          <SettingsInput
            label="Espera máxima de la CI (minutos)"
            initialValue={String(draft.verification.ciTimeoutMinutes)}
            onChangeText={(text) => {
              const value = Number(text.trim());
              if (!Number.isFinite(value) || value <= 0) {
                setInvalid("Espera máxima de la CI: escribe un número mayor que 0");
                return;
              }
              setInvalid(null);
              setDraft({
                ...draft,
                verification: { ...draft.verification, ciTimeoutMinutes: value },
              });
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Proveedor y modelo por rol">
        <SettingsCard>
          {ROLES.map((role) => (
            <View key={role}>
              <SettingsInput
                label={`${ROLE_LABELS[role]} · proveedor`}
                initialValue={draft.roles[role].provider}
                onChangeText={(provider) =>
                  setDraft({
                    ...draft,
                    roles: { ...draft.roles, [role]: { ...draft.roles[role], provider } },
                  })
                }
              />
              <SettingsInput
                label={`${ROLE_LABELS[role]} · modelo`}
                initialValue={draft.roles[role].model}
                onChangeText={(model) =>
                  setDraft({
                    ...draft,
                    roles: { ...draft.roles, [role]: { ...draft.roles[role], model } },
                  })
                }
              />
            </View>
          ))}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Carpetas">
        <SettingsCard>
          <SettingsInput
            label="Raíz del harness"
            hint="Bitácora en kb/, Bodega en artifacts/, estado en state/"
            initialValue={draft.root}
            onChangeText={(root) => setDraft({ ...draft, root: root.trim() })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsCard>
        <SettingsAction
          label="Guardar cambios"
          error={invalid ?? (settings.saveError ? String(settings.saveError) : null)}
          actionLabel={settings.saving ? "Guardando…" : "Guardar"}
          disabled={invalid !== null || settings.saving || revision === null}
          onPress={async () => {
            if (revision === null) return;
            if (await settings.save(draft, revision)) {
              setDraft(null);
            }
          }}
        />
      </SettingsCard>
    </View>
  );
}
