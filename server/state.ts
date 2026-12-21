import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// Each entry upgrades the schema by one version. Append; never edit a shipped entry.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE captains (
    id TEXT PRIMARY KEY,
    domain TEXT NOT NULL,
    repo TEXT NOT NULL,
    agent_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE tickets (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    captain_id TEXT REFERENCES captains(id),
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE asks (
    id TEXT PRIMARY KEY,
    captain_id TEXT REFERENCES captains(id),
    ticket_id TEXT REFERENCES tickets(id),
    kind TEXT NOT NULL,
    question TEXT NOT NULL,
    options_json TEXT NOT NULL,
    status TEXT NOT NULL,
    answer TEXT,
    created_at TEXT NOT NULL,
    answered_at TEXT
  );
  CREATE TABLE usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id TEXT NOT NULL,
    role TEXT NOT NULL,
    captain_id TEXT,
    at TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX usage_by_day ON usage(at);
  `,
  `
  ALTER TABLE tickets ADD COLUMN body TEXT NOT NULL DEFAULT '';
  ALTER TABLE tickets ADD COLUMN summary TEXT;
  ALTER TABLE tickets ADD COLUMN prs_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE tickets ADD COLUMN idempotency_key TEXT;
  CREATE UNIQUE INDEX tickets_by_idempotency ON tickets(idempotency_key)
    WHERE idempotency_key IS NOT NULL;
  ALTER TABLE asks ADD COLUMN urgent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE asks ADD COLUMN recommendation TEXT;
  ALTER TABLE asks ADD COLUMN default_option TEXT;
  ALTER TABLE asks ADD COLUMN expires_at TEXT;
  ALTER TABLE asks ADD COLUMN context TEXT;
  CREATE TABLE marineros (
    agent_id TEXT PRIMARY KEY,
    captain_id TEXT NOT NULL REFERENCES captains(id),
    ticket_id TEXT,
    title TEXT,
    bodega_dir TEXT NOT NULL,
    status TEXT NOT NULL,
    summary TEXT,
    branch TEXT,
    evidence_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE cost_cursor (
    agent_id TEXT PRIMARY KEY,
    total_cost_usd REAL NOT NULL
  );
  `,
  `
  ALTER TABLE marineros ADD COLUMN archived_at TEXT;
  `,
  `
  ALTER TABLE asks ADD COLUMN proposal_json TEXT;
  `,
  `
  CREATE TABLE vigia_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    captain_id TEXT NOT NULL REFERENCES captains(id),
    agent_id TEXT NOT NULL,
    ticket_id TEXT,
    kind TEXT NOT NULL,
    urgent INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    delivered_at TEXT
  );
  CREATE INDEX vigia_pending ON vigia_events(captain_id) WHERE delivered_at IS NULL;
  ALTER TABLE captains ADD COLUMN woken_at TEXT;
  `,
  `
  CREATE TABLE inspections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id TEXT NOT NULL REFERENCES tickets(id),
    round INTEGER NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    heads_json TEXT NOT NULL DEFAULT '[]',
    agent_id TEXT,
    verdict_json TEXT,
    report_path TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX inspections_by_ticket ON inspections(ticket_id, round);
  `,
  `
  ALTER TABLE tickets ADD COLUMN kind TEXT NOT NULL DEFAULT 'ticket';
  `,
  `
  ALTER TABLE marineros ADD COLUMN server_id TEXT;
  ALTER TABLE marineros ADD COLUMN turn_at TEXT;
  `,
  // cleaned_at: the crew of a closed ticket was released. merged_notice_at: its Capitán heard
  // that its PRs were merged outside the Buzón. Tickets closed before this version count as clean.
  `
  ALTER TABLE tickets ADD COLUMN cleaned_at TEXT;
  ALTER TABLE tickets ADD COLUMN merged_notice_at TEXT;
  UPDATE tickets SET cleaned_at = updated_at WHERE status IN ('hecho', 'descartado');
  `,
  // The Capitán's character in the app. Null means one derived from its id.
  `
  ALTER TABLE captains ADD COLUMN avatar_shape TEXT;
  ALTER TABLE captains ADD COLUMN avatar_color TEXT;
  `,
  // read_at: the newest Capitán message Miguel has seen in its chat, for the unread dot.
  // retired_at: Miguel retired the Capitán. Its row stays so old tickets and usage keep their owner.
  `
  ALTER TABLE captains ADD COLUMN read_at TEXT;
  ALTER TABLE captains ADD COLUMN retired_at TEXT;
  `,
  // diff_hash: fingerprint of the diffs a round inspected, so a rebase that leaves them as they
  // were keeps the approval. captain_notes: news for a Capitán's next turn that must not wake it.
  `
  ALTER TABLE inspections ADD COLUMN diff_hash TEXT;
  CREATE TABLE captain_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    captain_id TEXT NOT NULL REFERENCES captains(id),
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    delivered_at TEXT
  );
  CREATE INDEX captain_notes_pending ON captain_notes(captain_id) WHERE delivered_at IS NULL;
  `,
  // input_tokens stays fresh plus cache read, as the budgets read it; the parts get their own
  // columns. cache_creation_tokens stays 0 until Paseo's usage carries cache writes. turn_key: the
  // turn a row belongs to, so a turn seen twice is recorded once.
  `
  ALTER TABLE usage ADD COLUMN fresh_input_tokens INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE usage ADD COLUMN cache_read_tokens INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE usage ADD COLUMN cache_creation_tokens INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE usage ADD COLUMN turn_key TEXT;
  CREATE UNIQUE INDEX usage_by_turn ON usage(agent_id, turn_key) WHERE turn_key IS NOT NULL;
  `,
];

const TABLES = ["captains", "tickets", "asks", "marineros", "usage"] as const;

export interface Captain {
  id: string;
  domain: string;
  // The Capitán's working folder, <root>/capitanes/<id>. A Capitán has no repo of its own: it
  // picks the repo of each Marinero's workspace. Stored in the captains.repo column, so a
  // Capitán created before keeps the repo path it was given and starts the same.
  home: string;
  /** @deprecated COMPAT(captain-repo): the same value as `home`, for callers not yet moved. */
  repo: string;
  agentId: string | null;
  createdAt: string;
  // Last time the Vigía or its heartbeat wrote to this Capitán.
  wokenAt: string | null;
  avatarShape: string | null;
  avatarColor: string | null;
  readAt: string | null;
  retiredAt: string | null;
}

export const TICKET_STATUSES = [
  "triaje",
  "nuevo",
  "planificando",
  "ejecutando",
  "verificando",
  "pr_abierto",
  "mergeando",
  "bloqueado",
  "hecho",
  "descartado",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

// esperando_ci: waiting for the PRs' checks before reviewing. en_curso: the Inspector agent runs.
export const INSPECTION_STATUSES = [
  "esperando_ci",
  "en_curso",
  "aprobado",
  "rechazado",
  "error",
] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export interface Inspection {
  id: number;
  ticketId: string;
  round: number;
  status: InspectionStatus;
  attempts: number;
  // Head commit of each PR when the round started, in merge order.
  heads: string[];
  agentId: string | null;
  verdict: unknown;
  reportPath: string | null;
  // Fingerprint of the diffs the round inspected; null before the Inspector ran.
  diffHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CaptainNote {
  id: number;
  text: string;
}

export interface Pr {
  url: string;
  title?: string;
}

// spike: Flujo B. The Capitán explores without changing code and delivers an RFC.
export type TicketKind = "ticket" | "spike";

export interface Ticket {
  id: string;
  kind: TicketKind;
  source: string;
  title: string;
  body: string;
  captainId: string | null;
  status: TicketStatus;
  summary: string | null;
  prs: Pr[];
  createdAt: string;
  updatedAt: string;
  cleanedAt: string | null;
  mergedNoticeAt: string | null;
}

export const ASK_KINDS = [
  "esquema_db",
  "dependencia_externa",
  "decision_producto",
  "irreversible",
  "rfc",
  "presupuesto",
  "merge",
  "ruteo",
  "otro",
] as const;
export type AskKind = (typeof ASK_KINDS)[number];

// COMPAT(contract_propose): added with contract_amend, remove after 2027-03-01.
export const RETIRED_CONTRACT_ANSWER =
  "Retirada: las enmiendas de contrato ya no pasan por el Buzón; el Capitán las congela con contract_amend.";
export type AskStatus = "pendiente" | "respondida" | "retirada";

export interface Ask {
  id: string;
  captainId: string | null;
  ticketId: string | null;
  kind: AskKind;
  question: string;
  context: string | null;
  options: string[];
  recommendation: string | null;
  defaultOption: string | null;
  urgent: boolean;
  status: AskStatus;
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
  expiresAt: string | null;
  // What the harness acts on when Miguel answers, such as the RFC of a spike.
  proposal: unknown;
}

// sin_reporte: the Marinero ended a turn without calling report. It holds no runtime slot.
export type MarineroStatus =
  | "trabajando"
  | "hecho"
  | "bloqueado"
  | "cambio_contrato"
  | "sin_reporte";

export const VIGIA_KINDS = [
  "hecho",
  "sin_reporte",
  "fallo",
  "bloqueado",
  "cambio_contrato",
  "permiso",
] as const;
export type VigiaKind = (typeof VIGIA_KINDS)[number];

export interface VigiaEvent {
  id: number;
  captainId: string;
  agentId: string;
  ticketId: string | null;
  kind: VigiaKind;
  urgent: boolean;
  text: string;
  createdAt: string;
}

export interface Marinero {
  agentId: string;
  captainId: string;
  ticketId: string | null;
  title: string | null;
  bodegaDir: string;
  status: MarineroStatus;
  summary: string | null;
  branch: string | null;
  evidence: string[];
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  // The connected host (estación) the Marinero runs on; null when it runs on this daemon.
  serverId: string | null;
  // When the plugin last sent a station Marinero work, so a finished turn is told apart from an
  // idle agent that has not started yet.
  turnAt: string | null;
}

export interface UsageTotals {
  captainId: string | null;
  role: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

type Row = Record<string, unknown>;

function now(): string {
  return new Date().toISOString();
}

function str(value: unknown): string {
  return String(value);
}

function strOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function toCaptain(row: Row): Captain {
  return {
    id: str(row.id),
    domain: str(row.domain),
    home: str(row.repo),
    repo: str(row.repo),
    agentId: strOrNull(row.agent_id),
    createdAt: str(row.created_at),
    wokenAt: strOrNull(row.woken_at),
    avatarShape: strOrNull(row.avatar_shape),
    avatarColor: strOrNull(row.avatar_color),
    readAt: strOrNull(row.read_at),
    retiredAt: strOrNull(row.retired_at),
  };
}

function toVigiaEvent(row: Row): VigiaEvent {
  return {
    id: Number(row.id),
    captainId: str(row.captain_id),
    agentId: str(row.agent_id),
    ticketId: strOrNull(row.ticket_id),
    kind: str(row.kind) as VigiaKind,
    urgent: Number(row.urgent) === 1,
    text: str(row.text),
    createdAt: str(row.created_at),
  };
}

function toInspection(row: Row): Inspection {
  return {
    id: Number(row.id),
    ticketId: str(row.ticket_id),
    round: Number(row.round),
    status: str(row.status) as InspectionStatus,
    attempts: Number(row.attempts),
    heads: JSON.parse(str(row.heads_json)) as string[],
    agentId: strOrNull(row.agent_id),
    verdict: row.verdict_json ? JSON.parse(str(row.verdict_json)) : null,
    reportPath: strOrNull(row.report_path),
    diffHash: strOrNull(row.diff_hash),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}

function toTicket(row: Row): Ticket {
  return {
    id: str(row.id),
    kind: (row.kind === "spike" ? "spike" : "ticket") as TicketKind,
    source: str(row.source),
    title: str(row.title),
    body: str(row.body),
    captainId: strOrNull(row.captain_id),
    status: str(row.status) as TicketStatus,
    summary: strOrNull(row.summary),
    prs: JSON.parse(str(row.prs_json)) as Pr[],
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    cleanedAt: strOrNull(row.cleaned_at),
    mergedNoticeAt: strOrNull(row.merged_notice_at),
  };
}

function toAsk(row: Row): Ask {
  return {
    id: str(row.id),
    captainId: strOrNull(row.captain_id),
    ticketId: strOrNull(row.ticket_id),
    kind: str(row.kind) as AskKind,
    question: str(row.question),
    context: strOrNull(row.context),
    options: JSON.parse(str(row.options_json)) as string[],
    recommendation: strOrNull(row.recommendation),
    defaultOption: strOrNull(row.default_option),
    urgent: Number(row.urgent) === 1,
    status: str(row.status) as AskStatus,
    answer: strOrNull(row.answer),
    createdAt: str(row.created_at),
    answeredAt: strOrNull(row.answered_at),
    expiresAt: strOrNull(row.expires_at),
    proposal: row.proposal_json ? JSON.parse(str(row.proposal_json)) : null,
  };
}

function toMarinero(row: Row): Marinero {
  return {
    agentId: str(row.agent_id),
    captainId: str(row.captain_id),
    ticketId: strOrNull(row.ticket_id),
    title: strOrNull(row.title),
    bodegaDir: str(row.bodega_dir),
    status: str(row.status) as MarineroStatus,
    summary: strOrNull(row.summary),
    branch: strOrNull(row.branch),
    evidence: JSON.parse(str(row.evidence_json)) as string[],
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    archivedAt: strOrNull(row.archived_at),
    serverId: strOrNull(row.server_id),
    turnAt: strOrNull(row.turn_at),
  };
}

export class State {
  private readonly db: DatabaseSync;

  constructor(readonly file: string) {
    mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.migrate();
    this.retireContractAsks();
  }

  // COMPAT(contract_propose): added with contract_amend, remove after 2027-03-01. Contract
  // amendments no longer wait for Miguel, so an amendment ask left pending by an older plugin is
  // closed: the Capitán freezes the version itself with contract_amend.
  private retireContractAsks(): void {
    this.db
      .prepare(
        "UPDATE asks SET status = 'retirada', answer = ?, answered_at = ? WHERE kind = 'contrato' AND status = 'pendiente'",
      )
      .run(RETIRED_CONTRACT_ANSWER, now());
  }

  get schemaVersion(): number {
    const row = this.db.prepare("PRAGMA user_version").get() as { user_version: number };
    return row.user_version;
  }

  counts(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const table of TABLES) {
      const row = this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
      counts[table] = row.n;
    }
    return counts;
  }

  close(): void {
    this.db.close();
  }

  // Captains

  insertCaptain(input: {
    id: string;
    domain: string;
    home: string;
    avatarShape?: string;
    avatarColor?: string;
  }): Captain {
    this.db
      .prepare(
        "INSERT INTO captains (id, domain, repo, avatar_shape, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        input.id,
        input.domain,
        input.home,
        input.avatarShape ?? null,
        input.avatarColor ?? null,
        now(),
      );
    return this.captain(input.id)!;
  }

  setCaptainAvatar(id: string, avatar: { shape: string; color: string }): void {
    this.db
      .prepare("UPDATE captains SET avatar_shape = ?, avatar_color = ? WHERE id = ?")
      .run(avatar.shape, avatar.color, id);
  }

  // Only moves forward: an older read from another device does not bring back the dot.
  markCaptainRead(id: string, at: string): void {
    this.db
      .prepare("UPDATE captains SET read_at = ? WHERE id = ? AND (read_at IS NULL OR read_at < ?)")
      .run(at, id, at);
  }

  retireCaptain(id: string): void {
    this.db.prepare("UPDATE captains SET retired_at = ? WHERE id = ?").run(now(), id);
  }

  setCaptainAgent(id: string, agentId: string): void {
    this.db.prepare("UPDATE captains SET agent_id = ? WHERE id = ?").run(agentId, id);
  }

  captain(id: string): Captain | null {
    const row = this.db.prepare("SELECT * FROM captains WHERE id = ?").get(id) as Row | undefined;
    return row ? toCaptain(row) : null;
  }

  captainByAgent(agentId: string): Captain | null {
    const row = this.db.prepare("SELECT * FROM captains WHERE agent_id = ?").get(agentId) as
      | Row
      | undefined;
    return row ? toCaptain(row) : null;
  }

  // Serving Capitanes. captain(id) still finds a retired one, for the tickets it owned.
  captains(): Captain[] {
    return (
      this.db
        .prepare("SELECT * FROM captains WHERE retired_at IS NULL ORDER BY created_at")
        .all() as Row[]
    ).map(toCaptain);
  }

  // Tickets

  ticketByIdempotencyKey(key: string): Ticket | null {
    const row = this.db.prepare("SELECT * FROM tickets WHERE idempotency_key = ?").get(key) as
      | Row
      | undefined;
    return row ? toTicket(row) : null;
  }

  insertTicket(input: {
    id: string;
    kind: TicketKind;
    source: string;
    title: string;
    body: string;
    captainId: string | null;
    idempotencyKey: string | null;
  }): Ticket {
    const at = now();
    this.db
      .prepare(
        `INSERT INTO tickets (id, kind, source, title, body, captain_id, status, idempotency_key,
          created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.kind,
        input.source,
        input.title,
        input.body,
        input.captainId,
        input.captainId ? "nuevo" : "triaje",
        input.idempotencyKey,
        at,
        at,
      );
    return this.ticket(input.id)!;
  }

  ticket(id: string): Ticket | null {
    const row = this.db.prepare("SELECT * FROM tickets WHERE id = ?").get(id) as Row | undefined;
    return row ? toTicket(row) : null;
  }

  tickets(): Ticket[] {
    return (this.db.prepare("SELECT * FROM tickets ORDER BY created_at DESC").all() as Row[]).map(
      toTicket,
    );
  }

  assignTicket(id: string, captainId: string, summary: string): void {
    this.db
      .prepare(
        "UPDATE tickets SET captain_id = ?, status = 'nuevo', summary = ?, updated_at = ? WHERE id = ?",
      )
      .run(captainId, summary, now(), id);
  }

  updateTicket(
    id: string,
    patch: { status?: TicketStatus; summary?: string; prs?: Pr[] },
  ): Ticket | null {
    const current = this.ticket(id);
    if (!current) return null;
    this.db
      .prepare(
        "UPDATE tickets SET status = ?, summary = ?, prs_json = ?, updated_at = ? WHERE id = ?",
      )
      .run(
        patch.status ?? current.status,
        patch.summary ?? current.summary,
        JSON.stringify(patch.prs ?? current.prs),
        now(),
        id,
      );
    return this.ticket(id);
  }

  markTicketCleaned(id: string) {
    this.db.prepare("UPDATE tickets SET cleaned_at = ? WHERE id = ?").run(now(), id);
  }

  markMergedNotice(id: string) {
    this.db.prepare("UPDATE tickets SET merged_notice_at = ? WHERE id = ?").run(now(), id);
  }

  // Asks (Buzón)

  insertAsk(input: {
    captainId: string | null;
    ticketId: string | null;
    kind: AskKind;
    question: string;
    context: string | null;
    options: string[];
    recommendation: string | null;
    defaultOption: string | null;
    urgent: boolean;
    expiresAt: string | null;
    proposal?: unknown;
  }): Ask {
    const id = `ask-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    this.db
      .prepare(
        `INSERT INTO asks (id, captain_id, ticket_id, kind, question, context, options_json,
          recommendation, default_option, urgent, status, created_at, expires_at, proposal_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, ?, ?)`,
      )
      .run(
        id,
        input.captainId,
        input.ticketId,
        input.kind,
        input.question,
        input.context,
        JSON.stringify(input.options),
        input.recommendation,
        input.defaultOption,
        input.urgent ? 1 : 0,
        now(),
        input.expiresAt,
        input.proposal === undefined ? null : JSON.stringify(input.proposal),
      );
    return this.ask(id)!;
  }

  ask(id: string): Ask | null {
    const row = this.db.prepare("SELECT * FROM asks WHERE id = ?").get(id) as Row | undefined;
    return row ? toAsk(row) : null;
  }

  asks(status?: AskStatus): Ask[] {
    const rows = status
      ? this.db.prepare("SELECT * FROM asks WHERE status = ? ORDER BY created_at DESC").all(status)
      : this.db.prepare("SELECT * FROM asks ORDER BY created_at DESC LIMIT 200").all();
    return (rows as Row[]).map(toAsk);
  }

  // Closes a pending ask. Returns null when it was already closed, so two answers cannot race.
  closeAsk(id: string, status: Exclude<AskStatus, "pendiente">, answer: string | null): Ask | null {
    const result = this.db
      .prepare(
        "UPDATE asks SET status = ?, answer = ?, answered_at = ? WHERE id = ? AND status = 'pendiente'",
      )
      .run(status, answer, now(), id);
    return result.changes === 1 ? this.ask(id) : null;
  }

  pendingAsk(ticketId: string, kind: AskKind): Ask | null {
    const row = this.db
      .prepare("SELECT * FROM asks WHERE ticket_id = ? AND kind = ? AND status = 'pendiente'")
      .get(ticketId, kind) as Row | undefined;
    return row ? toAsk(row) : null;
  }

  expiredAsks(at: string): Ask[] {
    return (
      this.db
        .prepare(
          "SELECT * FROM asks WHERE status = 'pendiente' AND expires_at IS NOT NULL AND expires_at <= ?",
        )
        .all(at) as Row[]
    ).map(toAsk);
  }

  // Marineros

  insertMarinero(input: {
    agentId: string;
    captainId: string;
    ticketId: string | null;
    title: string | null;
    bodegaDir: string;
    serverId?: string | null;
  }): Marinero {
    const at = now();
    const serverId = input.serverId ?? null;
    this.db
      .prepare(
        `INSERT INTO marineros (agent_id, captain_id, ticket_id, title, bodega_dir, status,
          created_at, updated_at, server_id, turn_at) VALUES (?, ?, ?, ?, ?, 'trabajando', ?, ?, ?, ?)
          ON CONFLICT(agent_id) DO NOTHING`,
      )
      .run(
        input.agentId,
        input.captainId,
        input.ticketId,
        input.title,
        input.bodegaDir,
        at,
        at,
        serverId,
        serverId ? at : null,
      );
    return this.marinero(input.agentId)!;
  }

  // A station Marinero the plugin just sent work to.
  startStationTurn(agentId: string, ticketId?: string): void {
    const at = now();
    this.db
      .prepare(
        "UPDATE marineros SET status = 'trabajando', turn_at = ?, updated_at = ?, ticket_id = COALESCE(?, ticket_id) WHERE agent_id = ?",
      )
      .run(at, at, ticketId ?? null, agentId);
  }

  // Station Marineros the plugin still waits on.
  stationMarinerosWorking(): Marinero[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM marineros WHERE server_id IS NOT NULL AND archived_at IS NULL AND status = 'trabajando'",
      )
      .all() as Row[];
    return rows.map(toMarinero);
  }

  busyOnStation(serverId: string): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS n FROM marineros WHERE server_id = ? AND archived_at IS NULL AND status = 'trabajando'",
      )
      .get(serverId) as { n: number };
    return row.n;
  }

  marinero(agentId: string): Marinero | null {
    const row = this.db.prepare("SELECT * FROM marineros WHERE agent_id = ?").get(agentId) as
      | Row
      | undefined;
    return row ? toMarinero(row) : null;
  }

  marineros(captainId?: string): Marinero[] {
    const rows = captainId
      ? this.db
          .prepare("SELECT * FROM marineros WHERE captain_id = ? ORDER BY created_at DESC")
          .all(captainId)
      : this.db.prepare("SELECT * FROM marineros ORDER BY created_at DESC LIMIT 200").all();
    return (rows as Row[]).map(toMarinero);
  }

  archiveMarinero(agentId: string, at: string): void {
    this.db.prepare("UPDATE marineros SET archived_at = ? WHERE agent_id = ?").run(at, agentId);
  }

  // Marineros that hold a runtime on this host: not archived and not reported as finished.
  marinerosCreatedSince(since: string, captainId?: string): number {
    const row = (
      captainId
        ? this.db
            .prepare("SELECT COUNT(*) AS n FROM marineros WHERE created_at >= ? AND captain_id = ?")
            .get(since, captainId)
        : this.db.prepare("SELECT COUNT(*) AS n FROM marineros WHERE created_at >= ?").get(since)
    ) as { n: number };
    return row.n;
  }

  updateMarinero(
    agentId: string,
    patch: {
      status: MarineroStatus;
      summary?: string;
      branch?: string;
      evidence?: string[];
      ticketId?: string;
    },
  ): void {
    const current = this.marinero(agentId);
    if (!current) return;
    this.db
      .prepare(
        "UPDATE marineros SET status = ?, ticket_id = ?, summary = ?, branch = ?, evidence_json = ?, updated_at = ? WHERE agent_id = ?",
      )
      .run(
        patch.status,
        patch.ticketId ?? current.ticketId,
        patch.summary ?? current.summary,
        patch.branch ?? current.branch,
        JSON.stringify(patch.evidence ?? current.evidence),
        now(),
        agentId,
      );
  }

  // Inspections

  insertInspection(ticketId: string): Inspection {
    const at = now();
    const row = this.db
      .prepare("SELECT COALESCE(MAX(round), 0) AS round FROM inspections WHERE ticket_id = ?")
      .get(ticketId) as { round: number };
    const result = this.db
      .prepare(
        `INSERT INTO inspections (ticket_id, round, status, created_at, updated_at)
          VALUES (?, ?, 'esperando_ci', ?, ?)`,
      )
      .run(ticketId, row.round + 1, at, at);
    return this.inspection(Number(result.lastInsertRowid))!;
  }

  inspection(id: number): Inspection | null {
    const row = this.db.prepare("SELECT * FROM inspections WHERE id = ?").get(id) as
      | Row
      | undefined;
    return row ? toInspection(row) : null;
  }

  latestInspection(ticketId: string): Inspection | null {
    const row = this.db
      .prepare("SELECT * FROM inspections WHERE ticket_id = ? ORDER BY round DESC LIMIT 1")
      .get(ticketId) as Row | undefined;
    return row ? toInspection(row) : null;
  }

  openInspections(): Inspection[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM inspections WHERE status IN ('esperando_ci', 'en_curso', 'error') ORDER BY id",
      )
      .all() as Row[];
    return rows.map(toInspection);
  }

  updateInspection(
    id: number,
    patch: {
      status?: InspectionStatus;
      attempts?: number;
      heads?: string[];
      agentId?: string | null;
      verdict?: unknown;
      reportPath?: string;
      diffHash?: string;
    },
  ): Inspection | null {
    const current = this.inspection(id);
    if (!current) return null;
    this.db
      .prepare(
        `UPDATE inspections SET status = ?, attempts = ?, heads_json = ?, agent_id = ?,
          verdict_json = ?, report_path = ?, diff_hash = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        patch.status ?? current.status,
        patch.attempts ?? current.attempts,
        JSON.stringify(patch.heads ?? current.heads),
        patch.agentId === undefined ? current.agentId : patch.agentId,
        JSON.stringify(patch.verdict === undefined ? current.verdict : patch.verdict),
        patch.reportPath ?? current.reportPath,
        patch.diffHash ?? current.diffHash,
        now(),
        id,
      );
    return this.inspection(id);
  }

  // Vigía

  insertVigiaEvent(input: {
    captainId: string;
    agentId: string;
    ticketId: string | null;
    kind: VigiaKind;
    urgent: boolean;
    text: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO vigia_events (captain_id, agent_id, ticket_id, kind, urgent, text, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.captainId,
        input.agentId,
        input.ticketId,
        input.kind,
        input.urgent ? 1 : 0,
        input.text,
        now(),
      );
  }

  pendingVigiaEvents(captainId: string): VigiaEvent[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM vigia_events WHERE captain_id = ? AND delivered_at IS NULL ORDER BY id",
      )
      .all(captainId) as Row[];
    return rows.map(toVigiaEvent);
  }

  captainsWithPendingVigia(): string[] {
    const rows = this.db
      .prepare("SELECT DISTINCT captain_id FROM vigia_events WHERE delivered_at IS NULL")
      .all() as Row[];
    return rows.map((row) => str(row.captain_id));
  }

  markVigiaDelivered(ids: number[]): void {
    const at = now();
    const statement = this.db.prepare("UPDATE vigia_events SET delivered_at = ? WHERE id = ?");
    for (const id of ids) statement.run(at, id);
  }

  // Captain notes

  insertCaptainNote(captainId: string, text: string): void {
    this.db
      .prepare("INSERT INTO captain_notes (captain_id, text, created_at) VALUES (?, ?, ?)")
      .run(captainId, text, now());
  }

  // Marks a Capitán's pending notes delivered and returns them, oldest first. Taking them in one
  // step keeps two deliveries from carrying the same note.
  takeCaptainNotes(captainId: string): CaptainNote[] {
    const rows = this.db
      .prepare(
        "SELECT id, text FROM captain_notes WHERE captain_id = ? AND delivered_at IS NULL ORDER BY id",
      )
      .all(captainId) as Row[];
    const statement = this.db.prepare("UPDATE captain_notes SET delivered_at = ? WHERE id = ?");
    const at = now();
    for (const row of rows) statement.run(at, Number(row.id));
    return rows.map((row) => ({ id: Number(row.id), text: str(row.text) }));
  }

  // Puts notes back after a delivery that failed.
  returnCaptainNotes(ids: number[]): void {
    const statement = this.db.prepare("UPDATE captain_notes SET delivered_at = NULL WHERE id = ?");
    for (const id of ids) statement.run(id);
  }

  markCaptainWoken(captainId: string): void {
    this.db.prepare("UPDATE captains SET woken_at = ? WHERE id = ?").run(now(), captainId);
  }

  // A ticket's Marineros that are not archived, working or idle.
  liveMarinerosOfTicket(ticketId: string): Marinero[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM marineros WHERE ticket_id = ? AND archived_at IS NULL ORDER BY created_at",
      )
      .all(ticketId) as Row[];
    return rows.map(toMarinero);
  }

  // Marineros of a Capitán that still hold a runtime.
  busyMarinerosOf(captainId: string): Marinero[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM marineros WHERE captain_id = ? AND archived_at IS NULL AND status = 'trabajando'",
      )
      .all(captainId) as Row[];
    return rows.map(toMarinero);
  }

  lastTurnAt(agentId: string): string | null {
    const row = this.db
      .prepare("SELECT MAX(at) AS at FROM usage WHERE agent_id = ?")
      .get(agentId) as { at: string | null } | undefined;
    return row?.at ?? null;
  }

  // Usage

  // Records one finished turn. Claude reports cost as a running total for the provider process,
  // so the turn's cost is the difference from the last total seen; a smaller total means the
  // process restarted and the whole value belongs to this turn. A turn with a key is recorded
  // once: the second sighting of the same agent and key returns 0 and leaves the cost cursor
  // alone. inputTokens is fresh plus cache read.
  recordTurn(input: {
    agentId: string;
    role: string;
    captainId: string | null;
    inputTokens: number;
    outputTokens: number;
    totalCostUsd: number | null;
    freshInputTokens?: number;
    cacheReadTokens?: number;
    // Null when the caller has no turn identity; such a row is never deduplicated.
    turnKey?: string | null;
  }): number {
    const turnKey = input.turnKey ?? null;
    if (turnKey !== null) {
      const seen = this.db
        .prepare("SELECT 1 FROM usage WHERE agent_id = ? AND turn_key = ?")
        .get(input.agentId, turnKey);
      if (seen) return 0;
    }
    let cost = 0;
    if (input.totalCostUsd !== null) {
      const row = this.db
        .prepare("SELECT total_cost_usd FROM cost_cursor WHERE agent_id = ?")
        .get(input.agentId) as { total_cost_usd: number } | undefined;
      const previous = row?.total_cost_usd ?? 0;
      cost = input.totalCostUsd >= previous ? input.totalCostUsd - previous : input.totalCostUsd;
      this.db
        .prepare(
          `INSERT INTO cost_cursor (agent_id, total_cost_usd) VALUES (?, ?)
            ON CONFLICT(agent_id) DO UPDATE SET total_cost_usd = excluded.total_cost_usd`,
        )
        .run(input.agentId, input.totalCostUsd);
    }
    this.db
      .prepare(
        `INSERT INTO usage (agent_id, role, captain_id, at, input_tokens, output_tokens, cost_usd,
          fresh_input_tokens, cache_read_tokens, turn_key)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.agentId,
        input.role,
        input.captainId,
        now(),
        input.inputTokens,
        input.outputTokens,
        cost,
        input.freshInputTokens ?? 0,
        input.cacheReadTokens ?? 0,
        turnKey,
      );
    return cost;
  }

  // Totals per captain and role since `since` (an ISO timestamp).
  usageSince(since: string): UsageTotals[] {
    const rows = this.db
      .prepare(
        `SELECT captain_id, role, COUNT(*) AS turns, SUM(input_tokens) AS input_tokens,
          SUM(output_tokens) AS output_tokens, SUM(cost_usd) AS cost_usd
          FROM usage WHERE at >= ? GROUP BY captain_id, role`,
      )
      .all(since) as Row[];
    return rows.map((row) => ({
      captainId: strOrNull(row.captain_id),
      role: str(row.role),
      turns: Number(row.turns),
      inputTokens: Number(row.input_tokens ?? 0),
      outputTokens: Number(row.output_tokens ?? 0),
      costUsd: Number(row.cost_usd ?? 0),
    }));
  }

  // Totals per local day, captain and role since `since`, for the consumption chart.
  usageByDay(since: string): (UsageTotals & { day: string })[] {
    const rows = this.db
      .prepare(
        `SELECT date(at, 'localtime') AS day, captain_id, role, COUNT(*) AS turns,
          SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
          SUM(cost_usd) AS cost_usd
          FROM usage WHERE at >= ? GROUP BY day, captain_id, role ORDER BY day`,
      )
      .all(since) as Row[];
    return rows.map((row) => ({
      day: str(row.day),
      captainId: strOrNull(row.captain_id),
      role: str(row.role),
      turns: Number(row.turns),
      inputTokens: Number(row.input_tokens ?? 0),
      outputTokens: Number(row.output_tokens ?? 0),
      costUsd: Number(row.cost_usd ?? 0),
    }));
  }

  private migrate(): void {
    for (let version = this.schemaVersion; version < MIGRATIONS.length; version += 1) {
      this.db.exec("BEGIN");
      try {
        this.db.exec(MIGRATIONS[version]);
        this.db.exec(`PRAGMA user_version = ${version + 1}`);
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    }
  }
}
