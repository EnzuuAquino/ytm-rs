import { useState } from "react";
import { api } from "./api";
import { Artists, CardRow, SearchBar, Status, TrackList, useLoad } from "./components";
import { DownloadButton } from "./dlui";
import { useDownloads, useOnline } from "./downloads";
import { Icon } from "./icons";
import { MoreButton } from "./menu";
import { usePlayer } from "./player";
import { PlaylistEditor } from "./playlistsui";
import { go, href } from "./router";
import type { Collection } from "./types";
import { compact, thumb } from "./util";

export function SearchView({ q }: { q: string }) {
  const { data, error, loading } = useLoad("search:" + q, (s) => (q ? api.search(q, s) : Promise.resolve(null)));
  const online = useOnline();

  return (
    <div className="page">
      <SearchBar q={q} focus={!q} />
      {!online && (
        <p className="msg">
          Sin conexión. Podés escuchar lo que descargaste en <a className="link" href={href({ name: "downloads" })}>Descargas</a>.
        </p>
      )}
      {!q && online && <p className="msg">Buscá algo para empezar.</p>}
      {q && <Status loading={loading} error={online ? error : undefined} />}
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
  const online = useOnline();
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  /** Changes made here since it loaded: YouTube Music can take a while to answer with them. */
  const [edits, setEdits] = useState<Partial<Collection>>({});
  const loaded = useLoad(`${kind}:${id}:${version}`, (s) => (kind === "album" ? api.album(id, s) : api.playlist(id, s)));
  const { songs, groups } = useDownloads();
  // With no connection, a downloaded album or playlist shows what the phone kept of it.
  const kept = loaded.error ? groups.get(id) : undefined;
  const data: Collection | undefined = loaded.data ? { ...loaded.data, ...edits } : (kept && {
    id: kept.id, is_album: kept.kind === "album", title: kept.title, subtitle: kept.sub, artists: kept.artists, description: null,
    thumbs: kept.thumbs, count: kept.ids.length,
    tracks: kept.ids.flatMap((sid) => { const s = songs.get(sid); return s?.state === "done" ? [s.track] : []; }),
    owned: false, movable: false, set_ids: [],
  });
  const error = kept ? undefined : loaded.error;
  const loading = loaded.loading && !kept;
  const { playList, playShuffled } = usePlayer();
  const group = data && {
    id: data.id || id, kind, title: data.title, sub: data.artists.map((a) => a.name).join(", ") || data.subtitle, artists: data.artists, thumbs: data.thumbs,
  };
  return (
    <div className="page">
      <Status loading={loading} error={error} />
      {kept && <p className="msg">Sin conexión: se ven las canciones descargadas.</p>}
      {data && editing && data.owned && (
        <PlaylistEditor
          key={version}
          data={data}
          onChange={(c) => setEdits((e) => ({ ...e, ...c }))}
          onReload={() => { setEdits({}); setVersion((v) => v + 1); }}
          onDeleted={() => go({ name: "library" }, true)}
          onClose={() => setEditing(false)}
        />
      )}
      {data && !(editing && data.owned) && (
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
                {!kept && group && <DownloadButton tracks={data.tracks} group={group} />}
                {data.owned && online && (
                  <button className="play ghost" onClick={() => setEditing(true)}><Icon name="edit" size={18} /> Editar</button>
                )}
                {data.tracks.length > 0 && (
                  <MoreButton
                    label={data.is_album ? "Más opciones del álbum" : "Más opciones de la playlist"}
                    target={{ title: data.title, sub: group!.sub, thumbs: data.thumbs, tracks: data.tracks, artists: data.artists, group }}
                  />
                )}
              </div>
            </div>
          </header>
          {data.owned && data.tracks.length === 0 && <p className="msg">Está vacía. Agregale canciones desde el menú ⋮ de cualquier canción.</p>}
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
