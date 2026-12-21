import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Artists } from "./components";
import { usePlayer, useTime } from "./player";
import { href } from "./router";
import { DownloadMark } from "./dlui";
import { downloads, useDownloads, useOnline } from "./downloads";
import { Icon } from "./icons";
import { LikeButton } from "./accountui";
import { LyricsPanel } from "./lyricsui";
import { duration, thumb } from "./util";

function Seek() {
  const { seek } = usePlayer();
  const { time, duration: len } = useTime();
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? time;
  return (
    <div className="seek">
      <input
        type="range"
        min={0}
        max={len || 0}
        step={0.1}
        value={Math.min(shown, len || 0)}
        disabled={!len}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => { if (drag != null) seek(drag); setDrag(null); }}
        onKeyUp={() => { if (drag != null) seek(drag); setDrag(null); }}
        aria-label="Posición"
      />
      <div className="times">
        <span>{duration(shown)}</span>
        <span>{duration(len)}</span>
      </div>
    </div>
  );
}

function Progress() {
  const { time, duration: len } = useTime();
  return <div className="progress" style={{ width: len ? `${(time / len) * 100}%` : "0" }} />;
}

/** The queue in the big player: tap to jump, drag the handle to reorder, ✕ to take out. */
function QueueList() {
  const p = usePlayer();
  const online = useOnline();
  useDownloads();
  const [drag, setDrag] = useState<{ from: number; dy: number; h: number } | null>(null);
  const start = useRef(0);
  const n = p.queue.length;
  const target = drag ? Math.min(n - 1, Math.max(0, drag.from + Math.round(drag.dy / drag.h))) : -1;

  const down = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = e.clientY;
    const row = e.currentTarget.closest("li");
    setDrag({ from: i, dy: 0, h: row?.getBoundingClientRect().height || 62 });
  };
  const moveTo = (e: PointerEvent<HTMLButtonElement>) => {
    if (drag) setDrag({ ...drag, dy: e.clientY - start.current });
  };
  const up = () => {
    if (drag && target !== drag.from) p.move(drag.from, target);
    setDrag(null);
  };

  const shift = (i: number) => {
    if (!drag) return undefined;
    if (i === drag.from) return `translateY(${drag.dy}px)`;
    if (drag.from < i && i <= target) return `translateY(${-drag.h}px)`;
    if (target <= i && i < drag.from) return `translateY(${drag.h}px)`;
    return undefined;
  };

  return (
    <section className="queue">
      <div className="queuehead">
        <h2>A continuación</h2>
        {n > 1 && <button className="chip" onClick={p.clearQueue}>Limpiar</button>}
      </div>
      <ul className={drag ? "tracks sorting" : "tracks"}>
        {p.queue.map((it, i) => {
          const q = it.track;
          const now = i === p.index;
          return (
            <li
              key={it.key}
              className={(now ? "track now" : "track") + (drag?.from === i ? " dragging" : "") + (!online && !downloads.isDone(q.id) ? " off" : "")}
              style={{ transform: shift(i) }}
              onClick={() => !drag && p.jump(i)}
            >
              <img src={thumb(q.thumbs, 96)} alt="" loading="lazy" />
              <div className="meta">
                <div className="title">{q.title}</div>
                <div className="sub">{q.artists.map((a) => a.name).join(", ")}</div>
              </div>
              <DownloadMark id={q.id} />
              {now ? (
                <span className="len">{duration(q.duration)}</span>
              ) : (
                <button className="icon" aria-label={"Quitar " + q.title} onClick={(e) => { e.stopPropagation(); p.remove(i); }}>
                  <Icon name="close" size={20} />
                </button>
              )}
              <button
                className="icon handle"
                aria-label={"Mover " + q.title}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={down(i)}
                onPointerMove={moveTo}
                onPointerUp={up}
                onPointerCancel={() => setDrag(null)}
              >
                <Icon name="drag" size={22} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const LYRICS_KEY = "ytml.showLyrics";

export function NowPlaying() {
  const p = usePlayer();
  const [open, setOpen] = useState(false);
  const [showLyrics, setShowLyrics] = useState(() => localStorage.getItem(LYRICS_KEY) === "1");
  const toggleLyrics = () => {
    localStorage.setItem(LYRICS_KEY, showLyrics ? "0" : "1");
    setShowLyrics(!showLyrics);
  };

  // The phone's back button closes the big player instead of leaving the page.
  useEffect(() => {
    if (!open) return;
    history.pushState({ player: true }, "");
    const onPop = () => setOpen(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);
  const close = () => {
    if (history.state?.player) history.back();
    else setOpen(false);
  };

  const t = p.current;
  if (!t) return null;
  const playIcon = (size: number) => <Icon name={p.playing ? "pause" : "play"} size={size} />;

  if (!open) {
    return (
      <div className="minibar" onClick={() => setOpen(true)}>
        <Progress />
        <img src={thumb(t.thumbs, 96)} alt="" />
        <div className="meta">
          <div className="title">{t.title}</div>
          <div className="sub">{p.error ?? t.artists.map((a) => a.name).join(", ")}</div>
        </div>
        <button className={p.loading ? "icon busy" : "icon"} onClick={(e) => { e.stopPropagation(); p.toggle(); }} aria-label={p.playing ? "Pausa" : "Reproducir"}>
          {playIcon(26)}
        </button>
        <button className="icon" onClick={(e) => { e.stopPropagation(); p.next(); }} disabled={!p.hasNext} aria-label="Siguiente">
          <Icon name="next" />
        </button>
      </div>
    );
  }

  return (
    <div className="full">
      <div className="fullhead">
        <button className="icon" onClick={close} aria-label="Cerrar"><Icon name="down" size={30} /></button>
        <span className="small">{p.index + 1} de {p.queue.length}</span>
        <span className="headright">
        <LikeButton id={t.id} />
        <button
          className={showLyrics ? "icon mode on" : "icon mode"}
          onClick={toggleLyrics}
          aria-pressed={showLyrics}
          aria-label={showLyrics ? "Ocultar letra" : "Ver letra"}
        >
          <Icon name="lyrics" />
        </button>
        </span>
      </div>
      {showLyrics ? <LyricsPanel track={t} /> : <img className="cover" src={thumb(t.thumbs, 544)} alt="" />}
      <div className="fullmeta">
        <div className="title">{t.title}</div>
        <div className="sub" onClick={close}>
          <Artists links={t.artists} />
          {t.album?.id && <> · <a href={href({ name: "album", id: t.album.id })}>{t.album.name}</a></>}
        </div>
        {p.error && <p className="msg err">{p.error}</p>}
      </div>
      <Seek />
      <div className="controls">
        <button
          className={p.shuffle ? "icon mode on" : "icon mode"}
          onClick={() => p.setShuffle(!p.shuffle)}
          aria-pressed={p.shuffle}
          aria-label={p.shuffle ? "Aleatorio activado" : "Aleatorio"}
        >
          <Icon name="shuffle" />
        </button>
        <button className="icon big" onClick={p.prev} aria-label="Anterior"><Icon name="prev" size={34} /></button>
        <button className={p.loading ? "icon huge busy" : "icon huge"} onClick={p.toggle} aria-label={p.playing ? "Pausa" : "Reproducir"}>
          {playIcon(38)}
        </button>
        <button className="icon big" onClick={p.next} disabled={!p.hasNext} aria-label="Siguiente"><Icon name="next" size={34} /></button>
        <button
          className={p.repeat !== "off" ? "icon mode on" : "icon mode"}
          onClick={p.cycleRepeat}
          aria-label={{ off: "Repetir: no", all: "Repetir: toda la cola", one: "Repetir: esta canción" }[p.repeat]}
        >
          <Icon name={p.repeat === "one" ? "repeatOne" : "repeat"} />
        </button>
      </div>
      {p.queue.length > 1 && <QueueList />}
    </div>
  );
}
