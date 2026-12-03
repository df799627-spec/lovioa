import { useEffect, useRef, useState } from 'react';

/**
 * Delay media element creation until the node is near the browser viewport.
 * Once a source has been mounted, keep it mounted across selection changes so
 * switching focus does not restart decoding or playback.
 */
export function useCanvasMediaVisibility(sourceKey: string | undefined, selected: boolean) {
  const hostRef = useRef<HTMLDivElement>(null);
  const visibilityRef = useRef({
    sourceKey: sourceKey ?? '',
    visible: !sourceKey || selected,
  });
  const [visible, setVisible] = useState(visibilityRef.current.visible);

  useEffect(() => {
    const nextSourceKey = sourceKey ?? '';
    if (visibilityRef.current.sourceKey !== nextSourceKey) {
      visibilityRef.current = {
        sourceKey: nextSourceKey,
        visible: !nextSourceKey || selected,
      };
      setVisible(visibilityRef.current.visible);
    }

    if (!nextSourceKey || selected || visibilityRef.current.visible) {
      visibilityRef.current.visible = true;
      setVisible(true);
      return;
    }

    const element = hostRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      visibilityRef.current.visible = true;
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        visibilityRef.current.visible = true;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: '320px', threshold: 0.01 },
    );
    observer.observe(element);

    return () => observer.disconnect();
  }, [selected, sourceKey]);

  return { hostRef, visible };
}
