/* ==========================================================================
   DIE MARKE — CENTRIC (Crystal 1.5)

   Zentrale Markenquelle sind die fünf unveränderten Original-SVGs unter
   public/marke/ (identisch zu referenz/marke/, SHA-256 verifiziert):
     - centric15-logo.svg    helle Fläche im hellen Modus (Kombimarke)
     - centric15-icon.svg    kleines Symbol im hellen Modus & dunkler Leiste
     - centric15-inverse.svg dunkle Seitenleiste im hellen Modus (Kombimarke)
     - amber-inverse.svg     Midnight Amber (Kombimarke)
     - amber-icon.svg        Midnight Amber (kleines Symbol)

   Einbindung als <img> verhindert kollidierende Gradient-IDs zwischen
   mehreren SVG-Instanzen, bewahrt alle Verläufe und Innenreflexe unverändert
   und kommt ohne CSS-Filter aus.
   ========================================================================== */
import React from "react";

export const MARKEN_SVGS = Object.freeze({
  logoHell: "/marke/centric15-logo.svg",
  iconHell: "/marke/centric15-icon.svg",
  inverseHell: "/marke/centric15-inverse.svg",
  inverseDunkel: "/marke/amber-inverse.svg",
  iconDunkel: "/marke/amber-icon.svg",
});

const LOCKUP_VERHAELTNIS = 410 / 100;

/** Wählt das passende quadratische Bildmarken-SVG (ohne CSS-Filter). */
export const markenIconPfad = (dunkel = false) =>
  dunkel ? MARKEN_SVGS.iconDunkel : MARKEN_SVGS.iconHell;

/** Wählt die passende Kombimarke (C-Kachel + Wortmarke CENTRIC) nach Modus und Fläche. */
export const markenLockupPfad = ({ dunkel = false, dunkleFlaeche = false } = {}) => {
  if (dunkel) return MARKEN_SVGS.inverseDunkel;
  if (dunkleFlaeche) return MARKEN_SVGS.inverseHell;
  return MARKEN_SVGS.logoHell;
};

/**
 * Die quadratische Bildmarke als unverändertes SVG-Bild.
 * Ohne `alt` ist sie dekorativ (`aria-hidden="true"`), sodass neben einem
 * Lockup oder einer sichtbaren Beschriftung kein doppelter Name entsteht.
 */
export function Marke({
  size = 38,
  id,
  kante = false,
  dunkel = false,
  alt = "",
  style,
  className = "",
  ...rest
}) {
  void id;
  void kante;
  const hatName = Boolean(alt || rest["aria-label"]);
  return (
    <img
      src={markenIconPfad(dunkel)}
      alt={alt}
      width={size}
      height={size}
      aria-hidden={hatName ? undefined : "true"}
      draggable={false}
      className={className ? `marke-bild ${className}` : "marke-bild"}
      {...rest}
      style={{ display: "block", flexShrink: 0, ...style }}
    />
  );
}

/**
 * Die Kombimarke (C-Kachel + Schriftzug CENTRIC) als ein einziges <img>.
 * Verhindert doppeltes C, doppelten Schriftzug und Gradient-ID-Kollisionen.
 */
export function MarkenLockup({
  hoehe = 26,
  dunkel = false,
  dunkleFlaeche = false,
  alt = "CENTRIC",
  className = "",
  style,
  ...rest
}) {
  const breite = Math.round(hoehe * LOCKUP_VERHAELTNIS * 10) / 10;
  return (
    <img
      src={markenLockupPfad({ dunkel, dunkleFlaeche })}
      alt={alt}
      width={breite}
      height={hoehe}
      draggable={false}
      className={className ? `wortmarke ${className}` : "wortmarke"}
      {...rest}
      style={{ display: "block", flexShrink: 0, ...style }}
    />
  );
}

/**
 * Kompatibilitäts-Wrapper für bestehende Wortmarke-Aufrufer.
 * Rendert die aktuelle Crystal-1.5-Kombimarke aus public/marke/.
 */
export function Wortmarke({
  hell = false,
  dunkel = false,
  hoehe = 13,
  alt = "CENTRIC",
  className = "",
  style,
  ...rest
}) {
  const istMidnight = dunkel === true;
  const aufDunkel = hell === true || istMidnight;
  const zielHoehe = hoehe <= 18 ? Math.round(hoehe * 1.9) : hoehe;
  return (
    <MarkenLockup
      hoehe={zielHoehe}
      dunkel={istMidnight}
      dunkleFlaeche={aufDunkel && !istMidnight}
      alt={alt}
      className={className}
      style={style}
      {...rest}
    />
  );
}

