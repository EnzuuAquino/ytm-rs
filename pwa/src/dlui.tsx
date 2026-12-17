// What downloads look like: the mark on a song, the album button, the nav button and the
// Downloads page.
import { useState } from "react";
import { QUALITIES, bytes, percent } from "./dlcore";
import { downloads, tally, useDownloads, useOnline, useStorage, type Group, type GroupInfo, type Song } from "./downloads";
import { Icon } from "./icons";
import { MoreButton, useToast } from "./menu";
import { usePlayer } from "./player";
import { go, href } from "./router";
import type { Track } from "./types";
import { duration, names, thumb } from "./util";
import { songTarget } from "./components";

/** A song's download state, small, beside its length. Nothing if it isn't downloaded. */
export function DownloadMark({ id }: { id: string }) {
  const { songs } = useDownloads();
  const s = songs.get(id);
  if (!s) return null;
  if (s.state === "done") return <span className="dl done" title="Descargada"><Icon name="downloaded" size={16} /></span>;
  if (s.state === "error") return <span className="dl err" title={"No se pudo descargar: " + (s.error ?? "")}>!</span>;
  return <span className="dl coming" title="Descargando">{s.state === "downloading" ? percent(s.got, s.size) + "%" : <Icon name="download" size={16} />}</span>;
}

/** "Descargar" on an album or playlist, with how far it got. */
export function DownloadButton({ tracks, group }: { tracks: Track[]; group: GroupInfo }) {
  const { songs } = useDownloads();
  const say = useToast();
  const t = tally(songs, tracks.map((x) => x.id));
  if (tracks.length === 0) return null;
  if (t.done === t.total) {
    return (
      <button className="play ghost on" onClick={() => go({ name: "downloads" })} aria-label="Descargado: ver descargas">
        <Icon name="downloaded" size={18} /> Descargado
      </button>
    );
  }
  if (t.coming > 0) {
    return (
      <button className="play ghost" onClick={() => go({ name: "downloads" })}>
        <Icon name="download" size={18} /> Bajando {t.done}/{t.total}
      </button>
    );
  }
  return (
    <button
      className="play ghost"
      onClick={() => {
        void downloads.add(tracks, group);
        say(`Descargando ${t.total - t.done} canciones`);
      }}
    >
      <Icon name="download" size={18} /> {t.failed > 0 ? "Reintentar" : t.done > 0 ? `Descargar el resto (${t.total - t.done})` : "Descargar"}
    </button>
  );
}

/** The nav's way to the Downloads page; shows how many are still coming. */
export function DownloadsNav() {
  const { songs } = useDownloads();
  const online = useOnline();
  let coming = 0;
  for (const s of songs.values()) if (s.state === "queued" || s.state === "downloading") coming++;
  return (
    <>
      {!online && <span className="offline" title="Sin conexión"><Icon name="offline" size={18} /></span>}
      <a className="icon navdl" href={href({ name: "downloads" })} aria-label={coming ? `Descargas (${coming} bajando)` : "Descargas"}>
        <Icon name="download" />
        {coming > 0 && <span className="count">{coming}</span>}
      </a>
    </>
  );
}

function stateText(s: Song): string {
  switch (s.state) {
    case "queued": return "En espera";
    case "downloading": return s.size ? `Bajando ${percent(s.got, s.size)} % · ${bytes(s.got)} de ${bytes(s.size)}` : "Bajando…";
    case "error": return "Error: " + (s.error ?? "");
    default: return bytes(s.size ?? 0);
  }
}

/** Deletes on a second tap: no dialog that stops the page. */
function ConfirmButton({ label, confirm, run, className = "chip" }: { label: string; confirm: string; run: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      className={armed ? className + " danger" : className}
      onClick={() => { if (armed) { setArmed(false); run(); } else { setArmed(true); setTimeout(() => setArmed(false), 4000); } }}
    >
      {armed ? confirm : label}
    </button>
  );
}

function GroupRow({ g, songs }: { g: Group; songs: ReadonlyMap<string, Song> }) {
  const t = tally(songs, g.ids);
  const say = useToast();
  return (
    <li className="track" onClick={() => go({ name: g.kind, id: g.id })}>
      <img src={thumb(g.thumbs, 96)} alt="" loading="lazy" />
      <div className="meta">
        <div className="title">{g.title}</div>
        <div className="sub">
          {g.kind === "album" ? "Álbum" : "Playlist"} · {t.done} de {t.total} canciones · {bytes(t.bytes)}
          {t.coming > 0 && " · bajando"}
          {t.failed > 0 && ` · ${t.failed} con error`}
        </div>
      </div>
      <button
        className="icon"
        aria-label={"Borrar " + g.title}
        onClick={(e) => { e.stopPropagation(); void downloads.removeGroup(g.id); say(`Se borró ${g.title}`); }}
      >
        <Icon name="trash" size={20} />
      </button>
    </li>
  );
}

