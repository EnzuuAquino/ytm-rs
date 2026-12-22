// Block 10: adding to playlists, making them, and changing the account's own.
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Status, useLoad } from "./components";
import { Icon } from "./icons";
import { useToast } from "./menu";
import { useDragSort } from "./sort";
import type { Collection, PlaylistChoice, Privacy, Track } from "./types";
import { names, thumb } from "./util";

const TITLE_LIMIT = 150;
/** Songs the server adds at once. */
const ADD_LIMIT = 500;

/** The name of a new playlist. It's made private, with `tracks` in it. */
function NewPlaylist({ tracks, onBack, onMade }: { tracks: Track[]; onBack: () => void; onMade: (id: string, title: string) => void }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const make = async () => {
    const name = title.trim();
    if (!name || busy) return;
    setBusy(true);
    setErr(null);
    try {
      onMade((await api.createPlaylist(name, tracks.map((t) => t.id))).id, name);
    } catch (e) {
      setErr("No se pudo crear: " + (e as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="plform" onSubmit={(e) => { e.preventDefault(); void make(); }}>
      <label>
        Nombre de la playlist
        <input value={title} maxLength={TITLE_LIMIT} autoFocus onChange={(e) => setTitle(e.target.value)} />
      </label>
      <p className="small">Se crea privada: solo la ves vos. Después lo podés cambiar.</p>
      {err && <p className="msg err">{err}</p>}
      <div className="actions">
        <button className="play" disabled={busy || !title.trim()}>{busy ? "Creando…" : "Crear"}</button>
        <button type="button" className="play ghost" onClick={onBack}>Cancelar</button>
      </div>
    </form>
  );
}

/** Inside the ⋮ sheet: which playlist `tracks` go to. With no tracks, just a new playlist. */
export function PlaylistPicker({ tracks, onDone, onClose, onMade }: {
  tracks: Track[];
  /** Added, with what to say. */
  onDone: (text: string) => void;
  onClose: () => void;
  onMade: (id: string, title: string) => void;
}) {
  const only = tracks.length === 0;
  const many = tracks.length > 1;
  const [making, setMaking] = useState(only);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** The playlist that has some of them already. */
  const [again, setAgain] = useState<PlaylistChoice | null>(null);
  const first = tracks[0]?.id;
  const { data, error, loading } = useLoad("for:" + first, (s) => (first ? api.playlistsFor(first, s) : Promise.resolve([])));

  if (making) return <NewPlaylist tracks={tracks} onBack={() => (only ? onClose() : setMaking(false))} onMade={onMade} />;
  if (tracks.length > ADD_LIMIT) return <p className="msg">Se pueden agregar hasta {ADD_LIMIT} canciones juntas.</p>;

  const add = async (p: PlaylistChoice, duplicates: "ask" | "skip" | "add") => {
    setBusy(true);
    setErr(null);
    try {
      const { added } = await api.addToPlaylist(p.id, tracks.map((t) => t.id), duplicates);
      if (added) return onDone(`${many ? "Agregadas" : "Agregada"} a ${p.title}`);
      setAgain(p);
    } catch (e) {
      setErr("No se pudo agregar: " + (e as Error).message);
    }
    setBusy(false);
  };

  if (again) {
    return (
      <div className="plform">
        <p>{many ? <>Algunas canciones ya están en <b>{again.title}</b>.</> : <>Esta canción ya está en <b>{again.title}</b>.</>}</p>
        {err && <p className="msg err">{err}</p>}
        <div className="actions">
          {many && <button className="play" disabled={busy} onClick={() => void add(again, "skip")}>Solo las nuevas</button>}
          <button className={many ? "play ghost" : "play"} disabled={busy} onClick={() => void add(again, "add")}>{many ? "Agregar todas" : "Agregar igual"}</button>
          <button className="play ghost" disabled={busy} onClick={() => setAgain(null)}>Cancelar</button>
        </div>
      </div>
    );
  }
  return (
    <div className="picker">
      <button className="sheetitem" onClick={() => setMaking(true)}><Icon name="add" /> Nueva playlist</button>
      <Status loading={loading} error={error} />
      {err && <p className="msg err">{err}</p>}
      {data?.length === 0 && <p className="msg">Todavía no tenés playlists.</p>}
      {data?.map((p) => (
        <button key={p.id} className="sheetitem" disabled={busy} onClick={() => void add(p, "ask")}>
          <Icon name="playlist" /> <span className="grow">{p.title}</span>
          {!many && p.has && <span className="small">Ya está</span>}
        </button>
      ))}
    </div>
  );
}

const PRIVACY: [Privacy, string][] = [["PRIVATE", "Privada (solo vos)"], ["UNLISTED", "No listada (con el link)"], ["PUBLIC", "Pública"]];

function Details({ data, onSaved, onDeleted }: { data: Collection; onSaved: (c: Partial<Collection>) => void; onDeleted: () => void }) {
  const say = useToast();
  const [title, setTitle] = useState(data.title);
  const [description, setDescription] = useState(data.description ?? "");
  /** Who sees it now: `undefined` until known, `null` if YouTube didn't say. */
  const [was, setWas] = useState<Privacy | null | undefined>(undefined);
  const [privacy, setPrivacy] = useState<Privacy | "">("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    api.playlistDetails(data.id, ctrl.signal).then(
      (d) => { setWas(d.privacy); setPrivacy(d.privacy ?? ""); },
      (e: Error) => { if (e.name !== "AbortError") setWas(null); },
    );
    return () => ctrl.abort();
  }, [data.id]);

  const changed = title.trim() !== data.title || description.trim() !== (data.description ?? "").trim() || (privacy !== "" && privacy !== was);
  const save = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await api.editPlaylist(data.id, title.trim(), description.trim(), privacy !== "" && privacy !== was ? privacy : undefined);
      if (privacy) setWas(privacy);
      onSaved({ title: title.trim(), description: description.trim() || null });
      say("Cambios guardados");
    } catch (e) {
      say("No se pudo guardar: " + (e as Error).message);
    }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api.deletePlaylist(data.id);
      say("Playlist borrada");
      onDeleted();
    } catch (e) {
      say("No se pudo borrar: " + (e as Error).message);
      setBusy(false);
      setSure(false);
    }
  };
  return (
    <form className="plform" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label>
        Nombre
        <input value={title} maxLength={TITLE_LIMIT} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Descripción
        <textarea rows={2} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label>
        Quién la puede ver
        <select value={privacy} disabled={was === undefined} onChange={(e) => setPrivacy(e.target.value as Privacy | "")}>
          {!was && <option value="">{was === undefined ? "Cargando…" : "Sin cambios"}</option>}
          {PRIVACY.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </label>
      <div className="actions">
        <button className="play" disabled={busy || !changed || !title.trim()}>Guardar cambios</button>
        {sure ? (
          <>
            <button type="button" className="chip danger" disabled={busy} onClick={() => void remove()}>Sí, borrarla para siempre</button>
            <button type="button" className="chip" disabled={busy} onClick={() => setSure(false)}>No</button>
          </>
        ) : (
          <button type="button" className="chip danger" disabled={busy} onClick={() => setSure(true)}>Borrar playlist</button>
        )}
      </div>
    </form>
  );
}

