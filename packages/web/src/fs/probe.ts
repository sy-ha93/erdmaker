/** Whether the opened folder is there and readable (FR-02 "루트의 생사"). */
export type RootState = 'alive' | 'missing' | 'denied';

/**
 * Tells a removed opened folder from a living one, which the adapter cannot:
 * its `list('')` is `[]` for both. Read access not granted is `denied`; then
 * the first step of a listing says `missing` (`NotFoundError`) or `denied`
 * (`NotAllowedError`), and anything else is `alive`. A missing folder below
 * a living one does not concern it.
 */
export async function probeRoot(
  root: FileSystemDirectoryHandle,
): Promise<RootState> {
  if ((await root.queryPermission({ mode: 'read' })) !== 'granted') {
    return 'denied';
  }
  try {
    const listing = root.entries();
    await listing.next();
    // Only the first step is wanted: close the listing instead of leaving it open.
    await listing.return?.(undefined);
    return 'alive';
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      return 'missing';
    }
    if (error instanceof DOMException && error.name === 'NotAllowedError') {
      return 'denied';
    }
    return 'alive';
  }
}
