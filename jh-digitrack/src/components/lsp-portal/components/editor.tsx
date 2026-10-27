import type { ReactNode } from "react";
import { useNavigate, useOutletContext } from "react-router";
import { ArrowLeft, ArrowRight, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { EDITOR_STEPS, LSP_BASE_PATH } from "../constants";
import type { LspEditorContext } from "../types";

export const useLspEditor = () => useOutletContext<LspEditorContext>();

type StepPath = (typeof EDITOR_STEPS)[number]["path"];

/** Back / Next buttons that walk through the editor steps. */
export function StepFooter({ current, children }: { current: StepPath; children?: ReactNode }) {
  const navigate = useNavigate();
  const { lsp } = useLspEditor();
  const idx = EDITOR_STEPS.findIndex((s) => s.path === current);
  const prev = EDITOR_STEPS[idx - 1];
  const next = EDITOR_STEPS[idx + 1];
  const base = `${LSP_BASE_PATH}/lsp/${lsp.id}`;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
      <Button variant="outline" onClick={() => navigate(prev ? `${base}/${prev.path}` : `${LSP_BASE_PATH}/home`)}>
        <ArrowLeft /> {prev ? prev.label : "Home"}
      </Button>
      {children}
      {next && (
        <Button onClick={() => navigate(`${base}/${next.path}`)}>
          Next: {next.label} <ArrowRight />
        </Button>
      )}
    </div>
  );
}

/**
 * Edits are saved automatically as a draft of the flow's Prepare task (the record itself
 * changes on submit); Save Draft saves right away and confirms it.
 */
export function SaveDraftButton({ section, variant = "default" }: { section: string; variant?: "default" | "outline" }) {
  const { editable, save, saving, dirty } = useLspEditor();
  if (!editable) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">{saving ? "Saving..." : dirty ? "Unsaved changes" : "All changes saved"}</span>
      <Button
        variant={variant}
        disabled={saving}
        onClick={async () => {
          if (await save()) toast.success(`${section} saved.`);
        }}
      >
        <Save /> Save Draft
      </Button>
    </div>
  );
}
