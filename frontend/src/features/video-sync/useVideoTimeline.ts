import { useCallback, useEffect, useRef, useState } from "react";
import type { VideoMode } from "@/shared/api/contracts";

interface UseVideoTimelineOptions {
  currentTime: number;
  durationSeconds: number;
  onTimeChange: (seconds: number) => void;
}

export function useVideoTimeline({
  currentTime,
  durationSeconds,
  onTimeChange,
}: UseVideoTimelineOptions) {
  const [videoMode, setVideoMode] = useState<VideoMode>("processed");
  const videoRef = useRef<HTMLVideoElement>(null);
  const currentTimeRef = useRef(currentTime);
  const sourceChangingRef = useRef(false);
  const resumePlaybackRef = useRef(false);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  const seekTo = useCallback(
    (timeSeconds: number, autoPlay = true) => {
      const clamped = Math.max(0, Math.min(timeSeconds, durationSeconds));
      currentTimeRef.current = clamped;
      onTimeChange(clamped);
      const video = videoRef.current;
      if (!video) return;
      video.currentTime = clamped;
      if (autoPlay) {
        void video.play().catch(() => undefined);
      }
    },
    [durationSeconds, onTimeChange]
  );

  const switchMode = useCallback((mode: VideoMode) => {
    if (mode === videoMode) return;
    const video = videoRef.current;
    if (video) {
      currentTimeRef.current = video.currentTime;
      resumePlaybackRef.current = !video.paused;
    }
    sourceChangingRef.current = true;
    setVideoMode(mode);
  }, [videoMode]);

  const handleLoadedMetadata = useCallback(
    (video: HTMLVideoElement) => {
      const maxDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationSeconds;
      const restored = Math.min(currentTimeRef.current, maxDuration);
      video.currentTime = restored;
      currentTimeRef.current = restored;
      onTimeChange(restored);
      sourceChangingRef.current = false;
      if (resumePlaybackRef.current) {
        resumePlaybackRef.current = false;
        void video.play().catch(() => undefined);
      }
    },
    [durationSeconds, onTimeChange]
  );

  const handleTimeSync = useCallback(
    (videoTime: number) => {
      if (sourceChangingRef.current) return;
      currentTimeRef.current = videoTime;
      onTimeChange(videoTime);
    },
    [onTimeChange]
  );

  return {
    videoRef,
    videoMode,
    switchMode,
    seekTo,
    handleLoadedMetadata,
    handleTimeSync,
  };
}
