/* ==========================================================================
   CRYSTAL 1.5 — Hybride WebGL-Hintergrund- & Glas-Schicht (Variante B)

   Reine Optik, keine Fachlogik:
   - Nutzt genau EINEN gemeinsam genutzten WebGL-Kontext (GLAS_MAX_KONTEXTE = 1)
     über src/crystal15/glas-renderer.js.
   - Zeichnet den atmosphärischen sunrise15-/midnightSky-Hintergrund und die
     Lichtbrechung für bis zu 16 prominente Flächen (.seitenleiste, .kopfblock,
     .st-aktion, .st-k, .st-held). Wiederholte Zeilen/Tabellen bleiben reines
     transparentes CSS-Glas.
   - Setzt data-c15-renderer="webgl" | "css-glas" | "css-opak" am .sw-root.
   - 0 dauerhafte Animationsschleifen: aktualisiert nur bei Resize, Thema-/
     Intensitäts-/Ansichtswechsel sowie gedrosseltem Scroll/Zeiger (Einzel-rAF).
   - Automatische Abschaltung & Rückfall bei feldmodus, prefers-reduced-motion,
     prefers-reduced-transparency, prefers-contrast: more, forced-colors, print,
     document.hidden, außerhalb des Viewports oder fehlendem WebGL.
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import {
  GLAS_MAX_FLAECHEN,
  GLAS_STUFEN,
  glasRendererErstellen,
} from "./glas-renderer.js";

/** Prominente Einzel-Flächen, die für den gemeinsamen WebGL-Kontext registriert werden. */
export const PROMINENTE_SELEKTOREN = Object.freeze([
  ".seitenleiste",
  ".kopfblock",
  ".st-aktion",
  ".st-k",
  ".st-held",
]);

export const RENDERER_ATTRIBUT = "data-c15-renderer";

const SCHICHT_STIL = `
:root[data-v4-app] .sw-root[${RENDERER_ATTRIBUT}] { isolation: isolate; }
.c15-webgl-ebene {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: -1;
  pointer-events: none;
  display: block;
  background: transparent;
  opacity: 0;
}
.c15-webgl-ebene[data-aktiv="false"] { display: none; }
.c15-webgl-ebene[data-frame-ok="true"] { opacity: 1; }
@media print { .c15-webgl-ebene { display: none !important; } }
`;

/** Liest Thema, Materialstufe und Feldmodus rein aus dem DOM. */
export function leseDomKonfiguration(dokument, wurzel, feldmodusProp) {
  const rootEl = dokument && dokument.documentElement;
  const themaAttr =
    (rootEl && typeof rootEl.getAttribute === "function" &&
      (rootEl.getAttribute("data-v4-thema") || rootEl.getAttribute("data-thema"))) ||
    "hell";
  const thema = themaAttr === "dunkel" ? "dunkel" : "hell";
  const stufeAttr =
    rootEl && typeof rootEl.getAttribute === "function"
      ? rootEl.getAttribute("data-c15-glas")
      : null;
  const stufe = GLAS_STUFEN.includes(stufeAttr) ? stufeAttr : "standard";
  const feldmodusDom = !!(
    wurzel &&
    wurzel.classList &&
    typeof wurzel.classList.contains === "function" &&
    wurzel.classList.contains("feldmodus")
  );
  return {
    thema,
    stufe,
    feldmodus: feldmodusProp === true || feldmodusDom,
  };
}

/** Misst bis zu `maxAnzahl` sichtbare prominente Flächen für den WebGL-Raymarcher. */
export function messeProminenteFlaechen(
  wurzel,
  selektoren = PROMINENTE_SELEKTOREN,
  maxAnzahl = GLAS_MAX_FLAECHEN,
  viewportBreite = 0,
  viewportHoehe = 0
) {
  if (!wurzel || typeof wurzel.querySelectorAll !== "function") return [];
  const limit = Math.max(0, Math.min(GLAS_MAX_FLAECHEN, maxAnzahl || GLAS_MAX_FLAECHEN));
  const ergebnis = [];
  const gesehen = new Set();

  for (const sel of selektoren) {
    if (ergebnis.length >= limit) break;
    let knoten = [];
    try {
      knoten = Array.from(wurzel.querySelectorAll(sel));
    } catch {
      knoten = [];
    }
    for (let idx = 0; idx < knoten.length; idx += 1) {
      if (ergebnis.length >= limit) break;
      const el = knoten[idx];
      if (!el || gesehen.has(el) || typeof el.getBoundingClientRect !== "function") continue;
      gesehen.add(el);
      const r = el.getBoundingClientRect();
      if (!r || r.width < 8 || r.height < 8) continue;
      if (viewportHoehe > 0 && (r.bottom < 0 || r.top > viewportHoehe)) continue;
      if (viewportBreite > 0 && (r.right < 0 || r.left > viewportBreite)) continue;
      ergebnis.push({
        id: `${sel}#${idx}`,
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        halfWidth: r.width / 2,
        halfHeight: r.height / 2,
        radius: sel === ".seitenleiste" || sel === ".kopfblock" ? 0 : 20,
        continuous: sel !== ".seitenleiste" && sel !== ".kopfblock",
      });
    }
  }
  return ergebnis;
}

