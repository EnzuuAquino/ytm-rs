// Block 9: the Google account, the library and likes.
import { useEffect, useState } from "react";
import { account, refreshOnStart, useAccount } from "./account";
import { api } from "./api";
import { CardRow, Status, TrackList, useLoad } from "./components";
import { useOnline } from "./downloads";
import { Icon } from "./icons";
import { useMenu, useToast } from "./menu";
import { setReportPlays, useReportPlays } from "./plays";
import { SoundRow } from "./soundui";
import { href } from "./router";
import type { Account } from "./types";

/** The library button in the top bar. */
export function LibraryNav() {
  useEffect(refreshOnStart, []);
  return (
    <a className="icon" href={href({ name: "library" })} aria-label="Biblioteca">
      <Icon name="library" />
    </a>
  );
}

function SignIn({ a }: { a: Account | null }) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = a?.login === "waiting";
  const start = async () => {
    setBusy(true);
    setErr(null);
    try {
      await account.login();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <section className="signin">
      <h2>Conectá tu cuenta de Google</h2>
      <p className="msg">
        Con tu cuenta ves tus playlists, tus Me gusta, álbumes y artistas guardados, y con Premium la calidad máxima.
      </p>
      <p className="small">
        El inicio de sesión se hace <b>en la PC</b>: al tocar el botón se abre la ventana de Google en la pantalla de la PC.
        La sesión queda guardada solo ahí, cifrada por Windows.
      </p>
      {a?.login === "expired" && <p className="msg err">Google cerró la sesión (cambio de contraseña o "cerrar sesión en todos lados"). Conectala de nuevo.</p>}
      {a?.login === "failed" && a.error && <p className="msg err">{a.error}</p>}
      {err && <p className="msg err">Error: {err}</p>}
      {waiting ? (
        <p className="msg"><span className="spinner inline" /> Esperando que inicies sesión en la ventana de Google de la PC…</p>
      ) : (
        <button className="play" disabled={busy || !online} onClick={() => void start()}>
          <Icon name="person" size={18} /> Conectar cuenta de Google
        </button>
      )}
    </section>
  );
}

function Who({ a }: { a: Account }) {
  const say = useToast();
  const [sure, setSure] = useState(false);
  return (
    <header className="who">
      {a.photo ? <img src={a.photo} alt="" referrerPolicy="no-referrer" /> : <span className="nophoto"><Icon name="person" size={28} /></span>}
      <div className="meta">
        <div className="title">{a.name ?? "Cuenta de Google"}</div>
        <div className="sub">{a.premium ? "Premium · calidad máxima" : "Sin Premium"}</div>
      </div>
      {sure ? (
        <button className="chip danger" onClick={() => { setSure(false); void account.logout().then(() => say("Sesión cerrada"), (e: Error) => say("Error: " + e.message)); }}>
          ¿Cerrar sesión?
        </button>
      ) : (
        <button className="chip" onClick={() => setSure(true)}>Cerrar sesión</button>
      )}
    </header>
  );
}

function History() {
  const { data, error, loading } = useLoad("history", (s) => api.history(s));
  return (
    <section>
      <h2>Escuchado recientemente</h2>
      <Status loading={loading} error={error} />
      {data && data.length === 0 && <p className="msg">Nada todavía.</p>}
      {data && data.length > 0 && <TrackList tracks={data.slice(0, 30)} />}
    </section>
  );
}

/** Whether what's played here goes to the account's YouTube history. */
function HistorySwitch() {
  const on = useReportPlays();
  return (
    <label className="switchrow">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => setReportPlays(e.target.checked)} />
      <div className="meta">
        <div>Mandar lo que escucho a mi historial</div>
        <div className="small">Así tu Inicio aprende de lo que escuchás en este dispositivo. Lo que escuches sin conexión no se manda.</div>
      </div>
    </label>
  );
}

function Signed() {
  const menu = useMenu();
  const { data, error, loading } = useLoad("library", (s) => api.library(s));
  return (
    <>
      <section>
        <a className="likedrow" href={href({ name: "playlist", id: "LM" })}>
          <span className="likedicon"><Icon name="heart" size={26} /></span>
          <div className="meta">
            <div className="title">Canciones que te gustan</div>
            <div className="sub">Tu lista de Me gusta</div>
          </div>
        </a>
      </section>
      <p><button className="chip" onClick={() => menu({ title: "Nueva playlist", sub: "", thumbs: [], tracks: [], pick: true })}>+ Nueva playlist</button></p>
      <Status loading={loading} error={error} />
      {data && (
        <>
          <CardRow title="Tus playlists" cards={data.playlists} />
          <CardRow title="Álbumes guardados" cards={data.albums} />
          <CardRow title="Artistas" cards={data.artists} />
          {data.playlists.length + data.albums.length + data.artists.length === 0 && <p className="msg">Tu biblioteca está vacía.</p>}
        </>
      )}
      <HistorySwitch />
      <History />
    </>
  );
}

export function LibraryView() {
  const a = useAccount();
  const online = useOnline();
  useEffect(() => void account.refresh(), []);
  return (
    <div className="page library">
      <h1>Biblioteca</h1>
      {!online && (
        <p className="msg">
          Sin conexión. Lo descargado está en <a className="link" href={href({ name: "downloads" })}>Descargas</a>.
        </p>
      )}
      {a?.signed_in ? (
        <>
          <Who a={a} />
          {online && <Signed />}
        </>
      ) : (
        <SignIn a={a} />
      )}
      <SoundRow />
    </div>
  );
}

/** The heart in the big player: whether the account likes the song, and a tap to change it. */
export function LikeButton({ id }: { id: string }) {
  const a = useAccount();
  const online = useOnline();
  const say = useToast();
  const [liked, setLiked] = useState<boolean | null>(null);
  const can = !!a?.signed_in && online;
  useEffect(() => {
    setLiked(null);
    if (!can) return;
    const ctrl = new AbortController();
    api.liked(id, ctrl.signal).then((r) => setLiked(r.liked), () => {});
    return () => ctrl.abort();
  }, [id, can]);
  if (!can) return null;
  const flip = () => {
    const want = !liked;
    setLiked(want);
    api.setLiked(id, want).then(
      () => say(want ? "Agregada a Me gusta" : "Quitada de Me gusta"),
      (e: Error) => { setLiked(!want); say("No se pudo: " + e.message); },
    );
  };
  return (
    <button className={liked ? "icon mode on like" : "icon mode like"} onClick={flip} disabled={liked === null} aria-pressed={!!liked} aria-label={liked ? "Quitar Me gusta" : "Me gusta"}>
      <Icon name={liked ? "heart" : "heartLine"} />
    </button>
  );
}
