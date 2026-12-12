import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ArrowLeft, Download, Eye, FileEdit, FileText, ListPlus, Mail, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/auth";
import { useDeleteDoc, useDoc, useDocDetail, useDocs, useSaveDoc, useUpdateDoc } from "@/hooks/doc";
import { useFileRemove, useFilesUpload } from "@/hooks/file";
import { useApproveRcaAndClose, useProjectItemAudit, useProjectTabs, useSendProjectItemEmail, useSoftDeleteProjectItem } from "@/hooks/project-items";
import { ProjectItemAuditEntry } from "@/hooks/project-items";
import { queryClient } from "@/utils/query-client";
import frappeClient from "@/utils/frappe-client";
import { errorMessage } from "@/utils/server-message";
import { JHUserMaster } from "@/types/JHDigitrack/JHUserMaster";
import { Attachment } from "@/types/doc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import DeleteConfirmation from "@/components/tasks/ui/DeleteConfirmation";
import { PaginationControls } from "@/components/tasks/task-table/pagination-controls";
import SearchBar from "@/components/tasks/ui/SearchBar";
import FileAttachmentHandler from "@/components/tasks/task-sheet/FileAttachmentHandler";
// Same Open / Closed count chips as the Meetings page.
import CountBadge from "@/components/meetings/ui/StatusBadge";
import ProjectTimeline, { ItemEvent } from "./ProjectTimeline";
import SearchableFilterButton from "./SearchableFilterButton";
import SearchableSelect from "./SearchableSelect";
import SortableHeader from "./SortableHeader";
import { formatDate, formatDateTime } from "./dates";
import StatusTimeline from "./StatusTimeline";
import { StatusStep, buildStatusSteps } from "./statusSteps";
import { MultiSelectCombobox } from "@/components/ui/multi-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const ITEM_DOCTYPE = "JH Project Item";
const SEVERITIES = ["Critical", "High", "Medium", "Low"];
const WORKFLOW_OPTIONS = [{ value: "Open", label: "Open" }, { value: "Closed", label: "Closed" }];
const SEVERITY_NUMBERS: Record<string, number> = { Critical: 1, High: 2, Medium: 3, Low: 4 };
const severityLabel = (severity: string, showNumber: boolean) =>
  showNumber ? `${String(SEVERITY_NUMBERS[severity] || 99).padStart(2, "0")} · ${severity}` : severity;
const TYPES = ["FR", "NFR", "Defect"];