/**
 * Montiert die genau eine hybride WebGL-Hintergrund- und Glas-Schicht hinter `.sw-root`.
 * Props:
 *   - ansicht?: string    (löst beim Wechsel eine einmalige Neu-Messung aus)
 *   - feldmodus?: boolean (sofortige opake A11y-Abschaltung)
 */
export function GlasSchicht({ ansicht = "", feldmodus = false } = {}) {
  const canvasRef = useRef(null);
  const feldmodusRef = useRef(feldmodus);
  const aktualisiereRef = useRef(null);
  const [aktiv, setAktiv] = useState(false);
  const [frameOk, setFrameOk] = useState(false);

  useEffect(() => {
    feldmodusRef.current = feldmodus;
    if (typeof aktualisiereRef.current === "function") {
      aktualisiereRef.current();
    }
  }, [ansicht, feldmodus]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined" || typeof document === "undefined") return undefined;

    const wurzel = canvas.closest(".sw-root") || canvas.parentElement;
    if (!wurzel) return undefined;

    let getrennt = false;
    let messFrame = 0;
    const registrierteIds = new Set();

    const setzeRendererAttr = (st) => {
      if (getrennt || !wurzel || !st) return;
      const wert = st.modus || "css-glas";
      wurzel.setAttribute(RENDERER_ATTRIBUT, wert);
      setAktiv(wert === "webgl");
    };

    const konfStart = leseDomKonfiguration(document, wurzel, feldmodusRef.current);
    const renderer = glasRendererErstellen({
      canvas,
      wurzel,
      stufe: konfStart.stufe,
      thema: konfStart.thema,
      a11y: { feldmodus: konfStart.feldmodus },
      onModusWechsel: setzeRendererAttr,
      onFrameOk: (ok) => { if (!getrennt) setFrameOk(!!ok); },
    });

    const aktualisiereMasse = () => {
      if (getrennt) return;
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      if (vw <= 0 || vh <= 0) return;
      const konf = leseDomKonfiguration(document, wurzel, feldmodusRef.current);
      const st = renderer.konfigurationSetzen({
        stufe: konf.stufe,
        thema: konf.thema,
        a11y: { feldmodus: konf.feldmodus },
        width: vw,
        height: vh,
        dpr: window.devicePixelRatio || 1,
      });
      setzeRendererAttr(st);

      const neueIds = new Set();
      if (st.aktiv) {
        const flaechen = messeProminenteFlaechen(
          wurzel,
          PROMINENTE_SELEKTOREN,
          renderer.maxPanes() || GLAS_MAX_FLAECHEN,
          window.innerWidth || 0,
          window.innerHeight || 0
        );
        for (const f of flaechen) {
          neueIds.add(f.id);
          renderer.flaecheRegistrieren(f.id, f);
        }
      }
      for (const alteId of registrierteIds) {
        if (!neueIds.has(alteId)) renderer.flaecheEntfernen(alteId);
      }
      registrierteIds.clear();
      for (const id of neueIds) registrierteIds.add(id);
      renderer.zeichnenBeiBedarf();
    };

    const planeMessung = () => {
      if (getrennt || messFrame) return;
      if (typeof window.requestAnimationFrame === "function") {
        messFrame = window.requestAnimationFrame(() => {
          messFrame = 0;
          aktualisiereMasse();
        });
      } else {
        aktualisiereMasse();
      }
    };

    const onZeiger = (ev) => {
      if (getrennt || !renderer.istAktiv()) return;
      renderer.interaktionSetzen({
        pointer: { x: ev.clientX, y: ev.clientY },
        light: { x: ev.clientX - 100, y: ev.clientY - 160 },
      });
    };

    aktualisiereRef.current = planeMessung;
    aktualisiereMasse();

    window.addEventListener("resize", aktualisiereMasse, { passive: true });
    window.addEventListener("scroll", planeMessung, { passive: true, capture: true });
    window.addEventListener("pointermove", onZeiger, { passive: true });

    let mo = null;
    if (typeof MutationObserver === "function") {
      mo = new MutationObserver(planeMessung);
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-thema", "data-v4-thema", "data-c15-glas", "class"],
      });
      mo.observe(wurzel, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }

    return () => {
      getrennt = true;
      aktualisiereRef.current = null;
      if (messFrame && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(messFrame);
        messFrame = 0;
      }
      window.removeEventListener("resize", aktualisiereMasse);
      window.removeEventListener("scroll", planeMessung, { capture: true });
      window.removeEventListener("pointermove", onZeiger);
      if (mo) mo.disconnect();
      renderer.dispose();
      if (wurzel && typeof wurzel.removeAttribute === "function") {
        wurzel.removeAttribute(RENDERER_ATTRIBUT);
      }
    };
  }, []);

  return (
    <>
      <style>{SCHICHT_STIL}</style>
      <canvas
        ref={canvasRef}
        className="c15-webgl-ebene"
        data-aktiv={aktiv ? "true" : "false"}
        data-frame-ok={frameOk ? "true" : "false"}
        aria-hidden="true"
      />
    </>
  );
}

export default GlasSchicht;
