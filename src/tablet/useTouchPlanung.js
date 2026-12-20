/* ==========================================================================
   TABLET-MONATSPLAN — Touch-/Zeiger-Zustandsautomat (TABLET-05 + 06)

   Reine Zustandsübergänge (testbar ohne DOM) und React-Hook `useTouchPlanung`:
     - Tap, Long-Press, Schwellenwert-Drag-and-Drop sauber getrennt vom
       normalen Scrollen (bei Touch startet Ziehen erst nach Long-Press;
       frühe Bewegung über der Schwelle gibt die Geste an das native Scrollen ab).
     - Mehrfachauswahl: Dienste, Zeitraum (normalisiert von <= bis), Mitarbeiter.
     - Begrenzter Undo/Redo-Stapel mit Rücknahme- und Wiederholen-Aktionen.
     - Gleichwertige reine Tippen-Alternative ohne Drag (WCAG 2.5.7):
       Quelle antippen/markieren -> Zielzelle antippen -> ablegen.
     - Zwei-Finger-Zoom-Grenzen ohne Browser-Zoom zu blockieren
       (kein bedingungsloses preventDefault, `touch-action` bleibt mit pinch-zoom).
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export const ZOOM_MIN = 0.65;
export const ZOOM_MAX = 1.6;
export const ZOOM_SCHRITT = 0.15;
export const ZOOM_STANDARD = 1;
export const DRAG_SCHWELLE_PX = 10;
export const LONG_PRESS_MS = 420;
export const VERLAUF_LIMIT = 50;

// zeit-ok: Gesten-Dauer und Verlaufs-Zeitstempel für den interaktiven Touch-Zustandsautomaten.
const jetztMs = () => Date.now();

/** Begrenzt einen Zoomfaktor sauber auf [min, max] und rundet auf zwei Nachkommastellen. */
export function zoomBegrenzen(wert, min = ZOOM_MIN, max = ZOOM_MAX) {
  const num = Number(wert);
  if (!Number.isFinite(num)) return ZOOM_STANDARD;
  const geklemmt = Math.min(max, Math.max(min, num));
  return Math.round(geklemmt * 100) / 100;
}

/** Euklidischer Abstand zwischen zwei Zeigerpunkten { x, y }. */
export function pointerAbstand(p1, p2) {
  if (!p1 || !p2) return 0;
  return Math.hypot((p2.x ?? 0) - (p1.x ?? 0), (p2.y ?? 0) - (p1.y ?? 0));
}

/** Berechnet den begrenzten Pinch-Zoom aus Basiszoom, Startabstand und aktuellem Fingerabstand. */
export function zoomBerechnen(basisZoom, startAbstand, aktuellerAbstand, min = ZOOM_MIN, max = ZOOM_MAX) {
  if (!Number.isFinite(startAbstand) || startAbstand <= 0 || !Number.isFinite(aktuellerAbstand) || aktuellerAbstand <= 0) {
    return zoomBegrenzen(basisZoom, min, max);
  }
  return zoomBegrenzen(basisZoom * (aktuellerAbstand / startAbstand), min, max);
}

/** Normalisiert ein Datumsintervall, sodass `von <= bis` gilt (ISO-Datum YYYY-MM-DD). */
export function zeitraumNormalisieren(a, b) {
  if (!a && !b) return { von: null, bis: null };
  if (a && !b) return { von: a, bis: a };
  if (!a && b) return { von: b, bis: b };
  return a <= b ? { von: a, bis: b } : { von: b, bis: a };
}

/** Prüft, ob ein ISO-Datum im gewählten Zeitraum liegt. */
export function istDatumImZeitraum(datum, zeitraum) {
  if (!datum || !zeitraum || !zeitraum.von || !zeitraum.bis) return false;
  return datum >= zeitraum.von && datum <= zeitraum.bis;
}

/* --- Reiner Zeiger-Zustandsautomat -------------------------------------- */

