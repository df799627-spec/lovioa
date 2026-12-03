export type FloatingAnchor = {
  x: number;
  top: number;
  bottom: number;
};

export type FloatingPosition = {
  x: number;
  y: number;
};

export type FloatingLayout = {
  toolbarPos: FloatingPosition;
  quickInputPos: FloatingPosition;
};

export const FLOATING_TOOLBAR_HEIGHT = 36;
export const FLOATING_TOOLBAR_GAP = 12;
export const QUICK_PROMPT_HEIGHT = 280;
export const QUICK_PROMPT_GAP = 12;
export const FLOATING_VIEWPORT_MARGIN = 16;

export function getCanvasFloatingLeftInset(): number {
  if (typeof document === 'undefined') return FLOATING_VIEWPORT_MARGIN;
  const leftPanel = document.querySelector<HTMLElement>('.canvas-workspace-page__left-panel');
  const panelRight = leftPanel?.getBoundingClientRect().right;
  return Number.isFinite(panelRight)
    ? Math.max(FLOATING_VIEWPORT_MARGIN, panelRight + FLOATING_TOOLBAR_GAP)
    : FLOATING_VIEWPORT_MARGIN;
}

export function clampCanvasFloatingX(
  anchorX: number,
  toolbarWidth: number,
  viewportWidth: number,
  leftInset = getCanvasFloatingLeftInset(),
): number {
  const width = Math.min(
    toolbarWidth,
    Math.max(0, viewportWidth - FLOATING_VIEWPORT_MARGIN * 2),
  );
  const x = Number.isFinite(anchorX) ? anchorX : leftInset;
  const maxLeft = Math.max(leftInset, viewportWidth - FLOATING_VIEWPORT_MARGIN - width);
  return Math.min(
    maxLeft,
    Math.max(leftInset, x - width / 2),
  );
}

export function computeFloatingLayout(anchor: FloatingAnchor, viewportHeight: number): FloatingLayout {
  const x = Number.isFinite(anchor.x) ? anchor.x : 0;
  const top = Number.isFinite(anchor.top) ? anchor.top : 0;
  const bottom = Number.isFinite(anchor.bottom) ? anchor.bottom : top;
  const height = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 768;
  const viewportMargin =
    Number.isFinite(anchor.top) && Number.isFinite(anchor.bottom)
      ? FLOATING_VIEWPORT_MARGIN
      : FLOATING_TOOLBAR_GAP;
  const toolbarAbove = top - FLOATING_TOOLBAR_GAP - FLOATING_TOOLBAR_HEIGHT;
  const toolbarBelow = bottom + FLOATING_TOOLBAR_GAP;
  const toolbarMaxY = Math.max(viewportMargin, height - viewportMargin - FLOATING_TOOLBAR_HEIGHT);

  const quickBelow = bottom + QUICK_PROMPT_GAP;
  const quickAbove = top - QUICK_PROMPT_GAP - QUICK_PROMPT_HEIGHT;
  const quickMaxY = Math.max(viewportMargin, height - viewportMargin - QUICK_PROMPT_HEIGHT);
  const quickBelowFits = quickBelow + QUICK_PROMPT_HEIGHT <= height - viewportMargin;
  const quickY = Math.min(
    quickMaxY,
    Math.max(
      viewportMargin,
      quickBelowFits ? quickBelow : quickAbove,
    ),
  );

  // The composer is the primary interaction surface. Keep the node action
  // toolbar on the opposite side so it cannot cover the prompt controls.
  const toolbarPreferredY = quickBelowFits ? toolbarAbove : toolbarBelow;
  return {
    toolbarPos: {
      x,
      y: Math.min(
        toolbarMaxY,
        Math.max(viewportMargin, toolbarPreferredY),
      ),
    },
    quickInputPos: { x, y: quickY },
  };
}
