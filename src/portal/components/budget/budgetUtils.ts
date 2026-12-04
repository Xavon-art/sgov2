import type { PillVariant } from "../ui/StatusPill";

export function formatPhp(n: number | null | undefined): string {
  const value = Number(n ?? 0);
  return `₱${value.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export function budgetStatusLabel(status: string): string {
  switch (status) {
    case "under_review":
    case "submitted":
      return "In Review";
    case "returned":
      return "Revision Requested";
    case "approved":
      return "Approved";
    case "rejected":
    case "declined":
      return "Rejected";
    case "draft":
      return "Draft";
    case "open":
      return "Open";
    case "closed":
      return "Closed";
    default:
      return status;
  }
}

export function budgetPill(status: string): PillVariant {
  const label = budgetStatusLabel(status);
  const known: PillVariant[] = [
    "Draft",
    "Received",
    "In Verification",
    "Approved",
    "Revision Requested",
    "Rejected",
    "Overdue",
    "On track",
    "Needs follow-up",
    "At risk",
    "Pending",
    "In Review",
    "Declined",
  ];
  return known.includes(label as PillVariant) ? (label as PillVariant) : "Received";
}

/** A request is still actionable while it sits in one of these states. */
export function budgetIsOpen(status: string): boolean {
  return status === "under_review" || status === "submitted" || status === "returned";
}
