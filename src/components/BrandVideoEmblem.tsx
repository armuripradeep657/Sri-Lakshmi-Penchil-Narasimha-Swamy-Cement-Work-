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
 * Reliable, zero-error looping brand video emblem with instant static logo
 * rendering (zero black-frame flash on iOS/Android/offline) and smooth fade-in
 * once the looping brand video starts playing.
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
  const [videoReady, setVideoReady] = useState(false);

  useEffect(() => {
    setFailed(false);
    setVideoReady(false);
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
            // Silently ignore autoplay restrictions (e.g. iOS Low Power Mode); crisp logo remains visible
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
        loading="eager"
        decoding="async"
      />
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Instant official app logo underneath so loading never flashes black on Android/iOS */}
      <img
        src={fallbackImageSrc}
        alt={decorative ? '' : alt}
        aria-hidden={decorative ? true : undefined}
        referrerPolicy="no-referrer"
        className={`absolute inset-0 ${imageClassName || 'w-full h-full object-contain bg-white p-2'}`}
        loading="eager"
        decoding="async"
      />
      <video
        ref={videoRef}
        src={src}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        disablePictureInPicture
        controlsList="nodownload noplaybackrate noremoteplayback"
        aria-label={decorative ? undefined : alt}
        aria-hidden={decorative ? true : undefined}
        onPlaying={() => setVideoReady(true)}
        onCanPlay={() => setVideoReady(true)}
        onError={() => setFailed(true)}
        className={`relative z-10 transition-opacity duration-300 ${videoReady ? 'opacity-100' : 'opacity-0'} ${className}`}
      />
    </div>
  );
};
