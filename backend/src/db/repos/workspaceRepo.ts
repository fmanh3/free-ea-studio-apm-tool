import {
  type BoardPageElementRecord,
  type BoardPageRecord,
  type BoardSummaryDto,
  type DetailedDiagramOccurrenceDto,
  type DiagramOccurrenceDto,
  type EAObjectType,
  type StudioArchitectureState,
  type StudioCanvasEdge,
  type StudioCanvasNode,
  type StudioViewport,
  type PageReviewStatus,
  type WorkspaceCatalogEntryDto,
  isContainerCanvasNodeKind,
  normalizeLocalChangeStatus,
  normalizePageReviewStatus,
  normalizeStudioArchitectureState,
  normalizeStudioCanvasNode,
  resolveCanvasNodeApmObjectId
} from "../../../../shared";
import type {
  PageVersionSnapshot,
  WorkspaceCanvasEdge,
  WorkspaceCanvasNode
} from "../../services/eaWorkspaceEngine";
import {
  HttpDomainError,
  OptimisticLockConflictError,
  type SqlDatabase,
  type SqlExecutor,
  parseJsonColumn,
  toIsoTimestamp
} from "../database";

export interface FolderRecord {
  id: string;
  name: string;
  parentId?: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface BoardRecord {
  id: string;
  folderId?: string;
  name: string;
  description: string;
  createdBy?: string;
  pages: BoardPageRecord[];
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface BoardPageInput {
  id: string;
  boardId: string;
  sortOrder?: number;
  name: string;
  description?: string;
  architectureState?: StudioArchitectureState | string;
  reviewStatus?: PageReviewStatus | string;
  defaultLens?: string;
  defaultLensParameterId?: string;
  defaultLensOptionId?: string;
  viewport?: StudioViewport;
  nodes?: Array<StudioCanvasNode | Record<string, unknown>>;
  edges?: Array<StudioCanvasEdge | Record<string, unknown>>;
}

interface RawFolderRow extends Record<string, unknown> {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  created_at: unknown;
  updated_at: unknown;
}

function hydrateFolderRow(row: RawFolderRow): FolderRecord {
  const rec: FolderRecord = {
    id: row.id,
    name: row.name,
    sortOrder: Number(row.sort_order),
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
  created_by: string | null;
  revision: number;
  created_at: unknown;
  updated_at: unknown;
}

interface RawBoardPageRow extends Record<string, unknown> {
  id: string;
  board_id: string;
  sort_order: number;
  name: string;
  description: string;
  architecture_state: string;
  review_status: string;
  default_lens: string | null;
  default_lens_parameter_id: string | null;
  default_lens_option_id: string | null;
  viewport: unknown;
  nodes: unknown;
  edges: unknown;
  revision: number;
  created_at: unknown;
  updated_at: unknown;
}

interface RawBoardPageElementRow extends Record<string, unknown> {
  id: string;
  page_id: string;
  canvas_node_id: string;
  node_kind: string;
  label: string;
  apm_object_id: string | null;
  apm_object_type: string | null;
  local_change_status: string | null;
}

interface RawBoardSummaryRow extends Record<string, unknown> {
  id: string;
  folder_id: string | null;
  name: string;
  description: string;
  created_by: string | null;
  revision: number;
  page_count: number | string;
}

interface RawDiagramOccurrenceRow extends Record<string, unknown> {
  board_id: string;
  board_name: string;
  page_id: string;
  page_name: string;
  architecture_state: string;
  review_status: string;
  canvas_node_id: string;
  local_change_status: string | null;
}

interface RawDetailedDiagramOccurrenceRow extends RawDiagramOccurrenceRow {
  folder_id: string | null;
  folder_name: string | null;
  node_kind: string;
  label: string;
}

interface RawWorkspaceCatalogRow extends Record<string, unknown> {
  board_id: string;
  board_name: string;
  page_id: string;
  page_name: string;
  architecture_state: string;
  canvas_node_id: string;
  node_kind: string;
  label: string;
  apm_object_id: string | null;
  local_change_status: string | null;
}

function hydrateBoardPageElementRow(row: RawBoardPageElementRow): BoardPageElementRecord {
  const rec: BoardPageElementRecord = {
    id: row.id,
    pageId: row.page_id,
    canvasNodeId: row.canvas_node_id,
    nodeKind: row.node_kind,
    label: row.label
  };
  if (row.apm_object_id !== null) rec.apmObjectId = row.apm_object_id;
  if (row.apm_object_type !== null) rec.apmObjectType = row.apm_object_type as EAObjectType;
  const changeStatus = normalizeLocalChangeStatus(row.local_change_status);
  if (changeStatus) rec.localChangeStatus = changeStatus;
  return rec;
}

function hydrateBoardPageRow(
  row: RawBoardPageRow,
  elementRowsByCanvasNode?: ReadonlyMap<string, RawBoardPageElementRow>
): BoardPageRecord {
  const rawNodes = parseJsonColumn<Array<StudioCanvasNode | Record<string, unknown>>>(row.nodes, []);
  const nodes = rawNodes.map((rawNode) => {
    const normalized = normalizeStudioCanvasNode(rawNode);
    if (!isContainerCanvasNodeKind(normalized.type) && elementRowsByCanvasNode) {
      const elRow = elementRowsByCanvasNode.get(normalized.id);
      if (elRow && elRow.apm_object_id === null && normalized.data?.apmObjectId) {
        const nextData = { ...normalized.data };
        delete nextData.apmObjectId;
        normalized.data = nextData;
      } else if (elRow?.apm_object_id && normalized.data) {
        normalized.data.apmObjectId = elRow.apm_object_id;
      }
    }
    return normalized;
  });

  const rec: BoardPageRecord = {
    id: row.id,
    boardId: row.board_id,
    sortOrder: Number(row.sort_order),
    name: row.name,
    architectureState: normalizeStudioArchitectureState(row.architecture_state),
    reviewStatus: normalizePageReviewStatus(row.review_status),
    nodes,
    edges: parseJsonColumn<StudioCanvasEdge[]>(row.edges, []),
    revision: Number(row.revision),
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
  if (row.description) rec.description = row.description;
  if (row.default_lens !== null) rec.defaultLens = row.default_lens;
  if (row.default_lens_parameter_id !== null) rec.defaultLensParameterId = row.default_lens_parameter_id;
  if (row.default_lens_option_id !== null) rec.defaultLensOptionId = row.default_lens_option_id;
  if (row.viewport !== null && row.viewport !== undefined) {
    rec.viewport = parseJsonColumn<StudioViewport | undefined>(row.viewport, undefined);
  }
  return rec;
}

function hydrateBoardRow(row: RawBoardRow, pages: BoardPageRecord[]): BoardRecord {
  const rec: BoardRecord = {
    id: row.id,
    name: row.name,
    description: row.description,
    pages,
    revision: Number(row.revision),
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
  if (row.folder_id !== null) rec.folderId = row.folder_id;
  if (row.created_by !== null) rec.createdBy = row.created_by;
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

async function fetchElementsMapForPages(
  executor: SqlExecutor,
  pageIds: readonly string[]
): Promise<Map<string, Map<string, RawBoardPageElementRow>>> {
  const result = new Map<string, Map<string, RawBoardPageElementRow>>();
  if (pageIds.length === 0) return result;
  const rows = await executor.query<RawBoardPageElementRow>(
    `SELECT id, page_id, canvas_node_id, node_kind, label, apm_object_id, apm_object_type, local_change_status
     FROM board_page_elements
     WHERE page_id = ANY($1::text[])
     ORDER BY page_id ASC, canvas_node_id ASC`,
    [pageIds]
  );
  for (const row of rows.rows) {
    let byNode = result.get(row.page_id);
    if (!byNode) {
      byNode = new Map();
      result.set(row.page_id, byNode);
    }
    byNode.set(row.canvas_node_id, row);
  }
  return result;
}

async function syncPageElementsInTx(
  tx: SqlExecutor,
  pageId: string,
  nodes: readonly StudioCanvasNode[]
): Promise<Map<string, RawBoardPageElementRow>> {
  await tx.query("DELETE FROM board_page_elements WHERE page_id = $1", [pageId]);

  const nonContainers = nodes.filter((node) => !isContainerCanvasNodeKind(node.type));
  const requestedApmIds = Array.from(
    new Set(
      nonContainers
        .map((node) => resolveCanvasNodeApmObjectId(node))
        .filter((id): id is string => Boolean(id))
    )
  );

  const objectTypeById = new Map<string, string>();
  if (requestedApmIds.length > 0) {
    const objRes = await tx.query<{ id: string; object_type: string }>(
      "SELECT id, object_type FROM ea_objects WHERE id = ANY($1::text[])",
      [requestedApmIds]
    );
    for (const r of objRes.rows) {
      objectTypeById.set(r.id, r.object_type);
    }
  }

  const mapByNodeId = new Map<string, RawBoardPageElementRow>();
  for (const node of nonContainers) {
    const canvasNodeId = String(node.id);
    const nodeKind = String(node.type || "node");
    const label = String(node.data?.label || node.name || canvasNodeId);
    const apmObjectId = resolveCanvasNodeApmObjectId(node) ?? null;
    // Pass a deterministic placeholder type when an unknown ID was explicitly provided so PostgreSQL's
    // composite FOREIGN KEY (apm_object_id, apm_object_type) -> ea_objects(id, object_type) rejects it cleanly.
    const apmObjectType = apmObjectId ? (objectTypeById.get(apmObjectId) ?? "Applikation") : null;
    const localChangeStatus = normalizeLocalChangeStatus(node.data?.changeStatus) ?? null;
    const elementId = `${pageId}::${canvasNodeId}`;

    const inserted = await tx.query<RawBoardPageElementRow>(
      `INSERT INTO board_page_elements (
         id, page_id, canvas_node_id, node_kind, label, apm_object_id, apm_object_type, local_change_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (page_id, canvas_node_id) DO UPDATE SET
         node_kind = EXCLUDED.node_kind,
         label = EXCLUDED.label,
         apm_object_id = EXCLUDED.apm_object_id,
         apm_object_type = EXCLUDED.apm_object_type,
         local_change_status = EXCLUDED.local_change_status
       RETURNING id, page_id, canvas_node_id, node_kind, label, apm_object_id, apm_object_type, local_change_status`,
      [elementId, pageId, canvasNodeId, nodeKind, label, apmObjectId, apmObjectType, localChangeStatus]
    );
    mapByNodeId.set(canvasNodeId, inserted.rows[0]);
  }
  return mapByNodeId;
}

async function upsertSingleBoardPageInTx(
  tx: SqlExecutor,
  input: BoardPageInput,
  options?: { expectedRevision?: number; allowCrossBoardCollisionRewrite?: boolean }
): Promise<BoardPageRecord> {
  let targetPageId = input.id;
  let existingRes = await tx.query<RawBoardPageRow>(
    `SELECT id, board_id, sort_order, name, description, architecture_state, review_status,
            default_lens, default_lens_parameter_id, default_lens_option_id,
            viewport, nodes, edges, revision, created_at, updated_at
     FROM board_pages
     WHERE id = $1`,
    [targetPageId]
  );
  let existingRow = existingRes.rows[0] ?? null;

  if (existingRow && existingRow.board_id !== input.boardId) {
    if (options?.allowCrossBoardCollisionRewrite) {
      targetPageId = `${input.boardId}__${input.id}`;
      existingRes = await tx.query<RawBoardPageRow>(
        `SELECT id, board_id, sort_order, name, description, architecture_state, review_status,
                default_lens, default_lens_parameter_id, default_lens_option_id,
                viewport, nodes, edges, revision, created_at, updated_at
         FROM board_pages
         WHERE id = $1`,
        [targetPageId]
      );
      existingRow = existingRes.rows[0] ?? null;
    } else {
      throw new HttpDomainError(
        409,
        `Sid-ID '${input.id}' tillhör redan en annan rittavla ('${existingRow.board_id}').`
      );
    }
  }

  if (options?.expectedRevision !== undefined) {
    const actual = existingRow ? Number(existingRow.revision) : null;
    if (actual === null && options.expectedRevision !== 0) {
      throw new OptimisticLockConflictError("board_page", targetPageId, options.expectedRevision, null);
    }
    if (actual !== null && actual !== options.expectedRevision) {
      throw new OptimisticLockConflictError("board_page", targetPageId, options.expectedRevision, actual);
    }
  }

  const rawNodesInput =
    input.nodes !== undefined
      ? input.nodes
      : existingRow
        ? parseJsonColumn<Array<StudioCanvasNode | Record<string, unknown>>>(existingRow.nodes, [])
        : [];
  const normalizedNodes = rawNodesInput.map((n) => normalizeStudioCanvasNode(n));
  const normalizedEdges = (
    input.edges !== undefined
      ? input.edges
      : existingRow
        ? parseJsonColumn<StudioCanvasEdge[]>(existingRow.edges, [])
        : []
  ) as StudioCanvasEdge[];

  const architectureState = normalizeStudioArchitectureState(
    input.architectureState !== undefined ? input.architectureState : existingRow?.architecture_state,
    "Target"
  );
  const reviewStatus = normalizePageReviewStatus(
    input.reviewStatus !== undefined ? input.reviewStatus : existingRow?.review_status,
    "Draft"
  );
  const sortOrder = input.sortOrder !== undefined ? input.sortOrder : (existingRow?.sort_order ?? 0);
  const description = input.description !== undefined ? input.description : (existingRow?.description ?? "");
  const defaultLens =
    input.defaultLens !== undefined ? (input.defaultLens || null) : (existingRow?.default_lens ?? null);
  const defaultLensParameterId =
    input.defaultLensParameterId !== undefined
      ? (input.defaultLensParameterId || null)
      : (existingRow?.default_lens_parameter_id ?? null);
  const defaultLensOptionId =
    input.defaultLensOptionId !== undefined
      ? (input.defaultLensOptionId || null)
      : (existingRow?.default_lens_option_id ?? null);
  const viewportJson =
    input.viewport !== undefined
      ? (input.viewport ? JSON.stringify(input.viewport) : null)
      : existingRow?.viewport !== null && existingRow?.viewport !== undefined
        ? JSON.stringify(parseJsonColumn<StudioViewport | undefined>(existingRow.viewport, undefined))
        : null;

  const pageRes = await tx.query<RawBoardPageRow>(
    `INSERT INTO board_pages (
       id, board_id, sort_order, name, description,
       architecture_state, review_status,
       default_lens, default_lens_parameter_id, default_lens_option_id,
       viewport, nodes, edges, revision, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, 1, NOW())
     ON CONFLICT (id) DO UPDATE SET
       board_id = EXCLUDED.board_id,
       sort_order = EXCLUDED.sort_order,
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       architecture_state = EXCLUDED.architecture_state,
       review_status = EXCLUDED.review_status,
       default_lens = EXCLUDED.default_lens,
       default_lens_parameter_id = EXCLUDED.default_lens_parameter_id,
       default_lens_option_id = EXCLUDED.default_lens_option_id,
       viewport = EXCLUDED.viewport,
       nodes = EXCLUDED.nodes,
       edges = EXCLUDED.edges,
       revision = board_pages.revision + 1,
       updated_at = NOW()
     RETURNING id, board_id, sort_order, name, description, architecture_state, review_status,
               default_lens, default_lens_parameter_id, default_lens_option_id,
               viewport, nodes, edges, revision, created_at, updated_at`,
    [
      targetPageId,
      input.boardId,
      sortOrder,
      input.name,
      description,
      architectureState,
      reviewStatus,
      defaultLens,
      defaultLensParameterId,
      defaultLensOptionId,
      viewportJson,
      JSON.stringify(normalizedNodes),
      JSON.stringify(normalizedEdges)
    ]
  );

  const elementMap = await syncPageElementsInTx(tx, targetPageId, normalizedNodes);

  await tx.query(
    `UPDATE yjs_room_updates
     SET board_id = $1, page_id = $2
     WHERE room_key = ($1 || '-' || $2)
       AND (board_id IS NULL OR page_id IS NULL)`,
    [input.boardId, targetPageId]
  );

  return hydrateBoardPageRow(pageRes.rows[0], elementMap);
}

export function createWorkspaceRepo(db: SqlDatabase) {
  return {
    async listFolders(): Promise<FolderRecord[]> {
      const result = await db.query<RawFolderRow>(
        "SELECT id, name, parent_id, sort_order, created_at, updated_at FROM folders ORDER BY sort_order ASC, id ASC"
      );
      return result.rows.map(hydrateFolderRow);
    },

    async upsertFolder(folder: {
      id: string;
      name: string;
      parentId?: string;
      sortOrder?: number;
    }): Promise<FolderRecord> {
      if (folder.parentId && folder.parentId === folder.id) {
        throw new HttpDomainError(409, `Mappcykel upptäckt: mappen '${folder.id}' kan inte peka på sig själv.`);
      }

      return db.withTransaction(async (tx) => {
        if (folder.parentId) {
          const ancestors = await tx.query<{ id: string }>(
            `WITH RECURSIVE chain AS (
               SELECT id, parent_id FROM folders WHERE id = $1
               UNION ALL
               SELECT f.id, f.parent_id FROM folders f JOIN chain c ON f.id = c.parent_id
             )
             SELECT id FROM chain`,
            [folder.parentId]
          );
          if (ancestors.rows.length === 0) {
            throw new HttpDomainError(400, `Överordnad mapp '${folder.parentId}' hittades inte.`);
          }
          if (ancestors.rows.some((r) => r.id === folder.id)) {
            throw new HttpDomainError(
              409,
              `Mappcykel upptäckt: '${folder.id}' är redan en överordnad mapp till '${folder.parentId}'.`
            );
          }
        }

        const result = await tx.query<RawFolderRow>(
          `INSERT INTO folders (id, name, parent_id, sort_order, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             parent_id = EXCLUDED.parent_id,
             sort_order = EXCLUDED.sort_order,
             updated_at = NOW()
           RETURNING id, name, parent_id, sort_order, created_at, updated_at`,
          [folder.id, folder.name, folder.parentId ?? null, folder.sortOrder ?? 0]
        );
        return hydrateFolderRow(result.rows[0]);
      });
    },

    async deleteFolder(id: string): Promise<boolean> {
      try {
        const result = await db.query("DELETE FROM folders WHERE id = $1", [id]);
        return (result.rowCount ?? 0) > 0;
      } catch (err: unknown) {
        const pgCode =
          err && typeof err === "object" && "code" in err
            ? String((err as { code?: unknown }).code ?? "")
            : "";
        if (pgCode === "23503" || pgCode === "23001") {
          throw new HttpDomainError(
            409,
            `Mappen '${id}' kan inte tas bort eftersom den har undermappar.`
          );
        }
        throw err;
      }
    },

    async listPagesForBoard(boardId: string): Promise<BoardPageRecord[]> {
      const res = await db.query<RawBoardPageRow>(
        `SELECT id, board_id, sort_order, name, description, architecture_state, review_status,
                default_lens, default_lens_parameter_id, default_lens_option_id,
                viewport, nodes, edges, revision, created_at, updated_at
         FROM board_pages
         WHERE board_id = $1
         ORDER BY sort_order ASC, id ASC`,
        [boardId]
      );
      const elementMap = await fetchElementsMapForPages(
        db,
        res.rows.map((r) => r.id)
      );
      return res.rows.map((row) => hydrateBoardPageRow(row, elementMap.get(row.id)));
    },

    async getPageById(pageId: string): Promise<BoardPageRecord | null> {
      const res = await db.query<RawBoardPageRow>(
        `SELECT id, board_id, sort_order, name, description, architecture_state, review_status,
                default_lens, default_lens_parameter_id, default_lens_option_id,
                viewport, nodes, edges, revision, created_at, updated_at
         FROM board_pages
         WHERE id = $1`,
        [pageId]
      );
      const row = res.rows[0];
      if (!row) return null;
      const elementMap = await fetchElementsMapForPages(db, [row.id]);
      return hydrateBoardPageRow(row, elementMap.get(row.id));
    },

    async getBoardPage(boardId: string, pageIdOrName: string): Promise<BoardPageRecord | null> {
      const scopedId = `${boardId}__${pageIdOrName}`;
      const res = await db.query<RawBoardPageRow>(
        `SELECT id, board_id, sort_order, name, description, architecture_state, review_status,
                default_lens, default_lens_parameter_id, default_lens_option_id,
                viewport, nodes, edges, revision, created_at, updated_at
         FROM board_pages
         WHERE board_id = $1
           AND (id = $2 OR id = $3 OR LOWER(name) = LOWER($2))
         ORDER BY CASE WHEN id = $2 THEN 0 WHEN id = $3 THEN 1 ELSE 2 END, sort_order ASC
         LIMIT 1`,
        [boardId, pageIdOrName, scopedId]
      );
      const row = res.rows[0];
      if (!row) return null;
      const elementMap = await fetchElementsMapForPages(db, [row.id]);
      return hydrateBoardPageRow(row, elementMap.get(row.id));
    },

    async listPageElements(pageId: string): Promise<BoardPageElementRecord[]> {
      const res = await db.query<RawBoardPageElementRow>(
        `SELECT id, page_id, canvas_node_id, node_kind, label, apm_object_id, apm_object_type, local_change_status
         FROM board_page_elements
         WHERE page_id = $1
         ORDER BY canvas_node_id ASC`,
        [pageId]
      );
      return res.rows.map(hydrateBoardPageElementRow);
    },

    async upsertBoardPage(
      page: BoardPageInput,
      options?: { expectedRevision?: number }
    ): Promise<BoardPageRecord> {
      return db.withTransaction((tx) => upsertSingleBoardPageInTx(tx, page, options));
    },

    async deleteBoardPage(boardId: string, pageId: string): Promise<boolean> {
      const res = await db.query(
        "DELETE FROM board_pages WHERE board_id = $1 AND id = $2",
        [boardId, pageId]
      );
      return (res.rowCount ?? 0) > 0;
    },

    async searchBoardSummaries(searchElement?: string): Promise<BoardSummaryDto[]> {
      const q = (searchElement ?? "").trim().toLowerCase();
      const pattern = `%${q}%`;
      const res = q
        ? await db.query<RawBoardSummaryRow>(
            `SELECT b.id, b.folder_id, b.name, b.description, b.created_by, b.revision,
                    COUNT(bp.id)::int AS page_count
             FROM boards b
             LEFT JOIN board_pages bp ON bp.board_id = b.id
             WHERE EXISTS (
               SELECT 1
               FROM board_pages bp2
               JOIN board_page_elements bpe ON bpe.page_id = bp2.id
               WHERE bp2.board_id = b.id
                 AND LOWER(bpe.label) LIKE $1
             )
             GROUP BY b.id
             ORDER BY b.id ASC`,
            [pattern]
          )
        : await db.query<RawBoardSummaryRow>(
            `SELECT b.id, b.folder_id, b.name, b.description, b.created_by, b.revision,
                    COUNT(bp.id)::int AS page_count
             FROM boards b
             LEFT JOIN board_pages bp ON bp.board_id = b.id
             GROUP BY b.id
             ORDER BY b.id ASC`
          );

      return res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        folderId: r.folder_id ?? null,
        description: r.description || undefined,
        createdBy: r.created_by ?? null,
        pageCount: Number(r.page_count),
        revision: Number(r.revision)
      }));
    },

    async listDiagramOccurrencesForObject(objectId: string): Promise<DiagramOccurrenceDto[]> {
      const res = await db.query<RawDiagramOccurrenceRow>(
        `SELECT
           b.id AS board_id,
           b.name AS board_name,
           bp.id AS page_id,
           bp.name AS page_name,
           bp.architecture_state,
           bp.review_status,
           bpe.canvas_node_id,
           bpe.local_change_status
         FROM board_page_elements bpe
         JOIN board_pages bp ON bp.id = bpe.page_id
         JOIN boards b ON b.id = bp.board_id
         WHERE bpe.apm_object_id = $1
         ORDER BY b.name ASC, bp.sort_order ASC, bpe.canvas_node_id ASC`,
        [objectId]
      );
      return res.rows.map((r) => {
        const dto: DiagramOccurrenceDto = {
          boardId: r.board_id,
          boardName: r.board_name,
          pageId: r.page_id,
          pageName: r.page_name,
          architectureState: normalizeStudioArchitectureState(r.architecture_state),
          reviewStatus: normalizePageReviewStatus(r.review_status),
          canvasNodeId: r.canvas_node_id
        };
        const status = normalizeLocalChangeStatus(r.local_change_status);
        if (status) dto.localChangeStatus = status;
        return dto;
      });
    },

    async listDetailedDiagramOccurrencesForObject(
      objectId: string
    ): Promise<DetailedDiagramOccurrenceDto[]> {
      const res = await db.query<RawDetailedDiagramOccurrenceRow>(
        `SELECT
           b.id AS board_id,
           b.name AS board_name,
           b.folder_id AS folder_id,
           f.name AS folder_name,
           bp.id AS page_id,
           bp.name AS page_name,
           bp.architecture_state,
           bp.review_status,
           bpe.node_kind,
           bpe.label,
           bpe.canvas_node_id,
           bpe.local_change_status
         FROM board_page_elements bpe
         JOIN board_pages bp ON bp.id = bpe.page_id
         JOIN boards b ON b.id = bp.board_id
         LEFT JOIN folders f ON f.id = b.folder_id
         WHERE bpe.apm_object_id = $1
         ORDER BY b.name ASC, bp.sort_order ASC, bpe.canvas_node_id ASC`,
        [objectId]
      );
      return res.rows.map((r) => {
        const dto: DetailedDiagramOccurrenceDto = {
          boardId: r.board_id,
          boardName: r.board_name,
          folderId: r.folder_id ?? null,
          folderName: r.folder_name ?? null,
          pageId: r.page_id,
          pageName: r.page_name,
          architectureState: normalizeStudioArchitectureState(r.architecture_state),
          reviewStatus: normalizePageReviewStatus(r.review_status),
          nodeKind: r.node_kind,
          label: r.label,
          canvasNodeId: r.canvas_node_id
        };
        const status = normalizeLocalChangeStatus(r.local_change_status);
        if (status) dto.localChangeStatus = status;
        return dto;
      });
    },

    async queryWorkspaceCatalogEntries(searchQuery = ""): Promise<WorkspaceCatalogEntryDto[]> {
      const res = await db.query<RawWorkspaceCatalogRow>(
        `SELECT
           b.id AS board_id,
           b.name AS board_name,
           bp.id AS page_id,
           bp.name AS page_name,
           bp.architecture_state,
           bpe.canvas_node_id,
           bpe.node_kind,
           bpe.label,
           bpe.apm_object_id,
           bpe.local_change_status
         FROM board_page_elements bpe
         JOIN board_pages bp ON bp.id = bpe.page_id
         JOIN boards b ON b.id = bp.board_id
         ORDER BY b.id ASC, bp.sort_order ASC, bp.id ASC, bpe.canvas_node_id ASC`
      );

      const index = new Map<string, WorkspaceCatalogEntryDto>();
      for (const r of res.rows) {
        const objectType = String(r.node_kind || "node").replace(/Node$/, "");
        const label = String(r.label || r.canvas_node_id);
        const apmId = r.apm_object_id ?? undefined;
        const canonicalKey = apmId
          ? `apm:${apmId}`
          : `name:${objectType.toLowerCase()}:${label.trim().toLowerCase()}`;

        let entry = index.get(canonicalKey);
        if (!entry) {
          entry = {
            canonicalKey,
            name: label,
            objectType,
            ...(apmId ? { apmId } : {}),
            occurrencesCount: 0,
            occurrences: []
          };
          index.set(canonicalKey, entry);
        }
        if (!entry.apmId && apmId) {
          entry.apmId = apmId;
        }
        entry.occurrencesCount += 1;
        const changeStatus = normalizeLocalChangeStatus(r.local_change_status);
        entry.occurrences.push({
          boardId: r.board_id,
          boardName: r.board_name,
          pageId: r.page_id,
          pageName: r.page_name,
          architectureState: normalizeStudioArchitectureState(r.architecture_state),
          nodeId: r.canvas_node_id,
          ...(changeStatus ? { changeStatus } : {})
        });
      }

      const q = searchQuery.trim().toLowerCase();
      let list = Array.from(index.values());
      if (q) {
        list = list.filter(
          (e) =>
            e.name.toLowerCase().includes(q) ||
            e.objectType.toLowerCase().includes(q) ||
            (e.apmId && e.apmId.toLowerCase().includes(q)) ||
            e.occurrences.some(
              (o) => o.boardName.toLowerCase().includes(q) || o.pageName.toLowerCase().includes(q)
            )
        );
      }

      return list.sort(
        (a, b) => b.occurrencesCount - a.occurrencesCount || a.name.localeCompare(b.name, "sv")
      );
    },

    async listBoards(filter?: { folderId?: string }): Promise<BoardRecord[]> {
      const boardRes = filter?.folderId
        ? await db.query<RawBoardRow>(
            `SELECT id, folder_id, name, description, created_by, revision, created_at, updated_at
             FROM boards WHERE folder_id = $1 ORDER BY id ASC`,
            [filter.folderId]
          )
        : await db.query<RawBoardRow>(
            `SELECT id, folder_id, name, description, created_by, revision, created_at, updated_at
             FROM boards ORDER BY id ASC`
          );

      if (boardRes.rows.length === 0) return [];
      const boardIds = boardRes.rows.map((b) => b.id);
      const pagesRes = await db.query<RawBoardPageRow>(
        `SELECT id, board_id, sort_order, name, description, architecture_state, review_status,
                default_lens, default_lens_parameter_id, default_lens_option_id,
                viewport, nodes, edges, revision, created_at, updated_at
         FROM board_pages
         WHERE board_id = ANY($1::text[])
         ORDER BY board_id ASC, sort_order ASC, id ASC`,
        [boardIds]
      );
      const elementMap = await fetchElementsMapForPages(
        db,
        pagesRes.rows.map((p) => p.id)
      );
      const pagesByBoard = new Map<string, BoardPageRecord[]>();
      for (const pageRow of pagesRes.rows) {
        const list = pagesByBoard.get(pageRow.board_id) ?? [];
        list.push(hydrateBoardPageRow(pageRow, elementMap.get(pageRow.id)));
        pagesByBoard.set(pageRow.board_id, list);
      }

      return boardRes.rows.map((row) => hydrateBoardRow(row, pagesByBoard.get(row.id) ?? []));
    },

    async getBoardById(id: string): Promise<BoardRecord | null> {
      const boardRes = await db.query<RawBoardRow>(
        `SELECT id, folder_id, name, description, created_by, revision, created_at, updated_at
         FROM boards WHERE id = $1`,
        [id]
      );
      const row = boardRes.rows[0];
      if (!row) return null;
      const pages = await this.listPagesForBoard(id);
      return hydrateBoardRow(row, pages);
    },

    async upsertBoard(
      board: {
        id: string;
        folderId?: string;
        name: string;
        description?: string;
        createdBy?: string;
        pages?: unknown[];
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

        const boardResult = await tx.query<RawBoardRow>(
          `INSERT INTO boards (id, folder_id, name, description, created_by, revision, updated_at)
           VALUES ($1, $2, $3, $4, $5, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             folder_id = EXCLUDED.folder_id,
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             created_by = COALESCE(EXCLUDED.created_by, boards.created_by),
             revision = boards.revision + 1,
             updated_at = NOW()
           RETURNING id, folder_id, name, description, created_by, revision, created_at, updated_at`,
          [
            board.id,
            board.folderId ?? null,
            board.name,
            board.description ?? "",
            board.createdBy ?? null
          ]
        );

        let hydratedPages: BoardPageRecord[];
        if (Array.isArray(board.pages)) {
          hydratedPages = [];
          const keptIds: string[] = [];
          for (let idx = 0; idx < board.pages.length; idx += 1) {
            const rawPage = (board.pages[idx] ?? {}) as Record<string, unknown>;
            const rawPageId =
              typeof rawPage.id === "string" && rawPage.id.trim().length > 0
                ? rawPage.id.trim()
                : `page-${idx + 1}`;
            const savedPage = await upsertSingleBoardPageInTx(
              tx,
              {
                id: rawPageId,
                boardId: board.id,
                sortOrder: typeof rawPage.sortOrder === "number" ? rawPage.sortOrder : idx,
                name:
                  typeof rawPage.name === "string" && rawPage.name.trim().length > 0
                    ? rawPage.name
                    : `Flik ${idx + 1}`,
                description: typeof rawPage.description === "string" ? rawPage.description : undefined,
                architectureState: rawPage.architectureState as string | undefined,
                reviewStatus: rawPage.reviewStatus as string | undefined,
                defaultLens: typeof rawPage.defaultLens === "string" ? rawPage.defaultLens : undefined,
                defaultLensParameterId:
                  typeof rawPage.defaultLensParameterId === "string"
                    ? rawPage.defaultLensParameterId
                    : undefined,
                defaultLensOptionId:
                  typeof rawPage.defaultLensOptionId === "string" ? rawPage.defaultLensOptionId : undefined,
                viewport:
                  rawPage.viewport && typeof rawPage.viewport === "object"
                    ? (rawPage.viewport as StudioViewport)
                    : undefined,
                nodes: Array.isArray(rawPage.nodes)
                  ? (rawPage.nodes as Array<StudioCanvasNode | Record<string, unknown>>)
                  : [],
                edges: Array.isArray(rawPage.edges)
                  ? (rawPage.edges as Array<StudioCanvasEdge | Record<string, unknown>>)
                  : []
              },
              { allowCrossBoardCollisionRewrite: true }
            );
            keptIds.push(savedPage.id);
            hydratedPages.push(savedPage);
          }

          if (keptIds.length === 0) {
            await tx.query("DELETE FROM board_pages WHERE board_id = $1", [board.id]);
          } else {
            await tx.query(
              "DELETE FROM board_pages WHERE board_id = $1 AND NOT (id = ANY($2::text[]))",
              [board.id, keptIds]
            );
          }
        } else {
          const pagesRes = await tx.query<RawBoardPageRow>(
            `SELECT id, board_id, sort_order, name, description, architecture_state, review_status,
                    default_lens, default_lens_parameter_id, default_lens_option_id,
                    viewport, nodes, edges, revision, created_at, updated_at
             FROM board_pages
             WHERE board_id = $1
             ORDER BY sort_order ASC, id ASC`,
            [board.id]
          );
          const elementMap = await fetchElementsMapForPages(
            tx,
            pagesRes.rows.map((r) => r.id)
          );
          hydratedPages = pagesRes.rows.map((r) => hydrateBoardPageRow(r, elementMap.get(r.id)));
        }

        return hydrateBoardRow(boardResult.rows[0], hydratedPages);
      });
    },

    async deleteBoard(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM boards WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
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
