import { useEffect, useState } from "react";
import { Loader2, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useApproverSearch } from "@/hooks/adhoc";
import { cn } from "@/lib/utils";
import type { EmployeeOption } from "@/types/adhoc";

interface ApproverPickerProps {
  /** Employee codes already in the chain; they are hidden from the results. */
  exclude: string[];
  /** Employee codes that show but cannot be chosen, with the reason. */
  blocked?: Record<string, string>;
  onPick: (employee: EmployeeOption) => void;
  label?: string;
  /** Added to the label for screen readers, e.g. "to level 2". */
  describe?: string;
  /** Stay open after a pick, to add several people. */
  keepOpen?: boolean;
  /** A small text button, for inside a level. */
  compact?: boolean;
  disabled?: boolean;
}

/** Searches active employees on the server (name, employee code or email) and adds one. */
export function ApproverPicker({ exclude, blocked = {}, onPick, label = "Add approver", describe, keepOpen, compact, disabled }: ApproverPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const { data: options = [], isFetching } = useApproverSearch(debounced);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const visible = options.filter((o) => !exclude.includes(o.name));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
      modal
    >
      <PopoverTrigger asChild>
        <Button type="button" variant={compact ? "ghost" : "outline"} size="sm" disabled={disabled} aria-label={describe && `${label} ${describe}`}
          className={cn(compact && "h-6 gap-1 px-1.5 text-xs text-brand-600 hover:text-brand-700")}>
          <UserPlus className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
          {label}
        </Button>
      </PopoverTrigger>
      {/* Never taller than the room beside the button: only the names scroll, so the search stays in view. */}
      <PopoverContent className="flex max-h-[min(340px,var(--radix-popover-content-available-height))] w-80 flex-col p-0" align="start" collisionPadding={8}>
        <Command shouldFilter={false} className="min-h-0 [&_[data-slot=command-input-wrapper]]:shrink-0">
          <CommandInput placeholder="Search name, Emp ID or email..." value={search} onValueChange={setSearch} />
          <CommandList className="max-h-none min-h-0 flex-1">
            <CommandEmpty>{isFetching ? "Searching..." : "No employee found."}</CommandEmpty>
            <CommandGroup>
              {visible.map((option) => (
                <CommandItem
                  key={option.name}
                  value={option.name}
                  disabled={option.name in blocked}
                  onSelect={() => {
                    onPick(option);
                    if (!keepOpen) setOpen(false);
                    setSearch("");
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{option.full_name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[option.name, option.designation_name, option.department_name].filter(Boolean).join(" · ")}
                    </div>
                    {option.name in blocked && <div className="text-xs text-[#972e26]">{blocked[option.name]}</div>}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
            {isFetching && (
              <div className="flex justify-center py-1">
                <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
