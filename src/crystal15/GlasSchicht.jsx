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

/** Prominente Einzel-Flächen, die für den gemeinsamen WebGL-Kontext registriert werden.
 *  Abgestufte/geclippte Flächen (.st-held, .c15-stufe) bleiben bewusst ausgenommen, damit kein
 *  rechteckiger 0-px-WebGL-Körper hinter ihrer geschwungenen Kontur hervortritt. */
export const PROMINENTE_SELEKTOREN = Object.freeze([
  ".seitenleiste",
  ".kopfblock",
  ".st-aktion",
  ".st-k",
]);

export const RENDERER_ATTRIBUT = "data-c15-renderer";
export const GL_FLAECHE_ATTRIBUT = "data-c15-gl";

/** Liest einen CSS-border-radius-Wert in Pixeln (inkl. %), begrenzt auf die halbe kleinere Kante. */
export function liesEckenRadius(el, breite, hoehe, fenster) {
  const maxR = Math.max(0, Math.min(breite, hoehe) / 2);
  if (!el || !fenster || typeof fenster.getComputedStyle !== "function") {
    return Math.min(20, maxR);
  }
  try {
    const raw = (fenster.getComputedStyle(el).borderTopLeftRadius || "").trim().split(/\s+/)[0] || "";
    const zahl = parseFloat(raw);
    if (!Number.isFinite(zahl) || zahl <= 0) return 0;
    const px = raw.endsWith("%") ? (zahl / 100) * Math.min(breite, hoehe) : zahl;
    return Math.max(0, Math.min(maxR, px));
  } catch {
    return 0;
  }
}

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
  viewportHoehe = 0,
  fenster = typeof window !== "undefined" ? window : null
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
      if (el.classList && (el.classList.contains("st-held") || el.classList.contains("c15-stufe"))) continue;
      if (fenster && typeof fenster.getComputedStyle === "function") {
        try {
          const cp = fenster.getComputedStyle(el).clipPath;
          if (cp && cp !== "none") continue;
        } catch {
          /* Ignore getComputedStyle Fehler */
        }
      }
      gesehen.add(el);
      const r = el.getBoundingClientRect();
      if (!r || r.width < 8 || r.height < 8) continue;
      if (viewportHoehe > 0 && (r.bottom < 0 || r.top > viewportHoehe)) continue;
      if (viewportBreite > 0 && (r.right < 0 || r.left > viewportBreite)) continue;
      const radius = liesEckenRadius(el, r.width, r.height, fenster);
      const overrides =
        sel === ".kopfblock"
          ? { depth: 4, dome: 0.4, shadow: 0.06, sheen: 0.14 }
          : sel === ".seitenleiste"
            ? { dome: 0.06, shadow: 0.16, sheen: 0.18 }
            : null;
      ergebnis.push({
        id: `${sel}#${idx}`,
        element: el,
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        halfWidth: r.width / 2,
        halfHeight: r.height / 2,
        radius,
        continuous: radius >= 4 && sel !== ".kopfblock",
        ...(overrides ? { overrides } : null),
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
    const markierteElemente = new Map();
    let elObserver = null;

    const markierungenLeeren = () => {
      for (const el of markierteElemente.values()) {
        if (el && typeof el.removeAttribute === "function") el.removeAttribute(GL_FLAECHE_ATTRIBUT);
        if (elObserver && typeof elObserver.unobserve === "function") elObserver.unobserve(el);
      }
      markierteElemente.clear();
    };

    const setzeRendererAttr = (st) => {
      if (getrennt || !wurzel || !st) return;
      const wert = st.modus || "css-glas";
      wurzel.setAttribute(RENDERER_ATTRIBUT, wert);
      if (wert !== "webgl") markierungenLeeren();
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
      const neueElemente = new Map();
      if (st.aktiv) {
        const flaechen = messeProminenteFlaechen(
          wurzel,
          PROMINENTE_SELEKTOREN,
          renderer.maxPanes() || GLAS_MAX_FLAECHEN,
          window.innerWidth || 0,
          window.innerHeight || 0,
          window
        );
        for (const f of flaechen) {
          const { element, ...glDaten } = f;
          const glModus = renderer.flaecheRegistrieren(f.id, glDaten);
          if (glModus === "webgl") {
            neueIds.add(f.id);
            if (element && typeof element.setAttribute === "function") {
              element.setAttribute(GL_FLAECHE_ATTRIBUT, "1");
              neueElemente.set(f.id, element);
              if (elObserver && typeof elObserver.observe === "function") {
                elObserver.observe(element);
              }
            }
          } else if (element && typeof element.removeAttribute === "function") {
            element.removeAttribute(GL_FLAECHE_ATTRIBUT);
          }
        }
      }
      for (const [alteId, altEl] of markierteElemente.entries()) {
        if (!neueElemente.has(alteId) || neueElemente.get(alteId) !== altEl) {
          if (altEl && typeof altEl.removeAttribute === "function") {
            altEl.removeAttribute(GL_FLAECHE_ATTRIBUT);
          }
          if (elObserver && typeof elObserver.unobserve === "function" && altEl) {
            elObserver.unobserve(altEl);
          }
        }
      }
      markierteElemente.clear();
      for (const [id, el] of neueElemente.entries()) markierteElemente.set(id, el);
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

    const ZEIGER_MIN_ABSTAND_MS = 32;
    const ZEIGER_MAX_ABSTAND_MS = 250;
    const ZEIGER_LANGSAM_MS = 24;
    let zeigerFrame = 0;
    let zeigerMessFrame = 0;
    let zeigerTimer = 0;
    let zeigerOffen = null;
    let zeigerLetzterTs = 0;
    let emaFrameMs = 0;

    const jetztMs = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
    const zeigerAbstandMs = () => Math.max(ZEIGER_MIN_ABSTAND_MS, Math.min(ZEIGER_MAX_ABSTAND_MS, Math.ceil(emaFrameMs * 3)));
    const aktualisiereFrameEma = (dt) => {
      if (!Number.isFinite(dt) || dt < 0) return;
      /* Normale 60-Hz-Frames (<= 24 ms inkl. vsync) gelten als schnell (< 8 ms GPU-Last) → volle 32 ms. */
      const sample = dt <= ZEIGER_LANGSAM_MS ? Math.min(8, dt) : dt;
      emaFrameMs = emaFrameMs === 0 ? sample : emaFrameMs * 0.6 + sample * 0.4;
    };

    const zeigerAnwenden = () => {
      zeigerFrame = 0;
      if (getrennt || !zeigerOffen || !renderer.istAktiv()) {
        zeigerOffen = null;
        return;
      }
      const { x, y } = zeigerOffen;
      zeigerOffen = null;
      const t0 = jetztMs();
      zeigerLetzterTs = t0;
      renderer.interaktionSetzen({
        pointer: { x, y },
        light: { x: x - 100, y: y - 160 },
      });
      if (!zeigerMessFrame && typeof window.requestAnimationFrame === "function") {
        /* Misst die reale Frame-Dauer nach dem eingeplanten WebGL-Draw (keine Schleife: läuft genau 1× je Draw). */
        zeigerMessFrame = window.requestAnimationFrame(() => {
          zeigerMessFrame = 0;
          if (getrennt) return;
          aktualisiereFrameEma(jetztMs() - t0);
        });
      }
    };

    const zeigerPlanen = () => {
      if (zeigerFrame || zeigerTimer || getrennt) return;
      const abstand = zeigerAbstandMs();
      const rest = abstand - (jetztMs() - zeigerLetzterTs);
      const langsam = emaFrameMs > ZEIGER_LANGSAM_MS;
      if ((rest > 0 || langsam) && typeof window.setTimeout === "function") {
        const warte = Math.max(langsam ? abstand : 0, Math.ceil(rest));
        zeigerTimer = window.setTimeout(() => {
          zeigerTimer = 0;
          if (getrennt || !zeigerOffen) return;
          if (langsam) {
            zeigerAnwenden();
          } else if (typeof window.requestAnimationFrame === "function") {
            zeigerFrame = window.requestAnimationFrame(zeigerAnwenden);
          } else {
            zeigerAnwenden();
          }
        }, warte);
        return;
      }
      if (typeof window.requestAnimationFrame === "function") {
        zeigerFrame = window.requestAnimationFrame(zeigerAnwenden);
      } else if (typeof window.setTimeout === "function") {
        zeigerTimer = window.setTimeout(zeigerAnwenden, 0);
      }
    };

    const onZeiger = (ev) => {
      if (getrennt || !renderer.istAktiv()) return;
      zeigerOffen = { x: ev.clientX, y: ev.clientY };
      zeigerPlanen();
    };

    if (typeof window.ResizeObserver === "function") {
      try {
        elObserver = new window.ResizeObserver(planeMessung);
      } catch {
        elObserver = null;
      }
    }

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
      zeigerOffen = null;
      if (zeigerTimer && typeof window.clearTimeout === "function") {
        window.clearTimeout(zeigerTimer);
        zeigerTimer = 0;
      }
      if (zeigerFrame && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(zeigerFrame);
        zeigerFrame = 0;
      }
      if (zeigerMessFrame && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(zeigerMessFrame);
        zeigerMessFrame = 0;
      }
      if (messFrame && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(messFrame);
        messFrame = 0;
      }
      window.removeEventListener("resize", aktualisiereMasse);
      window.removeEventListener("scroll", planeMessung, { capture: true });
      window.removeEventListener("pointermove", onZeiger);
      if (mo) mo.disconnect();
      if (elObserver && typeof elObserver.disconnect === "function") elObserver.disconnect();
      markierungenLeeren();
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
