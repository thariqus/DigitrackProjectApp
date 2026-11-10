import { useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import { Button } from "@/components/ui/button";

import { notifyError } from "../api";
import { LSP_BASE_PATH } from "../constants";
import { useLspDoc, useLspStore } from "../store";
import { isEditable } from "../utils";
import { Notice, SectionCard } from "../components/shared";
import type { Lsp, LspEditorContext } from "../types";

/** Edits are saved as a draft of the Prepare task this long after the last change. */
const AUTOSAVE_MS = 2000;

export default function LspEditor() {
  const { lspId } = useParams();
  const navigate = useNavigate();
  const { role, saveLsp, setCurrentLspId } = useLspStore();
  const { data, isLoading, isError } = useLspDoc(lspId);

  // The LSP being edited; server data only replaces it when another LSP is opened
  const [lsp, setLsp] = useState<Lsp | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const latest = useRef<{ lsp: Lsp | null; dirty: boolean }>({ lsp: null, dirty: false });
  latest.current = { lsp, dirty };

  useEffect(() => {
    if (data && (!lsp || lsp.id !== data.id || !latest.current.dirty)) {
      setLsp(data);
      setDirty(false);
    }
    // only when the server copy changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Remember the opened LSP so the menu's step tabs come back to it
  const foundId = data?.id;
  useEffect(() => {
    if (foundId) setCurrentLspId(foundId);
  }, [foundId, setCurrentLspId]);

  const editable = Boolean(lsp && isEditable(lsp, role));

  const save = useCallback(async () => {
    const current = latest.current.lsp;
    if (!current) return false;
    setSaving(true);
    try {
      await saveLsp(current);
      // Changes made while saving stay dirty for the next save
      if (latest.current.lsp === current) setDirty(false);
      return true;
    } catch (error) {
      notifyError(error, "The draft could not be saved.");
      return false;
    } finally {
      setSaving(false);
    }
  }, [saveLsp]);

  // Autosave after a pause in typing, and when leaving the editor with unsaved changes
  useEffect(() => {
    if (!dirty || !editable) return;
    const timer = setTimeout(save, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [lsp, dirty, editable, save]);

  useEffect(
    () => () => {
      if (latest.current.dirty) void save();
    },
    [save]
  );

  if (isLoading) {
    return <div className="py-8 text-center text-sm text-muted-foreground">Loading LSP...</div>;
  }

  if (!lsp || isError) {
    return (
      <SectionCard>
        <div className="flex flex-col items-center gap-3 py-8 text-sm text-muted-foreground">
          {lspId && lspId !== "none" && isError
            ? `LSP ${lspId} could not be opened.`
            : "No LSP is selected. Create a new one or open one from History."}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => navigate(`${LSP_BASE_PATH}/history`)}>Open from History</Button>
            {role === "Brand Manager" && <Button onClick={() => navigate(`${LSP_BASE_PATH}/new`)}>Create New LSP</Button>}
          </div>
        </div>
      </SectionCard>
    );
  }

  const context: LspEditorContext = {
    lsp,
    editable,
    saving,
    dirty,
    save,
    update: (fn) => {
      setLsp((prev) => {
        if (!prev) return prev;
        const draft = structuredClone(prev);
        fn(draft);
        return draft;
      });
      setDirty(true);
    },
  };

  const waitingOn = lsp.task
    ? lsp.task.assignedToName ?? (lsp.task.isPool ? "the DGM queue" : "")
    : "";

  return (
    <div className="space-y-4">
      {lsp.status === "Returned for Revision" && lsp.approvalComment && (
        <Notice tone="warning">
          <b>Returned by DGM:</b> {lsp.approvalComment}
        </Notice>
      )}
      {lsp.type === "Mid-Month Addition" && editable && (
        <Notice>
          Mid-Month Addition to <b>{lsp.parentId}</b>: add the new promotions here. They are approved by the DGM on their own; the approved LSP's lines stay unchanged.
        </Notice>
      )}
      {!editable && (
        <Notice>
          {role === "DGM"
            ? "You are viewing this LSP as DGM. Brand Managers edit LSPs in Draft or Returned status."
            : role === "Support"
              ? "You are viewing this LSP as LSP Support (read-only)."
              : lsp.task?.step === "prepare"
              ? `This LSP is being prepared by ${waitingOn} and is read-only for you.`
              : `This LSP is ${lsp.status}${waitingOn ? ` (with ${waitingOn})` : ""} and is read-only. ${lsp.status === "Approved" && lsp.type !== "Mid-Month Addition" ? " Add new promotions with Add Mid-Month Promotions on the Summary." : " Use History → Duplicate to start a new draft from it."}`}
        </Notice>
      )}

      <Outlet context={context} />
    </div>
  );
}
