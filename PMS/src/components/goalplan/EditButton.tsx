import { FileEdit } from "lucide-react";
import { BTN_ICON } from "./fields";

// Opens a rejected plan or quarter for changes.
export default function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={`${BTN_ICON} text-[#972e26] hover:text-[#972e26]`}>
      <FileEdit className="size-4" />
    </button>
  );
}
