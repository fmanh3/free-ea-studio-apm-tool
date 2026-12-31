import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import {
  DOCUMENT_KINDS,
  isHttpDocumentUrl,
  type DocumentKind,
  type DocumentLinkRecord
} from "./zone4UiTypes";

interface DocumentLinksPanelProps {
  initiativeId?: string;
  decisionId?: string;
  title?: string;
  onChanged?: () => void;
}

export function DocumentLinksPanel({
  initiativeId,
  decisionId,
  title = "Kopplade dokumentlänkar",
  onChanged
}: DocumentLinksPanelProps) {
  const [links, setLinks] = useState<DocumentLinkRecord[]>([]);
  const [docTitle, setDocTitle] = useState("");
  const [docKind, setDocKind] = useState<DocumentKind>("Behovsanalys");
  const [docUrl, setDocUrl] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchLinks = useCallback(async () => {
    if (!initiativeId && !decisionId) {
      setLinks([]);
      return;
    }
    const query = initiativeId
      ? `initiativeId=${encodeURIComponent(initiativeId)}`
      : `decisionId=${encodeURIComponent(decisionId || "")}`;
    const token = localStorage.getItem("labb_token") || "";
    const res = await fetch(getApiUrl(`/api/document-links?${query}`), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) {
      const body = (await res.json()) as { documentLinks?: DocumentLinkRecord[] };
      setLinks(Array.isArray(body.documentLinks) ? body.documentLinks : []);
    }
  }, [initiativeId, decisionId]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        if (!initiativeId && !decisionId) {
          if (!cancelled) setLinks([]);
          return;
        }
        const query = initiativeId
          ? `initiativeId=${encodeURIComponent(initiativeId)}`
          : `decisionId=${encodeURIComponent(decisionId || "")}`;
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl(`/api/document-links?${query}`), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok && !cancelled) {
          const body = (await res.json()) as { documentLinks?: DocumentLinkRecord[] };
          setLinks(Array.isArray(body.documentLinks) ? body.documentLinks : []);
        }
      } catch (err) {
        console.error("[DocumentLinksPanel] Kunde inte hämta dokumentlänkar:", err);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [initiativeId, decisionId]);

  const handleAddLink = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedTitle = docTitle.trim();
    const trimmedUrl = docUrl.trim();
    if (!trimmedTitle) {
      setErrorMsg("Ange en dokumenttitel.");
      return;
    }
    if (!isHttpDocumentUrl(trimmedUrl)) {
      setErrorMsg("Dokument-URL måste börja med http:// eller https://.");
      return;
    }
    if (!initiativeId && !decisionId) return;

    setSaving(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/document-links"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: trimmedTitle,
          documentKind: docKind,
          url: trimmedUrl,
          ...(initiativeId ? { initiativeId } : { decisionId })
        })
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || `Kunde inte spara dokumentlänk (HTTP ${res.status}).`);
        return;
      }
      setDocTitle("");
      setDocUrl("");
      await fetchLinks();
      onChanged?.();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLink = async (id: string) => {
    setErrorMsg(null);
    const token = localStorage.getItem("labb_token") || "";
    const res = await fetch(getApiUrl(`/api/document-links/${encodeURIComponent(id)}`), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setErrorMsg(body.error || `Kunde inte ta bort dokumentlänk (HTTP ${res.status}).`);
      return;
    }
    await fetchLinks();
    onChanged?.();
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <h4 className="font-bold text-white">
          📎 {title} ({links.length})
        </h4>
        <span className="text-[10px] font-mono text-slate-500">http(s):// referens</span>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-[11px] text-rose-200"
        >
          ⚠ {errorMsg}
        </div>
      )}

      {links.length === 0 ? (
        <p className="text-[11px] text-slate-500 italic">Inga dokumentlänkar kopplade ännu.</p>
      ) : (
        <div className="space-y-1.5">
          {links.map(link => (
            <div
              key={link.id}
              className="flex flex-wrap items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700/50 font-mono text-[10px] font-bold shrink-0">
                  {link.documentKind}
                </span>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-purple-300 hover:text-purple-200 underline truncate"
                >
                  {link.title}
                </a>
                <span className="text-[10px] text-slate-500 font-mono shrink-0">{link.addedBy}</span>
              </div>
              <button
                type="button"
                aria-label={`Ta bort dokumentlänk ${link.title}`}
                onClick={() => void handleDeleteLink(link.id)}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-200 text-[10px] font-bold cursor-pointer"
              >
                Ta bort
              </button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={e => void handleAddLink(e)} className="grid grid-cols-1 md:grid-cols-4 gap-2 pt-2 border-t border-slate-800">
        <input
          type="text"
          aria-label="Dokumenttitel"
          placeholder="Dokumenttitel (t.ex. Behovsanalys)"
          value={docTitle}
          onChange={e => setDocTitle(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
        />
        <select
          aria-label="Dokumenttyp"
          value={docKind}
          onChange={e => setDocKind(e.target.value as DocumentKind)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
        >
          {DOCUMENT_KINDS.map(kind => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </select>
        <input
          type="url"
          aria-label="Dokument-URL"
          placeholder="https://docs.example.org/..."
          value={docUrl}
          onChange={e => setDocUrl(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
        />
        <button
          type="submit"
          disabled={saving}
          className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold rounded p-2 cursor-pointer"
        >
          + Lägg till dokumentlänk
        </button>
      </form>
    </div>
  );
}
