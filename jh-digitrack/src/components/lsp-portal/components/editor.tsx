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
 * Edits already persist as you type; Save Draft stamps the record and confirms it,
 * matching the explicit save step users know from the Excel/prototype flow.
 */
export function SaveDraftButton({ section, variant = "default" }: { section: string; variant?: "default" | "outline" }) {
  const { editable, update } = useLspEditor();
  if (!editable) return null;
  return (
    <Button
      variant={variant}
      onClick={() => {
        update(() => {});
        toast.success(`${section} saved.`);
      }}
    >
      <Save /> Save Draft
    </Button>
  );
}
