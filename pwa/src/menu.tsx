// The ⋮ menu of a song or an album: a sheet from the bottom, plus a short notice after an action.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { account } from "./account";
import { api } from "./api";
import { downloads, tally, useDownloads, useOnline, type GroupInfo } from "./downloads";
import { Icon, type IconName } from "./icons";
import { usePlayer } from "./player";
import { PlaylistPicker } from "./playlistsui";
import { go } from "./router";
import type { Link, Thumb, Track } from "./types";
import { thumb } from "./util";

export interface MenuTarget {
  title: string;
  sub: string;
  thumbs: Thumb[];
  /** What "next" and "add to queue" add: one song or a whole album. */
  tracks: Track[];
  album?: Link | null;
  artists?: Link[];
  /** An album or playlist: its download is kept as one. */
  group?: GroupInfo;
  /** Opens on "add to playlist" instead of the menu (with no tracks, on a new playlist). */
  pick?: boolean;
}

const MenuCtx = createContext<(t: MenuTarget) => void>(() => {});
const ToastCtx = createContext<(text: string) => void>(() => {});

export function useMenu() {
  return useContext(MenuCtx);
}
export function useToast() {
  return useContext(ToastCtx);
}

export function MenuProvider({ children }: { children: ReactNode }) {
  const p = usePlayer();
  const { songs } = useDownloads();
  const [target, setTarget] = useState<MenuTarget | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = useCallback((text: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(text);
    timer.current = setTimeout(() => setToast(null), 2500);
  }, []);

  const open = useCallback((t: MenuTarget) => { setPicking(!!t.pick); setTarget(t); }, []);

  // The phone's back button closes the menu instead of leaving the page.
  useEffect(() => {
    if (!target) return;
    history.pushState({ menu: true }, "");
    const onPop = () => setTarget(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [target]);
  const close = () => {
    if (history.state?.menu) history.back();
    else setTarget(null);
  };

  const t = target;
  const many = (t?.tracks.length ?? 0) > 1;
  const action = (icon: IconName, label: string, run: () => void) => (
    <button className="sheetitem" onClick={run}>
      <Icon name={icon} /> {label}
    </button>
  );
  const artists = (t?.artists ?? []).filter((a) => a.id?.startsWith("UC"));
  const online = useOnline();
  const signedIn = !!account.snapshot()?.signed_in;

  return (
    <MenuCtx.Provider value={open}>
      <ToastCtx.Provider value={say}>
        {children}
        {t && (
          <div className={picking ? "sheetback top" : "sheetback"} onClick={close}>
            <div className="sheet" role="dialog" aria-label={t.title} onClick={(e) => e.stopPropagation()}>
              <div className="sheethead">
                {t.thumbs.length > 0 && <img src={thumb(t.thumbs, 96)} alt="" />}
                <div className="meta">
                  <div className="title">{t.title}</div>
                  <div className="sub">{t.sub}</div>
                </div>
              </div>
              {picking ? (
                <PlaylistPicker
                  tracks={t.tracks}
                  onDone={(text) => { say(text); close(); }}
                  onClose={close}
                  onMade={(id, title) => {
                    say(t.tracks.length ? `Agregada a ${title}` : "Playlist creada");
                    if (t.tracks.length) return close();
                    setTarget(null);
                    go({ name: "playlist", id }, true);
                  }}
                />
              ) : (<>
              {action("playNext", "Reproducir a continuación", () => {
                p.playNext(t.tracks);
                say(many ? `${t.tracks.length} canciones van a continuación` : "Va a continuación");
                close();
              })}
              {action("addQueue", "Agregar a la cola", () => {
                p.addToQueue(t.tracks);
                say(many ? `${t.tracks.length} canciones agregadas a la cola` : "Agregada a la cola");
                close();
              })}
              {(() => {
                const ids = t.tracks.map((x) => x.id);
                const n = tally(songs, ids);
                const missing = n.total - n.done - n.coming;
                return (
                  <>
                    {missing > 0 && action("download", many ? `Descargar (${missing} canciones)` : "Descargar", () => {
                      void downloads.add(t.tracks, t.group);
                      say(many ? `Descargando ${missing} canciones` : "Descargando");
                      close();
                    })}
                    {n.coming > 0 && !many && action("close", "Cancelar descarga", () => {
                      void downloads.remove(ids);
                      say("Descarga cancelada");
                      close();
                    })}
                    {(n.done > 0 || (many && n.coming > 0)) && action("trash", many ? "Quitar descargas" : "Quitar descarga", () => {
                      if (t.group && downloads.snapshot().groups.has(t.group.id)) void downloads.removeGroup(t.group.id);
                      else void downloads.remove(ids.filter((id) => songs.has(id)));
                      say(many ? "Se quitaron las descargas" : "Se quitó la descarga");
                      close();
                    })}
                  </>
                );
              })()}
              {!many && signedIn && online && t.tracks.length === 1 && action("heartLine", "Agregar a Me gusta", () => {
                const id = t.tracks[0].id;
                close();
                api.setLiked(id, true).then(() => say("Agregada a Me gusta"), (e: Error) => say("No se pudo: " + e.message));
              })}
              {signedIn && online && t.tracks.length > 0 && action("playlist", "Agregar a playlist", () => setPicking(true))}
              {t.album?.id && action("album", "Ir al álbum", () => {
                setTarget(null);
                go({ name: "album", id: t.album!.id! }, true);
              })}
              {artists.slice(0, 2).map((a) => (
                <button key={a.id} className="sheetitem" onClick={() => { setTarget(null); go({ name: "artist", id: a.id! }, true); }}>
                  <Icon name="person" /> Ir a {a.name}
                </button>
              ))}
              </>)}
            </div>
          </div>
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
      </ToastCtx.Provider>
    </MenuCtx.Provider>
  );
}

/** The ⋮ button that opens the menu (without playing the row it sits in). */
export function MoreButton({ target, label = "Más opciones" }: { target: MenuTarget; label?: string }) {
  const open = useMenu();
  return (
    <button className="icon more" aria-label={label} onClick={(e) => { e.stopPropagation(); open(target); }}>
      <Icon name="more" size={22} />
    </button>
  );
}
