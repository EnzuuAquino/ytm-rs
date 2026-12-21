import { useEffect, useRef, useState } from "react";
import { useLyrics } from "./lyrics";
import { currentLine, pick } from "./lyricscore";
import { usePlayer, useTime } from "./player";
import type { Track } from "./types";

const PICK_KEY = "ytml.lyricsSource";
/** After the listener scrolls the lyrics, how long they stay put before following the song (ms). */
const HOLD_MS = 4000;

/** The song's lyrics in the big player: the line sung lit and kept in the middle, a tap on
 * a line plays from there. Plain lyrics just read. */
export function LyricsPanel({ track }: { track: Track }) {
  const st = useLyrics(track, true);
  const [picked, setPicked] = useState<string | null>(() => localStorage.getItem(PICK_KEY));

  if (st.state === "loading") return <div className="lyrics"><div className="spinner" /></div>;
  if (st.state === "error") {
    const offline = /conexión/i.test(st.message);
    return (
      <div className="lyrics">
        <p className="msg">{offline ? "Sin conexión: la letra de esta canción no está guardada." : "No se pudo traer la letra: " + st.message}</p>
      </div>
    );
  }
  const { sources } = st.data;
  if (!sources.length) return <div className="lyrics"><p className="msg">Sin letra disponible para esta canción.</p></div>;
  const i = pick(st.data, picked);
  const src = sources[i];
  const choose = (p: string) => {
    localStorage.setItem(PICK_KEY, p);
    setPicked(p);
  };
  return (
    <div className="lyrics">
      {src.synced ? <Synced key={track.id + src.provider} lines={src.lines} /> : <Plain lines={src.lines} />}
      <div className="lyricsfoot">
        {sources.length > 1 && (
          <div className="chips">
            {sources.map((s) => (
              <button key={s.provider} className={s === src ? "chip on" : "chip"} onClick={() => choose(s.provider)}>
                {s.name}{s.synced ? "" : " (sin tiempos)"}
              </button>
            ))}
          </div>
        )}
        <p className="small">
          Letra: {src.credit ? <a href={src.credit.url} target="_blank" rel="noreferrer">{src.credit.text}</a> : src.name}
        </p>
      </div>
    </div>
  );
}

function Plain({ lines }: { lines: { text: string; instrumental?: boolean }[] }) {
  return (
    <div className="lyricsbox plain">
      {lines.map((l, i) => (l.instrumental ? <p key={i} className="gap">♪</p> : <p key={i}>{l.text || "\u00a0"}</p>))}
    </div>
  );
}

function Synced({ lines }: { lines: { start: number; end: number; text: string; instrumental?: boolean }[] }) {
  const { seek } = usePlayer();
  const { time } = useTime();
  const now = currentLine(lines, time * 1000);
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(0);

  useEffect(() => {
    const el = box.current;
    if (!el || Date.now() - touched.current < HOLD_MS) return;
    const row = el.children[Math.max(0, now)] as HTMLElement | undefined;
    if (!row) return;
    const top = row.offsetTop - el.clientHeight / 2 + row.clientHeight / 2;
    el.scrollTo({ top, behavior: "smooth" });
  }, [now]);

  const hold = () => { touched.current = Date.now(); };
  return (
    <div className="lyricsbox" ref={box} onTouchStart={hold} onWheel={hold} onPointerDown={hold}>
      {lines.map((l, i) => (
        <p
          key={i}
          className={(i === now ? "now" : i < now ? "past" : "") + (l.instrumental ? " gap" : "")}
          onClick={() => { touched.current = 0; seek(l.start / 1000); }}
        >
          {l.instrumental ? "♪" : l.text || "\u00a0"}
        </p>
      ))}
    </div>
  );
}
