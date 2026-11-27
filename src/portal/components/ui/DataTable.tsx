import React from 'react';
import { AlertCircle } from 'lucide-react';
import { EmptyState } from './EmptyState';
import type { LucideIcon } from 'lucide-react';

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'left' | 'center' | 'right';
  className?: string;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T extends { id: string }> {
  columns: ColumnDef<T>[];
  rows: T[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyIcon?: LucideIcon;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  selectable?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (id: string) => void;
  onToggleAll?: () => void;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  loading = false,
  error = null,
  onRetry,
  emptyIcon,
  emptyTitle = 'No records found',
  emptyDescription = 'Adjust your filters or create a new entry to populate this table.',
  emptyActionLabel,
  onEmptyAction,
  selectable = false,
  selectedIds = [],
  onToggleSelect,
  onToggleAll,
  onRowClick,
  rowClassName,
}: DataTableProps<T>) {
  if (error) {
    return (
      <div className="bg-white rounded-[16px] hairline-border p-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-[#A64545]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <div>
            <p className="text-[13px] font-semibold">Unable to load records</p>
            <p className="text-[12px] text-[#4A6580] mt-0.5">{error}</p>
          </div>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-medium hover:bg-[#EAE7DC] cursor-pointer"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="bg-white rounded-[16px] hairline-border p-4 space-y-3">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="h-10 bg-[#F4F2EA] rounded-[8px] animate-pulse" />
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="bg-white rounded-[16px] hairline-border">
        {emptyIcon ? (
          <EmptyState
            icon={emptyIcon}
            title={emptyTitle}
            description={emptyDescription}
            actionLabel={emptyActionLabel}
            onAction={onEmptyAction}
          />
        ) : (
          <div className="py-10 text-center text-[13px] text-[#7D8EA1]">{emptyTitle}</div>
        )}
      </div>
    );
  }

  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));

  return (
    <div className="bg-white rounded-[16px] hairline-border overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#F4F2EA]/80 text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
              {selectable && (
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all rows"
                    checked={allSelected}
                    onChange={() => onToggleAll?.()}
                    className="h-4 w-4 rounded border-[rgba(22,50,79,0.25)] accent-[#16324F] cursor-pointer"
                  />
                </th>
              )}
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`py-3 px-4 font-semibold ${
                    col.align === 'center'
                      ? 'text-center'
                      : col.align === 'right'
                      ? 'text-right'
                      : 'text-left'
                  } ${col.className || ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px] text-[#16324F]">
            {rows.map((row) => {
              const isSelected = selectedIds.includes(row.id);
              return (
                <tr
                  key={row.id}
                  onClick={() => onRowClick?.(row)}
                  className={`transition-colors ${
                    onRowClick ? 'cursor-pointer hover:bg-[#FAFAF7]' : 'hover:bg-[#FAFAF7]/70'
                  } ${isSelected ? 'bg-[#E7D3A1]/15' : ''} ${rowClassName?.(row) || ''}`}
                >
                  {selectable && (
                    <td
                      className="py-3 pl-4 pr-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select row ${row.id}`}
                        checked={isSelected}
                        onChange={() => onToggleSelect?.(row.id)}
                        className="h-4 w-4 rounded border-[rgba(22,50,79,0.25)] accent-[#16324F] cursor-pointer"
                      />
                    </td>
                  )}
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`py-3 px-4 ${
                        col.align === 'center'
                          ? 'text-center'
                          : col.align === 'right'
                          ? 'text-right'
                          : 'text-left'
                      } ${col.className || ''}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
