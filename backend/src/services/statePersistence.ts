/**
 * Bimodal persistensadapter (Issue #128 / Regel 1 i README):
 * - När Google Cloud Firestore (`db`) är aktiv i produktion sparas domäntillstånd
 *   i kollektionen `apm_domain_state` så att data överlever Cloud Run scale-to-zero.
 * - När Firestore saknas eller kastar fel faller adaptern tyst tillbaka på in-memory-snapshot
 *   utan krascher eller HTTP 500.
 */

export type DomainSliceKey =
  | "initiatives"
  | "procurements"
  | "assessments"
  | "proposals"
  | "lifecycle"
  | "horizon";

export interface PersistenceDocSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface PersistenceDocRef {
  get(): Promise<PersistenceDocSnapshot>;
  set(data: Record<string, unknown>): Promise<unknown>;
}

export interface PersistenceCollectionRef {
  doc(id: string): PersistenceDocRef;
}

export interface PersistenceBackendLike {
  collection(name: string): PersistenceCollectionRef;
}

const COLLECTION_NAME = "apm_domain_state";

let activeBackend: PersistenceBackendLike | null = null;
const memoryMirror = new Map<DomainSliceKey, { updatedAt: string; payload: unknown }>();
const registeredHydrators = new Map<DomainSliceKey, (payload: unknown) => void>();

export function configureDomainPersistence(backend: PersistenceBackendLike | null | undefined): void {
  activeBackend = backend ?? null;
}

export function registerDomainSliceHydrator(
  sliceKey: DomainSliceKey,
  hydrator: (payload: unknown) => void
): void {
  registeredHydrators.set(sliceKey, hydrator);
}

export function getInMemoryDomainSnapshot<T = unknown>(sliceKey: DomainSliceKey): T | undefined {
  const entry = memoryMirror.get(sliceKey);
  return entry ? (entry.payload as T) : undefined;
}

/**
 * Skriver domäntillstånd till minnesspegel direkt och asynkront till Firestore om ansluten.
 * Returnerar ett Promise för deterministisk verifiering i tester men kan även anropas fire-and-forget.
 */
export async function persistDomainSlice<T>(sliceKey: DomainSliceKey, payload: T): Promise<{
  persistedTo: "firestore" | "memory";
  updatedAt: string;
}> {
  const updatedAt = new Date().toISOString();
  memoryMirror.set(sliceKey, { updatedAt, payload });

  if (activeBackend) {
    try {
      await activeBackend.collection(COLLECTION_NAME).doc(sliceKey).set({
        sliceKey,
        updatedAt,
        payload
      });
      return { persistedTo: "firestore", updatedAt };
    } catch (err) {
      console.warn(
        `[statePersistence] Firestore write failed for '${sliceKey}'. Dynamic failover to in-memory mirror.`,
        err
      );
    }
  }

  return { persistedTo: "memory", updatedAt };
}

/**
 * Läser in sparade domäntillstånd från Firestore (eller minnesspegel) vid uppstart.
 */
export async function hydrateAllDomainSlices(): Promise<{
  mode: "firestore" | "memory";
  hydratedKeys: DomainSliceKey[];
}> {
  const hydratedKeys: DomainSliceKey[] = [];

  if (activeBackend) {
    try {
      for (const [sliceKey, hydrator] of registeredHydrators.entries()) {
        const snap = await activeBackend.collection(COLLECTION_NAME).doc(sliceKey).get();
        if (snap.exists) {
          const docData = snap.data();
          if (docData && "payload" in docData && docData.payload !== undefined) {
            hydrator(docData.payload);
            memoryMirror.set(sliceKey, {
              updatedAt: typeof docData.updatedAt === "string" ? docData.updatedAt : new Date().toISOString(),
              payload: docData.payload
            });
            hydratedKeys.push(sliceKey);
          }
        }
      }
      return { mode: "firestore", hydratedKeys };
    } catch (err) {
      console.warn(
        "[statePersistence] Firestore hydration failed on startup. Continuing safely with seeded in-memory state.",
        err
      );
    }
  }

  for (const [sliceKey, hydrator] of registeredHydrators.entries()) {
    const mem = memoryMirror.get(sliceKey);
    if (mem && mem.payload !== undefined) {
      hydrator(mem.payload);
      hydratedKeys.push(sliceKey);
    }
  }

  return { mode: "memory", hydratedKeys };
}
