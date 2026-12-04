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
  const onTimeChangeRef = useRef(onTimeChange);
  const sourceChangingRef = useRef(false);
  const resumePlaybackRef = useRef(false);

  useEffect(() => {
    onTimeChangeRef.current = onTimeChange;
  }, [onTimeChange]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
    const video = videoRef.current;
    if (!video || sourceChangingRef.current || video.readyState < 1) return;
    const clamped = Math.max(0, Math.min(currentTime, durationSeconds));
    if (Math.abs(video.currentTime - clamped) > 0.75) {
      video.currentTime = clamped;
    }
  }, [currentTime, durationSeconds]);

  const seekTo = useCallback(
    (timeSeconds: number, autoPlay = true) => {
      const clamped = Math.max(0, Math.min(timeSeconds, durationSeconds));
      currentTimeRef.current = clamped;
      onTimeChangeRef.current(clamped);
      const video = videoRef.current;
      if (!video) return;
      if (video.readyState >= 1) {
        video.currentTime = clamped;
      }
      if (autoPlay) {
        void video.play().catch(() => undefined);
      }
    },
    [durationSeconds]
  );

  const switchMode = useCallback(
    (mode: VideoMode) => {
      if (mode === videoMode) return;
      const video = videoRef.current;
      if (video && video.readyState >= 1) {
        currentTimeRef.current = video.currentTime;
        resumePlaybackRef.current = !video.paused;
      }
      sourceChangingRef.current = true;
      setVideoMode(mode);
    },
    [videoMode]
  );

  const handleLoadedMetadata = useCallback(
    (video: HTMLVideoElement) => {
      const maxDuration =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationSeconds;
      const restored = Math.max(0, Math.min(currentTimeRef.current, maxDuration));
      video.currentTime = restored;
      currentTimeRef.current = restored;
      onTimeChangeRef.current(restored);
      sourceChangingRef.current = false;
      if (resumePlaybackRef.current) {
        resumePlaybackRef.current = false;
        void video.play().catch(() => undefined);
      }
    },
    [durationSeconds]
  );

  const handleTimeSync = useCallback((videoTime: number) => {
    if (sourceChangingRef.current) return;
    currentTimeRef.current = videoTime;
    onTimeChangeRef.current(videoTime);
  }, []);

  return {
    videoRef,
    videoMode,
    switchMode,
    seekTo,
    handleLoadedMetadata,
    handleTimeSync,
  };
}
