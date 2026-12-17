import { useRef, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useMySignature, useSaveMySignature } from "@/hooks/adhoc";
import { errorMessage } from "@/utils/server-message";

import { SignaturePad, type SignaturePadHandle } from "./SignaturePad";

interface MySignatureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (signature: string) => void;
}

/** Draw or upload my signature once; approvals that need signing use it. */
export function MySignatureDialog({ open, onOpenChange, onSaved }: MySignatureDialogProps) {
  const { data: saved } = useMySignature();
  const save = useSaveMySignature();
  const pad = useRef<SignaturePadHandle>(null);
  const [hasInk, setHasInk] = useState(false);

  const submit = () => {
    const image = pad.current?.toDataURL();
    if (!image) return toast.error("Draw or upload your signature first.");
    save.mutate(image, {
      onSuccess: (signature) => {
        toast.success("Signature saved.");
        onSaved?.(signature);
        onOpenChange(false);
      },
      onError: (e) => toast.error(errorMessage(e, "Could not save the signature.")),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>My signature</DialogTitle>
          <DialogDescription>
            Used when you approve a request that needs signing. Changing it does not change past approvals.
          </DialogDescription>
        </DialogHeader>
        {saved && (
          <div className="flex items-center gap-3 rounded-md border bg-slate-50 p-2">
            <span className="text-xs text-muted-foreground">Current</span>
            <img src={saved} alt="Your current signature" className="h-12 max-w-[60%] object-contain" />
          </div>
        )}
        {open && <SignaturePad ref={pad} onChange={setHasInk} />}
        <DialogFooter>
          <Button className="bg-[#972e26] text-white hover:bg-[#972e26]/90" onClick={submit} disabled={!hasInk || save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saved ? "Replace signature" : "Save signature"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
