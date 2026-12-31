// Pure and import-free, so the order a reorder sends can be tested on its own (reorderSet.test.ts).

/**
 * `list` with the members of `ids` rearranged into that order, everything else untouched.
 *
 * The slots the set occupies are refilled front to back rather than the set being lifted out
 * and reinserted: the category store is one flat list holding both kinds and both levels, and
 * only ever one sibling set is being reordered. Refilling in place leaves every other row —
 * another parent's children, the other kind — exactly where it was.
 */
export const applyOrder = <T extends { _id: string }>(list: T[], ids: string[]): T[] => {
  const moving = new Set(ids);
  const inOrder = ids
    .map((id) => list.find((item) => item._id === id))
    .filter((item): item is T => item !== undefined);

  // An id that isn't in the list would leave a hole. Nothing rather than a broken list.
  if (inOrder.length !== list.filter((item) => moving.has(item._id)).length) return list;

  let next = 0;
  return list.map((item) => (moving.has(item._id) ? inOrder[next++] : item));
};

/**
 * The ids a reorder sends: the whole list the server ranks, with `ids` (the rows the screen
 * showed, in their new order) refilling their own slots. A row in its Undo window is hidden on
 * screen but still live on the server, so it goes in the slot it held (gaps row 323). An id the
 * list doesn't hold is sent as given, for the server to refuse.
 */
export const wholeOrder = <T extends { _id: string }>(list: T[], ids: string[]): string[] => {
  const held = new Set(list.map((row) => row._id));
  if (!ids.every((id) => held.has(id))) return ids;
  return applyOrder(list, ids).map((row) => row._id);
};

type CategoryRow = { _id: string; parent?: string | null; kind: string };

/**
 * `wholeOrder` for categories, where the server ranks one sibling set: a kind's top level, or
 * one parent's children. While a parent is in its Undo window its children show at top level,
 * so a top-level drag carries them too; they belong to the hidden parent's set and are left out.
 */
export const categorySetOrder = (list: CategoryRow[], ids: string[], hidden: ReadonlySet<string>): string[] => {
  const byId = new Map(list.map((row) => [row._id, row]));
  const rows = ids.map((id) => byId.get(id));
  if (!rows.length || rows.some((row) => !row)) return ids;
  const shown = rows as CategoryRow[];
  const anchor = shown.find((row) => !row.parent || !hidden.has(row.parent)) ?? shown[0];
  const inSet = (row: CategoryRow) => row.kind === anchor.kind && (row.parent ?? null) === (anchor.parent ?? null);
  return wholeOrder(list.filter(inSet), shown.filter(inSet).map((row) => row._id));
};
