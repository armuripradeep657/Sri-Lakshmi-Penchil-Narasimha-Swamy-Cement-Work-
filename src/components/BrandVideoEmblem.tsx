import React, { useEffect, useRef, useState } from 'react';
import { DEFAULT_BRAND_VIDEO_URL, DEFAULT_BUSINESS_LOGO } from '../lib/seedData';

interface BrandVideoEmblemProps {
  src?: string;
  fallbackImageSrc?: string;
  alt?: string;
  className?: string;
  imageClassName?: string;
  decorative?: boolean;
}

/**
 * Reliable, zero-error looping brand video emblem with automatic silent-play
 * handling for mobile/desktop browsers and graceful fallback to the static logo.
 */
export const BrandVideoEmblem: React.FC<BrandVideoEmblemProps> = ({
  src = DEFAULT_BRAND_VIDEO_URL,
  fallbackImageSrc = DEFAULT_BUSINESS_LOGO,
  alt = 'Sri Lakshmi Penchil Narasimha Swamy Cement Work',
  className = 'w-full h-full object-cover',
  imageClassName,
  decorative = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || failed) return;

    video.defaultMuted = true;
    video.muted = true;
    video.playsInline = true;

    const tryPlay = () => {
      try {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Silently ignore autoplay restrictions (e.g. Low Power Mode); poster remains visible
          });
        }
      } catch {
        // Ignore synchronous playback errors
      }
    };

    tryPlay();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && video.paused) {
        tryPlay();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [src, failed]);

  if (failed) {
    return (
      <img
        src={fallbackImageSrc}
        alt={decorative ? '' : alt}
        aria-hidden={decorative ? true : undefined}
        referrerPolicy="no-referrer"
        className={imageClassName || className}
      />
    );
  }

  return (
    <video
      ref={videoRef}
      src={src}
      poster={fallbackImageSrc}
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
      disablePictureInPicture
      controlsList="nodownload noplaybackrate noremoteplayback"
      aria-label={decorative ? undefined : alt}
      aria-hidden={decorative ? true : undefined}
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
