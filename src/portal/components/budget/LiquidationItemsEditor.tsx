import React from "react";
import { Plus, Receipt, Trash2 } from "lucide-react";
import { money, type LiquidationItem } from "./liquidationUtils";

export type DraftItem = {
  key: string;
  label: string;
  quantity: string;
  unitCost: string;
};

const inputClass =
  "w-full rounded-[8px] hairline-border bg-[#FCFCFA] px-2.5 py-1.5 text-[12px] text-[#0D2135] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40";

let draftSeq = 0;

export function newDraftItem(): DraftItem {
  draftSeq += 1;
  return { key: `item-${Date.now()}-${draftSeq}`, label: "", quantity: "1", unitCost: "" };
}

export function draftFromItems(items?: LiquidationItem[]): DraftItem[] {
  if (!items || items.length === 0) return [newDraftItem()];
  return items.map((item) => {
    draftSeq += 1;
    return {
      key: `saved-${item.id ?? draftSeq}`,
      label: item.label,
      quantity: String(item.quantity ?? 1),
      unitCost: String(item.unitCost ?? 0),
    };
  });
}

/** Amounts only count once the row has a label and a usable cost. */
export function draftSubtotal(item: DraftItem): number {
  const qty = Number(item.quantity);
  const cost = Number(item.unitCost);
  if (!Number.isFinite(qty) || !Number.isFinite(cost)) return 0;
  return Math.max(0, Math.round(Math.max(0, qty) * Math.max(0, cost) * 100) / 100);
}

export function draftTotal(items: DraftItem[]): number {
  return Math.round(items.reduce((sum, item) => sum + draftSubtotal(item), 0) * 100) / 100;
}

/** Rows that are still blank are dropped instead of failing validation. */
export function draftToPayload(items: DraftItem[]): Array<{ label: string; quantity: number; unitCost: number }> {
  return items
    .filter((item) => item.label.trim().length > 0)
    .map((item) => ({
      label: item.label.trim(),
      quantity: Math.max(0.01, Number(item.quantity) || 1),
      unitCost: Math.max(0, Number(item.unitCost) || 0),
    }));
}

/** Classroom-style expense list: add as many rows as the council spent on. */
export const LiquidationItemsEditor: React.FC<{
  items: DraftItem[];
  onChange: (next: DraftItem[]) => void;
  disabled?: boolean;
}> = ({ items, onChange, disabled }) => {
  const update = (key: string, patch: Partial<DraftItem>) => {
    onChange(items.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };
  const remove = (key: string) => {
    const next = items.filter((item) => item.key !== key);
    onChange(next.length > 0 ? next : [newDraftItem()]);
  };
  const total = draftTotal(items);

  return (
    <div className="flex flex-col gap-3">
      <div className="hidden gap-2 text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1] sm:grid sm:grid-cols-[minmax(0,1fr)_72px_110px_96px_32px]">
        <span>Item spent on</span>
        <span>Qty</span>
        <span>Unit cost</span>
        <span className="text-right">Subtotal</span>
        <span />
      </div>

      <ul className="flex flex-col gap-2">
        {items.map((item, index) => (
          <li
            key={item.key}
            className="grid grid-cols-2 gap-2 rounded-[10px] bg-[#FAFAF7] p-2.5 hairline-border sm:grid-cols-[minmax(0,1fr)_72px_110px_96px_32px] sm:items-center sm:bg-transparent sm:p-0 sm:border-0"
          >
            <label className="col-span-2 block sm:col-span-1">
              <span className="mb-1 block text-[10px] font-semibold text-[#7D8EA1] sm:hidden">
                Item spent on
              </span>
              <input
                value={item.label}
                onChange={(event) => update(item.key, { label: event.target.value })}
                disabled={disabled}
                maxLength={160}
                className={inputClass}
                placeholder={index === 0 ? "e.g. Tarpaulin printing" : "e.g. Snacks for volunteers"}
                aria-label={`Expense ${index + 1} description`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold text-[#7D8EA1] sm:hidden">Qty</span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={item.quantity}
                onChange={(event) => update(item.key, { quantity: event.target.value })}
                disabled={disabled}
                className={inputClass}
                aria-label={`Expense ${index + 1} quantity`}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold text-[#7D8EA1] sm:hidden">
                Unit cost
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={item.unitCost}
                onChange={(event) => update(item.key, { unitCost: event.target.value })}
                disabled={disabled}
                className={inputClass}
                placeholder="0.00"
                aria-label={`Expense ${index + 1} unit cost`}
              />
            </label>
            <span className="col-span-2 flex items-center justify-between text-[12px] font-semibold tabular-nums text-[#0D2135] sm:col-span-1 sm:block sm:text-right">
              <span className="text-[10px] font-normal text-[#7D8EA1] sm:hidden">Subtotal</span>
              {money(draftSubtotal(item))}
            </span>
            <span className="col-span-2 flex justify-end sm:col-span-1">
              <button
                type="button"
                onClick={() => remove(item.key)}
                disabled={disabled}
                title="Remove this expense"
                aria-label={`Remove expense ${index + 1}`}
                className="rounded-[6px] p-1.5 text-[#A64545] hover:bg-[#FBEAEA] disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(22,50,79,0.08)] pt-3">
        <button
          type="button"
          onClick={() => onChange([...items, newDraftItem()])}
          disabled={disabled}
          className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#16324F] hairline-border hover:bg-[#F4F2EA] disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" /> Add expense
        </button>
        <p className="text-[12px] font-semibold text-[#0D2135]">
          Total to liquidate{" "}
          <span className="ml-1 tabular-nums text-[15px] text-[#16324F]">{money(total)}</span>
        </p>
      </div>
    </div>
  );
};

/** Read-only view once the council turned the report in. */
export const LiquidationItemsTable: React.FC<{
  items?: LiquidationItem[];
  total?: number;
  emptyLabel?: string;
}> = ({ items, total, emptyLabel = "No itemized expenses yet." }) => {
  if (!items || items.length === 0) {
    return (
      <p className="mt-3 rounded-[10px] bg-[#FAFAF7] px-3 py-3 text-[11px] text-[#7D8EA1] hairline-border">
        {emptyLabel}
      </p>
    );
  }
  const sum = Number(total ?? 0) || items.reduce((acc, item) => acc + Number(item.subtotal ?? 0), 0);
  return (
    <div className="mt-3 overflow-hidden rounded-[10px] hairline-border">
      <table className="w-full text-[12px]">
        <thead className="bg-[#FAFAF7] text-[10px] uppercase tracking-wide text-[#7D8EA1]">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Item spent on</th>
            <th className="px-2 py-2 text-right font-semibold">Qty</th>
            <th className="px-2 py-2 text-right font-semibold">Unit cost</th>
            <th className="px-3 py-2 text-right font-semibold">Subtotal</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[rgba(22,50,79,0.06)]">
          {items.map((item, index) => (
            <tr key={item.id ?? `${item.label}-${index}`} className="text-[#0D2135]">
              <td className="px-3 py-2">
                <span className="flex items-start gap-1.5">
                  <Receipt className="mt-0.5 h-3 w-3 shrink-0 text-[#A8822F]" />
                  <span className="min-w-0 break-words">{item.label}</span>
                </span>
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{Number(item.quantity ?? 0)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{money(item.unitCost)}</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(item.subtotal)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-[#F4F7FA]">
          <tr>
            <td colSpan={3} className="px-3 py-2 text-right text-[11px] font-semibold text-[#4A6580]">
              Total
            </td>
            <td className="px-3 py-2 text-right text-[13px] font-bold tabular-nums text-[#16324F]">
              {money(sum)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};
