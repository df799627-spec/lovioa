import { describe, expect, it } from 'vitest';
import { computeFloatingLayout } from './floatingPosition';

describe('floating canvas controls', () => {
  it('keeps the toolbar and quick input inside the viewport', () => {
    const layout = computeFloatingLayout(
      { x: 240, top: 8, bottom: 42 },
      360,
    );

    expect(layout.toolbarPos).toEqual({ x: 240, y: 16 });
    expect(layout.quickInputPos).toEqual({ x: 240, y: 54 });
  });

  it('uses stable defaults for incomplete anchor measurements', () => {
    const layout = computeFloatingLayout(
      { x: Number.NaN, top: Number.NaN, bottom: Number.NaN },
      Number.NaN,
    );

    expect(layout.toolbarPos.x).toBe(0);
    expect(layout.toolbarPos.y).toBeGreaterThanOrEqual(12);
    expect(layout.quickInputPos.y).toBeGreaterThanOrEqual(12);
  });

  it('puts the toolbar below when the composer must move above the node', () => {
    const layout = computeFloatingLayout(
      { x: 240, top: 520, bottom: 680 },
      720,
    );

    expect(layout.quickInputPos.y).toBeLessThan(520);
    expect(layout.toolbarPos.y).toBeGreaterThanOrEqual(
      layout.quickInputPos.y + 280 + 12,
    );
  });
});
