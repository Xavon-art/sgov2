import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Edit3,
  Hash,
  Minimize2,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { GovStructureNode } from '../../sourceDomain';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OF';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

// Photos that have already painted once stay in this set for the session, so a
// re-render or a remount shows them immediately instead of flashing initials.
const loadedPhotos = new Set<string>();

export const OfficerPhoto: React.FC<{
  docId?: string;
  name: string;
  sizeClass?: string;
}> = ({ docId, name, sizeClass = 'w-12 h-12' }) => {
  const [ready, setReady] = useState(() => Boolean(docId && loadedPhotos.has(docId)));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setReady(Boolean(docId && loadedPhotos.has(docId)));
  }, [docId]);

  if (!docId || failed) {
    return (
      <div
        className={`${sizeClass} rounded-[10px] bg-[#16324F] text-[#E7D3A1] flex items-center justify-center text-[13px] font-semibold shrink-0`}
      >
        {getInitials(name)}
      </div>
    );
  }

  // Served straight from the file endpoint so the browser can cache and paint it
  // without a fetch → blob round trip; initials show until the image is ready.
  return (
    <div
      className={`${sizeClass} relative rounded-[10px] overflow-hidden hairline-border bg-[#16324F] shrink-0`}
    >
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold text-[#E7D3A1]">
          {getInitials(name)}
        </div>
      )}
      <img
        src={`/api/documents/preview?id=${encodeURIComponent(docId)}`}
        alt={name || 'Officer portrait'}
        loading="eager"
        decoding="async"
        className={`w-full h-full object-cover transition-opacity duration-150 ${
          ready ? 'opacity-100' : 'opacity-0'
        }`}
        onLoad={(e) => {
          const img = e.currentTarget;
          // Guard against corrupted legacy files that return 200 but decode to 0x0.
          if (!img.naturalWidth || !img.naturalHeight) {
            setFailed(true);
            return;
          }
          loadedPhotos.add(docId);
          setReady(true);
        }}
        onError={() => setFailed(true)}
      />
    </div>
  );
};

interface OrgChartTreeProps {
  rootNode: GovStructureNode;
  editable?: boolean;
  onEditNode?: (node: GovStructureNode) => void;
  onAddChild?: (parentId: string) => void;
  onRemoveNode?: (nodeId: string) => void;
  /** Start in fit-to-frame mode (used by the read-only LSG preview). */
  fit?: boolean;
  /** Height of the fit-to-frame viewport in pixels. */
  fitHeight?: number;
}