export function zeigerZustandAnfang() {
  return {
    phase: "leer",          // leer | gedrueckt | langdruck | ziehen | scrollend | pinch
    zeigerId: null,
    zeigerTyp: null,        // touch | pen | mouse
    startX: 0,
    startY: 0,
    aktuellX: 0,
    aktuellY: 0,
    schluessel: null,
    nutzlast: null,
    gestartetAm: 0,
    dragAktiv: false,
    ziel: null,
    pinchStartAbstand: 0,
    pinchBasisZoom: ZOOM_STANDARD,
  };
}

/**
 * Reiner Zustandsübergang für Zeiger-, Long-Press- und Pinch-Ereignisse.
 * Gibt `{ zustand, aktion }` zurück.
 *
 * Mögliche Aktionen:
 *   null | { typ: "tap", schluessel, nutzlast }
 *        | { typ: "langdruck", schluessel, nutzlast }
 *        | { typ: "drag-start", schluessel, nutzlast, x, y }
 *        | { typ: "ablegen", schluessel, nutzlast, ziel }
 *        | { typ: "abbruch", schluessel }
 *        | { typ: "zoom", zoom }
 */
export function zeigerUebergang(zustand, ereignis, optionen = {}) {
  const schwelle = optionen.dragSchwellePx ?? DRAG_SCHWELLE_PX;
  const zoomMin = optionen.zoomMin ?? ZOOM_MIN;
  const zoomMax = optionen.zoomMax ?? ZOOM_MAX;
  const direktZiehen = optionen.direktZiehen === true;

  if (!ereignis || !ereignis.typ) return { zustand, aktion: null };

  switch (ereignis.typ) {
    case "PINCH_START": {
      const abstand = pointerAbstand(ereignis.p1, ereignis.p2);
      if (abstand <= 0) return { zustand, aktion: null };
      return {
        zustand: {
          ...zeigerZustandAnfang(),
          phase: "pinch",
          pinchStartAbstand: abstand,
          pinchBasisZoom: zoomBegrenzen(ereignis.basisZoom ?? ZOOM_STANDARD, zoomMin, zoomMax),
        },
        aktion: null,
      };
    }

    case "PINCH_MOVE": {
      if (zustand.phase !== "pinch") return { zustand, aktion: null };
      const abstand = pointerAbstand(ereignis.p1, ereignis.p2);
      const neuerZoom = zoomBerechnen(zustand.pinchBasisZoom, zustand.pinchStartAbstand, abstand, zoomMin, zoomMax);
      return { zustand, aktion: { typ: "zoom", zoom: neuerZoom } };
    }

    case "PINCH_END": {
      if (zustand.phase !== "pinch") return { zustand, aktion: null };
      return { zustand: zeigerZustandAnfang(), aktion: null };
    }

    case "POINTER_DOWN": {
      if (zustand.phase === "pinch") return { zustand, aktion: null };
      const x = ereignis.x ?? 0;
      const y = ereignis.y ?? 0;
      return {
        zustand: {
          ...zeigerZustandAnfang(),
          phase: "gedrueckt",
          zeigerId: ereignis.zeigerId ?? null,
          zeigerTyp: ereignis.zeigerTyp ?? "touch",
          startX: x,
          startY: y,
          aktuellX: x,
          aktuellY: y,
          schluessel: ereignis.schluessel ?? null,
          nutzlast: ereignis.nutzlast ?? null,
          gestartetAm: ereignis.zeit ?? 0,
        },
        aktion: null,
      };
    }

    case "LONG_PRESS_TIMER": {
      if (zustand.phase !== "gedrueckt") return { zustand, aktion: null };
      const weg = Math.hypot(zustand.aktuellX - zustand.startX, zustand.aktuellY - zustand.startY);
      if (weg >= schwelle) return { zustand, aktion: null };
      return {
        zustand: { ...zustand, phase: "langdruck" },
        aktion: { typ: "langdruck", schluessel: zustand.schluessel, nutzlast: zustand.nutzlast },
      };
    }

    case "POINTER_MOVE": {
      if (ereignis.zeigerId != null && zustand.zeigerId != null && ereignis.zeigerId !== zustand.zeigerId) {
        return { zustand, aktion: null };
      }
      const x = ereignis.x ?? zustand.aktuellX;
      const y = ereignis.y ?? zustand.aktuellY;
      const weg = Math.hypot(x - zustand.startX, y - zustand.startY);

      if (zustand.phase === "gedrueckt") {
        if (weg < schwelle) {
          return { zustand: { ...zustand, aktuellX: x, aktuellY: y }, aktion: null };
        }
        // Maus/Stift dürfen mit `direktZiehen` (oder generell Maus) direkt nach Schwellenwert ziehen;
        // Touch ohne vorherigen Long-Press gibt die Bewegung sauber an das native Scrollen ab.
        const darfDirektZiehen = direktZiehen || zustand.zeigerTyp === "mouse";
        if (!darfDirektZiehen) {
          return {
            zustand: { ...zustand, phase: "scrollend", aktuellX: x, aktuellY: y, dragAktiv: false },
            aktion: { typ: "abbruch", schluessel: zustand.schluessel },
          };
        }
        return {
          zustand: {
            ...zustand,
            phase: "ziehen",
            aktuellX: x,
            aktuellY: y,
            dragAktiv: true,
            ziel: ereignis.ziel !== undefined ? ereignis.ziel : zustand.ziel,
          },
          aktion: { typ: "drag-start", schluessel: zustand.schluessel, nutzlast: zustand.nutzlast, x, y },
        };
      }

      if (zustand.phase === "langdruck") {
        if (weg < schwelle) {
          return { zustand: { ...zustand, aktuellX: x, aktuellY: y }, aktion: null };
        }
        return {
          zustand: {
            ...zustand,
            phase: "ziehen",
            aktuellX: x,
            aktuellY: y,
            dragAktiv: true,
            ziel: ereignis.ziel !== undefined ? ereignis.ziel : zustand.ziel,
          },
          aktion: { typ: "drag-start", schluessel: zustand.schluessel, nutzlast: zustand.nutzlast, x, y },
        };
      }

      if (zustand.phase === "ziehen") {
        return {
          zustand: {
            ...zustand,
            aktuellX: x,
            aktuellY: y,
            ziel: ereignis.ziel !== undefined ? ereignis.ziel : zustand.ziel,
          },
          aktion: null,
        };
      }

      return { zustand, aktion: null };
    }

    case "ZIEL_SETZEN": {
      if (zustand.phase !== "ziehen") return { zustand, aktion: null };
      return { zustand: { ...zustand, ziel: ereignis.ziel ?? null }, aktion: null };
    }

    case "POINTER_UP": {
      if (ereignis.zeigerId != null && zustand.zeigerId != null && ereignis.zeigerId !== zustand.zeigerId) {
        return { zustand, aktion: null };
      }
      if (zustand.phase === "gedrueckt") {
        const aktion = { typ: "tap", schluessel: zustand.schluessel, nutzlast: zustand.nutzlast };
        return { zustand: zeigerZustandAnfang(), aktion };
      }
      if (zustand.phase === "ziehen") {
        const endZiel = ereignis.ziel !== undefined ? ereignis.ziel : zustand.ziel;
        const aktion = endZiel
          ? { typ: "ablegen", schluessel: zustand.schluessel, nutzlast: zustand.nutzlast, ziel: endZiel }
          : { typ: "abbruch", schluessel: zustand.schluessel };
        return { zustand: zeigerZustandAnfang(), aktion };
      }
      return { zustand: zeigerZustandAnfang(), aktion: null };
    }

    case "POINTER_CANCEL": {
      const aktion = zustand.phase === "ziehen" || zustand.phase === "langdruck"
        ? { typ: "abbruch", schluessel: zustand.schluessel }
        : null;
      return { zustand: zeigerZustandAnfang(), aktion };
    }

    default:
      return { zustand, aktion: null };
  }
}

