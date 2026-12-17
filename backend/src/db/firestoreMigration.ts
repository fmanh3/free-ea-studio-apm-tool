import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { bindTransactionAsDatabase, type SqlDatabase } from "./database";
import { createGovernanceRepo } from "./repos/governanceRepo";
import { createWorkspaceRepo } from "./repos/workspaceRepo";
import type { FieldProposalRecord, StructuralProposalRecord } from "../services/proposalsEngine";

export interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string | number;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null | string;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

export interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

export interface FirestoreExportSnapshot {
  exportedAt: string;
  projectId: string;
  databaseId: string;
  counts: Record<string, number>;
  collections: {
    folders: Record<string, unknown>[];
    boards: Record<string, unknown>[];
    proposals: Record<string, unknown>[];
    domain_state: Record<string, unknown>[];
    [collection: string]: Record<string, unknown>[];
  };
}

export interface ExportFirestoreOptions {
  projectId: string;
  databaseId?: string;
  accessToken?: string;
  backupPath?: string;
  fetchImpl?: typeof fetch;
  collections?: string[];
}

export interface ImportFirestoreOptions {
  clearExistingWorkspace?: boolean;
}

export interface ImportFirestoreResult {
  foldersImported: number;
  boardsImported: number;
  proposalsImported: number;
  domainStateSkipped: number;
}

export interface MigrationVerificationReport {
  verified: boolean;
  missingFolderIds: string[];
  missingBoardIds: string[];
  pageCountMismatches: Array<{ boardId: string; expectedPages: number; actualPages: number }>;
  orphanBoardsCount: number;
  dbFolderCount: number;
  dbBoardCount: number;
}

/**
 * Decodes a single typed GCP Firestore REST v1 value into plain JSON-compatible JS data.
 */
export function decodeFirestoreValue(value: FirestoreRestValue | undefined): unknown {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return Boolean(value.booleanValue);
  if ("stringValue" in value) return value.stringValue ?? "";
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("timestampValue" in value) return value.timestampValue ?? "";
  if ("arrayValue" in value) {
    const items = value.arrayValue?.values ?? [];
    return items.map(item => decodeFirestoreValue(item));
  }
  if ("mapValue" in value) {
    return decodeFirestoreFields(value.mapValue?.fields);
  }
  return undefined;
}

/**
 * Decodes a Firestore REST `fields` dictionary into a flat record.
 */
export function decodeFirestoreFields(
  fields?: Record<string, FirestoreRestValue>
): Record<string, unknown> {
  if (!fields || typeof fields !== "object") {
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const [key, rawVal] of Object.entries(fields)) {
    const decoded = decodeFirestoreValue(rawVal);
    if (decoded !== undefined) {
      out[key] = decoded;
    }
  }
  return out;
}

/**
 * Resolves a GCP ADC OAuth2 access token via `gcloud`, stripping any conflicting service-account file env.
 */
export function getGcpAdcAccessToken(): string {
  const cleanEnv = { ...process.env };
  delete cleanEnv.GOOGLE_APPLICATION_CREDENTIALS;
  const token = execFileSync("gcloud", ["auth", "application-default", "print-access-token"], {
    encoding: "utf8",
    env: cleanEnv,
    stdio: ["ignore", "pipe", "pipe"]
  }).trim();
  if (!token) {
    throw new Error("Tom OAuth2-token mottogs från gcloud auth application-default.");
  }
  return token;
}

function extractDocumentId(docName?: string): string {
  if (!docName) return "";
  const idx = docName.lastIndexOf("/");
  return idx >= 0 ? docName.slice(idx + 1) : docName;
}

/**
 * Stage 1: Exports Firestore REST collections into a canonical snapshot JSON and optional backup file.
 */