interface Row { key: number; track: Track; set: string | null }

/** Edit mode of an own playlist. Each change goes to YouTube Music at once, one at a time
 * and in order: a move is relative to the ones before it. */
export function PlaylistEditor({ data, onChange, onReload, onDeleted, onClose }: {
  data: Collection;
  onChange: (c: Partial<Collection>) => void;
  /** Something wasn't taken: what YouTube Music has is loaded again. */
  onReload: () => void;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const say = useToast();
  const [rows, setRows] = useState<Row[]>(() => data.tracks.map((track, i) => ({ key: i, track, set: data.set_ids[i] ?? null })));
  const chain = useRef<Promise<void>>(Promise.resolve());
  const broken = useRef(false);

  const apply = (next: Row[], send: () => Promise<unknown>) => {
    setRows(next);
    onChange({ tracks: next.map((r) => r.track), set_ids: next.map((r) => r.set), count: next.length });
    chain.current = chain.current.then(async () => {
      if (broken.current) return;
      try {
        await send();
      } catch (e) {
        broken.current = true;
        say("No se pudo cambiar: " + (e as Error).message);
        onReload();
      }
    });
  };

  const move = (from: number, to: number) => {
    const next = [...rows];
    const [r] = next.splice(from, 1);
    next.splice(to, 0, r);
    const after = next[to + 1];
    if (!r.set || (after && !after.set)) return say("YouTube Music no deja mover esta canción");
    apply(next, () => api.moveInPlaylist(data.id, r.set!, after?.set ?? null));
  };
  const remove = (i: number) => {
    const r = rows[i];
    // Without its own place, YouTube takes out every copy of the song.
    const next = rows.filter((x, n) => (r.set ? n !== i : x.track.id !== r.track.id));
    apply(next, () => api.removeFromPlaylist(data.id, r.track.id, r.set));
  };
  const { dragging, handle, shift } = useDragSort(rows.length, move);

  return (
    <>
      <div className="queuehead">
        <h2>Editar playlist</h2>
        <button className="chip on" onClick={onClose}>Listo</button>
      </div>
      <Details data={data} onSaved={onChange} onDeleted={onDeleted} />
      {!data.movable && rows.length > 1 && (
        <p className="small">Esta playlist tiene un orden automático. Para mover canciones, elegí "Orden manual" en YouTube Music.</p>
      )}
      {rows.length === 0 && <p className="msg">Está vacía. Agregale canciones desde el menú ⋮ de cualquier canción.</p>}
      <ul className={dragging !== null ? "tracks sorting" : "tracks"}>
        {rows.map((r, i) => (
          <li key={r.key} className={dragging === i ? "track dragging" : "track"} style={{ transform: shift(i) }}>
            <img src={thumb(r.track.thumbs, 96)} alt="" loading="lazy" />
            <div className="meta">
              <div className="title">{r.track.title}</div>
              <div className="sub">{names(r.track.artists)}</div>
            </div>
            <button className="icon" aria-label={"Quitar " + r.track.title} onClick={() => remove(i)}><Icon name="close" size={20} /></button>
            {data.movable && (
              <button className="icon handle" aria-label={"Mover " + r.track.title} {...handle(i)}><Icon name="drag" size={22} /></button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
