/**
 * Let React Flow paint a graph mutation before starting expensive network work.
 */
export function yieldToCanvasPaint(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    if (typeof window.requestAnimationFrame !== 'function') {
      window.setTimeout(resolve, 0);
      return;
    }
    window.requestAnimationFrame(() => {
      window.setTimeout(resolve, 0);
    });
  });
}