export function DownloadsView() {
  const snap = useDownloads();
  const { songs, groups, full } = snap;
  const store = useStorage(snap);
  const { playList, playShuffled, current } = usePlayer();
  const say = useToast();
  const quality = downloads.quality;

  const list = [...songs.values()];
  const done = list.filter((s) => s.state === "done").sort((a, b) => b.added - a.added);
  const pending = list.filter((s) => s.state !== "done").sort((a, b) => a.added - b.added);
  const failed = pending.filter((s) => s.state === "error");
  const used = done.reduce((n, s) => n + (s.size ?? 0), 0);
  const tracks = done.map((s) => s.track);
  const glist = [...groups.values()].sort((a, b) => b.added - a.added);

  return (
    <div className="page downloads">
      <h1>Descargas</h1>
      <p className="sub">
        {done.length} canciones · {bytes(used)}
        {store && store.quota > 0 && <> · quedan {bytes(Math.max(0, store.quota - store.usage))} para la app</>}
      </p>

      <section>
        <h2>Calidad de las próximas descargas</h2>
        <div className="actions">
          {QUALITIES.map((q) => (
            <button key={q.id} className={q.id === quality ? "chip on" : "chip"} aria-pressed={q.id === quality} onClick={() => downloads.setQuality(q.id)}>
              {q.label}
            </button>
          ))}
        </div>
        <p className="small">{QUALITIES.find((q) => q.id === quality)?.detail}. Lo ya descargado no cambia.</p>
      </section>

      {full && <p className="msg err">No queda espacio en el teléfono: borrá algo y tocá Reintentar.</p>}

      {pending.length > 0 && (
        <section>
          <div className="queuehead">
            <h2>Bajando ({pending.length})</h2>
            <span className="actions">
              {failed.length > 0 && <button className="chip" onClick={() => downloads.retry()}>Reintentar ({failed.length})</button>}
              <ConfirmButton label="Cancelar todo" confirm="¿Seguro?" run={() => void downloads.remove(pending.map((s) => s.id))} />
            </span>
          </div>
          <p className="small">Sigue mientras la app esté abierta; si la cerrás, continúa al volver.</p>
          <ul className="tracks">
            {pending.map((s) => (
              <li key={s.id} className="track">
                <img src={thumb(s.track.thumbs, 96)} alt="" loading="lazy" />
                <div className="meta">
                  <div className="title">{s.track.title}</div>
                  <div className={s.state === "error" ? "sub errtext" : "sub"}>{stateText(s)}</div>
                  {s.state === "downloading" && <div className="bar"><div style={{ width: percent(s.got, s.size) + "%" }} /></div>}
                </div>
                {s.state === "error" && (
                  <button className="icon" aria-label={"Reintentar " + s.track.title} onClick={() => downloads.retry([s.id])}>
                    <Icon name="retry" size={20} />
                  </button>
                )}
                <button className="icon" aria-label={"Cancelar " + s.track.title} onClick={() => void downloads.remove([s.id])}>
                  <Icon name="close" size={20} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {done.length === 0 && pending.length === 0 && (
        <p className="msg">
          Todavía no descargaste nada. En un álbum o playlist tocá <b>Descargar</b>, o en una canción el menú ⋮ y <b>Descargar</b>.
        </p>
      )}

      {done.length > 0 && (
        <div className="actions">
          <button className="play" onClick={() => playList(tracks, 0)}><Icon name="play" size={18} /> Reproducir todo</button>
          <button className="play ghost" disabled={tracks.length < 2} onClick={() => playShuffled(tracks)}><Icon name="shuffle" size={18} /> Aleatorio</button>
        </div>
      )}

      {glist.length > 0 && (
        <section>
          <h2>Álbumes y playlists</h2>
          <ul className="tracks">{glist.map((g) => <GroupRow key={g.id} g={g} songs={songs} />)}</ul>
        </section>
      )}

      {done.length > 0 && (
        <section>
          <h2>Canciones</h2>
          <ul className="tracks">
            {done.map((s, i) => (
              <li key={s.id} className={current?.id === s.id ? "track now" : "track"} onClick={() => playList(tracks, i)}>
                <img src={thumb(s.track.thumbs, 96)} alt="" loading="lazy" />
                <div className="meta">
                  <div className="title">{s.track.title}</div>
                  <div className="sub">{names(s.track.artists)} · {bytes(s.size ?? 0)}</div>
                </div>
                <span className="len">{duration(s.track.duration)}</span>
                <MoreButton target={songTarget(s.track)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {(done.length > 0 || pending.length > 0) && (
        <p className="center">
          <ConfirmButton
            className="chip"
            label="Borrar todas las descargas"
            confirm="Tocá de nuevo para borrar todo"
            run={() => { void downloads.removeAll(); say("Se borraron las descargas"); }}
          />
        </p>
      )}
    </div>
  );
}