export async function exportFirestoreToSnapshot(
  options: ExportFirestoreOptions
): Promise<FirestoreExportSnapshot> {
  const projectId = options.projectId.trim();
  if (!projectId) {
    throw new Error("GCP projectId krävs för Firestore-export.");
  }
  const databaseId = options.databaseId || "(default)";
  const accessToken = options.accessToken || getGcpAdcAccessToken();
  const fetchFn = options.fetchImpl ?? fetch;
  const targetCollections = options.collections ?? ["folders", "boards", "proposals", "domain_state"];

  const collectionsData: FirestoreExportSnapshot["collections"] = {
    folders: [],
    boards: [],
    proposals: [],
    domain_state: []
  };
  const counts: Record<string, number> = {};

  for (const col of targetCollections) {
    const records: Record<string, unknown>[] = [];
    let pageToken: string | undefined;
    do {
      const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(col)}?pageSize=300`;
      const url = pageToken ? `${base}&pageToken=${encodeURIComponent(pageToken)}` : base;
      const res = await fetchFn(url, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (res.status === 404) {
        break;
      }
      if (!res.ok) {
        const bodyText = await res.text();
        throw new Error(`Firestore-export misslyckades för '${col}' (${res.status}): ${bodyText.slice(0, 300)}`);
      }
      const payload = (await res.json()) as {
        documents?: FirestoreRestDocument[];
        nextPageToken?: string;
      };
      for (const doc of payload.documents ?? []) {
        const decoded = decodeFirestoreFields(doc.fields);
        const docId = extractDocumentId(doc.name);
        if (!decoded.id && docId) {
          decoded.id = docId;
        }
        records.push(decoded);
      }
      pageToken = payload.nextPageToken;
    } while (pageToken);

    collectionsData[col] = records;
    counts[col] = records.length;
  }

  const snapshot: FirestoreExportSnapshot = {
    exportedAt: new Date().toISOString(),
    projectId,
    databaseId,
    counts,
    collections: collectionsData
  };

  if (options.backupPath) {
    const resolved = path.resolve(options.backupPath);
    await fs.mkdir(path.dirname(resolved), { recursive: true });
    await fs.writeFile(resolved, JSON.stringify(snapshot, null, 2), "utf8");
  }

  return snapshot;
}

function sortFoldersTopologically(folders: Record<string, unknown>[]): Record<string, unknown>[] {
  const byId = new Map<string, Record<string, unknown>>();
  for (const folder of folders) {
    const id = typeof folder.id === "string" ? folder.id.trim() : "";
    const name = typeof folder.name === "string" ? folder.name.trim() : "";
    if (!id || !name) {
      throw new Error("Ogiltig mapp i snapshot: både 'id' och 'name' måste vara icke-tomma strängar.");
    }
    byId.set(id, folder);
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: Record<string, unknown>[] = [];

  function visit(id: string): void {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Cyklisk parentId-referens upptäckt för mapp '${id}'.`);
    }
    const rec = byId.get(id);
    if (!rec) return;
    visiting.add(id);
    const parentId = typeof rec.parentId === "string" ? rec.parentId.trim() : "";
    if (parentId && byId.has(parentId)) {
      visit(parentId);
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(rec);
  }

  for (const id of byId.keys()) {
    visit(id);
  }
  return ordered;
}

/**
 * Stage 2: Validates and imports an exported Firestore snapshot into PostgreSQL inside one ACID transaction.
 */
