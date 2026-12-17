import type {
  PageVersionSnapshot,
  WorkspaceCanvasEdge,
  WorkspaceCanvasNode
} from "../../services/eaWorkspaceEngine";
import {
  OptimisticLockConflictError,
  type SqlDatabase,
  parseJsonColumn,
  toIsoTimestamp
} from "../database";

export interface FolderRecord {
  id: string;
  name: string;
  parentId?: string;
  sortOrder: number;
  props: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface BoardRecord {
  id: string;
  folderId?: string;
  name: string;
  description: string;
  pages: unknown[];
  props: Record<string, unknown>;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

interface RawFolderRow extends Record<string, unknown> {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  props: unknown;
  created_at: unknown;
  updated_at: unknown;
}

function hydrateFolderRow(row: RawFolderRow): FolderRecord {
  const rec: FolderRecord = {
    id: row.id,
    name: row.name,
    sortOrder: Number(row.sort_order),
    props: parseJsonColumn<Record<string, unknown>>(row.props, {}),
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
  if (row.parent_id !== null) rec.parentId = row.parent_id;
  return rec;
}

interface RawBoardRow extends Record<string, unknown> {
  id: string;
  folder_id: string | null;
  name: string;
  description: string;
  pages: unknown;
  props: unknown;
  revision: number;
  created_at: unknown;
  updated_at: unknown;
}

function hydrateBoardRow(row: RawBoardRow): BoardRecord {
  const rec: BoardRecord = {
    id: row.id,
    name: row.name,
    description: row.description,
    pages: parseJsonColumn<unknown[]>(row.pages, []),
    props: parseJsonColumn<Record<string, unknown>>(row.props, {}),
    revision: Number(row.revision),
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
  if (row.folder_id !== null) rec.folderId = row.folder_id;
  return rec;
}

interface RawPageVersionRow extends Record<string, unknown> {
  id: string;
  board_id: string;
  page_id: string;
  version_number: number;
  page_name: string;
  label: string;
  saved_by: string;
  saved_at: unknown;
  revision: number;
  nodes: unknown;
  edges: unknown;
}

function hydratePageVersionRow(row: RawPageVersionRow): PageVersionSnapshot {
  const nodes = parseJsonColumn<WorkspaceCanvasNode[]>(row.nodes, []);
  const edges = parseJsonColumn<WorkspaceCanvasEdge[]>(row.edges, []);
  return {
    id: row.id,
    boardId: row.board_id,
    pageId: row.page_id,
    versionNumber: Number(row.version_number),
    pageName: row.page_name,
    label: row.label,
    savedBy: row.saved_by,
    savedAt: toIsoTimestamp(row.saved_at),
    revision: Number(row.revision),
    nodesCount: nodes.length,
    edgesCount: edges.length,
    nodes,
    edges
  };
}

export function createWorkspaceRepo(db: SqlDatabase) {
  return {
    async listFolders(): Promise<FolderRecord[]> {
      const result = await db.query<RawFolderRow>(
        "SELECT id, name, parent_id, sort_order, props, created_at, updated_at FROM folders ORDER BY sort_order ASC, id ASC"
      );
      return result.rows.map(hydrateFolderRow);
    },

    async upsertFolder(folder: {
      id: string;
      name: string;
      parentId?: string;
      sortOrder?: number;
      props?: Record<string, unknown>;
    }): Promise<FolderRecord> {
      const result = await db.query<RawFolderRow>(
        `INSERT INTO folders (id, name, parent_id, sort_order, props, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           parent_id = EXCLUDED.parent_id,
           sort_order = EXCLUDED.sort_order,
           props = EXCLUDED.props,
           updated_at = NOW()
         RETURNING id, name, parent_id, sort_order, props, created_at, updated_at`,
        [
          folder.id,
          folder.name,
          folder.parentId ?? null,
          folder.sortOrder ?? 0,
          JSON.stringify(folder.props ?? {})
        ]
      );
      return hydrateFolderRow(result.rows[0]);
    },

    async deleteFolder(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM folders WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listBoards(filter?: { folderId?: string }): Promise<BoardRecord[]> {
      const result = filter?.folderId
        ? await db.query<RawBoardRow>(
            `SELECT id, folder_id, name, description, pages, props, revision, created_at, updated_at
             FROM boards WHERE folder_id = $1 ORDER BY id ASC`,
            [filter.folderId]
          )
        : await db.query<RawBoardRow>(
            `SELECT id, folder_id, name, description, pages, props, revision, created_at, updated_at
             FROM boards ORDER BY id ASC`
          );
      return result.rows.map(hydrateBoardRow);
    },

    async getBoardById(id: string): Promise<BoardRecord | null> {
      const result = await db.query<RawBoardRow>(
        `SELECT id, folder_id, name, description, pages, props, revision, created_at, updated_at
         FROM boards WHERE id = $1`,
        [id]
      );
      return result.rows[0] ? hydrateBoardRow(result.rows[0]) : null;
    },

    async upsertBoard(
      board: {
        id: string;
        folderId?: string;
        name: string;
        description?: string;
        pages?: unknown[];
        props?: Record<string, unknown>;
      },
      options?: { expectedRevision?: number }
    ): Promise<BoardRecord> {
      return db.withTransaction(async (tx) => {
        if (options?.expectedRevision !== undefined) {
          const existing = await tx.query<{ revision: number }>(
            "SELECT revision FROM boards WHERE id = $1",
            [board.id]
          );
          const actual = existing.rows[0]?.revision ?? null;
          if (actual === null && options.expectedRevision !== 0) {
            throw new OptimisticLockConflictError("board", board.id, options.expectedRevision, null);
          }
          if (actual !== null && Number(actual) !== options.expectedRevision) {
            throw new OptimisticLockConflictError("board", board.id, options.expectedRevision, Number(actual));
          }
        }

        const result = await tx.query<RawBoardRow>(
          `INSERT INTO boards (id, folder_id, name, description, pages, props, revision, updated_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             folder_id = EXCLUDED.folder_id,
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             pages = EXCLUDED.pages,
             props = EXCLUDED.props,
             revision = boards.revision + 1,
             updated_at = NOW()
           RETURNING id, folder_id, name, description, pages, props, revision, created_at, updated_at`,
          [
            board.id,
            board.folderId ?? null,
            board.name,
            board.description ?? "",
            JSON.stringify(board.pages ?? []),
            JSON.stringify(board.props ?? {})
          ]
        );
        return hydrateBoardRow(result.rows[0]);
      });
    },

    async deleteBoard(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM boards WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async saveBoardYjsState(boardId: string, state: Uint8Array): Promise<boolean> {
      const result = await db.query(
        "UPDATE boards SET yjs_state = $2, updated_at = NOW() WHERE id = $1",
        [boardId, Buffer.from(state)]
      );
      return (result.rowCount ?? 0) > 0;
    },

    async loadBoardYjsState(boardId: string): Promise<Uint8Array | null> {
      const result = await db.query<{ yjs_state: Uint8Array | null }>(
        "SELECT yjs_state FROM boards WHERE id = $1",
        [boardId]
      );
      const raw = result.rows[0]?.yjs_state ?? null;
      return raw ? new Uint8Array(raw) : null;
    },

    async savePageVersionSnapshot(snapshot: PageVersionSnapshot): Promise<PageVersionSnapshot> {
      const result = await db.query<RawPageVersionRow>(
        `INSERT INTO page_versions (
           id, board_id, page_id, version_number, page_name, label,
           saved_by, saved_at, revision, nodes, edges
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10::jsonb, $11::jsonb)
         ON CONFLICT (board_id, page_id, version_number) DO UPDATE SET
           id = EXCLUDED.id,
           page_name = EXCLUDED.page_name,
           label = EXCLUDED.label,
           saved_by = EXCLUDED.saved_by,
           saved_at = EXCLUDED.saved_at,
           revision = EXCLUDED.revision,
           nodes = EXCLUDED.nodes,
           edges = EXCLUDED.edges
         RETURNING id, board_id, page_id, version_number, page_name, label,
                   saved_by, saved_at, revision, nodes, edges`,
        [
          snapshot.id,
          snapshot.boardId,
          snapshot.pageId,
          snapshot.versionNumber,
          snapshot.pageName,
          snapshot.label,
          snapshot.savedBy,
          snapshot.savedAt || new Date().toISOString(),
          snapshot.revision,
          JSON.stringify(snapshot.nodes ?? []),
          JSON.stringify(snapshot.edges ?? [])
        ]
      );
      return hydratePageVersionRow(result.rows[0]);
    },

    async listPageVersions(boardId: string, pageId: string): Promise<PageVersionSnapshot[]> {
      const result = await db.query<RawPageVersionRow>(
        `SELECT id, board_id, page_id, version_number, page_name, label,
                saved_by, saved_at, revision, nodes, edges
         FROM page_versions
         WHERE board_id = $1 AND page_id = $2
         ORDER BY version_number DESC`,
        [boardId, pageId]
      );
      return result.rows.map(hydratePageVersionRow);
    },

    async getPageVersion(
      boardId: string,
      pageId: string,
      versionNumber: number
    ): Promise<PageVersionSnapshot | null> {
      const result = await db.query<RawPageVersionRow>(
        `SELECT id, board_id, page_id, version_number, page_name, label,
                saved_by, saved_at, revision, nodes, edges
         FROM page_versions
         WHERE board_id = $1 AND page_id = $2 AND version_number = $3`,
        [boardId, pageId, versionNumber]
      );
      return result.rows[0] ? hydratePageVersionRow(result.rows[0]) : null;
    }
  };
}

export type WorkspaceRepo = ReturnType<typeof createWorkspaceRepo>;
