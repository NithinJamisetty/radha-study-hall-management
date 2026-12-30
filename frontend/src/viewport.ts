/**
 * Visual-viewport height for the iOS keyboard layout.
 * iOS Safari can report a tiny/garbage visualViewport.height while the
 * keyboard animates; clamping keeps the chat container from collapsing
 * to a blank strip. Never below 300px, never above the layout viewport.
 */
export function clampVisualViewportHeight(
  visualHeight: number | null | undefined,
  innerHeight: number,
): number {
  const inner = Number.isFinite(innerHeight) && innerHeight > 0 ? innerHeight : 0;
  const visual = Number(visualHeight);
  if (!Number.isFinite(visual) || visual < 300) return inner;
  return Math.min(Math.max(visual, 300), inner || visual);
}
