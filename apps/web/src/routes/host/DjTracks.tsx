import { DJ_CATALOG, DJ_STYLE_INFO, DJ_STYLES, type DjStyle, type DjTrack } from "@tik-live/shared";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clock } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Switch } from "../../ui/Field";
import { toast } from "../../ui/toast-store";
import s from "./character.module.css";

/**
 * The styles the DJ may play, and every track to listen to first (ADR-0054).
 * Tracks play from our own server, the same files a stage gets.
 */
export function DjTracks({ stageKey, styles, onChange }: { stageKey: string; styles: DjStyle[] | undefined; onChange: (styles: DjStyle[]) => void }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const chosen = styles?.length ? styles : [...DJ_STYLES];
  const listen = (track: DjTrack) => {
    audio.current?.pause();
    if (playing === track.id) return setPlaying(null);
    const next = new Audio(`/api/stage/${encodeURIComponent(stageKey)}/dj/${track.id}`);
    audio.current = next;
    next.onended = () => setPlaying(null);
    next.play().then(
      () => audio.current === next && setPlaying(track.id),
      () => {
        if (audio.current !== next) return;
        setPlaying(null);
        toast.error("Essa faixa ainda não está no servidor", "Ele está baixando. Tente de novo daqui a pouco.");
      },
    );
  };

  return (
    <div className={s.djStyles}>
      <p className={s.subhead}>Estilos que podem tocar</p>
      {DJ_STYLES.map((style) => {
        const { label, hint } = DJ_STYLE_INFO[style];
        const tracks = DJ_CATALOG.filter((track) => track.style === style);
        const on = chosen.includes(style);
        return (
          <div key={style}>
            <Switch
              label={label}
              hint={hint}
              checked={on}
              // The last one stays: to have no music, there's the switch above.
              disabled={on && chosen.length === 1}
              onChange={(next) => onChange(DJ_STYLES.filter((other) => (other === style ? next : chosen.includes(other))))}
            />
            <details className={s.djTracks}>
              <summary>Ouvir as {tracks.length} faixas</summary>
              <ul role="list">
                {tracks.map((track) => (
                  <li key={track.id}>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={playing === track.id ? <Pause aria-hidden /> : <Play aria-hidden />}
                      iconOnly
                      onClick={() => listen(track)}
                    >
                      {playing === track.id ? `Parar ${track.title}` : `Ouvir ${track.title}`}
                    </Button>
                    <span>
                      {track.title} <small>{clock(track.seconds)}</small>
                    </span>
                    <a href={track.page} target="_blank" rel="noreferrer">
                      {track.artist}, {track.license}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        );
      })}
    </div>
  );
}
