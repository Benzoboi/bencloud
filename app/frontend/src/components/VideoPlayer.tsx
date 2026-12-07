"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { audioTrackLabel, formatTime, type FileSummary, type MediaTracks } from "@/lib/types";
import { downloadFile } from "./files/useEntryActions";
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  FullscreenEnterIcon,
  FullscreenExitIcon,
  PauseIcon,
  PlayIcon,
  SettingsIcon,
  SubtitlesIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
} from "./icons";

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const CONTROLS_HIDE_DELAY_MS = 2500;
const SEEK_STEP_SECONDS = 5;
const LONG_SEEK_STEP_SECONDS = 10;
const VOLUME_STEP = 0.1;
const PLAYBACK_POLL_INTERVAL_MS = 2000;

type SettingsPanel = "main" | "speed" | "audio" | "subtitles";

interface VideoPlayerProps {
  file: FileSummary;
}

/** Szövegbeviteli mezőben gépelés közben a lejátszó gyorsbillentyűi nem aktívak. */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  return target instanceof HTMLInputElement && target.type !== "range";
}

/**
 * Egyedi videólejátszó (9.14 alfejezet, a 11.6 alfejezetben továbbfejlesztve).
 *
 * A natív `<video controls>` nem ad felületet a hangsáv-váltáshoz, ezért a
 * lejátszó saját vezérlősávot és beállítás-menüt használ a
 * `MediaController.tracks`/`stream?audioTrack=` végpontokra építve. A
 * továbbfejlesztett változat a megszokott (YouTube-szerű) gyorsbillentyűket is
 * kezeli: Szóköz/K lejátszás, ←/→ és J/L tekerés, ↑/↓ hangerő, M némítás,
 * F teljes képernyő, C felirat.
 */
