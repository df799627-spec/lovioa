import React from 'react';
import type { LinkCardData } from './linkCards';

interface LinkCardProps {
  data: LinkCardData;
  onOpen?: () => void;
}

export default function LinkCard({ data, onOpen }: LinkCardProps) {
  const isInteractive = Boolean(data.href);
  const previewHref = data.panel ? `#preview-${data.panel}` : data.href || '#';

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!data.panel) return;
    event.preventDefault();
    onOpen?.();
  };

  const content = (
    <>
      <span className="chat-link-card__title">{data.title}</span>
      {(data.source || data.description || data.meta) && (
        <span className="chat-link-card__details">
          {(data.source || data.description) && (
            <span className="chat-link-card__source">
              {data.source || data.description}
            </span>
          )}
          {data.meta && <span className="chat-link-card__meta">{data.meta}</span>}
        </span>
      )}
    </>
  );

  if (!isInteractive) {
    return <span className="chat-link-card chat-link-card--static">{content}</span>;
  }

  return (
    <a
      className="chat-link-card"
      href={previewHref}
      onClick={handleClick}
      {...(data.external ? { target: '_blank', rel: 'noreferrer' } : {})}
    >
      {content}
    </a>
  );
}
