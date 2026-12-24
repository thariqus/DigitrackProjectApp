import { useState } from "react";
import { BookmarkPlus, ChevronDown, LayoutTemplate, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDeleteTemplate, useSaveTemplate, useTemplates } from "@/hooks/adhoc";
import type { AdhocTemplate, RequestInput } from "@/types/adhoc";
import { errorMessage } from "@/utils/server-message";

/** "Use template": my saved templates; picking one fills the whole form. */
export function TemplatePicker({ onPick, selected }: { onPick: (t: AdhocTemplate) => void; selected?: string }) {
  const [open, setOpen] = useState(false);
  const { data: templates = [], isLoading } = useTemplates();
  const remove = useDeleteTemplate();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="max-w-64">
          <LayoutTemplate className="h-4 w-4" />
          <span className="truncate">{selected || "Use template"}</span>
          <ChevronDown className="h-4 w-4 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-1">
        {isLoading ? (
          <div className="flex justify-center p-3"><Loader2 className="h-4 w-4 animate-spin" /></div>
        ) : templates.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">No templates yet. Fill a request and use "Save as template".</p>
        ) : (
          <ul className="max-h-72 overflow-y-auto">
            {templates.map((t) => (
              <li key={t.name} className="flex items-center gap-1 rounded hover:bg-slate-50">
                <button type="button" className="min-w-0 flex-1 px-2 py-1.5 text-left" onClick={() => { onPick(t); setOpen(false); }}>
                  <div className="truncate text-sm font-medium">{t.template_name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {t.levels.map((l) => l.approvers.map((a) => a.full_name).join(", ")).join(" → ") || "No active approvers"}
                  </div>
                </button>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={`Delete template ${t.template_name}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(t.name, {
                    onSuccess: () => toast.success(`Template ${t.template_name} deleted.`),
                    onError: (e) => toast.error(errorMessage(e, "Could not delete the template.")),
                  })}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

interface SaveTemplateButtonProps {
  input: RequestInput;
  /** Name of the template the form was filled from; saving under it updates that template. */
  defaultName?: string;
  onSaved: (t: AdhocTemplate) => void;
}

/** Saves everything in the form (levels and their people included) under a name. */
export function SaveTemplateButton({ input, defaultName = "", onSaved }: SaveTemplateButtonProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const save = useSaveTemplate();

  const submit = () => {
    if (!name.trim()) return toast.error("Give the template a name.");
    if (input.levels.some((l) => !l.approvers.length)) return toast.error("Add someone to every level before saving a template.");
    save.mutate({ templateName: name.trim(), input }, {
      onSuccess: (t) => {
        toast.success(name.trim() === defaultName ? `Template ${t.template_name} updated.` : `Template ${t.template_name} saved.`);
        onSaved(t);
        setOpen(false);
      },
      onError: (e) => toast.error(errorMessage(e, "Could not save the template.")),
    });
  };

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setName(defaultName); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline">
          <BookmarkPlus className="h-4 w-4" /> Save as template
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-2">
        <p className="text-sm font-medium">Template name</p>
        <Input autoFocus value={name} maxLength={140} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="e.g. Laptop purchase" />
        <p className="text-xs text-muted-foreground">
          Saves the subject, description, amount and the levels with their people.
          {defaultName && " Keep the same name to update it."}
        </p>
        <div className="flex justify-end">
          <Button type="button" size="sm" className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
