import {
  CRITICALITY_LEVELS,
  EXCEPTION_DOMAINS,
  EXCEPTION_STATUSES,
  PROCESS_CATEGORIES
} from "../apmCoreTypes";
import type {
  AvailabilityLevel,
  ConfidentialityLevel,
  CriticalityLevel,
  EANodeDraft,
  ExceptionDomain,
  ExceptionStatus,
  IntegrityLevel,
  ProcessCategory
} from "../apmCoreTypes";
import type { EANode, EAObjectType } from "../apmQuestionsCatalog";

interface AssetCatalogGovernanceAndProcessFieldsProps {
  effectiveType: EAObjectType;
  editingNode: EANodeDraft;
  nodes: EANode[];
  onChangeEditingNode: (updater: (prev: EANodeDraft | null) => EANodeDraft | null) => void;
}

const AFFECTABLE_OBJECT_TYPES = new Set<EAObjectType>([
  "Applikation",
  "Service",
  "Komponent",
  "Integration",
  "Process",
  "Produkt",
  "Information",
  "Formaga"
]);

export function AssetCatalogGovernanceAndProcessFields({
  effectiveType,
  editingNode,
  nodes,
  onChangeEditingNode
}: AssetCatalogGovernanceAndProcessFieldsProps) {
  if (effectiveType === "Process") {
    const domainOptions = nodes
      .filter(n => n.type === "Produktomrade")
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    const personOptions = nodes
      .filter(n => n.type === "Person")
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    const parentProcessOptions = nodes
      .filter(n => n.type === "Process" && n.id !== editingNode.id)
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));

    return (
      <div className="space-y-2 border-t border-slate-800 pt-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Processkod</label>
            <input
              type="text"
              placeholder="PROC-01"
              value={editingNode.code || ""}
              onChange={e => onChangeEditingNode(prev => ({ ...prev, code: e.target.value || undefined }))}
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Processkategori</label>
            <select
              aria-label="Processkategori"
              value={editingNode.processCategory || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  processCategory: (e.target.value || undefined) as ProcessCategory | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {PROCESS_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Produktområde (Domän)</label>
            <select
              aria-label="Produktområde"
              value={editingNode.domainId || ""}
              onChange={e => onChangeEditingNode(prev => ({ ...prev, domainId: e.target.value || undefined }))}
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {domainOptions.map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Processägare (Person)</label>
            <select
              aria-label="Processägare"
              value={editingNode.ownerPersonId || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({ ...prev, ownerPersonId: e.target.value || undefined }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {personOptions.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Överordnad process (CHILD_OF)</label>
          <select
            aria-label="Överordnad process"
            value={editingNode.parentProcessId || ""}
            onChange={e =>
              onChangeEditingNode(prev => ({ ...prev, parentProcessId: e.target.value || undefined }))
            }
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          >
            <option value="">– (Ingen / Topprocess)</option>
            {parentProcessOptions.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  if (effectiveType === "Avvikelse") {
    const personOptions = nodes
      .filter(n => n.type === "Person")
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    const affectableObjects = nodes
      .filter(n => AFFECTABLE_OBJECT_TYPES.has(n.type))
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    const selectedAffected = new Set(editingNode.affectedObjectIds ?? []);

    const toggleAffectedObject = (objId: string) => {
      onChangeEditingNode(prev => {
        if (!prev) return prev;
        const curr = new Set(prev.affectedObjectIds ?? []);
        if (curr.has(objId)) curr.delete(objId);
        else curr.add(objId);
        const list = Array.from(curr);
        return { ...prev, affectedObjectIds: list.length > 0 ? list : undefined };
      });
    };

    return (
      <div className="space-y-2 border-t border-slate-800 pt-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Dispens-ID</label>
            <input
              type="text"
              placeholder="AVV-2026-01"
              value={editingNode.code || ""}
              onChange={e => onChangeEditingNode(prev => ({ ...prev, code: e.target.value || undefined }))}
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Avvikelsedomän</label>
            <select
              aria-label="Avvikelsedomän"
              value={editingNode.exceptionDomain || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  exceptionDomain: (e.target.value || undefined) as ExceptionDomain | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {EXCEPTION_DOMAINS.map(dom => (
                <option key={dom} value={dom}>{dom}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Allvarlighetsgrad</label>
            <select
              aria-label="Allvarlighetsgrad"
              value={editingNode.severity || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  severity: (e.target.value || undefined) as CriticalityLevel | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {CRITICALITY_LEVELS.map(lvl => (
                <option key={lvl} value={lvl}>{lvl}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Status</label>
            <select
              aria-label="Status"
              value={editingNode.status || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  status: (e.target.value || undefined) as ExceptionStatus | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {EXCEPTION_STATUSES.map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Utgångsdatum</label>
            <input
              type="text"
              placeholder="YYYY-MM-DD"
              value={editingNode.expiresAt || ""}
              onChange={e => onChangeEditingNode(prev => ({ ...prev, expiresAt: e.target.value || undefined }))}
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Godkänd av (Person)</label>
            <select
              aria-label="Godkänd av"
              value={editingNode.approvedByPersonId || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({ ...prev, approvedByPersonId: e.target.value || undefined }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {personOptions.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Besluts-ID</label>
            <input
              type="text"
              placeholder="dec-1"
              value={editingNode.decisionId || ""}
              onChange={e => onChangeEditingNode(prev => ({ ...prev, decisionId: e.target.value || undefined }))}
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
            />
          </div>
        </div>

        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Åtgärdsplan</label>
          <input
            type="text"
            placeholder="Hur och när avvikelsen ska lösas..."
            value={editingNode.remediationPlan || ""}
            onChange={e =>
              onChangeEditingNode(prev => ({ ...prev, remediationPlan: e.target.value || undefined }))
            }
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
        </div>

        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
            Påverkade objekt (APPLIES_TO — {selectedAffected.size} valda)
          </label>
          <div className="max-h-28 overflow-y-auto bg-slate-950 border border-slate-800 rounded p-2 grid grid-cols-1 gap-1">
            {affectableObjects.map(obj => (
              <label key={obj.id} className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedAffected.has(obj.id)}
                  onChange={() => toggleAffectedObject(obj.id)}
                  className="w-3.5 h-3.5 rounded text-purple-600 bg-slate-900 border-slate-700"
                />
                <span className="truncate">{obj.name}</span>
                <span className="text-[9px] font-mono text-slate-500">({obj.type})</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (effectiveType === "Produktomrade") {
    return (
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Molntagg (Cloud Domain Tag)</label>
          <input
            type="text"
            placeholder="domain:payments-billing"
            value={editingNode.cloudDomainTag || ""}
            onChange={e => onChangeEditingNode(prev => ({ ...prev, cloudDomainTag: e.target.value || undefined }))}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
          />
        </div>
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kostnadsställe (Cost Center)</label>
          <input
            type="text"
            placeholder="CC-1020"
            value={editingNode.costCenter || ""}
            onChange={e => onChangeEditingNode(prev => ({ ...prev, costCenter: e.target.value || undefined }))}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
          />
        </div>
      </div>
    );
  }

  if (effectiveType === "Person") {
    return (
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Roll / Titel</label>
          <input
            type="text"
            placeholder="ex: CISO, Informationsägare"
            value={editingNode.roleTitle || ""}
            onChange={e => onChangeEditingNode(prev => ({ ...prev, roleTitle: e.target.value || undefined }))}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
        </div>
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">E-post</label>
          <input
            type="email"
            placeholder="namn@example.org"
            value={editingNode.email || ""}
            onChange={e => onChangeEditingNode(prev => ({ ...prev, email: e.target.value || undefined }))}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
        </div>
      </div>
    );
  }

  if (effectiveType === "Integration") {
    return (
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Typ</label>
          <input
            type="text"
            placeholder="ex: REST API, Kafka Topic"
            value={editingNode.integrationType || ""}
            onChange={e => onChangeEditingNode(prev => ({ ...prev, integrationType: e.target.value || undefined }))}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
        </div>
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Protokoll</label>
          <input
            type="text"
            placeholder="HTTPS, Avro, TCP"
            value={editingNode.protocol || ""}
            onChange={e => onChangeEditingNode(prev => ({ ...prev, protocol: e.target.value || undefined }))}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
        </div>
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Tempo (&tau;)</label>
          <input
            type="number"
            min={1}
            max={60}
            placeholder="Ej bedömt"
            value={editingNode.tempo ?? ""}
            onChange={e =>
              onChangeEditingNode(prev => ({
                ...prev,
                tempo: e.target.value === "" ? undefined : Number(e.target.value)
              }))
            }
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
        </div>
      </div>
    );
  }

  if (effectiveType === "Information") {
    const parentInfoOptions = nodes
      .filter(n => n.type === "Information" && n.id !== editingNode.id)
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));
    const personOptions = nodes
      .filter(n => n.type === "Person")
      .sort((a, b) => a.name.localeCompare(b.name, "sv"));

    const toTriStr = (v: boolean | null | undefined): string =>
      v === true ? "true" : v === false ? "false" : "null";
    const fromTriStr = (s: string): boolean | null =>
      s === "true" ? true : s === "false" ? false : null;

    const triFields: ReadonlyArray<{
      prop:
        | "gdpr"
        | "article9Sensitive"
        | "nis2Scope"
        | "hasFreeTextFields"
        | "encryptionAtRest"
        | "encryptionInTransit"
        | "auditLoggingRequired";
      label: string;
    }> = [
      { prop: "gdpr", label: "Personuppgifter (GDPR)" },
      { prop: "article9Sensitive", label: "Känsliga PII (Art. 9)" },
      { prop: "nis2Scope", label: "NIS2 Samhällsviktig" },
      { prop: "hasFreeTextFields", label: "Fritextfält" },
      { prop: "encryptionAtRest", label: "Kryptering i vila" },
      { prop: "encryptionInTransit", label: "Kryptering transit" },
      { prop: "auditLoggingRequired", label: "Revisionsloggning" }
    ];

    return (
      <div className="space-y-2 border-t border-slate-800 pt-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
              Överordnad informationsdomän
            </label>
            <select
              aria-label="Överordnad informationsdomän"
              value={editingNode.parentInformationId || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  parentInformationId: e.target.value || undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Rotdomän / L1)</option>
              {parentInfoOptions.map(inf => (
                <option key={inf.id} value={inf.id}>{inf.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
              Informationsägare (Person)
            </label>
            <select
              aria-label="Informationsägare"
              value={editingNode.dataOwnerPersonId || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  dataOwnerPersonId: e.target.value || undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {personOptions.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Konfidentialitet (K)</label>
            <select
              value={editingNode.confidentiality || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  confidentiality: (e.target.value || undefined) as ConfidentialityLevel | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              <option value="K1">K1 - Öppen</option>
              <option value="K2">K2 - Intern</option>
              <option value="K3">K3 - Konfidentiell</option>
              <option value="K4">K4 - Strikt konfidentiell</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Riktighet (R)</label>
            <select
              value={editingNode.integrity || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  integrity: (e.target.value || undefined) as IntegrityLevel | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              <option value="R1">R1 - Låg</option>
              <option value="R2">R2 - Normal</option>
              <option value="R3">R3 - Hög</option>
              <option value="R4">R4 - Kritisk</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Tillgänglighet (T)</label>
            <select
              value={editingNode.availability || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  availability: (e.target.value || undefined) as AvailabilityLevel | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              <option value="T1">T1 - Låg</option>
              <option value="T2">T2 - Normal</option>
              <option value="T3">T3 - Hög</option>
              <option value="T4">T4 - Kritisk</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          {triFields.map(tf => (
            <div key={tf.prop}>
              <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">{tf.label}</label>
              <select
                aria-label={tf.label}
                value={toTriStr(editingNode[tf.prop])}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    [tf.prop]: fromTriStr(e.target.value)
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-1.5 text-white text-[11px]"
              >
                <option value="null">Ej bedömt</option>
                <option value="true">Ja</option>
                <option value="false">Nej</option>
              </select>
            </div>
          ))}
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Gallringskrav</label>
            <input
              type="text"
              placeholder="ex: 7 år"
              value={editingNode.retentionRequirement || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({ ...prev, retentionRequirement: e.target.value || undefined }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-1.5 text-white text-[11px]"
            />
          </div>
        </div>
      </div>
    );
  }

  return null;
}
