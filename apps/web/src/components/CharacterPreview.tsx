import type { StageEngine } from "@tik-live/engine";
import { festiveAt, type Emotion, type Look, type Persona } from "@tik-live/shared";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { EngineCanvas, loadEngine } from "./EngineCanvas";

export interface PreviewLine {
  text: string;
  emotion: Emotion;
  /** Change it to replay the same text. */
  nonce: number;
}

/**
 * The engine running locally (no server) for editors: colors morph live and
 * `line` makes the character speak with captions and a moving mouth.
 */
export function CharacterPreview({
  name, look, line, timezone, christmas, style, className,
}: Pick<Persona, "name" | "look" | "timezone" | "christmas"> & {
  line?: PreviewLine | null;
  style?: CSSProperties;
  className?: string;
}) {
  // Local previews have no stage socket. Follow the same calendar as the
  // server, including while the editor stays open across midnight.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 10_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const festive = festiveAt({ timezone, christmas }, now);
  const engine = useRef<StageEngine | null>(null);
  const latest = useRef({ name, look, festive });
  latest.current = { name, look, festive };

  useEffect(() => {
    engine.current?.setLook(name, look);
  }, [name, look]);

  useEffect(() => {
    engine.current?.apply({ t: "festive", festive });
  }, [festive]);

  useEffect(() => {
    if (!line || !engine.current) return;
    void loadEngine().then(({ estimateLineMs }) => {
      engine.current?.apply({ t: "speak", id: `preview-${line.nonce}`, text: line.text, emotion: line.emotion, audioUrl: null, durationMs: estimateLineMs(line.text) });
    });
  }, [line]);

  return (
    <EngineCanvas
      mode="preview"
      className={className}
      style={style}
      label={`Prévia de ${name}${festive === "natal" ? " com visual de Natal" : ""}`}
      onReady={(created) => {
        engine.current = created;
        created.setLook(latest.current.name, latest.current.look);
        created.apply({ t: "festive", festive: latest.current.festive });
        return () => {
          engine.current = null;
        };
      }}
    />
  );
}