type Project = { name: string; project_name: string; project_description?: string; due_date?: string; created_by?: string; owner?: string; creation?: string; modified?: string; modified_by?: string; status?: string; show_status_priority?: number; participants?: { employee: string }[] };
type WorkflowState = "Open" | "Closed";
type ItemStatus = { name: string; status_name: string; status_number: number; workflow_state?: WorkflowState };
export type ProjectItem = {
  name: string; project: string; item_number?: number; item_description: string;
  requirement_or_defect: string; due_date?: string; revised_due_date?: string; item_closure_date?: string;
  reported_site?: string; severity: string; status: string; created_by?: string;
  created_at?: string; owner?: string; creation?: string; modified?: string;
  modified_by?: string; deleted_at?: string; deleted_by?: string;
  rca_required?: number; rca_approved?: number; rca_approved_by?: string; rca_approved_at?: string; rca_approval_comments?: string;
  assigned_participants?: { employee: string }[];
};
type ItemForm = Pick<ProjectItem, "item_description" | "requirement_or_defect" | "due_date" | "revised_due_date" | "item_closure_date" | "reported_site" | "severity" | "status" | "rca_required">;
const EMPTY_FORM: ItemForm = { item_description: "", requirement_or_defect: "FR", due_date: "", revised_due_date: "", item_closure_date: "", reported_site: "", severity: "Medium", status: "Open", rca_required: 0 };
const dateTime = (value?: string) => formatDateTime(value);
const MAX_ASSIGNEES_SHOWN = 3;
const MAX_COMMENTS_SHOWN = 2;
// A collapsed comment is cut to one line; past this many characters it is likely cut, so offer "more".
const COMMENT_CLAMP_CHARS = 60;
const readableComment = (content = "") => {
  const doc = new DOMParser().parseFromString(content, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
};

type StruckDate = { date: string; by?: string };

/** The struck-through dates under a Task Due Date, each with who set it:
 * earlier Task Due Dates (newest first, no repeats, not the current one)
 * and the Due Date (Actual). Built from the Item's edit history. */
function dueDateHistory(entries: ProjectItemAuditEntry[], item: ProjectItem): { revised: StruckDate[]; actual: StruckDate } {
  // Version history keeps dates as dd-mm-yyyy and the Item as yyyy-mm-dd, so compare them formatted.
  const day = (value: unknown) => (value ? formatDate(String(value), "") : "");
  const oldestFirst = [...entries].sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  const revisedBy = new Map<string, string>();
  let actualBy = item.created_by || item.owner;
  oldestFirst.forEach((entry) => entry.changes.forEach((change) => {
    if (change.field === "Task Due Date" && day(change.to)) revisedBy.set(day(change.to), entry.user);
    if (change.field === "Due Date" && day(change.to) === day(item.due_date)) actualBy = entry.user;
  }));
  const current = day(item.revised_due_date);
  const revised: StruckDate[] = [];
  [...oldestFirst].reverse().forEach((entry) => entry.changes.forEach((change) => {
    const date = change.field === "Task Due Date" ? day(change.from) : "";
    if (date && date !== current && !revised.some((row) => row.date === date)) revised.push({ date, by: revisedBy.get(date) });
  }));
  return { revised, actual: { date: day(item.due_date), by: actualBy } };
}

/** Item Closure Date and its earlier values (newest first), each with who set it. Like the
 * Due Date history, but there is a single date, so no "Task Due" label. */
function closureDateHistory(entries: ProjectItemAuditEntry[], item: ProjectItem): { current?: StruckDate; earlier: StruckDate[] } {
  const day = (value: unknown) => (value ? formatDate(String(value), "") : "");
  const oldestFirst = [...entries].sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  const setBy = new Map<string, string>();
  // A date entered when the Item was created has no change entry setting it, so its setter is the creator.
  const creator = item.created_by || item.owner;
  let initial = "";
  oldestFirst.forEach((entry) => entry.changes.forEach((change) => {
    if (change.field !== "Item Closure Date") return;
    if (!initial && !setBy.size) initial = day(change.from);
    if (day(change.to)) setBy.set(day(change.to), entry.user);
  }));
  const setter = (date: string) => setBy.get(date) || (date === initial || !setBy.size ? creator : undefined);
  const current = day(item.item_closure_date);
  const earlier: StruckDate[] = [];
  [...oldestFirst].reverse().forEach((entry) => entry.changes.forEach((change) => {
    const date = change.field === "Item Closure Date" ? day(change.from) : "";
    if (date && date !== current && !earlier.some((row) => row.date === date)) earlier.push({ date, by: setter(date) });
  }));
  return { current: current ? { date: current, by: setter(current) } : undefined, earlier };
}

/** A struck-through earlier date with the first name of who set it; the full name is in the tooltip. */
function StruckDateLine({ row, label, creatorName }: { row: StruckDate; label: string; creatorName: (id?: string) => string }) {
  const name = row.by ? creatorName(row.by) : "";
  return <p className="flex items-center gap-1.5 text-xs text-muted-foreground" title={name ? `${label} · set by ${name}` : label}>
    <span className="line-through">{row.date}</span>
    {name && <span className="max-w-[9ch] truncate text-[10px]">{name.split(/[\s@.]/)[0]}</span>}
  </p>;
}

function ItemRow({ item, index, page, pageSize, creatorName, participantName, statusNumber, showPriority, statusSteps, dueDates, closureDates, statusLabel, canEdit, onOpen, onEdit, onDelete, canDelete }: {
  item: ProjectItem; index: number; page: number; pageSize: number; creatorName: (id?: string) => string; participantName: (id: string) => string; statusNumber?: number; showPriority: boolean; canEdit: boolean;
  statusSteps: StatusStep[]; dueDates: { revised: StruckDate[]; actual: StruckDate }; closureDates: { current?: StruckDate; earlier: StruckDate[] }; statusLabel: (status: string) => string;
  onOpen: (item: ProjectItem) => void; onEdit: (item: ProjectItem) => void; onDelete: (item: ProjectItem) => void; canDelete: boolean;
}) {
  const { data: detail } = useDocDetail({ doctype: ITEM_DOCTYPE, name: item.name });
  const allComments = [...(detail?.docinfo?.comments ?? [])]
    .filter((entry: any) => entry.comment_type === "Comment")
    .sort((a: any, b: any) => new Date(b.creation).getTime() - new Date(a.creation).getTime());
  // Collapsed: the latest two comments, one line each. "more" shows every comment in full; "less" folds back.
  const [showAllComments, setShowAllComments] = useState(false);
  const comments = showAllComments ? allComments : allComments.slice(0, MAX_COMMENTS_SHOWN);
  const hiddenComments = allComments.length - MAX_COMMENTS_SHOWN;
  const commentsExpandable = hiddenComments > 0 || allComments.slice(0, MAX_COMMENTS_SHOWN).some((comment: { content?: string }) => readableComment(comment.content).length > COMMENT_CLAMP_CHARS);
  const toggleComments = (event: React.MouseEvent) => { event.stopPropagation(); setShowAllComments((value) => !value); };
  // List rows don't carry child tables, so the assignees come from the row's detail.
  const assignees = ((detail?.docs?.[0] as ProjectItem | undefined)?.assigned_participants || []).map((row) => participantName(row.employee));
  // Show the first few assignees; "+N more" expands the rest in place.
  const [showAllAssignees, setShowAllAssignees] = useState(false);
  const shownAssignees = showAllAssignees ? assignees : assignees.slice(0, MAX_ASSIGNEES_SHOWN);
  return <tbody className="group cursor-pointer border-t hover:bg-muted/30" onClick={() => onOpen(item)}>
  <tr className="align-top">
    <td className="px-2 py-3 text-center text-muted-foreground">{(page - 1) * pageSize + index + 1}</td>
    <td className="break-words px-2 py-3 font-medium text-[#972e26]">{item.name}</td>
    <td className="px-2 py-3"><p className="whitespace-pre-wrap">{item.item_description}</p><div className="mt-2 space-y-1 border-t pt-1.5">{comments.length ? <>{comments.map((comment: any) => <p key={comment.name} className={`text-xs text-muted-foreground ${showAllComments ? "whitespace-pre-wrap break-words" : "line-clamp-1"} ${commentsExpandable ? "cursor-pointer hover:text-foreground" : ""}`} title={showAllComments ? undefined : readableComment(comment.content)} onClick={commentsExpandable ? toggleComments : undefined}><span className="font-medium">{creatorName(comment.owner)}:</span> {readableComment(comment.content)}</p>)}{commentsExpandable && <button type="button" className="text-xs font-medium text-[#972e26] hover:underline" onClick={toggleComments}>{showAllComments ? "less" : hiddenComments > 0 ? `+${hiddenComments} more` : "more"}</button>}</> : <span className="text-xs text-muted-foreground">No comments yet</span>}</div></td>
    <td className="px-2 py-3"><p>{item.requirement_or_defect}</p><p className="mt-1 text-[11px] leading-tight text-muted-foreground" title="Created By">by {creatorName(item.created_by || item.owner)}</p></td>
    <td className="px-2 py-3">{item.reported_site || "—"}</td>
    <td className="px-2 py-3"><SeverityBadge severity={item.severity} showNumber={showPriority}/></td>
    <td className="px-2 py-3"><StatusBadge status={item.deleted_at ? "Deleted" : item.status} number={item.deleted_at ? undefined : statusNumber}/></td>
    <td className="whitespace-nowrap px-2 py-3">{closureDates.current || closureDates.earlier.length ? <div className="space-y-0.5">{closureDates.current ? <p className="font-medium" title="Item Closure Date">{closureDates.current.date}</p> : <p>—</p>}{closureDates.earlier.map((row) => <StruckDateLine key={row.date} row={row} label="Earlier Item Closure Date" creatorName={creatorName}/>)}</div> : "—"}</td>
    <td className="px-2 py-3">{assignees.length ? <div className="space-y-0.5">
      {shownAssignees.map((name) => <p key={name} className="truncate" title={name}>{name}</p>)}
      {assignees.length > MAX_ASSIGNEES_SHOWN && <button type="button" className="mt-0.5 rounded-md border px-2 py-0.5 text-xs hover:bg-muted" title={showAllAssignees ? undefined : assignees.slice(MAX_ASSIGNEES_SHOWN).join(", ")} onClick={(event) => { event.stopPropagation(); setShowAllAssignees((value) => !value); }}>{showAllAssignees ? "Show less" : `+${assignees.length - MAX_ASSIGNEES_SHOWN} more`}</button>}
    </div> : "—"}</td>
    <td className="whitespace-nowrap px-2 py-3">{item.revised_due_date ? <div className="space-y-0.5"><p className="font-medium" title="Task Due Date">{formatDate(item.revised_due_date)} <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">Task Due</span></p>{dueDates.revised.map((row) => <StruckDateLine key={row.date} row={row} label="Earlier Task Due Date" creatorName={creatorName}/>)}<StruckDateLine row={dueDates.actual} label="Due Date (Actual)" creatorName={creatorName}/></div> : formatDate(item.due_date)}</td>
    <td className="px-3 py-2 text-center" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-center">
      {canEdit && !item.deleted_at && <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`} onClick={() => onEdit(item)}><FileEdit className="h-4 w-4"/></Button>}
      {!item.deleted_at && canDelete && <Button variant="ghost" size="icon" aria-label={`Delete ${item.name}`} onClick={() => onDelete(item)}><Trash2 className="h-4 w-4"/></Button>}
    </div></td>
  </tr>
  <tr className="bg-slate-50/70">
    <td/>
    <td colSpan={10} className="border-t border-slate-100 px-2 py-2">
      <div className="flex items-start gap-3"><span className="shrink-0 pt-0.5 text-[11px] font-medium text-muted-foreground">Status timeline</span><StatusTimeline steps={statusSteps} statusLabel={statusLabel}/></div>
    </td>
  </tr>
  </tbody>;
}

function SeverityBadge({ severity, showNumber }: { severity: string; showNumber: boolean }) {
  const styles: Record<string, string> = { Critical: "bg-red-100 text-red-800", High: "bg-orange-100 text-orange-800", Medium: "bg-amber-100 text-amber-800", Low: "bg-slate-100 text-slate-700" };
  return <span className={`rounded-md px-2.5 py-1 text-xs ${styles[severity] || styles.Medium}`}>{severityLabel(severity, showNumber)}</span>;
}
function StatusBadge({ status, number }: { status: string; number?: number }) {
  return <span className={`inline-flex rounded-md px-2.5 py-1 text-xs ${status === "Closed" ? "bg-emerald-50 text-emerald-700" : status === "Deleted" ? "bg-gray-100 text-gray-700" : "bg-blue-50 text-blue-700"}`}>{number ? `${String(number).padStart(2, "0")} · ` : ""}{status}</span>;
}
function DetailField({ label, value }: { label: string; value: React.ReactNode }) {
  return <><div className="text-sm text-gray-500">{label}</div><div className="min-w-0 break-words">{value || "—"}</div></>;
}

export default function ProjectItems() {
  const { projectId = "" } = useParams();
  const navigate = useNavigate();
  const { data: project, isLoading: loadingProject, refetch: refetchProject } = useDoc<Project>({ doctype: "JH Project", name: projectId, disabled: !projectId });
  const { data: items = [], isLoading, refetch } = useDocs<ProjectItem>({ doctype: ITEM_DOCTYPE, fields: ["*"], filters: [["project", "=", projectId]], orderBy: { field: "modified", order: "desc" }, limit: 5000, enabled: Boolean(projectId) });
  // One row per (Item, assignee), so the grid can sort and filter by Assigned To without loading each Item.
  const { data: assigneeRows = [] } = useDocs<{ name: string; employee?: string; idx?: number }>({ doctype: ITEM_DOCTYPE, fields: ["name", "assigned_participants.employee as employee", "assigned_participants.idx as idx"], filters: [["project", "=", projectId]], orderBy: { field: "`tabJH Project Item`.name" as "name", order: "asc" }, limit: 0, enabled: Boolean(projectId) });
  const { data: statuses = [], refetch: refetchStatuses } = useDocs<ItemStatus>({ doctype: "JH Project Item Status", fields: ["name", "status_name", "status_number", "workflow_state"], orderBy: { field: "status_number", order: "asc" }, limit: 500 });
  const { data: auditLogs = [], isLoading: loadingAudit } = useProjectItemAudit(projectId);
  const { data: projectTabs } = useProjectTabs();
  // A team member's Project (My Team Projects) is view only. Admins edit every Project.
  const canEdit = Boolean(projectTabs?.is_admin || projectTabs?.my.includes(projectId));
  const { data: users = [] } = useDocs<JHUserMaster>({ doctype: "JH User Master", fields: ["name", "full_name", "user", "email", "active"], limit: 0 });
  const { data: currentUser } = useCurrentUser();
  const saveDoc = useSaveDoc();
  const fileRemove = useFileRemove();
  const uploadFiles = useFilesUpload();
  const deleteDoc = useSoftDeleteProjectItem();
  const approveRca = useApproveRcaAndClose();
  const deleteStatusDoc = useDeleteDoc();
  const updateProject = useUpdateDoc();
  const sendEmail = useSendProjectItemEmail();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [workflowFilter, setWorkflowFilter] = useState<string>("Open");
  const [sortBy, setSortBy] = useState<"name" | "item_description" | "requirement_or_defect" | "due_date" | "reported_site" | "severity" | "status" | "modified" | "created_at" | "assignees" | "item_closure_date">("modified");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [showDeleted, setShowDeleted] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selected, setSelected] = useState<ProjectItem | null>(null);
  const [editing, setEditing] = useState<ProjectItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectItem | null>(null);
  const [statusDeleteTarget, setStatusDeleteTarget] = useState<ItemStatus | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailTo, setEmailTo] = useState<string[]>([]);
  const [emailMessage, setEmailMessage] = useState("");
  const [emailSearch, setEmailSearch] = useState("");
  const [emailCc, setEmailCc] = useState<string[]>([]);
  const [emailCcSearch, setEmailCcSearch] = useState("");
  const [rcaDialogOpen, setRcaDialogOpen] = useState(false);
  const [rcaComments, setRcaComments] = useState("");
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [newStatusName, setNewStatusName] = useState("");
  const [newStatusNumber, setNewStatusNumber] = useState("");
  const [newStatusWorkflow, setNewStatusWorkflow] = useState<WorkflowState>("Open");
  const [statusSaving, setStatusSaving] = useState(false);
  const [form, setForm] = useState<ItemForm>(EMPTY_FORM);
  const [assignedIds, setAssignedIds] = useState<string[]>([]);
  const [assignedSearch, setAssignedSearch] = useState("");
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const { data: editingDetail } = useDocDetail({ doctype: ITEM_DOCTYPE, name: editing?.name || "", disabled: !editing });
  const { data: selectedDetail } = useDocDetail({ doctype: ITEM_DOCTYPE, name: selected?.name || "", disabled: !selected });

  // Without this guard an empty id matches the first employee with no linked
  // login, so an unapproved Item showed that employee as the RCA approver.
  const creatorName = (id?: string) => (id ? users.find((user) => user.user === id)?.full_name || id : "—");
  const workflowOf = (name?: string): WorkflowState => {
    const status = statuses.find((entry) => entry.name === name);
    return status?.workflow_state || "Open";
  };
  const editingLocked = Boolean(editing && workflowOf(editing.status) === "Closed");
  const liveItems = items.filter((item) => !item.deleted_at);
  const itemCounts = [
    { label: "Open", count: liveItems.filter((item) => workflowOf(item.status) === "Open").length },
    { label: "Closed", count: liveItems.filter((item) => workflowOf(item.status) === "Closed").length },
    { label: "Deleted", count: items.length - liveItems.length },
  ];
  const statusesSorted = useMemo(() => [...statuses].sort((a, b) => a.status_number - b.status_number), [statuses]);
  // Older Projects saved before this field existed have no value; treat them as "show".
  const showStatusPriority = project?.show_status_priority !== 0;
  const auditByItem = useMemo(() => {
    const grouped = new Map<string, ProjectItemAuditEntry[]>();
    auditLogs.forEach((entry: ProjectItemAuditEntry) => grouped.set(entry.item_id, [...(grouped.get(entry.item_id) || []), entry]));
    return grouped;
  }, [auditLogs]);
  // An Item can be deleted only until its first saved edit. Until the history
  // has loaded, treat every Item as edited so the button never flashes in.
  const canDelete = (item: ProjectItem) => canEdit && !loadingAudit && !(auditByItem.get(item.name) || []).some((entry) => entry.event === "Item edited");
  const itemEvents: ItemEvent[] = useMemo(() => auditLogs.map((entry: ProjectItemAuditEntry) => ({
    itemId: entry.item_id, description: entry.item_description, user: entry.user, at: entry.timestamp,
    action: entry.event === "Item created" ? "added an item" : entry.event === "Item deleted" ? "deleted an item" : "modified an item",
  })), [auditLogs]);
  const statusLabel = (name: string) => {
    const status = statuses.find((entry) => entry.name === name);
    if (!status) return name;
    return showStatusPriority ? `${String(status.status_number).padStart(2, "0")} · ${status.status_name}` : status.status_name;
  };
  const toggleStatusPriority = async (checked: boolean) => {
    if (!project) return;
    try {
      await updateProject.mutateAsync({ doctype: "JH Project", name: project.name, doc: { show_status_priority: checked ? 1 : 0 } });
      await refetchProject();
    } catch (error) {
      console.error(error);
      toast.error(errorMessage(error, "Could not update the Show Status Priority setting"));
    }
  };
  const participantIds = Array.from(new Set((project?.participants || []).map((participant) => participant.employee)));
  const assignableIds = Array.from(new Set([...participantIds, ...assignedIds]));
  const participantName = (id: string) => users.find((user) => user.name === id)?.full_name || id;
  const assignableOptions = assignableIds.map((id) => ({ value: id, label: participantName(id) }));
  const visibleAssignableOptions = assignableOptions.filter((option) => option.label.toLowerCase().includes(assignedSearch.toLowerCase()));
  const emailOptions = users.filter((user) => user.active !== 0 && Boolean(user.email) && participantIds.includes(user.name)).map((user) => ({ value: user.name, label: `${user.full_name || user.name} · ${user.email}` }));
  // To and CC each offer only participants not already picked in the other.
  const visibleEmailOptions = emailOptions.filter((option) => !emailCc.includes(option.value) && option.label.toLowerCase().includes(emailSearch.toLowerCase()));
  // The sender is copied by default, so CC also offers them when they are not a participant.
  const senderId = users.find((user) => user.user === currentUser)?.name;
  const sender = users.find((user) => user.name === senderId && user.active !== 0 && Boolean(user.email));
  const ccEmailOptions = sender && !emailOptions.some((option) => option.value === sender.name) ? [...emailOptions, { value: sender.name, label: `${sender.full_name || sender.name} · ${sender.email}` }] : emailOptions;
  const visibleCcOptions = ccEmailOptions.filter((option) => !emailTo.includes(option.value) && option.label.toLowerCase().includes(emailCcSearch.toLowerCase()));
  // Each list offers only people not already picked in the other two.
  const lastModified = useMemo(() => {
    const records = [
      { modified: project?.modified, modified_by: project?.modified_by, owner: project?.owner },
      ...items.map((item) => ({ modified: item.modified, modified_by: item.modified_by, owner: item.owner })),
    ].filter((record) => record.modified);
    return records.sort((left, right) => new Date(right.modified!).getTime() - new Date(left.modified!).getTime())[0];
  }, [project?.modified, project?.modified_by, project?.owner, items]);
  // Item name -> its assignees' employee ids, in the order they were added.
  const assigneeIdsByItem = useMemo(() => {
    const map = new Map<string, string[]>();
    [...assigneeRows].sort((a, b) => (a.idx || 0) - (b.idx || 0)).forEach((row) => {
      if (!row.employee) return;
      const ids = map.get(row.name) || [];
      if (!ids.includes(row.employee)) map.set(row.name, [...ids, row.employee]);
    });
    return map;
  }, [assigneeRows]);
  const assigneeNamesOf = (itemName: string) => (assigneeIdsByItem.get(itemName) || []).map(participantName).join(", ");
  const assigneeOptions = Array.from(new Set(Array.from(assigneeIdsByItem.values()).flat()))
    .map((id) => ({ value: id, label: participantName(id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const filteredItems = useMemo(() => {
    const searchText = search.toLowerCase();
    return items.filter((item) => (showDeleted || !item.deleted_at)
      && (!typeFilter || item.requirement_or_defect === typeFilter)
      && (!severityFilter || item.severity === severityFilter)
      && (!assigneeFilter || (assigneeIdsByItem.get(item.name) || []).includes(assigneeFilter))
      && (!statusFilter || (statusFilter === "Deleted" ? Boolean(item.deleted_at) : !item.deleted_at && item.status === statusFilter))
      && (!workflowFilter || Boolean(item.deleted_at) || workflowOf(item.status) === workflowFilter)
      && (!searchText || `${item.name} ${item.item_description} ${item.requirement_or_defect} ${item.severity} ${item.status} ${item.reported_site || ""} ${assigneeNamesOf(item.name)} ${creatorName(item.created_by || item.owner)}`.toLowerCase().includes(searchText)));
  }, [items, showDeleted, typeFilter, severityFilter, assigneeFilter, assigneeIdsByItem, statusFilter, workflowFilter, statuses, search, users]);
  const sortedItems = useMemo(() => [...filteredItems].sort((a, b) => {
    let comparison = 0;
    if (sortBy === "severity") comparison = (SEVERITY_NUMBERS[a.severity] || 99) - (SEVERITY_NUMBERS[b.severity] || 99);
    else if (sortBy === "status") comparison = (statuses.find((status) => status.name === a.status)?.status_number || 999) - (statuses.find((status) => status.name === b.status)?.status_number || 999);
    // Due Date sorts by the date in force: the revised one when set, else the actual one.
    // Assigned To sorts by the assignee names as listed; Items with no one assigned go last.
    else if (sortBy === "assignees") {
      const an = assigneeNamesOf(a.name), bn = assigneeNamesOf(b.name);
      comparison = !an || !bn ? (an ? -1 : bn ? 1 : 0) * (sortDirection === "asc" ? 1 : -1) : an.localeCompare(bn);
    }
    else if (sortBy === "due_date") comparison = String(a.revised_due_date || a.due_date || "").localeCompare(String(b.revised_due_date || b.due_date || ""));
    else comparison = String(a[sortBy] || "").localeCompare(String(b[sortBy] || ""));
    return comparison * (sortDirection === "asc" ? 1 : -1);
  }), [filteredItems, sortBy, sortDirection, statuses, assigneeIdsByItem, users]);
  const totalPages = Math.ceil(sortedItems.length / pageSize);
  const visibleItems = sortedItems.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => {
    if (totalPages === 0 && page !== 1) setPage(1);
    else if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const invalidateItems = async (name?: string) => {
    await queryClient.invalidateQueries({ queryKey: ["Docs"] });
    await queryClient.invalidateQueries({ queryKey: ["ProjectItemAudit", projectId] });
    if (name) await queryClient.invalidateQueries({ queryKey: ["DocInfo", { doctype: ITEM_DOCTYPE, name }] });
    await refetch();
  };
  const beginCreate = () => { setEditing(null); setForm({ ...EMPTY_FORM }); setAssignedIds([]); setAssignedSearch(""); setNewFiles([]); setFormOpen(true); };
  const beginEdit = async (item: ProjectItem) => {
    try {
      const latest = await frappeClient.db.getDoc(ITEM_DOCTYPE, item.name) as ProjectItem;
      setEditing(latest);
      setForm({ item_description: latest.item_description || "", requirement_or_defect: latest.requirement_or_defect || "FR", due_date: latest.due_date || "", revised_due_date: latest.revised_due_date || "", item_closure_date: latest.item_closure_date || "", reported_site: latest.reported_site || "", severity: latest.severity || "Medium", status: latest.status || "Open", rca_required: latest.rca_required || 0 });
      setAssignedIds((latest.assigned_participants || []).map((row) => row.employee));
      setAssignedSearch("");
      setNewFiles([]);
      setSelected(null);
      setFormOpen(true);
    } catch (error) { console.error(error); toast.error(errorMessage(error, "Could not load the latest Item")); }
  };
  const saveItemData = async (status = form.status) => {
      const saved = await saveDoc.mutateAsync({ doctype: ITEM_DOCTYPE, project: projectId, ...form, status,
        assigned_participants: assignedIds.map((employee) => ({ doctype: "JH Project Participant", employee })),
        ...(editing ? {
          name: editing.name, modified: editing.modified, owner: editing.owner, creation: editing.creation,
          created_by: editing.created_by, created_at: editing.created_at, item_number: editing.item_number,
          deleted_by: editing.deleted_by, deleted_at: editing.deleted_at,
          rca_approved: editing.rca_approved, rca_approved_by: editing.rca_approved_by,
          rca_approved_at: editing.rca_approved_at, rca_approval_comments: editing.rca_approval_comments,
        } : {}) });
      if (newFiles.length) {
        await uploadFiles.mutateAsync({ files: newFiles, doctype: ITEM_DOCTYPE, docname: saved.name, isPrivate: 1,
          onProgress: () => undefined, onComplete: (success) => { if (!success) toast.error("Some attachments could not be uploaded"); },
          onError: (error) => toast.error(`Attachment upload failed: ${error.message}`) });
      }
      return saved;
  };
  const saveItem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.item_description.trim()) return toast.error("Item Description is required");
    if (!assignedIds.length) return toast.error("Add at least one Assigned Participant");
    if (form.due_date && form.revised_due_date && form.revised_due_date < form.due_date) return toast.error("Task Due Date cannot be earlier than Due Date (Actual)");
    if (form.rca_required && !editingLocked && workflowOf(form.status) === "Closed") {
      setRcaComments(""); setRcaDialogOpen(true); return;
    }
    setSaving(true);
    try {
      const saved = await saveItemData();
      toast.success(editingLocked && workflowOf(form.status) === "Open" ? "Item reopened and RCA approval reset" : editing ? "Item updated" : "Item created");
      setFormOpen(false); setEditing(null); setNewFiles([]);
      await invalidateItems(saved.name);
    } catch (error) { console.error(error); toast.error(errorMessage(error, "Could not save Item")); }
    finally { setSaving(false); }
  };
  const approveAndClose = async () => {
    if (!rcaComments.trim()) return toast.error("RCA approval comments are required");
    const safeStatus = editing && workflowOf(editing.status) === "Open"
      ? editing.status
      : statusesSorted.find((status) => workflowOf(status.name) === "Open")?.name || "Open";
    setSaving(true);
    try {
      const saved = await saveItemData(safeStatus);
      await approveRca.mutateAsync({ item_name: saved.name, status: form.status, approval_comments: rcaComments.trim() });
      toast.success("RCA verified and Item closed");
      setRcaDialogOpen(false); setFormOpen(false); setEditing(null); setNewFiles([]); setRcaComments("");
      await invalidateItems(saved.name);
    } catch (error) { console.error(error); toast.error(errorMessage(error, "Could not approve RCA and close Item")); }
    finally { setSaving(false); }
  };
  const addStatus = async () => {
    const statusName = newStatusName.trim();
    const statusNumber = Number(newStatusNumber);
    if (!statusName || !Number.isInteger(statusNumber) || statusNumber < 1) return toast.error("Enter a status name and positive sort number");
    setStatusSaving(true);
    try {
      await saveDoc.mutateAsync({ doctype: "JH Project Item Status", status_name: statusName, status_number: statusNumber, workflow_state: newStatusWorkflow });
      setNewStatusName(""); setNewStatusNumber(""); setNewStatusWorkflow("Open");
      await refetchStatuses(); toast.success("Status added");
    } catch (error) { console.error(error); toast.error(errorMessage(error, "Could not add status")); }
    finally { setStatusSaving(false); }
  };
  const removeStatus = async (status: ItemStatus) => {
    try {
      await deleteStatusDoc.mutateAsync({ doctype: "JH Project Item Status", name: status.name });
      setStatusDeleteTarget(null);
      await refetchStatuses(); toast.success("Status removed");
    } catch (error) { console.error(error); toast.error(errorMessage(error, "Cannot remove a status used by Items or required by the workflow")); }
  };
  const removeAttachment = async (file: Attachment) => {
    if (!editing) return;
    await fileRemove.mutateAsync({ fid: file.name, dt: ITEM_DOCTYPE, dn: editing.name });
    await queryClient.invalidateQueries({ queryKey: ["DocInfo", { doctype: ITEM_DOCTYPE, name: editing.name }] });
    toast.success(`${file.file_name} removed`);
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc.mutateAsync(deleteTarget.name);
      toast.success("Item deleted; its history and attachments were retained");
      setDeleteTarget(null); setSelected(null);
      await invalidateItems(deleteTarget.name);
    } catch (error) { console.error(error); toast.error(errorMessage(error, "Could not delete Item")); }
  };
  const toggleSort = (field: typeof sortBy) => { if (sortBy === field) setSortDirection(sortDirection === "asc" ? "desc" : "asc"); else { setSortBy(field); setSortDirection("asc"); } setPage(1); };
  const submitEmail = async () => {
    if (!selected || !emailTo.length || !emailMessage.trim()) return toast.error("Choose at least one To participant and enter a message");
    try {
      await sendEmail.mutateAsync({ item_name: selected.name, recipients: emailTo, cc: emailCc, message: emailMessage.trim() });
      toast.success("Item email sent"); setEmailOpen(false); setEmailTo([]); setEmailCc([]); setEmailMessage("");
    } catch (error) { console.error(error); toast.error(errorMessage(error, "Could not send Item email")); }
  };
  const currentAttachments = editingDetail?.docinfo?.attachments ?? [];
  const attachmentOwner = (fileName: string) => editingDetail?.docinfo?.attachment_logs?.find((log) => log.content?.includes(fileName))?.owner;

  if (loadingProject) return <div className="p-8 text-center text-muted-foreground">Loading project…</div>;
  if (!project) return <div className="p-8 text-center">Project not found.</div>;

  return <section className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <Button variant="ghost" className="mb-2 -ml-3" onClick={() => navigate("/jh-digitrack/projects")}><ArrowLeft className="mr-2 h-4 w-4"/>Projects</Button>
        <p className="text-sm text-muted-foreground">{project.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{project.project_name}</h1>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 self-end">
        {projectTabs && !canEdit && <span className="flex items-center rounded-md border bg-muted/40 px-3 py-1.5 text-sm text-muted-foreground"><Eye className="mr-2 h-4 w-4"/>View only: a project of your team</span>}
        {itemCounts.map(({ label, count }) => <div key={label} className="flex rounded-md bg-gray-200"><CountBadge status={label}/><CountBadge status={String(count)}/></div>)}
      </div>
    </div>
    <div className="grid gap-3 rounded-md border border-rose-100 border-l-4 border-l-[#972e26] bg-rose-50/70 p-4 text-sm sm:grid-cols-3">
      <div><span className="text-muted-foreground">Project created by</span><p className="mt-1 font-medium">{creatorName(project.created_by || project.owner)} · {dateTime(project.creation)}</p></div>
      <div><span className="text-muted-foreground">Project / Items last modified</span><p className="mt-1 font-medium">{creatorName(lastModified?.modified_by || lastModified?.owner)} · {dateTime(lastModified?.modified)}</p></div>
      <div><span className="text-muted-foreground">Items / Deleted</span><p className="mt-1 font-medium">{items.filter((item) => !item.deleted_at).length} / {items.filter((item) => item.deleted_at).length}</p></div>
    </div>

    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="w-64"><SearchBar value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Search by description..."/></div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={showDeleted ? "default" : "outline"} size="sm" onClick={() => { setShowDeleted(!showDeleted); setPage(1); }}>{showDeleted ? "Showing deleted" : "Show deleted"}</Button>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <SearchableFilterButton label="Req/Defect" value={typeFilter} options={TYPES.map((value) => ({ value, label: value }))} onChange={(value) => { setTypeFilter(value); setPage(1); }} />
      <SearchableFilterButton label="Assigned To" value={assigneeFilter} options={assigneeOptions} onChange={(value) => { setAssigneeFilter(value); setPage(1); }} />
      <SearchableFilterButton label="Severity" value={severityFilter} options={SEVERITIES.map((value) => ({ value, label: severityLabel(value, showStatusPriority) }))} onChange={(value) => { setSeverityFilter(value); setPage(1); }} />
      <SearchableFilterButton label="Workflow" value={workflowFilter} options={WORKFLOW_OPTIONS} onChange={(value) => { setWorkflowFilter(value); setPage(1); }} />
      <SearchableFilterButton label="Status" value={statusFilter} options={[...statusesSorted.map((status) => ({ value: status.name, label: statusLabel(status.name) })), { value: "Deleted", label: "Deleted" }]} onChange={(value) => { setStatusFilter(value); setPage(1); }} />
      {canEdit && <Button variant="outline" className="h-10 border-dashed" disabled onClick={() => { setNewStatusNumber(String(Math.max(0, ...statuses.map((status) => status.status_number)) + 1)); setStatusDialogOpen(true); }}><ListPlus className="mr-2 h-4 w-4"/>Manage Statuses</Button>}
      <Button variant="outline" className="h-10" disabled={downloading} onClick={async () => {
        // The server builds the styled file (like the Time Sheet download) from the Items in on-screen order.
        setDownloading(true);
        try {
          const { message } = await frappeClient.api.post("jh_digitrack.api.project_items.download_project_items_excel", { project_id: project.name, item_names: sortedItems.map((item) => item.name) });
          const bytes = Uint8Array.from(atob(message.content), (char) => char.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
          const link = document.createElement("a"); link.href = url; link.download = message.filename;
          document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
        } catch (error) {
          toast.error(errorMessage(error, "Could not download the Excel file"));
        } finally {
          setDownloading(false);
        }
      }}><Download className="mr-2 h-4 w-4"/>{downloading ? "Preparing…" : "Download Excel"}</Button>
    </div>

    <div className="overflow-x-auto rounded-md border bg-white">
      <div className="flex items-center justify-between gap-3 border-b bg-rose-50/70 px-4 py-2"><div><h2 className="font-semibold">Items</h2><p className="text-xs text-muted-foreground">{project.name} · {project.project_name} · Project due: {formatDate(project.due_date, "Not set")}</p></div>{canEdit && <Button className="bg-[#972e26] hover:bg-[#972e26]/90" onClick={beginCreate}><Plus className="mr-2 h-4 w-4"/>Create Item</Button>}</div>
      <table className="w-full min-w-[1300px] table-fixed text-left text-sm">
        <colgroup><col className="w-9"/><col className="w-24"/><col className="w-[220px]"/><col className="w-24"/><col className="w-24"/><col className="w-20"/><col className="w-32"/><col className="w-32"/><col className="w-36"/><col className="w-40"/><col className="w-28"/></colgroup>
        <thead className="border-b text-muted-foreground"><tr><th className="px-2 py-3 text-center">#</th>{([ ["Item ID", "name"], ["Item Description", "item_description"], ["Req/Defect", "requirement_or_defect"], ["Reported Site", "reported_site"], ["Severity", "severity"], ["Status", "status"], ["Item Closure Date", "item_closure_date"], ["Assigned To", "assignees"], ["Due Date", "due_date"] ] as [string, typeof sortBy][]).map(([label, field]) => <SortableHeader key={field} label={label} active={sortBy === field} direction={sortDirection} onClick={() => toggleSort(field)}/>)}<th className="px-2 py-3 text-center">Actions</th></tr></thead>
        {isLoading ? <tbody><tr><td colSpan={11} className="p-8 text-center text-muted-foreground">Loading items…</td></tr></tbody> : !sortedItems.length ? <tbody><tr><td colSpan={11} className="p-8 text-center text-muted-foreground">{canEdit ? "No items found. Create an item to get started." : "No items found."}</td></tr></tbody> : visibleItems.map((item, index) => <ItemRow key={item.name} item={item} index={index} page={page} pageSize={pageSize} creatorName={creatorName} participantName={participantName} statusNumber={showStatusPriority ? statuses.find((status) => status.name === item.status)?.status_number : undefined} showPriority={showStatusPriority} statusSteps={buildStatusSteps(auditByItem.get(item.name) || [], item.status, item.created_at || item.creation)} dueDates={dueDateHistory(auditByItem.get(item.name) || [], item)} closureDates={closureDateHistory(auditByItem.get(item.name) || [], item)} statusLabel={statusLabel} canEdit={canEdit} canDelete={canDelete(item)} onOpen={setSelected} onEdit={beginEdit} onDelete={setDeleteTarget}/>) }
        {sortedItems.length > 0 && <tfoot><tr><td colSpan={11} className="border-t"><PaginationControls tasksPerPage={pageSize} setTasksPerPage={(size) => { setPageSize(size); setPage(1); }} totalPages={totalPages} currentPage={page} setCurrentPage={setPage}/></td></tr></tfoot>}
      </table>
    </div>

    <section className="rounded-md border bg-white px-4 pb-4">
      <ProjectTimeline readOnly={!canEdit} projectId={project.name} createdBy={project.created_by || project.owner} createdAt={project.creation} employeeName={participantName} itemEvents={itemEvents} />
    </section>

    <Sheet open={formOpen} onOpenChange={setFormOpen}>
      {/* Editing shows the Timeline beside the fields, so the sheet is wider. */}
      <SheetContent className={`px-5 ${editing ? "sm:max-w-[min(96vw,1600px)]" : "sm:max-w-5xl"}`}>
        <SheetHeader className="flex-row items-start justify-between px-0 pb-2"><div className="min-w-0"><SheetTitle className="max-w-[100ch] truncate text-2xl font-semibold">{editing ? "Edit Item" : "Create Item"}</SheetTitle><p className="mt-1 truncate text-sm text-muted-foreground">{editing && <><span className="font-medium text-foreground">{editing.name}</span> · </>}Project {project.name} · {project.project_name}{editing && <> · Created by {creatorName(editing.created_by || editing.owner)} on {dateTime(editing.created_at || editing.creation)}</>}</p></div><SheetClose asChild><Button variant="ghost" size="icon" aria-label="Close"><X className="size-4"/></Button></SheetClose></SheetHeader>
        <form onSubmit={saveItem} className="relative">
          <ScrollArea className="h-[calc(100vh-120px)]">
            <div className={`pt-2 pb-28 pr-4 ${editing ? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(340px,36%)] lg:gap-6" : ""}`}>
              <div className="space-y-5">
              {editingLocked && <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">This Item is closed, so its RCA fields are locked. To change them, move the Status to an Open workflow status. This resets the RCA approval.</div>}
              <div className="grid gap-6 sm:grid-cols-2">
                <div className="flex flex-col gap-2"><Label htmlFor="item-description">Item Description <span className="text-red-600">*</span></Label><Textarea id="item-description" required value={form.item_description} onChange={(e) => setForm({ ...form, item_description: e.target.value })} className="field-sizing-fixed h-[180px] resize-none overflow-y-auto"/></div>
                <div className="space-y-8">
                  <div className="space-y-2"><div className="flex items-center justify-between"><Label>Assigned Participants <span className="text-red-600">*</span></Label>{assignableIds.length > 0 && <div className="flex gap-3 text-xs"><button type="button" className="text-[#972e26] hover:underline" onClick={() => setAssignedIds(assignableIds)}>Select all</button><button type="button" className="text-muted-foreground hover:underline" onClick={() => setAssignedIds([])}>Clear</button></div>}</div>{assignableIds.length ? <><MultiSelectCombobox options={visibleAssignableOptions} selectedOptions={assignableOptions} selected={assignedIds} onChange={setAssignedIds} onSearch={setAssignedSearch} searchKeyword={assignedSearch} placeholder="Select assigned participants" emptyMessage="No project participants found." maxVisible={2} className="font-normal"/></> : <p className="text-sm text-muted-foreground">This Project has no participants. Add participants to the Project first.</p>}</div>
                  <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-4">
                    {!editing?.due_date && <div className="space-y-2"><Label htmlFor="item-due-date">Due Date (Actual)</Label><Input id="item-due-date" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })}/></div>}
                    {editing && <div className="space-y-2"><Label htmlFor="item-revised-date">Task Due Date</Label><Input id="item-revised-date" type="date" min={form.due_date || undefined} value={form.revised_due_date} onChange={(e) => setForm({ ...form, revised_due_date: e.target.value })}/></div>}
                    <div className="space-y-2"><Label htmlFor="item-closure-date">Item Closure Date</Label><Input id="item-closure-date" type="date" value={form.item_closure_date} onChange={(e) => setForm({ ...form, item_closure_date: e.target.value })}/></div>
                  </div>
                  {editing?.due_date && <p className="text-sm font-semibold text-[#972e26]">Due Date (Actual): {formatDate(editing.due_date)}</p>}
                  </div>
                </div>
              </div>
              <div className="grid gap-6 sm:grid-cols-[140px_1fr_1fr_1fr]">
                <div className="space-y-2"><Label htmlFor="item-type">Req/Defect <span className="text-red-600">*</span></Label><SearchableSelect id="item-type" options={TYPES.map((value) => ({ value, label: value }))} value={form.requirement_or_defect} onChange={(value) => setForm({ ...form, requirement_or_defect: value })} placeholder="Select"/></div>
                <div className="space-y-2"><Label htmlFor="item-status">Status <span className="text-red-600">*</span></Label><SearchableSelect id="item-status" options={statusesSorted.map((status) => ({ value: status.name, label: statusLabel(status.name) }))} value={form.status} onChange={(value) => setForm({ ...form, status: value })} placeholder="Select status"/></div>
                <div className="space-y-2"><Label htmlFor="item-severity">Severity <span className="text-red-600">*</span></Label><SearchableSelect id="item-severity" options={SEVERITIES.map((value) => ({ value, label: severityLabel(value, showStatusPriority) }))} value={form.severity} onChange={(value) => setForm({ ...form, severity: value })} placeholder="Select severity"/></div>
                <div className="space-y-2"><Label htmlFor="reported-site">Reported Site</Label><Input id="reported-site" value={form.reported_site} onChange={(e) => setForm({ ...form, reported_site: e.target.value })}/></div>
              </div>
              <div className="flex items-center gap-3"><input id="rca-required" type="checkbox" className="h-4 w-4 accent-[#972e26]" checked={Boolean(form.rca_required)} disabled={Boolean(editing?.rca_required) || editingLocked} onChange={(event) => setForm({ ...form, rca_required: event.target.checked ? 1 : 0 })}/><Label htmlFor="rca-required">RCA Required</Label><input id="rca-verified" type="checkbox" className="ml-4 h-4 w-4 accent-emerald-600" checked={Boolean(editing?.rca_approved)} disabled readOnly/><Label htmlFor="rca-verified" className="text-muted-foreground">RCA Verified</Label>{Boolean(editing?.rca_approved) && <span className="text-sm text-emerald-700">By {creatorName(editing.rca_approved_by)} · {dateTime(editing.rca_approved_at)}</span>}</div>
              <FileAttachmentHandler compact maxFileSizeMb={1} key={editing?.name || "new-item"} allowedExtensions={["xls", "xlsx", "pdf", "doc", "docx", "png", "jpg", "jpeg"]} existingFiles={currentAttachments} onFilesChange={setNewFiles} onExistingFileRemove={removeAttachment} getAttachmentOwner={attachmentOwner} currentUser={currentUser} taskOwner={editing?.owner}/>
              </div>
              {editing && <div className="mt-5 lg:mt-0 lg:max-h-[calc(100vh-230px)] lg:overflow-y-auto lg:border-l lg:pl-6 lg:[&>section]:border-t-0 lg:[&>section]:pt-0">
                <ProjectTimeline itemId={editing.name} createdBy={editing.created_by || editing.owner} createdAt={editing.created_at || editing.creation} employeeName={participantName} />
              </div>}
            </div>
          </ScrollArea>
          <SheetFooter className="absolute bottom-0 w-full flex-col bg-white"><Separator className="my-4"/><div className="flex w-full"><SheetClose asChild><Button variant="outline" type="button" className="mr-2 w-full">Cancel</Button></SheetClose><Button type="submit" disabled={saving} className="w-full bg-[#972e26] hover:bg-[#972e26]/90">{saving ? "Saving…" : editing ? "Update Item" : "Create Item"}</Button></div></SheetFooter>
        </form>
      </SheetContent>
    </Sheet>

    <Sheet open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
      <SheetContent className="overflow-y-auto p-0 sm:max-w-5xl">
        <div className="flex items-center justify-between border-b p-4"><StatusBadge status={selected?.deleted_at ? "Deleted" : selected?.status || "Open"}/><div className="mr-5 flex gap-2">
          {canEdit && !selected?.deleted_at && <Button variant="ghost" size="icon" aria-label="Email item participants" onClick={() => {
            // Start with the Item's assignees in To; anyone can be moved or removed.
            const assignees = ((selectedDetail?.docs?.[0] as ProjectItem | undefined)?.assigned_participants || []).map((row) => row.employee);
            setEmailTo(assignees.filter((id) => id !== sender?.name && emailOptions.some((option) => option.value === id))); setEmailCc(sender ? [sender.name] : []); setEmailCcSearch(""); setEmailMessage(""); setEmailOpen(true);
          }}><Mail className="h-5 w-5"/></Button>}
          {canEdit && !selected?.deleted_at && <Button variant="ghost" size="icon" aria-label="Edit item" onClick={() => selected && beginEdit(selected)}><FileEdit className="h-5 w-5"/></Button>}
          {selected && !selected.deleted_at && canDelete(selected) && <Button variant="ghost" size="icon" aria-label="Delete item" onClick={() => setDeleteTarget(selected)}><Trash2 className="h-5 w-5"/></Button>}
          <SheetClose asChild><Button variant="ghost" size="icon" aria-label="Close item details"><X className="size-4"/></Button></SheetClose>
        </div></div>
        <div className="space-y-6 p-6"><div><p className="text-sm text-gray-500">{selected?.name}</p><h2 className="mt-1 text-2xl font-bold">{selected?.item_description}</h2></div>
          <div className="grid grid-cols-[150px_1fr] gap-y-5"><DetailField label="Item ID" value={selected?.name}/><DetailField label="Item Description" value={selected?.item_description}/><DetailField label="Project" value={`${project.name} · ${project.project_name}`}/><DetailField label="Req/Defect" value={selected?.requirement_or_defect}/><DetailField label="Severity" value={selected && <SeverityBadge severity={selected.severity} showNumber={showStatusPriority}/>}/><DetailField label="Status" value={selected && <StatusBadge status={statusLabel(selected.status)} number={undefined}/>}/><DetailField label="Due Date (Actual)" value={formatDate(selected?.due_date)}/><DetailField label="Task Due Date" value={formatDate(selected?.revised_due_date)}/><DetailField label="Item Closure Date" value={formatDate(selected?.item_closure_date)}/><DetailField label="Reported Site" value={selected?.reported_site}/><DetailField label="Assigned Participants" value={((selectedDetail?.docs?.[0] as ProjectItem | undefined)?.assigned_participants || []).map((row) => participantName(row.employee)).join(", ")}/><DetailField label="RCA Required" value={selected?.rca_required ? "Yes" : "No"}/>{Boolean(selected?.rca_required) && <><DetailField label="RCA Approved" value={selected.rca_approved ? "Yes" : "No"}/><DetailField label="RCA Approved By" value={creatorName(selected.rca_approved_by)}/><DetailField label="RCA Approved At" value={dateTime(selected.rca_approved_at)}/><DetailField label="RCA Approval Comments" value={selected.rca_approval_comments}/></>}<DetailField label="Created By" value={selected && creatorName(selected.created_by || selected.owner)}/><DetailField label="Created Date Time" value={dateTime(selected?.created_at || selected?.creation)}/><DetailField label="Last Modified" value={selected && `${creatorName(selected.modified_by)} · ${dateTime(selected.modified)}`}/>{selected?.deleted_at && <DetailField label="Deleted By" value={`${creatorName(selected.deleted_by)} · ${dateTime(selected.deleted_at)}`}/>}</div>
          <section className="space-y-3 border-t pt-5"><h3 className="font-semibold">Attachments</h3>{(selectedDetail?.docinfo?.attachments || []).length ? <div className="flex flex-wrap gap-3">{selectedDetail!.docinfo.attachments.map((file: Attachment) => <a key={file.name} href={file.file_url} target="_blank" rel="noreferrer" className="flex max-w-72 items-center gap-2 rounded-md border p-3 text-sm hover:bg-muted"><FileText className="h-4 w-4 shrink-0"/><span className="truncate">{file.file_name}</span></a>)}</div> : <p className="text-sm text-muted-foreground">No attachments</p>}</section>
          {selected && <ProjectTimeline readOnly={!canEdit} itemId={selected.name} createdBy={selected.created_by || selected.owner} createdAt={selected.created_at || selected.creation} employeeName={participantName} />}
        </div>
      </SheetContent>
    </Sheet>
    <Dialog open={emailOpen} onOpenChange={setEmailOpen}><DialogContent className="sm:max-w-2xl"><DialogHeader><DialogTitle>Email Item participants</DialogTitle><DialogDescription>Choose recipients from this Project’s Participant List and add a message.</DialogDescription></DialogHeader><div className="space-y-4"><div><Label>To <span className="text-red-600">*</span></Label><MultiSelectCombobox options={visibleEmailOptions} selectedOptions={emailOptions} selected={emailTo} onChange={setEmailTo} onSearch={setEmailSearch} searchKeyword={emailSearch} placeholder="Select To participants" emptyMessage="No project participants with email addresses."/></div><div><Label>CC</Label><MultiSelectCombobox options={visibleCcOptions} selectedOptions={ccEmailOptions} selected={emailCc} onChange={setEmailCc} onSearch={setEmailCcSearch} searchKeyword={emailCcSearch} placeholder="Copy other participants for information (optional)" emptyMessage="No other project participants with email addresses."/></div><div><Label htmlFor="item-email-message">Message <span className="text-red-600">*</span></Label><Textarea id="item-email-message" value={emailMessage} className="field-sizing-fixed h-[260px] resize-y" onChange={(event) => setEmailMessage(event.target.value)} placeholder="Write a message about this Item…"/></div></div><DialogFooter><Button variant="outline" onClick={() => setEmailOpen(false)}>Cancel</Button><Button disabled={sendEmail.isPending} onClick={submitEmail} className="bg-[#972e26] hover:bg-[#972e26]/90">{sendEmail.isPending ? "Sending…" : "Send Email"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={rcaDialogOpen} onOpenChange={setRcaDialogOpen}><DialogContent><DialogHeader><DialogTitle>Verify RCA and close Item</DialogTitle><DialogDescription>Moving an Item marked RCA Required to a Closed workflow status needs an approval comment. The Item is then locked until it is moved back to an Open workflow status. The approver, time, and comment will be saved in the Item audit trail.</DialogDescription></DialogHeader><div className="space-y-2"><Label htmlFor="rca-approval-comments">Approval comments <span className="text-red-600">*</span></Label><Textarea id="rca-approval-comments" rows={4} value={rcaComments} onChange={(event) => setRcaComments(event.target.value)} placeholder="Summarize the RCA verification or approval…"/></div><DialogFooter><Button variant="outline" onClick={() => setRcaDialogOpen(false)}>Cancel</Button><Button disabled={saving || !rcaComments.trim()} onClick={approveAndClose} className="bg-[#972e26] hover:bg-[#972e26]/90">{saving ? "Saving…" : "Verify RCA and Close"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={statusDialogOpen} onOpenChange={setStatusDialogOpen}><DialogContent className="sm:max-w-xl"><DialogHeader><DialogTitle>Manage Item Statuses</DialogTitle><DialogDescription>Statuses are numbered for sorting. Every status needs a Workflow, which cannot be changed after the status is created. Items in an Open workflow status are included in the Project's update email. A status in use by an Item cannot be removed. Keep at least one Open and one Closed workflow status.</DialogDescription></DialogHeader><div className="flex items-start gap-3 rounded-md border bg-muted/30 px-3 py-2"><input id="show-status-priority" type="checkbox" className="mt-0.5 h-4 w-4 accent-[#972e26]" checked={showStatusPriority} disabled={!project || updateProject.isPending} onChange={(event) => toggleStatusPriority(event.target.checked)}/><div><Label htmlFor="show-status-priority">Show priority</Label></div></div><div className="max-h-56 space-y-2 overflow-y-auto">{statusesSorted.map((status) => <div key={status.name} className="flex items-center justify-between rounded-md border px-3 py-2"><span className="min-w-0 flex-1 truncate">{String(status.status_number).padStart(2, "0")} · {status.status_name}</span><span className={`shrink-0 rounded-md px-2 py-0.5 text-xs ${status.workflow_state === "Closed" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>{status.workflow_state || "Open"}</span><Button variant="ghost" size="icon" aria-label={`Remove ${status.status_name}`} onClick={() => setStatusDeleteTarget(status)}><Trash2 className="h-4 w-4"/></Button></div>)}</div><div className="grid gap-3 border-t pt-4 sm:grid-cols-[1fr_100px_140px]"><div><Label htmlFor="new-item-status">Status Name</Label><Input id="new-item-status" value={newStatusName} onChange={(event) => setNewStatusName(event.target.value)} placeholder="e.g. Security Testing"/></div><div><Label htmlFor="new-item-status-number">Sort Number</Label><Input id="new-item-status-number" type="number" min="1" value={newStatusNumber} onChange={(event) => setNewStatusNumber(event.target.value)}/></div><div><Label htmlFor="new-item-status-workflow">Workflow <span className="text-red-600">*</span></Label><SearchableSelect id="new-item-status-workflow" options={WORKFLOW_OPTIONS} value={newStatusWorkflow} onChange={(value) => setNewStatusWorkflow(value as WorkflowState)} placeholder="Select workflow"/></div></div><DialogFooter><Button disabled={statusSaving} onClick={addStatus}><Plus className="mr-2 h-4 w-4"/>{statusSaving ? "Adding…" : "Add Status"}</Button></DialogFooter></DialogContent></Dialog>
    <DeleteConfirmation open={Boolean(statusDeleteTarget)} onOpenChange={(open) => !open && setStatusDeleteTarget(null)} taskName={statusDeleteTarget?.status_name} itemLabel="status" description={<>Remove the status <b>{statusDeleteTarget?.status_name}</b>? Item statuses are shared by <b>every Project</b>, so it will no longer be available in any of them.</>} onConfirm={() => statusDeleteTarget && removeStatus(statusDeleteTarget)}/>
    <DeleteConfirmation open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)} taskName={deleteTarget?.item_description || deleteTarget?.name} itemLabel="item" description={<>Item <b>{deleteTarget?.name}</b> will be marked as deleted. It can no longer be edited, but its history, comments and attachments are kept and it stays visible under <b>Show deleted</b>.</>} onConfirm={confirmDelete}/>
  </section>;
}