export async function importFirestoreSnapshotToPostgres(
  sqlDb: SqlDatabase,
  snapshot: FirestoreExportSnapshot,
  options: ImportFirestoreOptions = {}
): Promise<ImportFirestoreResult> {
  const folders = Array.isArray(snapshot.collections?.folders) ? snapshot.collections.folders : [];
  const boards = Array.isArray(snapshot.collections?.boards) ? snapshot.collections.boards : [];
  const proposals = Array.isArray(snapshot.collections?.proposals) ? snapshot.collections.proposals : [];
  const domainState = Array.isArray(snapshot.collections?.domain_state) ? snapshot.collections.domain_state : [];

  const orderedFolders = sortFoldersTopologically(folders);
  const snapshotFolderIds = new Set(orderedFolders.map(f => String(f.id)));

  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const txWorkspace = createWorkspaceRepo(txDb);
    const txGovernance = createGovernanceRepo(txDb);

    if (options.clearExistingWorkspace) {
      await tx.exec("DELETE FROM boards");
      await tx.exec("DELETE FROM folders");
    }

    const existingFolders = await txWorkspace.listFolders();
    const knownFolderIds = new Set(existingFolders.map(f => f.id));
    for (const id of snapshotFolderIds) {
      knownFolderIds.add(id);
    }

    let foldersImported = 0;
    for (let idx = 0; idx < orderedFolders.length; idx += 1) {
      const folder = orderedFolders[idx];
      const id = String(folder.id);
      const name = String(folder.name);
      const parentId = typeof folder.parentId === "string" && folder.parentId.trim() ? folder.parentId.trim() : undefined;
      if (parentId && !knownFolderIds.has(parentId)) {
        throw new Error(`Mapp '${id}' pekar på okänd parentId '${parentId}'.`);
      }
      await txWorkspace.upsertFolder({
        id,
        name,
        parentId,
        sortOrder: typeof folder.sortOrder === "number" ? folder.sortOrder : idx,
        props: typeof folder.props === "object" && folder.props !== null ? (folder.props as Record<string, unknown>) : {}
      });
      foldersImported += 1;
    }

    let boardsImported = 0;
    for (const board of boards) {
      const id = typeof board.id === "string" ? board.id.trim() : "";
      const name = typeof board.name === "string" ? board.name.trim() : "";
      if (!id || !name) {
        throw new Error(`Ogiltig tavla (board) i snapshot: '${id || "utan id"}' saknar obligatoriskt 'id' eller 'name'.`);
      }
      if (!Array.isArray(board.pages)) {
        throw new Error(`Ogiltig tavla '${id}': fältet 'pages' måste vara en array.`);
      }
      const folderId = typeof board.folderId === "string" && board.folderId.trim() ? board.folderId.trim() : undefined;
      if (folderId && !knownFolderIds.has(folderId)) {
        throw new Error(`Tavlan '${id}' refererar till saknad mapp '${folderId}'. Transaktionen rullas tillbaka.`);
      }
      await txWorkspace.upsertBoard({
        id,
        folderId,
        name,
        description: typeof board.description === "string" ? board.description : "",
        pages: board.pages,
        props: typeof board.props === "object" && board.props !== null ? (board.props as Record<string, unknown>) : {}
      });
      boardsImported += 1;
    }

    let proposalsImported = 0;
    for (const rawProp of proposals) {
      const id = typeof rawProp.id === "string" ? rawProp.id.trim() : "";
      const title = typeof rawProp.title === "string" ? rawProp.title.trim() : "";
      if (!id || !title) continue;
      if (typeof rawProp.field === "string" && typeof rawProp.targetId === "string") {
        await txGovernance.upsertFieldProposal(rawProp as unknown as FieldProposalRecord);
        proposalsImported += 1;
      } else if (typeof rawProp.proposalKind === "string") {
        await txGovernance.upsertStructuralProposal(rawProp as unknown as StructuralProposalRecord);
        proposalsImported += 1;
      }
    }

    return {
      foldersImported,
      boardsImported,
      proposalsImported,
      domainStateSkipped: domainState.length
    };
  });
}

/**
 * Stage 3: Verifies imported PostgreSQL workspace counts, page integrity and foreign-key invariants.
 */
export async function verifyFirestoreMigration(
  sqlDb: SqlDatabase,
  snapshot: FirestoreExportSnapshot
): Promise<MigrationVerificationReport> {
  const workspaceRepo = createWorkspaceRepo(sqlDb);
  const dbFolders = await workspaceRepo.listFolders();
  const dbBoards = await workspaceRepo.listBoards();

  const dbFolderMap = new Map(dbFolders.map(f => [f.id, f]));
  const dbBoardMap = new Map(dbBoards.map(b => [b.id, b]));

  const snapshotFolders = Array.isArray(snapshot.collections?.folders) ? snapshot.collections.folders : [];
  const snapshotBoards = Array.isArray(snapshot.collections?.boards) ? snapshot.collections.boards : [];

  const missingFolderIds: string[] = [];
  for (const f of snapshotFolders) {
    const id = typeof f.id === "string" ? f.id : "";
    if (!id || !dbFolderMap.has(id)) {
      missingFolderIds.push(id || "<unknown>");
    }
  }

  const missingBoardIds: string[] = [];
  const pageCountMismatches: Array<{ boardId: string; expectedPages: number; actualPages: number }> = [];
  for (const b of snapshotBoards) {
    const id = typeof b.id === "string" ? b.id : "";
    const existing = id ? dbBoardMap.get(id) : undefined;
    if (!existing) {
      missingBoardIds.push(id || "<unknown>");
      continue;
    }
    const expectedPages = Array.isArray(b.pages) ? b.pages.length : 0;
    const actualPages = Array.isArray(existing.pages) ? existing.pages.length : 0;
    if (expectedPages !== actualPages) {
      pageCountMismatches.push({ boardId: id, expectedPages, actualPages });
    }
  }

  const orphanRes = await sqlDb.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM boards b LEFT JOIN folders f ON b.folder_id = f.id WHERE b.folder_id IS NOT NULL AND f.id IS NULL"
  );
  const orphanBoardsCount = Number(orphanRes.rows[0]?.count ?? 0);

  const verified =
    missingFolderIds.length === 0 &&
    missingBoardIds.length === 0 &&
    pageCountMismatches.length === 0 &&
    orphanBoardsCount === 0;

  return {
    verified,
    missingFolderIds,
    missingBoardIds,
    pageCountMismatches,
    orphanBoardsCount,
    dbFolderCount: dbFolders.length,
    dbBoardCount: dbBoards.length
  };
}
