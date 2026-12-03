import { useState } from 'react';
import { UserRound } from 'lucide-react';
import './Avatar.css';

function hashValue(value) {
  return String(value || '')
    .split('')
    .reduce((hash, character) => ((hash << 5) - hash) + character.charCodeAt(0), 0);
}

export default function Avatar({
  src = '',
  alt = '',
  name = '',
  seed = '',
  className = '',
  iconSize = 16,
}) {
  const [failedSrc, setFailedSrc] = useState('');
  const variant = Math.abs(hashValue(seed || name || alt)) % 5 + 1;
  const fallbackLabel = alt || name || 'Avatar';
  const failed = !src || failedSrc === src;

  if (!src || failed) {
    return (
      <span
        className={`avatar-fallback avatar-fallback--${variant} ${className}`.trim()}
        role="img"
        aria-label={fallbackLabel}
      >
        <UserRound size={iconSize} strokeWidth={1.8} aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      onError={() => setFailedSrc(src)}
    />
  );
}