export const OrgChartTree: React.FC<OrgChartTreeProps> = ({
  rootNode,
  editable = false,
  onEditNode,
  onAddChild,
  onRemoveNode,
  fit = false,
  fitHeight = 260,
}) => {
  const [zoom, setZoom] = useState<number | 'fit'>(fit ? 'fit' : 1);
  const [fitScale, setFitScale] = useState(0.5);
  const frameRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!fit) return;
    const measure = () => {
      const frame = frameRef.current;
      const content = contentRef.current;
      if (!frame || !content) return;
      const availableWidth = Math.max(1, frame.clientWidth - 48);
      const availableHeight = Math.max(1, fitHeight - 48);
      const scale = Math.min(
        1,
        availableWidth / Math.max(1, content.scrollWidth),
        availableHeight / Math.max(1, content.scrollHeight),
      );
      setFitScale(Math.max(0.3, Math.round(scale * 100) / 100));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (frameRef.current) observer.observe(frameRef.current);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [fit, fitHeight, rootNode]);

  const effectiveZoom = zoom === 'fit' ? fitScale : zoom;

  const countNodes = (node: GovStructureNode): number =>
    1 + node.children.reduce((acc, c) => acc + countNodes(c), 0);

  const renderBranch = (node: GovStructureNode, isRoot: boolean): React.ReactNode => {
    const hasChildren = node.children && node.children.length > 0;
    const incomplete =
      !node.name ||
      !node.courseYearSection ||
      !node.studentNumber ||
      !node.position ||
      !node.dateAppointed ||
      !node.termEndDate;

    return (
      <div key={node.id} className="flex flex-col items-center">
        {/* Officer Box ("Kahon") */}
        <div
          className={`w-[260px] rounded-[14px] bg-white transition-shadow ${
            incomplete && editable
              ? 'border border-[#B8693A]/60'
              : 'hairline-border'
          } p-3.5 text-left shadow-[0_1px_2px_rgba(13,33,53,0.04)]`}
        >
          <div className="flex items-start gap-3">
            <div className="relative">
              <OfficerPhoto docId={node.photoDocId} name={node.name} sizeClass="w-12 h-12" />
              {editable && onEditNode && (
                <button
                  type="button"
                  onClick={() => onEditNode(node)}
                  title="Update photo & box details"
                  className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#F4F2EA] hairline-border text-[#16324F] flex items-center justify-center hover:bg-[#E7D3A1] cursor-pointer"
                >
                  <Camera className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A8822F] truncate">
                {node.position || 'Position not set'}
              </p>
              <h4 className="text-[14px] font-semibold text-[#0D2135] leading-snug truncate mt-0.5">
                {node.name || 'Unnamed Officer'}
              </h4>
              <p className="text-[12px] font-medium text-[#16324F] mt-0.5 truncate">
                {node.courseYearSection || 'Course / Yr & Sec'}
              </p>
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[rgba(22,50,79,0.08)] space-y-1 text-[11px] text-[#4A6580]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[#7D8EA1]">
                <Hash className="w-3 h-3" />
                Student No.
              </span>
              <span className="font-mono font-medium text-[#0D2135] tabular-nums">
                {node.studentNumber || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[#7D8EA1]">
                <Calendar className="w-3 h-3" />
                Appointed
              </span>
              <span className="font-medium text-[#0D2135] tabular-nums">
                {node.dateAppointed || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[#7D8EA1]">
                <Calendar className="w-3 h-3" />
                Term Ends
              </span>
              <span className="font-medium text-[#0D2135] tabular-nums">
                {node.termEndDate || '—'}
              </span>
            </div>
          </div>

          {editable && (
            <div className="mt-3 pt-2.5 border-t border-[rgba(22,50,79,0.08)] flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => onAddChild?.(node.id)}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[11px] font-medium hover:bg-[#0D2135] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Branch</span>
              </button>
              <button
                type="button"
                onClick={() => onEditNode?.(node)}
                title="Edit officer box"
                className="p-1.5 rounded-[8px] bg-[#F4F2EA] text-[#16324F] hover:bg-[#E7D3A1]/50 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              {!isRoot && (
                <button
                  type="button"
                  onClick={() => onRemoveNode?.(node.id)}
                  title="Remove box & branch"
                  className="p-1.5 rounded-[8px] bg-[#FBEAEA] text-[#A64545] hover:bg-[#f5d5d5] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Connector & Child Branches */}
        {hasChildren && (
          <div className="flex flex-col items-center">
            {/* Vertical trunk down from parent */}
            <div className="w-px h-6 bg-[rgba(22,50,79,0.28)]" />
            <div className="flex items-start justify-center">
              {node.children.map((child, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === node.children.length - 1;
                const isSingle = node.children.length === 1;

                return (
                  <div key={child.id} className="relative flex flex-col items-center px-3 pt-6">
                    {/* Horizontal rail connecting siblings */}
                    {!isSingle && (
                      <>
                        {!isFirst && (
                          <div className="absolute top-0 left-0 right-1/2 h-px bg-[rgba(22,50,79,0.28)]" />
                        )}
                        {!isLast && (
                          <div className="absolute top-0 left-1/2 right-0 h-px bg-[rgba(22,50,79,0.28)]" />
                        )}
                      </>
                    )}
                    {/* Vertical drop into child box */}
                    <div className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-6 bg-[rgba(22,50,79,0.28)]" />
                    {renderBranch(child, false)}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-[12px] text-[#4A6580]">
          Total Officer Boxes:{' '}
          <span className="font-semibold text-[#0D2135] tabular-nums">
            {countNodes(rootNode)}
          </span>
        </div>
        <div className="inline-flex items-center gap-1 bg-[#F4F2EA] p-1 rounded-[8px]">
          {fit && (
            <button
              type="button"
              onClick={() => setZoom('fit')}
              title="Fit the whole structure in view"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer ${
                zoom === 'fit' ? 'bg-white text-[#0D2135] shadow-xs' : 'text-[#4A6580]'
              }`}
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Fit</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setZoom(0.85)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer ${
              zoom === 0.85 ? 'bg-white text-[#0D2135] shadow-xs' : 'text-[#4A6580]'
            }`}
          >
            <ZoomOut className="w-3.5 h-3.5" />
            <span>85%</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer ${
              zoom === 1 ? 'bg-white text-[#0D2135] shadow-xs' : 'text-[#4A6580]'
            }`}
          >
            <ZoomIn className="w-3.5 h-3.5" />
            <span>100%</span>
          </button>
        </div>
      </div>

      <div
        ref={frameRef}
        className={`w-full rounded-[14px] bg-[#F4F2EA]/65 hairline-border p-6 ${
          fit ? 'overflow-hidden' : 'overflow-x-auto'
        }`}
        style={fit ? { height: fitHeight } : undefined}
      >
        <div
          ref={contentRef}
          className="inline-flex min-w-full justify-center origin-top transition-transform"
          style={{ transform: `scale(${effectiveZoom})`, transformOrigin: 'top center' }}
        >
          {renderBranch(rootNode, true)}
        </div>
      </div>
    </div>
  );
};
