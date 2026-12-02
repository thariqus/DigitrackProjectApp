import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/ui/modal";
import { addPerspective } from "@/hooks/goalplan";
import { BTN_OUTLINE, BTN_PRIMARY, FieldLabel, INPUT_CLASS } from "./fields";

// Admin only (the server checks too): a new perspective shows in every employee's plan.
export default function AddPerspective({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    try {
      await addPerspective(name.trim());
      toast.success("Perspective added");
      setOpen(false);
      onAdded();
    } catch {
      // The API client already shows the server's message.
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={`${BTN_OUTLINE} h-8 px-3`} onClick={() => { setName(""); setOpen(true); }}>
        <Plus className="size-4" /> Add perspective
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} className="m-4 max-w-lg p-6">
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <div>
            <h2 className="text-xl font-semibold text-gray-800">Add perspective</h2>
            <p className="mt-1 text-sm text-gray-500">It will show in every employee's yearly goals.</p>
          </div>
          <div>
            <FieldLabel htmlFor="perspective-name" required>Perspective name</FieldLabel>
            <input id="perspective-name" autoFocus maxLength={140} className={`${INPUT_CLASS} mt-1`} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex gap-2 border-t pt-4">
            <button type="button" className={`${BTN_OUTLINE} w-full`} onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className={`${BTN_PRIMARY} w-full`} disabled={busy || !name.trim()}>
              <Plus className="size-4" /> Add
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