export function VideoPlayer({ file }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hideControlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsOpenRef = useRef(false);

  // `null`: még nem érkezett válasz a `/tracks` végpontról. Szándékosan NEM
  // "ready" az alapértelmezés: ha a lejátszó a valódi állapot ismerete előtt
  // nekilátna a streamelésnek, egy éppen előkészítés alatt álló fájlnál még a
  // böngészőkompatibilissé alakítás előtti (esetleg lejátszhatatlan) eredeti
  // tartalmat kapná — ez egyszer már valódi hibát okozott (13. fejezet,
  // "fejlesztés közben feltárt probléma").
  const [tracks, setTracks] = useState<MediaTracks | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [activeAudioIndex, setActiveAudioIndex] = useState(0);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState<SettingsPanel>("main");

  useEffect(() => {
    settingsOpenRef.current = settingsOpen;
  }, [settingsOpen]);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .request<MediaTracks>(`/media/${file.id}/tracks`)
      .then((data) => {
        if (!cancelled) setTracks(data);
      })
      .catch(() => {
        // Ha a sáv-lekérdezés meghiúsul, a lejátszó az alapértelmezett hangsávval, felirat nélkül működik tovább.
      });
    return () => {
      cancelled = true;
    };
  }, [file.id]);

  // Univerzális lejátszás (13. fejezet): amíg a szerver a fájlt
  // böngészőkompatibilis alakra hozza, a lejátszó ugyanazt a végpontot kérdezi
  // le ismét, néhány másodpercenként — dedikált állapot-végpont nélkül.
  useEffect(() => {
    if (tracks?.playback !== "processing") return;
    let cancelled = false;
    const interval = setInterval(() => {
      apiClient
        .request<MediaTracks>(`/media/${file.id}/tracks`)
        .then((data) => {
          if (!cancelled) setTracks(data);
        })
        .catch(() => {
          // Egy átmeneti hálózati hiba nem szakítja meg a pollozást — a következő intervallum újrapróbálja.
        });
    }, PLAYBACK_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [tracks?.playback, file.id]);

  const streamUrl = useMemo(() => {
    const path =
      activeAudioIndex > 0 ? `/media/${file.id}/stream?audioTrack=${activeAudioIndex}` : `/media/${file.id}/stream`;
    return apiClient.buildMediaUrl(path);
  }, [file.id, activeAudioIndex]);

  // Hangsáv-váltáskor a lejátszási pozíciót és -állapotot meg kell őrizni, mert a
  // `src` csere új médiaerőforrás-betöltést jelent.
  const handleAudioTrackChange = useCallback((audioIndex: number) => {
    const video = videoRef.current;
    if (!video) return;
    const resumeTime = video.currentTime;
    const wasPlaying = !video.paused;
    setActiveAudioIndex(audioIndex);
    const resume = () => {
      video.currentTime = resumeTime;
      if (wasPlaying) void video.play();
      video.removeEventListener("loadedmetadata", resume);
    };
    video.addEventListener("loadedmetadata", resume);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !tracks) return;
    for (let index = 0; index < video.textTracks.length; index += 1) {
      const subtitle = tracks.subtitles[index];
      video.textTracks[index].mode = subtitle && subtitle.fileId === activeSubtitleId ? "showing" : "disabled";
    }
  }, [activeSubtitleId, tracks]);

  // A lejátszó állapota a <video> elem eseményeiből származik — így a gyorsbillentyűk
  // és a gombok egyaránt ugyanazon a forráson keresztül frissítik a felületet.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      if (video.buffered.length > 0) setBuffered(video.buffered.end(video.buffered.length - 1));
    };
    const onLoadedMetadata = () => setDuration(video.duration);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onVolumeChange = () => {
      setVolume(video.volume);
      setMuted(video.muted);
    };
    const onRateChange = () => setPlaybackRate(video.playbackRate);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("volumechange", onVolumeChange);
    video.addEventListener("ratechange", onRateChange);
    return () => {
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("volumechange", onVolumeChange);
      video.removeEventListener("ratechange", onRateChange);
    };
  }, []);

  useEffect(() => {
    function onFullscreenChange() {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(
    () => () => {
      if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    },
    [],
  );

  const showControlsBriefly = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = setTimeout(() => {
      if (!settingsOpenRef.current) setShowControls(false);
    }, CONTROLS_HIDE_DELAY_MS);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (video) video.muted = !video.muted;
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void containerRef.current?.requestFullscreen();
  }, []);

  const toggleSubtitles = useCallback(() => {
    setActiveSubtitleId((current) => (current ? null : (tracks?.subtitles[0]?.fileId ?? null)));
  }, [tracks]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) {
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      const key = event.key.toLowerCase();
      // Fókuszált gombon a szóköz a gombot "nyomja meg" — ne kapcsoljuk kétszer a lejátszást.
      if (key === " " && event.target instanceof HTMLButtonElement) return;

      let handled = true;
      if (key === " " || key === "k") togglePlay();
      else if (key === "arrowleft" || key === "j") {
        video.currentTime = Math.max(0, video.currentTime - (key === "j" ? LONG_SEEK_STEP_SECONDS : SEEK_STEP_SECONDS));
      } else if (key === "arrowright" || key === "l") {
        const step = key === "l" ? LONG_SEEK_STEP_SECONDS : SEEK_STEP_SECONDS;
        video.currentTime = Math.min(Number.isFinite(video.duration) ? video.duration : Infinity, video.currentTime + step);
      } else if (key === "arrowup") {
        video.volume = Math.min(1, video.volume + VOLUME_STEP);
        video.muted = false;
      } else if (key === "arrowdown") video.volume = Math.max(0, video.volume - VOLUME_STEP);
      else if (key === "m") toggleMute();
      else if (key === "f") toggleFullscreen();
      else if (key === "c" && (tracks?.subtitles.length ?? 0) > 0) toggleSubtitles();
      else handled = false;

      if (handled) {
        event.preventDefault();
        showControlsBriefly();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showControlsBriefly, toggleFullscreen, toggleMute, togglePlay, toggleSubtitles, tracks]);

  function handleSeek(event: React.ChangeEvent<HTMLInputElement>) {
    const video = videoRef.current;
    if (!video) return;
    const time = Number(event.target.value);
    video.currentTime = time;
    setCurrentTime(time);
  }

  function handleVolumeChange(event: React.ChangeEvent<HTMLInputElement>) {
    const video = videoRef.current;
    if (!video) return;
    const value = Number(event.target.value);
    video.volume = value;
    video.muted = value === 0;
  }

  function changePlaybackRate(rate: number) {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = rate;
    setSettingsOpen(false);
  }

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0;
  const effectiveVolume = muted ? 0 : volume;
  const controlsVisible = showControls || !isPlaying || settingsOpen;

  if (!tracks) {
    return (
      <div className="flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl bg-black p-16">
        <PlaybackOverlayStatus label="Betöltés…" />
      </div>
    );
  }

  if (tracks.playback === "processing") {
    return (
      <div className="flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl bg-black p-16">
        <PlaybackOverlayStatus label="Átalakítás lejátszáshoz…" />
      </div>
    );
  }

  if (tracks.playback === "unsupported" || videoError) {
    return (
      <div className="flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl bg-black p-16">
        <div role="alert" className="flex flex-col items-center gap-3 text-center text-zinc-200">
          <AlertTriangleIcon className="h-8 w-8 text-amber-400" />
          <p className="text-sm">Ez a fájl nem játszható le a böngészőben.</p>
          <button
            type="button"
            onClick={() => downloadFile(file)}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium transition-colors hover:bg-white/20"
          >
            <DownloadIcon className="h-4 w-4" />
            Fájl letöltése
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl bg-black"
      onMouseMove={showControlsBriefly}
      onMouseLeave={() => {
        if (!settingsOpen) setShowControls(false);
      }}
    >
      <video
        ref={videoRef}
        src={streamUrl}
        autoPlay
        playsInline
        onClick={togglePlay}
        onError={() => setVideoError(true)}
        className={isFullscreen ? "h-full w-full" : "max-h-[calc(100dvh-11rem)] max-w-full"}
      >
        {tracks.subtitles.map((subtitle) => (
          <track
            key={subtitle.fileId}
            kind="subtitles"
            src={apiClient.buildMediaUrl(`/media/${subtitle.fileId}/subtitle`)}
            srcLang={subtitle.language ?? "hu"}
            label={subtitle.label}
          />
        ))}
      </video>

      {!isPlaying && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="Lejátszás"
          className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-zinc-900 shadow-2xl transition-transform hover:scale-105 hover:bg-white"
        >
          <PlayIcon className="h-7 w-7 translate-x-0.5" />
        </button>
      )}

      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pb-2 pt-14 transition-opacity duration-200 sm:px-4 ${
          controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <input
          type="range"
          aria-label="Lejátszási pozíció"
          min={0}
          max={duration || 0}
          step={0.1}
          value={currentTime}
          onChange={handleSeek}
          className="player-range block w-full"
          style={{ "--progress": `${progressPercent}%`, "--buffered": `${bufferedPercent}%` } as React.CSSProperties}
        />

        <div className="mt-1.5 flex items-center gap-0.5 text-white">
          <PlayerButton label={isPlaying ? "Szünet (K)" : "Lejátszás (K)"} onClick={togglePlay}>
            {isPlaying ? <PauseIcon className="h-5 w-5" /> : <PlayIcon className="h-5 w-5" />}
          </PlayerButton>

          <div className="group/volume flex items-center">
            <PlayerButton label={muted || volume === 0 ? "Hang bekapcsolása (M)" : "Némítás (M)"} onClick={toggleMute}>
              {muted || volume === 0 ? <VolumeMuteIcon className="h-5 w-5" /> : <VolumeHighIcon className="h-5 w-5" />}
            </PlayerButton>
            <input
              type="range"
              aria-label="Hangerő"
              min={0}
              max={1}
              step={0.05}
              value={effectiveVolume}
              onChange={handleVolumeChange}
              className="player-range w-0 opacity-0 transition-all duration-200 focus-visible:ml-1 focus-visible:w-20 focus-visible:opacity-100 group-hover/volume:ml-1 group-hover/volume:w-20 group-hover/volume:opacity-100"
              style={{ "--progress": `${effectiveVolume * 100}%`, "--buffered": "0%" } as React.CSSProperties}
            />
          </div>

          <span className="ml-2 text-xs tabular-nums text-zinc-300">
            {formatTime(currentTime)} <span className="text-zinc-500">/</span> {formatTime(duration)}
          </span>

          <div className="ml-auto flex items-center gap-0.5">
            {tracks.subtitles.length > 0 && (
              <PlayerButton label="Felirat be/ki (C)" active={activeSubtitleId !== null} onClick={toggleSubtitles}>
                <SubtitlesIcon className="h-5 w-5" />
              </PlayerButton>
            )}

            <div className="relative">
              <PlayerButton
                label="Beállítások"
                active={settingsOpen}
                onClick={() => {
                  setSettingsOpen((open) => !open);
                  setSettingsPanel("main");
                }}
              >
                <SettingsIcon className="h-5 w-5" />
              </PlayerButton>
              {settingsOpen && (
                <div className="absolute bottom-11 right-0 w-56 overflow-hidden rounded-xl bg-zinc-900/95 py-1.5 text-sm text-zinc-100 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl animate-pop-in">
                  {settingsPanel === "main" && (
                    <>
                      <SettingsRow label="Sebesség" value={`${playbackRate}×`} onClick={() => setSettingsPanel("speed")} />
                      {tracks.audio.length > 1 && (
                        <SettingsRow
                          label="Hangsáv"
                          value={tracks.audio[activeAudioIndex] ? audioTrackLabel(tracks.audio[activeAudioIndex]) : ""}
                          onClick={() => setSettingsPanel("audio")}
                        />
                      )}
                      {tracks.subtitles.length > 0 && (
                        <SettingsRow
                          label="Felirat"
                          value={tracks.subtitles.find((s) => s.fileId === activeSubtitleId)?.label ?? "Ki"}
                          onClick={() => setSettingsPanel("subtitles")}
                        />
                      )}
                    </>
                  )}
                  {settingsPanel === "speed" && (
                    <>
                      <SettingsBack label="Sebesség" onClick={() => setSettingsPanel("main")} />
                      {PLAYBACK_RATES.map((rate) => (
                        <SettingsOption
                          key={rate}
                          label={rate === 1 ? "Normál" : `${rate}×`}
                          selected={playbackRate === rate}
                          onClick={() => changePlaybackRate(rate)}
                        />
                      ))}
                    </>
                  )}
                  {settingsPanel === "audio" && (
                    <>
                      <SettingsBack label="Hangsáv" onClick={() => setSettingsPanel("main")} />
                      {tracks.audio.map((track) => (
                        <SettingsOption
                          key={track.audioIndex}
                          label={audioTrackLabel(track)}
                          selected={activeAudioIndex === track.audioIndex}
                          onClick={() => {
                            handleAudioTrackChange(track.audioIndex);
                            setSettingsOpen(false);
                          }}
                        />
                      ))}
                    </>
                  )}
                  {settingsPanel === "subtitles" && (
                    <>
                      <SettingsBack label="Felirat" onClick={() => setSettingsPanel("main")} />
                      <SettingsOption
                        label="Ki"
                        selected={activeSubtitleId === null}
                        onClick={() => {
                          setActiveSubtitleId(null);
                          setSettingsOpen(false);
                        }}
                      />
                      {tracks.subtitles.map((subtitle) => (
                        <SettingsOption
                          key={subtitle.fileId}
                          label={subtitle.label}
                          selected={activeSubtitleId === subtitle.fileId}
                          onClick={() => {
                            setActiveSubtitleId(subtitle.fileId);
                            setSettingsOpen(false);
                          }}
                        />
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            <PlayerButton label={isFullscreen ? "Kilépés a teljes képernyőből (F)" : "Teljes képernyő (F)"} onClick={toggleFullscreen}>
              {isFullscreen ? <FullscreenExitIcon className="h-5 w-5" /> : <FullscreenEnterIcon className="h-5 w-5" />}
            </PlayerButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function PlaybackOverlayStatus({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col items-center gap-3 text-zinc-300">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

function PlayerButton({
  label,
  onClick,
  active = false,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-white/15 ${
        active ? "text-indigo-300" : "text-white"
      }`}
    >
      {children}
    </button>
  );
}

function SettingsRow({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors hover:bg-white/10"
    >
      <span>{label}</span>
      <span className="flex items-center gap-1 text-zinc-400">
        {value}
        <ChevronRightIcon className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}

function SettingsBack({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-1 flex w-full items-center gap-1.5 border-b border-white/10 px-2.5 pb-2 pt-1 text-left font-medium transition-colors hover:text-white"
    >
      <ChevronLeftIcon className="h-4 w-4" />
      {label}
    </button>
  );
}

function SettingsOption({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between px-3.5 py-2 text-left transition-colors hover:bg-white/10"
    >
      <span>{label}</span>
      {selected && <CheckIcon className="h-4 w-4 text-indigo-300" />}
    </button>
  );
}
