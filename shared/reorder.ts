export type DropPosition = 'before' | 'after';

export function reorderArray<T>(
  list: readonly T[],
  fromIndex: number,
  toIndex: number,
  position: DropPosition,
): T[] {
  if (fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length) {
    return [...list];
  }
  const insertAt = position === 'before' ? toIndex : toIndex + 1;
  if (insertAt === fromIndex || insertAt === fromIndex + 1) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  const adjustedIndex = fromIndex < insertAt ? insertAt - 1 : insertAt;
  next.splice(adjustedIndex, 0, moved);
  return next;
}
