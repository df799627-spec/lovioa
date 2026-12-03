import React from 'react';
import { createPortal } from 'react-dom';

interface PreviewHeaderPortalProps {
  target?: Element | null;
  children: React.ReactNode;
}

const PreviewHeaderPortal: React.FC<PreviewHeaderPortalProps> = ({ target, children }) => {
  if (!target) return <>{children}</>;
  return createPortal(
    <div className="preview-header-portal">{children}</div>,
    target,
  );
};

export default PreviewHeaderPortal;