/* --- Mehrfachauswahl (Dienste / Zeitraum / Mitarbeiter) ----------------- */

export function auswahlAnfang() {
  return {
    dienste: [],
    mitarbeiter: [],
    zeitraum: { von: null, bis: null },
    ankerDatum: null,
  };
}

function listeUmschalten(liste, wert, ersetzen = false) {
  if (wert == null || wert === "") return liste;
  if (ersetzen) return liste.length === 1 && liste[0] === wert ? [] : [wert];
  return liste.includes(wert) ? liste.filter((x) => x !== wert) : [...liste, wert];
}

export function auswahlReducer(zustand, aktion) {
  if (!aktion || !aktion.typ) return zustand;
  switch (aktion.typ) {
    case "dienst_umschalten":
      return {
        ...zustand,
        dienste: listeUmschalten(zustand.dienste, aktion.id, aktion.ersetzen === true),
      };
    case "dienste_setzen":
      return {
        ...zustand,
        dienste: Array.from(new Set((aktion.ids || []).filter(Boolean))),
      };
    case "mitarbeiter_umschalten":
      return {
        ...zustand,
        mitarbeiter: listeUmschalten(zustand.mitarbeiter, aktion.id, aktion.ersetzen === true),
      };
    case "mitarbeiter_setzen":
      return {
        ...zustand,
        mitarbeiter: Array.from(new Set((aktion.ids || []).filter(Boolean))),
      };
    case "zeitraum_waehlen": {
      if (aktion.von || aktion.bis) {
        const norm = zeitraumNormalisieren(aktion.von, aktion.bis);
        return { ...zustand, zeitraum: norm, ankerDatum: norm.von };
      }
      const datum = aktion.datum;
      if (!datum) return zustand;
      if (!zustand.ankerDatum || (aktion.neuStart === true)) {
        return { ...zustand, zeitraum: { von: datum, bis: datum }, ankerDatum: datum };
      }
      const norm = zeitraumNormalisieren(zustand.ankerDatum, datum);
      return { ...zustand, zeitraum: norm, ankerDatum: null };
    }
    case "alle_loeschen":
      return auswahlAnfang();
    default:
      return zustand;
  }
}

