import { CheckCircle2, Clock, Info, XCircle } from "lucide-react";

type Tone = "approved" | "pending" | "rejected" | "info";

// Notices on the goal screens, in the goal status colours.
const TONE = {
  approved: { box: "border-st-approved-line bg-st-approved-soft", icon: "text-st-approved", Icon: CheckCircle2 },
  pending: { box: "border-st-pending-line bg-st-pending-soft", icon: "text-st-pending", Icon: Clock },
  rejected: { box: "border-st-rejected-line bg-st-rejected-soft", icon: "text-st-rejected", Icon: XCircle },
  info: { box: "border-st-draft-line bg-st-draft-soft", icon: "text-st-draft", Icon: Info },
};

export default function Notice({ tone, title, message }: { tone: Tone; title: string; message: string }) {
  const { box, icon, Icon } = TONE[tone];
  return (
    <div className={`flex shrink-0 gap-2.5 rounded-md border px-3 py-2.5 ${box}`}>
      <Icon className={`mt-0.5 size-4 shrink-0 ${icon}`} />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-gray-800">{title}</p>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-gray-600">{message}</p>
      </div>
    </div>
  );
}
