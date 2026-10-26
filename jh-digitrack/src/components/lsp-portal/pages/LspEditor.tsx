import { useEffect } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import { Button } from "@/components/ui/button";

import { LSP_BASE_PATH } from "../constants";
import { useLspStore } from "../store";
import { isEditable } from "../utils";
import { Notice, SectionCard } from "../components/shared";
import type { LspEditorContext } from "../types";

export default function LspEditor() {
  const { lspId } = useParams();
  const navigate = useNavigate();
  const { getLsp, role, updateLsp, setCurrentLspId } = useLspStore();
  const lsp = getLsp(lspId);

  // Remember the opened LSP so the menu's step tabs come back to it
  const foundId = lsp?.id;
  useEffect(() => {
    if (foundId) setCurrentLspId(foundId);
  }, [foundId, setCurrentLspId]);

  if (!lsp) {
    return (
      <SectionCard>
        <div className="flex flex-col items-center gap-3 py-8 text-sm text-muted-foreground">
          No LSP is selected. Create a new one or open one from History.
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => navigate(`${LSP_BASE_PATH}/history`)}>Open from History</Button>
            {role === "Brand Manager" && <Button onClick={() => navigate(`${LSP_BASE_PATH}/new`)}>Create New LSP</Button>}
          </div>
        </div>
      </SectionCard>
    );
  }

  const editable = isEditable(lsp, role);
  const context: LspEditorContext = { lsp, editable, update: (fn) => updateLsp(lsp.id, fn) };

  return (
    <div className="space-y-4">
      {lsp.status === "Returned for Revision" && lsp.approvalComment && (
        <Notice tone="warning">
          <b>Returned by DGM:</b> {lsp.approvalComment}
        </Notice>
      )}
      {!editable && (
        <Notice>
          {role === "DGM"
            ? "You are viewing this LSP as DGM. Brand Managers edit LSPs in Draft or Returned status."
            : `This LSP is ${lsp.status} and is read-only. Use History → Duplicate to start a new draft from it.`}
        </Notice>
      )}

      <Outlet context={context} />
    </div>
  );
}
