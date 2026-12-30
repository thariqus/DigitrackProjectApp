import { Fragment, useState, type DragEvent } from "react";
import { ArrowDown, ArrowUp, GitBranch, GripVertical, Loader2, MoveVertical, Network, PenLine, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { fetchHierarchyOrder, fetchReportingLine } from "@/hooks/adhoc";
import { errorMessage } from "@/utils/server-message";

import { ApproverPicker } from "./ApproverPicker";
import { everyone, newLevel, type DraftLevel, type PickedApprover } from "./levels";
import { SignToggle } from "./LevelParts";

interface LevelEditorProps {
  value: DraftLevel[];
  onChange: (next: DraftLevel[]) => void;
}

/**
 * The approval flow as nodes from top to bottom. Everyone in a level is asked at the same time;
 * the next level is asked once all of them approve.
 */
export function LevelEditor({ value: levels, onChange }: LevelEditorProps) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [loading, setLoading] = useState<"line" | "order" | null>(null);
  const people = everyone(levels);
  const codes = people.map((a) => a.employee);

  const patch = (id: string, change: Partial<DraftLevel>) => onChange(levels.map((l) => (l.id === id ? { ...l, ...change } : l)));
  const setSign = (level: DraftLevel, sign: boolean, employee?: string) =>
    patch(level.id, { approvers: level.approvers.map((a) => (!employee || a.employee === employee ? { ...a, sign } : a)) });

  const add = (level: DraftLevel, person: PickedApprover) => {
    // Everyone signs by default; a level where signing was switched off for all stays that way.
    const sign = !level.approvers.length || level.approvers.some((a) => a.sign);
    patch(level.id, { approvers: [...level.approvers, { ...person, sign }] });
  };

  const move = (employee: string, toId: string | null) => {
    const person = people.find((a) => a.employee === employee);
    if (!person || levels.find((l) => l.id === toId)?.approvers.includes(person)) return;
    const without = levels.map((l) => ({ ...l, approvers: l.approvers.filter((a) => a !== person) }));
    onChange(toId ? without.map((l) => (l.id === toId ? { ...l, approvers: [...l.approvers, person] } : l)) : [...without, newLevel([person])]);
  };

  const swap = (index: number, other: number) => {
    const next = [...levels];
    [next[index], next[other]] = [next[other], next[index]];
    onChange(next);
  };

  const run = async (kind: "line" | "order", task: () => Promise<void>, fallback: string) => {
    setLoading(kind);
    try {
      await task();
    } catch (error) {
      toast.error(errorMessage(error, fallback));
    } finally {
      setLoading(null);
    }
  };

  const addReportingLine = () => run("line", async () => {
    const line = await fetchReportingLine();
    const fresh = line.filter((m) => !m.problem && !codes.includes(m.employee));
    const leftOut = line.filter((m) => m.problem);
    if (leftOut.length) toast.warning(`Left out: ${leftOut.map((m) => `${m.full_name} (${m.problem})`).join(", ")}.`);
    if (!line.length) toast.info("No reporting manager is set for you in HRMS.");
    else if (!fresh.length && !leftOut.length) toast.info("Your reporting line is already in the levels.");
    if (fresh.length) {
      onChange([...levels.filter((l) => l.approvers.length || l.name), ...fresh.map((m) => newLevel([{ employee: m.employee, full_name: m.full_name, sign: true }]))]);
    }
  }, "Could not load your reporting line.");

  const arrange = () => run("order", async () => {
    const order = await fetchHierarchyOrder(codes);
    const before = levels;
    onChange(order.map((o) => newLevel(people.filter((a) => a.employee === o.employee))));
    toast.success("One level per person, most junior first.", { action: { label: "Undo", onClick: () => onChange(before) } });
  }, "Could not read the hierarchy.");

  const dropProps = (id: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragged) return;
      e.preventDefault();
      setDropOn(id);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn(null);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (dragged) move(dragged, id === NEW_LEVEL ? null : id);
      setDragged(null);
      setDropOn(null);
    },
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={addReportingLine} disabled={!!loading}
          title="Add your managers, one level each">
          {loading === "line" ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />} My reporting line
        </Button>
        {people.length > 1 && (
          <Button type="button" variant="outline" size="sm" onClick={arrange} disabled={!!loading}
            title="Put each person in their own level, most junior first">
            {loading === "order" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Network className="h-4 w-4" />} Arrange by hierarchy
          </Button>
        )}
      </div>

      <div className="min-h-48 flex-1 overflow-y-auto rounded-md border bg-brand-50/40 p-3">
        <ol>
          {levels.map((level, index) => {
            const number = index + 1;
            const allSign = level.approvers.length > 0 && level.approvers.every((a) => a.sign);
            return (
              <Fragment key={level.id}>
                {index > 0 && <Connector label={`after everyone in level ${index} approves`} />}
                <li aria-label={`Level ${number}`} {...dropProps(level.id)}
                  className={cn("rounded-lg border border-brand-200 bg-white shadow-sm", dropOn === level.id && "border-brand-600 ring-2 ring-brand-300")}>
                  <div className="flex items-center gap-1.5 rounded-t-lg border-b border-brand-100 bg-brand-50 py-1 pl-2 pr-1">
                    <span className="shrink-0 rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-semibold text-white">Level {number}</span>
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {[level.name, level.approvers.length > 0 && `${level.approvers.length} ${level.approvers.length > 1 ? "people" : "person"}`].filter(Boolean).join(" · ")}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center">
                      {level.approvers.length > 1 && (
                        <SignToggle on={allSign} label={`Everyone in level ${number} must sign`} text="All must sign" onChange={(sign) => setSign(level, sign)} />
                      )}
                      <IconButton label={`Move level ${number} up`} disabled={!index} onClick={() => swap(index, index - 1)}><ArrowUp /></IconButton>
                      <IconButton label={`Move level ${number} down`} disabled={index === levels.length - 1} onClick={() => swap(index, index + 1)}><ArrowDown /></IconButton>
                      <IconButton label={`Remove level ${number}`} disabled={levels.length === 1}
                        onClick={() => onChange(levels.filter((l) => l !== level))}><Trash2 /></IconButton>
                    </span>
                  </div>

                  <ul className="px-2 py-1">
                    {level.approvers.map((person) => (
                      <li key={person.employee} draggable
                        onDragStart={(e) => {
                          setDragged(person.employee);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", person.employee); // Firefox needs data to start a drag
                        }}
                        onDragEnd={() => { setDragged(null); setDropOn(null); }}
                        className={cn("flex h-8 cursor-grab items-center gap-1.5 rounded px-1 hover:bg-brand-50 active:cursor-grabbing", dragged === person.employee && "opacity-40")}>
                        <GripVertical className="h-3.5 w-3.5 shrink-0 text-brand-300" aria-hidden />
                        <div className="min-w-0 flex-1 truncate text-sm" title={`${person.full_name} (${person.employee})`}>
                          {person.full_name} <span className="text-xs text-muted-foreground">{person.employee}</span>
                        </div>
                        <SignToggle on={!!person.sign} label={`${person.full_name} must sign`} onChange={(sign) => setSign(level, sign, person.employee)} />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button type="button" variant="ghost" size="icon" className="h-6 w-6 shrink-0" aria-label={`Move ${person.full_name} to another level`} title="Move to another level">
                              <MoveVertical className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {levels.map((l, i) => l !== level && (
                              <DropdownMenuItem key={l.id} onSelect={() => move(person.employee, l.id)}>Level {i + 1}{l.name && ` · ${l.name}`}</DropdownMenuItem>
                            ))}
                            <DropdownMenuItem onSelect={() => move(person.employee, null)}><Plus className="h-4 w-4" /> New level</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <IconButton label={`Remove ${person.full_name}`} onClick={() => patch(level.id, { approvers: level.approvers.filter((a) => a !== person) })}><X /></IconButton>
                      </li>
                    ))}
                    <li>
                      <ApproverPicker compact keepOpen label="Add person" describe={`to level ${number}`} exclude={codes}
                        onPick={(e) => add(level, { employee: e.name, full_name: e.full_name })} />
                    </li>
                  </ul>
                </li>
              </Fragment>
            );
          })}
        </ol>
        <Connector />
        <div {...dropProps(NEW_LEVEL)} className="flex justify-center">
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...levels, newLevel()])}
            className={cn("border-dashed border-brand-400 text-brand-600 hover:bg-brand-100 hover:text-brand-700", dropOn === NEW_LEVEL && "border-brand-600 bg-brand-100")}>
            <Plus className="h-4 w-4" /> {dragged ? "Drop here for a new level" : "Add level"}
          </Button>
        </div>
      </div>
      <p className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        <PenLine className="h-3 w-3" /> Everyone signs by default. Click a pen to let someone approve without signing. Drag people between levels.
      </p>
    </div>
  );
}

const NEW_LEVEL = "new-level";

function Connector({ label }: { label?: string }) {
  return (
    <div role="presentation" className="flex flex-col items-center text-[11px] text-brand-500">
      <span className="h-3 w-0.5 bg-brand-300" />
      {label && <><span className="py-0.5">{label}</span><span className="h-2 w-0.5 bg-brand-300" /></>}
    </div>
  );
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon" className="h-6 w-6 shrink-0 hover:text-brand-600 [&_svg]:h-3.5 [&_svg]:w-3.5" aria-label={label} title={label}
      disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}
