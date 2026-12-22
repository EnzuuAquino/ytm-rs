// Block 10: Home, YouTube Music's own rows for the account.
import { useCallback, useEffect, useRef, useState } from "react";
import { account, useAccount } from "./account";
import { api } from "./api";
import { CardRow, SearchBar, Status, TrackList } from "./components";
import { useOnline } from "./downloads";
import { href } from "./router";
import type { Home, Shelf } from "./types";

/** Home is asked for again after this long (ms): it changes with what's played. */
const FRESH = 10 * 60 * 1000;

/** The rows seen, by filter, so going back to Home is instant. One account's only. */
const kept = { who: "", pages: new Map<string, { home: Home; at: number }>() };

function pagesOf(who: string) {
  if (kept.who !== who) {
    kept.who = who;
    kept.pages.clear();
  }
  return kept.pages;
}

function ShelfRow({ s }: { s: Shelf }) {
  if ("Cards" in s.kind) return <CardRow title={s.title} cards={s.kind.Cards} />;
  const { tracks, rows } = s.kind.Songs;
  if (tracks.length === 0) return null;
  return (
    <section>
      <h2>{s.title}</h2>
      <TrackList tracks={tracks} rows={Math.min(rows, tracks.length)} />
    </section>
  );
}

function Rows({ who }: { who: string }) {
  const [params, setParams] = useState("");
  const [home, setHome] = useState<Home | null>(() => pagesOf(who).get("")?.home ?? null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState(false);
  const [tries, setTries] = useState(0);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const shown = useRef(params);
  shown.current = params;

  useEffect(() => {
    const pages = pagesOf(who);
    const had = pages.get(params);
    setError(null);
    setMoreError(false);
    setHome(had?.home ?? null);
    if (had && Date.now() - had.at < FRESH) return;
    const ctrl = new AbortController();
    api.home(params || undefined, ctrl.signal).then(
      (h) => { pages.set(params, { home: h, at: Date.now() }); setHome(h); },
      // The rows from before stay if there are any.
      (e: Error) => { if (e.name !== "AbortError" && !had) setError(e.message); },
    );
    return () => ctrl.abort();
  }, [who, params, tries]);

  const more = useCallback(async () => {
    if (!home?.more || busy.current) return;
    busy.current = true;
    setMoreError(false);
    try {
      const next = await api.homeMore(home.more);
      const all = { ...home, shelves: [...home.shelves, ...next.shelves], more: next.more };
      const page = pagesOf(who).get(params);
      // Another Home came meanwhile (a filter, a refresh): these rows aren't its.
      if (page?.home === home) {
        page.home = all;
        if (shown.current === params) setHome(all);
      }
    } catch {
      setMoreError(true);
    }
    busy.current = false;
  }, [home, params, who]);

  // More rows as the end comes near.
  useEffect(() => {
    const el = end.current;
    if (!el || !home?.more || moreError) return;
    const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) void more(); }, { rootMargin: "600px" });
    o.observe(el);
    return () => o.disconnect();
  }, [home, more, moreError]);

  // The chips stay in place while a filter loads.
  const chips = useRef<Home["chips"]>([]);
  if (home?.chips.length) chips.current = home.chips;
  return (
    <>
      {chips.current.length > 0 && (
        <div className="moods">
          {chips.current.map((c) => {
            // A selected chip's own parameters clear it.
            const on = home ? c.selected : false;
            return (
              <button key={c.title} className={on ? "chip on" : "chip"} aria-pressed={on} onClick={() => setParams(on ? "" : c.params ?? "")}>
                {c.title}
              </button>
            );
          })}
        </div>
      )}
      <Status loading={!home && !error} error={error ?? undefined} />
      {error && <p className="center"><button className="chip" onClick={() => setTries(tries + 1)}>Reintentar</button></p>}
      {home?.shelves.map((s, i) => <ShelfRow key={i} s={s} />)}
      {home && home.shelves.length === 0 && !home.more && <p className="msg">YouTube Music no mandó recomendaciones.</p>}
      <div ref={end} />
      {home?.more && (moreError
        ? <p className="center"><button className="chip" onClick={() => void more()}>Cargar más</button></p>
        : <div className="spinner" aria-label="Cargando" />)}
    </>
  );
}

export function HomeView() {
  const a = useAccount();
  const online = useOnline();
  const who = a?.signed_in ? "in:" + (a.name ?? "") : "out";
  useEffect(() => void account.refresh(), []);
  return (
    <div className="page home">
      <SearchBar q="" />
      {!online ? (
        <p className="msg">
          Sin conexión. Podés escuchar lo que descargaste en <a className="link" href={href({ name: "downloads" })}>Descargas</a>.
        </p>
      ) : (
        <>
          {a && !a.signed_in && (
            <p className="small">Estas son recomendaciones generales. <a className="link" href={href({ name: "library" })}>Conectá tu cuenta</a> para ver las tuyas.</p>
          )}
          <Rows key={who} who={who} />
        </>
      )}
    </div>
  );
}
