// Block 11: the Sound sheet, opened from the big player and the library.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { eq, useEqHealth } from "./eq";
import { Icon } from "./icons";
import { sound, useSound } from "./sound";
import { MIX_SECS, PRESETS } from "./soundcore";

const SoundCtx = createContext<() => void>(() => {});

/** Opens the Sound sheet. */
export function useSoundSheet() {
  return useContext(SoundCtx);
}

const minutes = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min`);

/** What to read after the trial with the phone locked. */
function Trial() {
  const h = useEqHealth();
  const verdict = h.watched < 5 ? "Reproducí música para empezar a medir."
    : `Escuchado: ${minutes(h.watched)}. Cortes: ${h.cuts}${h.cuts ? ` (${h.lost.toFixed(1)} s en total)` : ""}. Veces que se detuvo: ${h.stops}.`;
  return (
    <div className="trial">
      <p className="small"><b>Prueba:</b> dejá música sonando 20 a 30 minutos con la pantalla bloqueada y después mirá esto. La medición es aproximada: lo que escuches vale más.</p>
      <p className="small" role="status">{verdict}</p>
      <button className="chip" onClick={eq.resetHealth}>Medir de nuevo</button>
    </div>
  );
}

function SoundSheet() {
  const s = useSound();
  return (
    <div className="soundform">
      <label className="switchrow">
        <input type="checkbox" role="switch" checked={s.level} onChange={(e) => sound.set({ level: e.target.checked })} />
        <div className="meta">
          <div>Volumen parejo</div>
          <div className="small">Baja las canciones más fuertes para que no haya saltos de volumen.</div>
        </div>
      </label>
      <h3 id="mixlabel">Transición entre canciones</h3>
      <div className="chips" role="group" aria-labelledby="mixlabel">
        {MIX_SECS.map((n) => (
          <button key={n} className={s.mix === n ? "chip on" : "chip"} aria-pressed={s.mix === n} onClick={() => sound.set({ mix: n })}>
            {n ? `${n} s` : "Apagada"}
          </button>
        ))}
      </div>
      <p className="small">Una canción baja mientras entra la otra. Los temas seguidos de un mismo álbum no se mezclan.</p>
      <label className="switchrow">
        <input type="checkbox" role="switch" checked={s.eq} onChange={(e) => sound.set({ eq: e.target.checked })} />
        <div className="meta">
          <div>Ecualizador (a prueba)</div>
          <div className="small">Puede entrecortarse con la pantalla bloqueada. Si pasa, apagalo y el sonido vuelve a ser el de siempre.</div>
        </div>
      </label>
      {s.eq && (
        <>
          <div className="chips" role="group" aria-label="Ajuste del ecualizador">
            {PRESETS.map((p) => (
              <button key={p.id} className={s.preset === p.id ? "chip on" : "chip"} aria-pressed={s.preset === p.id} onClick={() => sound.set({ preset: p.id })}>{p.name}</button>
            ))}
          </div>
          <Trial />
        </>
      )}
    </div>
  );
}

export function SoundProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  // The phone's back button closes it instead of leaving the page.
  useEffect(() => {
    if (!open) return;
    history.pushState({ menu: true }, "");
    const onPop = () => setOpen(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);
  const close = () => {
    if (history.state?.menu) history.back();
    else setOpen(false);
  };
  return (
    <SoundCtx.Provider value={show}>
      {children}
      {open && (
        <div className="sheetback" onClick={close}>
          <div className="sheet" role="dialog" aria-label="Sonido" onClick={(e) => e.stopPropagation()}>
            <div className="sheethead">
              <div className="meta"><div className="title">Sonido</div></div>
              <button className="icon" onClick={close} aria-label="Cerrar sonido"><Icon name="close" /></button>
            </div>
            <SoundSheet />
          </div>
        </div>
      )}
    </SoundCtx.Provider>
  );
}

/** The row in the library. */
export function SoundRow() {
  const show = useSoundSheet();
  return <button className="sheetitem" onClick={show}><Icon name="tune" /> Sonido: volumen, transiciones y ecualizador</button>;
}
