/**
 * Unified helper that checks whether `selectedShotId` matches a shot selection
 * expressed in any of the shapes used across node components.
 *
 * Supported call signatures (all handled by this single function):
 *
 *   1. (selectedShotId, shotIds?: string[])             – ShotContainer
 *   2. (selectedShotId, shotId?: string, shotIds?: string[]) – ShotContainer
 *   3. (selectedShotId, data: { shotId?: unknown; shotIds?: unknown }) – TextNode
 *
 * Logic:
 *  - Returns `false` when `selectedShotId` is null / undefined / empty.
 *  - If `shotIds` is a non-empty array and includes `selectedShotId` → true.
 *  - If `shotId` is a truthy string and equals `selectedShotId` → true.
 *  - If the second argument is an object (data shape), its `shotId` and
 *    `shotIds` fields are extracted and checked the same way.
 */
export function matchesShotSelection(
  selectedShotId: string | null | undefined,
  shotIdOrIds?: string | string[] | { shotId?: unknown; shotIds?: unknown },
  shotIds?: string[],
): boolean {
  if (!selectedShotId) return false;

  // ---------- signature 3: (selectedShotId, data) ----------
  if (
    shotIdOrIds !== null &&
    shotIdOrIds !== undefined &&
    typeof shotIdOrIds === 'object' &&
    !Array.isArray(shotIdOrIds)
  ) {
    const data = shotIdOrIds;
    const dataShotId =
      typeof data.shotId === 'string'
        ? data.shotId
        : String(data.shotId ?? '');
    const dataShotIds: string[] = Array.isArray(data.shotIds)
      ? (data.shotIds as string[])
      : [];

    return (
      (!!dataShotId && dataShotId === selectedShotId) ||
      dataShotIds.includes(selectedShotId)
    );
  }

  // ---------- extract shotId from signature 2's first param ----------
  const shotId = typeof shotIdOrIds === 'string' ? shotIdOrIds : undefined;

  // ---------- signature 1/2: shotId + shotIds checks ----------
  if (shotId && selectedShotId === shotId) return true;
  if (Array.isArray(shotIds) && shotIds.includes(selectedShotId)) return true;

  return false;
}
