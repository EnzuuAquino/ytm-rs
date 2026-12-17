import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Artists, CardRow, Status, TrackList, useLoad } from "./components";
import { Icon } from "./icons";
import { MoreButton } from "./menu";
import { usePlayer } from "./player";
import { go } from "./router";
import { compact, thumb } from "./util";

export function SearchView({ q }: { q: string }) {
  const [text, setText] = useState(q);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setText(q);
  }, [q]);
  const { data, error, loading } = useLoad("search:" + q, (s) => (q ? api.search(q, s) : Promise.resolve(null)));

  return (
    <div className="page">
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
          autoFocus={!q}
        />
      </form>
      {!q && <p className="msg">Buscá algo para empezar.</p>}
      {q && <Status loading={loading} error={error} />}
      {data && (
        <>
          {data.songs.length > 0 && (
            <section>
              <h2>Canciones</h2>
              <TrackList tracks={data.songs} />
            </section>
          )}
          <CardRow title="Álbumes" cards={data.albums} />
          <CardRow title="Artistas" cards={data.artists} />
          {data.songs.length + data.albums.length + data.artists.length === 0 && <p className="msg">Sin resultados.</p>}
        </>
      )}
    </div>
  );
}

export function CollectionView({ id, kind }: { id: string; kind: "album" | "playlist" }) {
  const { data, error, loading } = useLoad(kind + ":" + id, (s) => (kind === "album" ? api.album(id, s) : api.playlist(id, s)));
  const { playList, playShuffled } = usePlayer();
  return (
    <div className="page">
      <Status loading={loading} error={error} />
      {data && (
        <>
          <header className="hero">
            <img src={thumb(data.thumbs, 544)} alt="" />
            <div>
              <h1>{data.title}</h1>
              <p className="sub">{data.artists.length > 0 ? <Artists links={data.artists} /> : data.subtitle}</p>
              {data.artists.length > 0 && data.subtitle && <p className="sub small">{data.subtitle}</p>}
              <div className="actions">
                <button className="play" disabled={data.tracks.length === 0} onClick={() => playList(data.tracks, 0)}>
                  <Icon name="play" size={18} /> Reproducir
                </button>
                <button className="play ghost" disabled={data.tracks.length < 2} onClick={() => playShuffled(data.tracks)}>
                  <Icon name="shuffle" size={18} /> Aleatorio
                </button>
                {data.tracks.length > 0 && (
                  <MoreButton
                    label={data.is_album ? "Más opciones del álbum" : "Más opciones de la playlist"}
                    target={{ title: data.title, sub: data.artists.map((a) => a.name).join(", ") || data.subtitle, thumbs: data.thumbs, tracks: data.tracks, artists: data.artists }}
                  />
                )}
              </div>
            </div>
          </header>
          <TrackList tracks={data.tracks} numbered={data.is_album} showAlbum={!data.is_album} />
        </>
      )}
    </div>
  );
}

export function ArtistView({ id }: { id: string }) {
  const { data, error, loading } = useLoad("artist:" + id, (s) => api.artist(id, s));
  const { playList, playShuffled } = usePlayer();
  return (
    <div className="page">
      <Status loading={loading} error={error} />
      {data && (
        <>
          <header className="hero artist">
            <img className="round" src={thumb(data.banner, 544)} alt="" />
            <div>
              <h1>{data.name}</h1>
              {data.monthly_audience != null && <p className="sub">{compact(data.monthly_audience)} oyentes por mes</p>}
              {data.monthly_audience == null && data.subscribers != null && <p className="sub">{compact(data.subscribers)} suscriptores</p>}
              <div className="actions">
                <button className="play" disabled={data.top.length === 0} onClick={() => playList(data.top, 0)}>
                  <Icon name="play" size={18} /> Reproducir
                </button>
                <button className="play ghost" disabled={data.top.length < 2} onClick={() => playShuffled(data.top)}>
                  <Icon name="shuffle" size={18} /> Aleatorio
                </button>
              </div>
            </div>
          </header>
          {data.top.length > 0 && (
            <section>
              <h2>Canciones principales</h2>
              <TrackList tracks={data.top} />
            </section>
          )}
          {data.releases.map((s, i) => <CardRow key={i} title={s.title} cards={s.cards} />)}
          <CardRow title="Videos" cards={data.videos} />
          <CardRow title="Playlists" cards={data.playlists} />
          <CardRow title="Artistas similares" cards={data.similar} />
        </>
      )}
    </div>
  );
}