export function auswahlAnzahl(zustand) {
  if (!zustand) return 0;
  const zeitraumZaehler = zustand.zeitraum?.von ? 1 : 0;
  return (zustand.dienste?.length || 0) + (zustand.mitarbeiter?.length || 0) + zeitraumZaehler;
}

/* --- Undo/Redo-Stapel --------------------------------------------------- */

export function verlaufAnfang(limit = VERLAUF_LIMIT) {
  return { rueckgaengig: [], wiederholen: [], limit: Math.max(1, limit) };
}

export function verlaufBuchen(verlauf, eintrag) {
  if (!eintrag) return verlauf;
  const limit = verlauf.limit ?? VERLAUF_LIMIT;
  const gestempelt = {
    id: eintrag.id ?? `v-${verlauf.rueckgaengig.length + 1}`,
    beschreibung: eintrag.beschreibung ?? "Änderung",
    zeitpunkt: eintrag.zeitpunkt ?? jetztMs(),
    rueckgaengig: eintrag.rueckgaengig,
    wiederholen: eintrag.wiederholen,
  };
  const naechste = [...verlauf.rueckgaengig, gestempelt];
  const gekuerzt = naechste.length > limit ? naechste.slice(naechste.length - limit) : naechste;
  return { rueckgaengig: gekuerzt, wiederholen: [], limit };
}

export function verlaufUndo(verlauf) {
  if (!verlauf || verlauf.rueckgaengig.length === 0) return { verlauf, eintrag: null };
  const eintrag = verlauf.rueckgaengig[verlauf.rueckgaengig.length - 1];
  return {
    verlauf: {
      ...verlauf,
      rueckgaengig: verlauf.rueckgaengig.slice(0, -1),
      wiederholen: [...verlauf.wiederholen, eintrag],
    },
    eintrag,
  };
}

export function verlaufRedo(verlauf) {
  if (!verlauf || verlauf.wiederholen.length === 0) return { verlauf, eintrag: null };
  const eintrag = verlauf.wiederholen[verlauf.wiederholen.length - 1];
  return {
    verlauf: {
      ...verlauf,
      rueckgaengig: [...verlauf.rueckgaengig, eintrag],
      wiederholen: verlauf.wiederholen.slice(0, -1),
    },
    eintrag,
  };
}

