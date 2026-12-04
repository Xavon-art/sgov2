export type LiquidationFile = {
  id: string;
  storagePath: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: string;
};

export type LiquidationItem = {
  id?: string;
  position?: number;
  label: string;
  quantity: number;
  unitCost: number;
  subtotal: number;
};

export type LiquidationRow = {
  id: string;
  unitId: string;
  unitName?: string;
  unitType?: string;
  campusName?: string;
  periodLabel?: string;
  title: string;
  /** USG's instructions for the assignment. The council never edits this. */
  note?: string;
  /** What the council wrote when it turned the report in. */
  councilNote?: string;
  amount: number;
  status: string;
  decisionRemark?: string;
  dueOn?: string | null;
  autoApproved?: boolean;
  isOwn?: boolean;
  /** True when the signed-in account filed this report (not a USG assignment). */
  requestedByMe?: boolean;
  createdAt?: string;
  submittedAt?: string | null;
  decidedAt?: string | null;
  items?: LiquidationItem[];
  itemsTotal?: number;
  files: LiquidationFile[];
};

/** Sum of the itemized expenses, rounded the way the database stores it. */
export function itemsTotal(items?: LiquidationItem[]): number {
  return (items ?? []).reduce(
    (sum, item) => sum + Math.round(Number(item.quantity || 0) * Number(item.unitCost || 0) * 100) / 100,
    0,
  );
}

/** True while the council can still change the expense list. */
export function canEditItems(row: LiquidationRow): boolean {
  return row.isOwn === true && (row.status === "requested" || row.status === "returned");
}

export type LiquidationStage = "assigned" | "turned_in" | "graded" | "returned";

export const LIQUIDATION_MAX_BYTES = 26214400;

export function money(n: number | null | undefined): string {
  return `₱${Number(n ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

export function when(v?: string | null): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

export function fileSize(bytes?: number): string {
  const n = Number(bytes ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Classroom-style stage: Assigned → Turned in → Graded. */
export function liquidationStage(row: LiquidationRow): LiquidationStage {
  if (row.status === "returned") return "returned";
  if (row.status === "approved" || row.status === "rejected") return "graded";
  if (row.status === "under_review") return "turned_in";
  if (row.submittedAt) return "turned_in";
  return "assigned";
}

export function stageLabel(stage: LiquidationStage): string {
  switch (stage) {
    case "turned_in":
      return "Turned in";
    case "graded":
      return "Decided";
    case "returned":
      return "Returned";
    default:
      return "Assigned";
  }
}

/** The chip wording keeps Classroom's vocabulary, with SmartGov's decision. */
export function liquidationStatusText(row: LiquidationRow): string {
  if (row.status === "approved") return "Approved";
  if (row.status === "rejected") return "Denied";
  if (row.status === "returned") return "Returned";
  if (row.status === "under_review") return "Turned in";
  return "Assigned";
}

export function liquidationStatusTone(stage: LiquidationStage, status?: string): string {
  if (status === "rejected") return "bg-[#FBEAEA] text-[#A64545]";
  if (stage === "graded") return "bg-[#EAF2EC] text-[#4F7A5A]";
  if (stage === "turned_in") return "bg-[#E8EFF7] text-[#3C5D7E]";
  if (stage === "returned") return "bg-[#F7EFD8] text-[#7A5B15]";
  return "bg-[#F4F2EA] text-[#7D8EA1]";
}

export function isLiquidationLocked(row: LiquidationRow): boolean {
  return row.status === "approved" || row.status === "rejected" || row.status === "under_review";
}

export function canTurnIn(row: LiquidationRow): boolean {
  return row.isOwn === true && (row.status === "requested" || row.status === "returned");
}
