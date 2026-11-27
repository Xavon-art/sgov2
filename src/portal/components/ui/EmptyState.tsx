import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center">
      <div className="w-10 h-10 rounded-full bg-[#F4F2EA] text-[#4A6580] flex items-center justify-center mb-3">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="text-[15px] font-semibold text-[#0D2135]">{title}</h3>
      <p className="text-[13px] text-[#4A6580] mt-1 max-w-md">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