/* Farbverläufe für die synchrone Canvas-Abtastung der Startsequenz (spiegeln
   die Original-SVGs centric15-icon.svg und amber-icon.svg ohne Alt-Petrol). */
const CANVAS_PALETTE = Object.freeze({
  hell: Object.freeze({
    stopps: ["#ffac78", "#ce5421", "#812c12", "#48190e", "#a14010"],
    core: ["#381207", "#571a0b", "#ffb360"],
    edge: ["#ffffff", "#ffdfb4", "#ffc589"],
  }),
  dunkel: Object.freeze({
    stopps: ["#b9cddd", "#645955", "#252533", "#110e12", "#f09847"],
    core: ["#0d1017", "#101e2c", "#ffb360"],
    edge: ["#ffffff", "#d7e2ff", "#ffc589"],
  }),
});

/** Squircle-Pfad analog `<path id="tile">` in centric15-icon.svg / amber-icon.svg. */
function tilePfad(c) {
  c.beginPath();
  c.moveTo(50, 1.5);
  c.bezierCurveTo(9, 1.5, 1.5, 9, 1.5, 50);
  c.bezierCurveTo(1.5, 91, 9, 98.5, 50, 98.5);
  c.bezierCurveTo(91, 98.5, 98.5, 91, 98.5, 50);
  c.bezierCurveTo(98.5, 9, 91, 1.5, 50, 1.5);
  c.closePath();
}

/**
 * Dieselbe Crystal-1.5-Bildmarke synchron auf ein Canvas (`groesse` px) für
 * die Partikel-Abtastung der Startsequenz (keine Netz-/Ladeverzögerung).
 */
export function markeAufCanvas(c, groesse, palette) {
  const istDunkel = Boolean(
    palette && typeof palette.bg === "string" && palette.bg.toLowerCase() === "#060b13",
  );
  const p = istDunkel ? CANVAS_PALETTE.dunkel : CANVAS_PALETTE.hell;
  const s = groesse / 100;
  c.save();
  c.scale(s, s);

  const g = c.createLinearGradient(13, 0, 80, 100);
  g.addColorStop(0, p.stopps[0]);
  g.addColorStop(0.23, p.stopps[1]);
  g.addColorStop(0.55, p.stopps[2]);
  g.addColorStop(0.83, p.stopps[3]);
  g.addColorStop(1, p.stopps[4]);
  tilePfad(c);
  c.fillStyle = g;
  c.fill();

  const core = c.createRadialGradient(62, 51, 0, 62, 51, 55);
  core.addColorStop(0, `${p.core[0]}d9`);
  core.addColorStop(0.82, `${p.core[1]}24`);
  core.addColorStop(1, `${p.core[2]}42`);
  tilePfad(c);
  c.fillStyle = core;
  c.fill();

  const edge = c.createLinearGradient(0, 0, 40, 100);
  edge.addColorStop(0, p.edge[0]);
  edge.addColorStop(0.25, p.edge[1]);
  edge.addColorStop(1, p.edge[2]);
  tilePfad(c);
  c.strokeStyle = edge;
  c.lineWidth = 2.4;
  c.stroke();

  const R = 20.5;
  const ex = 66.7;
  const ey1 = 36.6;
  const ey2 = 63.4;
  const halbe = (ey2 - ey1) / 2;
  const my = (ey1 + ey2) / 2;
  const cx = ex - Math.sqrt(R * R - halbe * halbe);
  const w = Math.atan2(halbe, ex - cx);
  const ivory = c.createLinearGradient(0, 29, 35, 71);
  ivory.addColorStop(0, "#ffffff");
  ivory.addColorStop(0.68, "#fff4e2");
  ivory.addColorStop(1, "#ffdfb7");
  c.strokeStyle = ivory;
  c.lineWidth = 10.4;
  c.lineCap = "round";
  c.beginPath();
  c.arc(cx, my, R, -w, w, true);
  c.stroke();

  const sun = c.createRadialGradient(67.5, 48.2, 0.5, 69, 50, 5.1);
  sun.addColorStop(0, "#fff4c9");
  sun.addColorStop(0.4, "#ffce74");
  sun.addColorStop(1, "#ff842c");
  c.fillStyle = sun;
  c.beginPath();
  c.arc(69, 50, 5.1, 0, Math.PI * 2);
  c.fill();

  c.restore();
}
