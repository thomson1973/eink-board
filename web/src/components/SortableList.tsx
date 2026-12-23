import { GripVertical } from 'lucide-react';
import { type DragEvent, type ReactNode, useCallback, useRef, useState } from 'react';
import { type DropPosition, reorderArray } from '../../../shared/reorder';

export type { DropPosition };
export { reorderArray };

// 模組層級追蹤目前拖曳中的清單與索引，避免巢狀清單（如採買分區 vs 品項）彼此干擾
let activeDrag: { scopeId: string; fromIndex: number } | null = null;

export interface SortableListController {
  draggingIndex: number | null;
  canDrag: boolean;
  getDropIndicator: (index: number) => DropPosition | null;
  startDrag: (index: number, e: DragEvent<HTMLElement>, rowEl: HTMLElement | null) => void;
  endDrag: (e?: DragEvent<HTMLElement>) => void;
  handleDragOver: (index: number, e: DragEvent<HTMLElement>) => void;
  handleDragLeave: (index: number, e: DragEvent<HTMLElement>) => void;
  handleDrop: (index: number, e: DragEvent<HTMLElement>) => void;
  moveByKeyboard: (index: number, delta: -1 | 1) => void;
}

export function useSortableList<T>(
  scopeId: string,
  items: readonly T[],
  onReorder: (next: T[]) => void,
): SortableListController {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; position: DropPosition } | null>(
    null,
  );

  const canDrag = items.length > 1;

  const startDrag = useCallback(
    (index: number, e: DragEvent<HTMLElement>, rowEl: HTMLElement | null) => {
      if (items.length <= 1) {
        e.preventDefault();
        return;
      }
      e.stopPropagation();
      activeDrag = { scopeId, fromIndex: index };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `${scopeId}:${index}`);
      if (rowEl && typeof e.dataTransfer.setDragImage === 'function') {
        const rect = rowEl.getBoundingClientRect();
        e.dataTransfer.setDragImage(rowEl, Math.min(24, rect.width / 4), Math.min(22, rect.height / 2));
      }
      setDraggingIndex(index);
      setDropTarget(null);
    },
    [items.length, scopeId],
  );

  const endDrag = useCallback(
    (e?: DragEvent<HTMLElement>) => {
      e?.stopPropagation();
      if (activeDrag?.scopeId === scopeId) {
        activeDrag = null;
      }
      setDraggingIndex(null);
      setDropTarget(null);
    },
    [scopeId],
  );

  const handleDragOver = useCallback(
    (index: number, e: DragEvent<HTMLElement>) => {
      if (!activeDrag || activeDrag.scopeId !== scopeId) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';

      const rect = e.currentTarget.getBoundingClientRect();
      const position: DropPosition = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

      setDropTarget((prev) =>
        prev && prev.index === index && prev.position === position ? prev : { index, position },
      );
    },
    [scopeId],
  );

  const handleDragLeave = useCallback(
    (index: number, e: DragEvent<HTMLElement>) => {
      if (!activeDrag || activeDrag.scopeId !== scopeId) return;
      const related = e.relatedTarget as Node | null;
      if (related && e.currentTarget.contains(related)) return;
      setDropTarget((prev) => (prev?.index === index ? null : prev));
    },
    [scopeId],
  );

  const handleDrop = useCallback(
    (index: number, e: DragEvent<HTMLElement>) => {
      if (!activeDrag || activeDrag.scopeId !== scopeId) return;
      e.preventDefault();
      e.stopPropagation();

      const fromIndex = activeDrag.fromIndex;
      const rect = e.currentTarget.getBoundingClientRect();
      const position: DropPosition = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

      activeDrag = null;
      setDraggingIndex(null);
      setDropTarget(null);

      const next = reorderArray(items, fromIndex, index, position);
      const changed = next.some((item, idx) => item !== items[idx]);
      if (changed) {
        onReorder(next);
      }
    },
    [items, onReorder, scopeId],
  );

  const moveByKeyboard = useCallback(
    (index: number, delta: -1 | 1) => {
      const target = index + delta;
      if (target < 0 || target >= items.length) return;
      const next = [...items];
      [next[index], next[target]] = [next[target], next[index]];
      onReorder(next);
    },
    [items, onReorder],
  );

  const getDropIndicator = useCallback(
    (index: number): DropPosition | null => {
      if (!dropTarget || dropTarget.index !== index || draggingIndex === null) return null;
      const { position } = dropTarget;
      if (index === draggingIndex) return null;
      if (position === 'after' && index === draggingIndex - 1) return null;
      if (position === 'before' && index === draggingIndex + 1) return null;
      return position;
    },
    [draggingIndex, dropTarget],
  );

  return {
    draggingIndex,
    canDrag,
    getDropIndicator,
    startDrag,
    endDrag,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    moveByKeyboard,
  };
}

interface SortableItemProps {
  controller: SortableListController;
  index: number;
  className?: string;
  children: (dragHandle: ReactNode) => ReactNode;
}

export function SortableItem({ controller, index, className = '', children }: SortableItemProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const isDragging = controller.draggingIndex === index;
  const indicator = controller.getDropIndicator(index);

  const dragHandle = (
    <button
      type="button"
      draggable={controller.canDrag}
      onDragStart={(e) => controller.startDrag(index, e, rowRef.current)}
      onDragEnd={controller.endDrag}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          controller.moveByKeyboard(index, -1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          controller.moveByKeyboard(index, 1);
        }
      }}
      disabled={!controller.canDrag}
      aria-label="拖曳調整順序"
      title={controller.canDrag ? '按住拖曳調整順序（或聚焦後按 ↑ / ↓ 鍵）' : '至少 2 筆以上可調整順序'}
      className="flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded text-[#A39D92] transition hover:bg-[#EFECE4] hover:text-[#141414] focus:bg-[#EFECE4] focus:text-[#141414] focus:outline-none active:cursor-grabbing disabled:cursor-default disabled:opacity-30"
    >
      <GripVertical className="h-3.5 w-3.5" />
    </button>
  );

  return (
    <div
      ref={rowRef}
      onDragOver={(e) => controller.handleDragOver(index, e)}
      onDragLeave={(e) => controller.handleDragLeave(index, e)}
      onDrop={(e) => controller.handleDrop(index, e)}
      className={`relative transition-opacity ${isDragging ? 'opacity-40' : ''} ${className}`}
    >
      {indicator === 'before' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-1 left-0 right-0 z-10 flex items-center"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-[#141414]" />
          <span className="h-0.5 flex-1 bg-[#141414]" />
        </div>
      )}
      {children(dragHandle)}
      {indicator === 'after' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1 left-0 right-0 z-10 flex items-center"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-[#141414]" />
          <span className="h-0.5 flex-1 bg-[#141414]" />
        </div>
      )}
    </div>
  );
}
