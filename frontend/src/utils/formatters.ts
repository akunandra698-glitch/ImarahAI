/**
 * Replaces all underscores (_) with spaces so enum/code labels render cleanly in the UI.
 */
export function formatEnumLabel(text?: string | null, fallback = ''): string {
  if (text === null || text === undefined) return fallback;
  const str = String(text).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return str || fallback;
}
