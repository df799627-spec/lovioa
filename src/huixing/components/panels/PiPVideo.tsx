import React, { useState } from "react";

interface PiPVideoProps {
  src?: string;
}

/**
 * PiPVideo — floating circular video PiP positioned at bottom-right.
 * Renders a <video> element when src is provided.
 * Click toggles between paused preview and play overlay.
 */
const PiPVideo: React.FC<PiPVideoProps> = ({ src }) => {
  const [showVideo, setShowVideo] = useState(false);
  const videoRef = React.useRef<HTMLVideoElement>(null);

  const hasSrc = !!src;

  const handleToggle = () => {
    if (!hasSrc) return;
    if (showVideo) {
      // Clicking again pauses/resumes the video via the video element's own controls
      // If we want to toggle visibility, we just close it
      setShowVideo(false);
      if (videoRef.current) {
        videoRef.current.pause();
      }
    } else {
      setShowVideo(true);
    }
  };

  return (
    <div
      className="absolute bottom-7 w-36 h-36 rounded-[var(--r-full)] border-3 border-[var(--color-accent)] bg-[var(--color-bg-secondary)] flex items-center justify-center overflow-hidden cursor-pointer shadow-lg z-50"
      style={{ right: 'calc(460px + 28px)' }}
    >
      {showVideo && hasSrc ? (
        <video
          ref={videoRef}
          src={src}
          controls
          autoPlay
          className="w-full h-full object-cover"
          onClick={(e) => e.stopPropagation()}
        />
      ) : hasSrc ? (
        /* Thumbnail / placeholder when video exists but preview is closed */
        <div
          className="w-full h-full flex items-center justify-center cursor-pointer"
          onClick={handleToggle}
        >
          <div className="w-10 h-10 bg-[var(--color-media-control-bg)] rounded-[var(--r-full)] flex items-center justify-center">
            <svg
              className="w-5 h-5 text-[var(--color-accent)] ml-0.5"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default PiPVideo;
