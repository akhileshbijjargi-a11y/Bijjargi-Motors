import { prisma } from "./prisma.js";

// Returns rootId plus every descendant location id (Stockyard -> Zone ->
// Row -> Slot), so scoping a verification session or a report to a Zone
// automatically includes every Slot beneath it.
export async function getDescendantLocationIds(rootId: string): Promise<string[]> {
  const all = await prisma.stockyardLocation.findMany({ select: { id: true, parentId: true } });
  const childrenByParent = new Map<string, string[]>();
  for (const loc of all) {
    if (!loc.parentId) continue;
    const list = childrenByParent.get(loc.parentId) ?? [];
    list.push(loc.id);
    childrenByParent.set(loc.parentId, list);
  }

  const result: string[] = [];
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift()!;
    result.push(id);
    queue.push(...(childrenByParent.get(id) ?? []));
  }
  return result;
}