/* --- Reine Tippen-Alternative ohne Drag -------------------------------- */

export function tippAblegen(quelle, ziel) {
  if (!quelle || !ziel) return null;
  if (quelle.mitarbeiterId === ziel.mitarbeiterId && quelle.datum === ziel.datum) return null;
  return { quelle, ziel, modus: "tipp" };
}

/* --- React-Hook `useTouchPlanung` --------------------------------------- */

/**
 * Koordinierter Touch- & Zeiger-Hook für den Tablet-Monatsplan.
 * Trennt normales Scrollen, Pinch-Zoom (ohne Browser-Zoom zu blockieren),
 * Long-Press-Mehrfachauswahl, Schwellenwert-Drag-and-Drop und die
 * gleichwertige reine Tippen-Alternative sauber voneinander.
 */
export function useTouchPlanung({
  onTap,
  onLangdruck,
  onAblegen,
  onZoomChange,
  zoomInitial = ZOOM_STANDARD,
  zoomMin = ZOOM_MIN,
  zoomMax = ZOOM_MAX,
  zoomSchritt = ZOOM_SCHRITT,
  langdruckMs = LONG_PRESS_MS,
  dragSchwellePx = DRAG_SCHWELLE_PX,
  verlaufLimit = VERLAUF_LIMIT,
} = {}) {
  const [geste, setGeste] = useState(zeigerZustandAnfang);
  const gesteRef = useRef(geste);
  gesteRef.current = geste;

  const [auswahl, setAuswahl] = useState(auswahlAnfang);
  const [verlauf, setVerlauf] = useState(() => verlaufAnfang(verlaufLimit));
  const [zoom, setZoomIntern] = useState(() => zoomBegrenzen(zoomInitial, zoomMin, zoomMax));
  const [tippQuelle, setTippQuelle] = useState(null);

  const timerRef = useRef(null);
  const aktiveFingerRef = useRef(new Map());
  const ablagenRef = useRef(new Map());

  const timerStoppen = useCallback(() => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => () => timerStoppen(), [timerStoppen]);

  const zoomSetzen = useCallback((wert) => {
    const neu = zoomBegrenzen(wert, zoomMin, zoomMax);
    setZoomIntern(neu);
    if (onZoomChange) onZoomChange(neu);
    return neu;
  }, [zoomMin, zoomMax, onZoomChange]);

  const zoomVergroessern = useCallback(() => {
    setZoomIntern((alt) => {
      const neu = zoomBegrenzen(alt + zoomSchritt, zoomMin, zoomMax);
      if (neu !== alt && onZoomChange) onZoomChange(neu);
      return neu;
    });
  }, [zoomSchritt, zoomMin, zoomMax, onZoomChange]);

  const zoomVerkleinern = useCallback(() => {
    setZoomIntern((alt) => {
      const neu = zoomBegrenzen(alt - zoomSchritt, zoomMin, zoomMax);
      if (neu !== alt && onZoomChange) onZoomChange(neu);
      return neu;
    });
  }, [zoomSchritt, zoomMin, zoomMax, onZoomChange]);

  const zoomZuruecksetzen = useCallback(() => zoomSetzen(ZOOM_STANDARD), [zoomSetzen]);

  const uebergangAusfuehren = useCallback((ereignis, zusatzOptionen) => {
    const ergebnis = zeigerUebergang(gesteRef.current, ereignis, {
      dragSchwellePx,
      zoomMin,
      zoomMax,
      ...zusatzOptionen,
    });
    gesteRef.current = ergebnis.zustand;
    setGeste(ergebnis.zustand);
    const { aktion } = ergebnis;
    if (!aktion) return ergebnis;

    if (aktion.typ === "tap" && onTap) onTap(aktion.nutzlast, aktion.schluessel);
    if (aktion.typ === "langdruck" && onLangdruck) onLangdruck(aktion.nutzlast, aktion.schluessel);
    if (aktion.typ === "ablegen" && onAblegen) {
      onAblegen({ quelle: aktion.nutzlast, ziel: aktion.ziel, modus: "drag" });
    }
    if (aktion.typ === "zoom") {
      setZoomIntern(aktion.zoom);
      if (onZoomChange) onZoomChange(aktion.zoom);
    }
    return ergebnis;
  }, [dragSchwellePx, zoomMin, zoomMax, onTap, onLangdruck, onAblegen, onZoomChange]);

  const ablageAnmelden = useCallback((id, el, zielDaten) => {
    if (!el) {
      ablagenRef.current.delete(id);
      return undefined;
    }
    ablagenRef.current.set(id, { el, zielDaten });
    return () => { ablagenRef.current.delete(id); };
  }, []);

  const zielUnterZeiger = useCallback((x, y) => {
    for (const [, eintrag] of ablagenRef.current) {
      if (!eintrag?.el?.getBoundingClientRect) continue;
      const r = eintrag.el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return eintrag.zielDaten;
      }
    }
    return null;
  }, []);

  const erzeugeZeigerProps = useCallback((schluessel, nutzlast, { direktZiehen = false } = {}) => ({
    onPointerDown: (e) => {
      if (e.button != null && e.button !== 0 && e.pointerType === "mouse") return;
      aktiveFingerRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Bei zwei gleichzeitigen Touch-Punkten: in Pinch wechseln, Browser-Zoom bleibt unberührt.
      if (aktiveFingerRef.current.size >= 2) {
        timerStoppen();
        const punkte = Array.from(aktiveFingerRef.current.values());
        uebergangAusfuehren({
          typ: "PINCH_START",
          p1: punkte[0],
          p2: punkte[1],
          basisZoom: zoom,
        });
        return;
      }

      timerStoppen();
      uebergangAusfuehren({
        typ: "POINTER_DOWN",
        zeigerId: e.pointerId,
        zeigerTyp: e.pointerType || "touch",
        x: e.clientX,
        y: e.clientY,
        schluessel,
        nutzlast,
        zeit: jetztMs(),
      }, { direktZiehen });

      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        uebergangAusfuehren({ typ: "LONG_PRESS_TIMER" });
      }, langdruckMs);
    },
    onPointerMove: (e) => {
      if (aktiveFingerRef.current.has(e.pointerId)) {
        aktiveFingerRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (gesteRef.current.phase === "pinch" && aktiveFingerRef.current.size >= 2) {
        const punkte = Array.from(aktiveFingerRef.current.values());
        // Bewusst KEIN preventDefault(), damit der Browser-Zoom nicht blockiert wird.
        uebergangAusfuehren({ typ: "PINCH_MOVE", p1: punkte[0], p2: punkte[1] });
        return;
      }
      const ziel = gesteRef.current.phase === "ziehen" || gesteRef.current.phase === "langdruck"
        ? zielUnterZeiger(e.clientX, e.clientY)
        : undefined;
      const erg = uebergangAusfuehren({
        typ: "POINTER_MOVE",
        zeigerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        ziel,
      }, { direktZiehen });
      if (erg.zustand.phase === "scrollend" || erg.zustand.phase === "ziehen") {
        timerStoppen();
      }
    },
    onPointerUp: (e) => {
      aktiveFingerRef.current.delete(e.pointerId);
      timerStoppen();
      if (gesteRef.current.phase === "pinch") {
        if (aktiveFingerRef.current.size < 2) uebergangAusfuehren({ typ: "PINCH_END" });
        return;
      }
      const ziel = gesteRef.current.phase === "ziehen" ? zielUnterZeiger(e.clientX, e.clientY) : undefined;
      uebergangAusfuehren({ typ: "POINTER_UP", zeigerId: e.pointerId, ziel });
    },
    onPointerCancel: (e) => {
      aktiveFingerRef.current.delete(e.pointerId);
      timerStoppen();
      if (gesteRef.current.phase === "pinch") {
        if (aktiveFingerRef.current.size < 2) uebergangAusfuehren({ typ: "PINCH_END" });
        return;
      }
      uebergangAusfuehren({ typ: "POINTER_CANCEL", zeigerId: e.pointerId });
    },
  }), [langdruckMs, timerStoppen, uebergangAusfuehren, zielUnterZeiger, zoom]);

  /* --- Mehrfachauswahl-Aktionen --- */
  const dienstUmschalten = useCallback((id, ersetzen = false) => {
    setAuswahl((alt) => auswahlReducer(alt, { typ: "dienst_umschalten", id, ersetzen }));
  }, []);

  const mitarbeiterUmschalten = useCallback((id, ersetzen = false) => {
    setAuswahl((alt) => auswahlReducer(alt, { typ: "mitarbeiter_umschalten", id, ersetzen }));
  }, []);

  const zeitraumWaehlen = useCallback((datumOderBereich, neuStart = false) => {
    if (datumOderBereich && typeof datumOderBereich === "object") {
      setAuswahl((alt) => auswahlReducer(alt, {
        typ: "zeitraum_waehlen",
        von: datumOderBereich.von,
        bis: datumOderBereich.bis,
      }));
      return;
    }
    setAuswahl((alt) => auswahlReducer(alt, { typ: "zeitraum_waehlen", datum: datumOderBereich, neuStart }));
  }, []);

  const auswahlLeeren = useCallback(() => {
    setAuswahl(auswahlAnfang());
  }, []);

  /* --- Reine Tippen-Alternative ohne Drag --- */
  const tippVerschiebenStarten = useCallback((quelle) => {
    setTippQuelle(quelle || null);
  }, []);

  const tippVerschiebenAbbrechen = useCallback(() => {
    setTippQuelle(null);
  }, []);

  const tippZielAnwenden = useCallback((ziel) => {
    const vorgang = tippAblegen(tippQuelle, ziel);
    if (!vorgang) return false;
    setTippQuelle(null);
    if (onAblegen) onAblegen(vorgang);
    return true;
  }, [tippQuelle, onAblegen]);

  /* --- Undo/Redo --- */
  const planAenderungBuchen = useCallback((eintrag) => {
    setVerlauf((alt) => verlaufBuchen(alt, eintrag));
  }, []);

  const undo = useCallback(() => {
    const { verlauf: neu, eintrag } = verlaufUndo(verlauf);
    if (!eintrag) return null;
    setVerlauf(neu);
    if (typeof eintrag.rueckgaengig === "function") eintrag.rueckgaengig();
    return eintrag;
  }, [verlauf]);

  const redo = useCallback(() => {
    const { verlauf: neu, eintrag } = verlaufRedo(verlauf);
    if (!eintrag) return null;
    setVerlauf(neu);
    if (typeof eintrag.wiederholen === "function") eintrag.wiederholen();
    return eintrag;
  }, [verlauf]);

  const auswahlGroesse = useMemo(() => auswahlAnzahl(auswahl), [auswahl]);
  const undoEintrag = verlauf.rueckgaengig[verlauf.rueckgaengig.length - 1] || null;
  const redoEintrag = verlauf.wiederholen[verlauf.wiederholen.length - 1] || null;

  return {
    phase: geste.phase,
    dragAktiv: geste.dragAktiv,
    dragNutzlast: geste.dragAktiv ? geste.nutzlast : null,
    dragZiel: geste.dragAktiv ? geste.ziel : null,
    dragPosition: geste.dragAktiv ? { x: geste.aktuellX, y: geste.aktuellY } : null,
    tippQuelle,
    tippVerschiebenStarten,
    tippZielAnwenden,
    tippVerschiebenAbbrechen,
    auswahl,
    auswahlAnzahl: auswahlGroesse,
    dienstUmschalten,
    mitarbeiterUmschalten,
    zeitraumWaehlen,
    auswahlLeeren,
    zoom,
    zoomMin,
    zoomMax,
    zoomSetzen,
    zoomVergroessern,
    zoomVerkleinern,
    zoomZuruecksetzen,
    verlauf,
    kannUndo: verlauf.rueckgaengig.length > 0,
    kannRedo: verlauf.wiederholen.length > 0,
    undoTitel: undoEintrag?.beschreibung || "",
    redoTitel: redoEintrag?.beschreibung || "",
    planAenderungBuchen,
    undo,
    redo,
    ablageAnmelden,
    erzeugeZeigerProps,
  };
}
