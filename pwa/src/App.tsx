import { useEffect, useState } from "react";
import { checkToken, cleanToken, clearToken, hint, initToken, setToken } from "./api";
import { LibraryNav, LibraryView } from "./accountui";
import { DownloadsNav, DownloadsView } from "./dlui";
import { HomeView } from "./home";
import { Icon } from "./icons";
import { MenuProvider } from "./menu";
import { NowPlaying } from "./nowplaying";
import { PlayerProvider, usePlayer } from "./player";
import { SoundProvider } from "./soundui";
import { useRoute } from "./router";
import { ArtistView, CollectionView, SearchView } from "./views";

function TokenScreen({ onSave, rejected }: { onSave: (t: string) => void; rejected: string | null }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(rejected ? `El servidor no aceptó la clave guardada (${hint(rejected)}).` : null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const t = cleanToken(text);
    if (!t) {
      setMsg("Eso no parece una clave: son 64 letras y números (0-9, a-f).");
      return;
    }
    setBusy(true);
    const r = await checkToken(t);
    setBusy(false);
    if (r === "ok") onSave(t);
    else if (r === "wrong") setMsg(`El servidor no aceptó esta clave: ${hint(t)}. Comparala con la de token.txt en la PC.`);
    else setMsg("No hay conexión con el servidor. ¿Está prendida la PC y conectado Tailscale?");
  };
  return (
    <div className="page tokenpage">
      <h1>YTML</h1>
      <p>
        Pegá la clave del servidor (está en <code>token.txt</code>) o el link completo con <code>?token=</code>.
      </p>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <input
          value={text}
          onChange={(e) => { setText(e.target.value); setMsg(null); }}
          placeholder="Clave o link completo"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        {msg && <p className="msg err">{msg}</p>}
        <button className="play" disabled={busy}>{busy ? "Probando…" : "Guardar"}</button>
      </form>
    </div>
  );
}

/** The data saver switch: about half the data per song, for mobile data. */
function DataSaver() {
  const { lowData, setLowData } = usePlayer();
  return (
    <button
      className={lowData ? "chip on" : "chip"}
      onClick={() => setLowData(!lowData)}
      aria-pressed={lowData}
      title={lowData ? "Ahorro de datos: calidad baja (≈0,5 MB por minuto)" : "Calidad alta (≈1 MB por minuto). Tocá para ahorrar datos"}
    >
      {lowData ? "Ahorro" : "Alta"}
    </button>
  );
}

function Pages() {
  const route = useRoute();
  // Each page starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.name, route.name === "search" ? route.q : "id" in route ? route.id : ""]);
  switch (route.name) {
    case "album":
      return <CollectionView key={route.id} id={route.id} kind="album" />;
    case "playlist":
      return <CollectionView key={route.id} id={route.id} kind="playlist" />;
    case "artist":
      return <ArtistView key={route.id} id={route.id} />;
    case "downloads":
      return <DownloadsView />;
    case "library":
      return <LibraryView />;
    case "search":
      return <SearchView q={route.q} />;
    default:
      return <HomeView />;
  }
}

export default function App() {
  const [token, setTok] = useState(() => initToken());
  const [rejected, setRejected] = useState<string | null>(null);

  useEffect(() => {
    const on = () => { setRejected(localStorage.getItem("ytml.token")); clearToken(); setTok(null); };
    window.addEventListener("ytml:unauthorized", on);
    return () => window.removeEventListener("ytml:unauthorized", on);
  }, []);

  if (!token) return <TokenScreen rejected={rejected} onSave={(t) => { setToken(t); setTok(t); setRejected(null); }} />;

  return (
    <PlayerProvider>
      <MenuProvider>
      <SoundProvider>
        <nav className="top">
          <button className="icon" onClick={() => history.back()} aria-label="Atrás"><Icon name="back" size={28} /></button>
          <a className="brand" href="#/">YTML</a>
          <span className="navright">
            <DataSaver />
            <LibraryNav />
            <DownloadsNav />
          </span>
        </nav>
        <main>
          <Pages />
        </main>
        <NowPlaying />
      </SoundProvider>
      </MenuProvider>
    </PlayerProvider>
  );
}
