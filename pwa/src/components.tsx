import { useEffect, useRef, useState } from "react";
import { DownloadMark } from "./dlui";
import { downloads, useDownloads, useOnline } from "./downloads";
import { MoreButton, useToast } from "./menu";
import { usePlayer } from "./player";
import { go, href, type Route } from "./router";
import type { Card, Link, Track } from "./types";
import { duration, thumb } from "./util";

export function Artists({ links }: { links: Link[] }) {
  return (
    <>
      {links.map((l, i) => (
        <span key={i}>
          {i > 0 && ", "}
          {l.id && l.id.startsWith("UC") ? (
            <a href={href({ name: "artist", id: l.id })} onClick={(e) => e.stopPropagation()}>{l.name}</a>
          ) : (
            l.name
          )}
        </span>
      ))}
    </>
  );
}

/** What the ⋮ menu of one song shows and adds. */
export function songTarget(t: Track) {
  return { title: t.title, sub: t.artists.map((a) => a.name).join(", "), thumbs: t.thumbs, tracks: [t], album: t.album, artists: t.artists };
}

/** The search box: Home's, and the results page's. */
export function SearchBar({ q, focus = false }: { q: string; focus?: boolean }) {
  const [text, setText] = useState(q);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setText(q), [q]);
  return (
    <form
      className="searchbar"
      onSubmit={(e) => {
        e.preventDefault();
        const v = text.trim();
        if (v) go({ name: "search", q: v });
        input.current?.blur();
      }}
    >
      <input
        ref={input}
        type="search"
        enterKeyHint="search"
        placeholder="Buscar canciones, álbumes, artistas"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus={focus}
      />
    </form>
  );
}

/** A list of songs; tapping one plays the list from there. With `rows`, columns of that
 * many side by side. */
export function TrackList({ tracks, numbered = false, showAlbum = true, rows }: { tracks: Track[]; numbered?: boolean; showAlbum?: boolean; rows?: number }) {
  const { current, playList } = usePlayer();
  const online = useOnline();
  useDownloads();
  const say = useToast();
  /** With no connection only downloaded songs play: the list without the rest. */
  const play = (i: number) => {
    if (online) return playList(tracks, i);
    if (!downloads.isDone(tracks[i].id)) return say("Sin conexión: esta canción no está descargada");
    const here = tracks.filter((t) => downloads.isDone(t.id));
    playList(here, here.indexOf(tracks[i]));
  };
  return (
    <ul className={rows ? "tracks columns" : "tracks"} style={rows ? { gridTemplateRows: `repeat(${rows}, auto)` } : undefined}>
      {tracks.map((t, i) => (
        <li
          key={t.id + i}
          className={(current?.id === t.id ? "track now" : "track") + (!online && !downloads.isDone(t.id) ? " off" : "")}
          onClick={() => play(i)}
        >
          {numbered ? (
            <span className="nr">{t.track_nr ?? i + 1}</span>
          ) : (
            <img src={thumb(t.thumbs, 96)} alt="" loading="lazy" />
          )}
          <div className="meta">
            <div className="title">
              {t.explicit && <span className="badge">E</span>}
              {t.title}
            </div>
            <div className="sub">
              <Artists links={t.artists} />
              {showAlbum && t.album && <> · {t.album.name}</>}
            </div>
          </div>
          <DownloadMark id={t.id} />
          <span className="len">{duration(t.duration)}</span>
          <MoreButton target={songTarget(t)} />
        </li>
      ))}
    </ul>
  );
}

export function cardRoute(c: Card): Route | null {
  const t = c.target;
  if ("Album" in t) return { name: "album", id: t.Album };
  if ("Artist" in t) return { name: "artist", id: t.Artist };
  if ("Playlist" in t) return { name: "playlist", id: t.Playlist };
  return null;
}

/** A horizontal row of album, artist or playlist cards. */
export function CardRow({ title, cards }: { title: string; cards: Card[] }) {
  const { playList } = usePlayer();
  if (cards.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <div className="cards">
        {cards.map((c, i) => {
          const r = cardRoute(c);
          const body = (
            <>
              <img className={c.round ? "round" : ""} src={thumb(c.thumbs, 300)} alt="" loading="lazy" />
              <div className="title">{c.title}</div>
              <div className="sub">{c.subtitle}</div>
            </>
          );
          if (r) return <a key={i} className="card" href={href(r)}>{body}</a>;
          const t = c.target;
          return (
            <button key={i} className="card" onClick={() => "Song" in t && playList([t.Song], 0)}>
              {body}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Runs `load` for `key`, aborting the previous one. */
export function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key });
  useEffect(() => {
    const ctrl = new AbortController();
    setState({ key });
    load(ctrl.signal).then(
      (data) => setState({ key, data }),
      (e: Error) => { if (e.name !== "AbortError") setState({ key, error: e.message }); },
    );
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const fresh = state.key === key;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, loading: !fresh || (!state.data && !state.error) };
}

export function Status({ loading, error }: { loading: boolean; error?: string }) {
  if (error) return <p className="msg err">Error: {error}</p>;
  if (loading) return <div className="spinner" aria-label="Cargando" />;
  return null;
}
