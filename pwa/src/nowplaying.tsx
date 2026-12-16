import { useEffect, useState } from "react";
import { Artists } from "./components";
import { usePlayer, useTime } from "./player";
import { href } from "./router";
import { Icon } from "./icons";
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

export function NowPlaying() {
  const p = usePlayer();
  const [open, setOpen] = useState(false);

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
        <button className="icon" onClick={(e) => { e.stopPropagation(); p.next(); }} disabled={p.index + 1 >= p.queue.length} aria-label="Siguiente">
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
        <span className="icon" />
      </div>
      <img className="cover" src={thumb(t.thumbs, 544)} alt="" />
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
        <button className="icon big" onClick={p.prev} aria-label="Anterior"><Icon name="prev" size={34} /></button>
        <button className={p.loading ? "icon huge busy" : "icon huge"} onClick={p.toggle} aria-label={p.playing ? "Pausa" : "Reproducir"}>
          {playIcon(38)}
        </button>
        <button className="icon big" onClick={p.next} disabled={p.index + 1 >= p.queue.length} aria-label="Siguiente"><Icon name="next" size={34} /></button>
      </div>
      {p.queue.length > 1 && (
        <section className="queue">
          <h2>A continuación</h2>
          <ul className="tracks">
            {p.queue.map((q, i) => (
              <li key={q.id + i} className={i === p.index ? "track now" : "track"} onClick={() => p.jump(i)}>
                <img src={thumb(q.thumbs, 96)} alt="" loading="lazy" />
                <div className="meta">
                  <div className="title">{q.title}</div>
                  <div className="sub">{q.artists.map((a) => a.name).join(", ")}</div>
                </div>
                <span className="len">{duration(q.duration)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
