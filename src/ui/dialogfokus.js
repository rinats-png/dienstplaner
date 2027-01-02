/* Fokusführung für Blätter und Dialoge, die sich über den Inhalt legen (WP-40).

   Was ein modaler Dialog nach WCAG und dem WAI-ARIA-Muster braucht:
   - der Fokus wandert beim Öffnen hinein (2.4.3 Fokus-Reihenfolge),
   - Tab und Umschalt-Tab bleiben darin (2.1.2 keine Tastaturfalle nach außen, hier umgekehrt:
     der Fokus verlässt das Blatt nicht, solange es offen ist),
   - Escape schließt (2.1.1 Tastatur, Muster „Dialog"),
   - beim Schließen kehrt der Fokus an die auslösende Stelle zurück.

   Der Hook trägt die Rückgabe an die Stelle, von der aus geöffnet wurde. Der Aufrufer
   setzt role="dialog", aria-modal und tabIndex={-1} auf das Blatt selbst. */
import { useEffect, useRef, useState } from "react";

const FOKUSIERBAR = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), '
  + 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const imGesperrtenFieldset = (el) => {
  if (!el.closest?.("fieldset[disabled]")) return false;
  let k = el.parentElement;
  let gesehen = false;
  while (k) {
    if (k.tagName === "FIELDSET" && (k.disabled || k.hasAttribute?.("disabled"))) {
      gesehen = true;
      const legend = Array.from(k.children || []).find((c) => c.tagName === "LEGEND");
      if (!legend || !(legend === el || legend.contains?.(el))) return true;
    }
    k = k.parentElement;
  }
  return !gesehen;
};

export function istFokusierbar(el) {
  if (!el || el.disabled || el.hidden || el.inert) return false;
  if (el.hasAttribute?.("hidden") || el.hasAttribute?.("inert") || el.getAttribute?.("aria-hidden") === "true") return false;
  if (el.closest?.('[hidden], [inert], [aria-hidden="true"]')) return false;
  if (imGesperrtenFieldset(el)) return false;
  if (el.checkVisibility?.({ checkVisibilityCSS: true }) === false) return false;
  try {
    if (typeof getComputedStyle === "function") {
      const eigen = getComputedStyle(el);
      if (eigen && (eigen.display === "none" || eigen.visibility === "hidden")) return false;
      const wurzel = typeof document !== "undefined" ? document.body : null;
      let k = el.parentElement;
      while (k && k !== wurzel) {
        const stil = getComputedStyle(k);
        if (stil && stil.display === "none") return false;
        k = k.parentElement;
      }
    }
  } catch { /* Test-Stub ohne vollständiges Element */ }
  return true;
}

/* Wird der Auslöser beim Neuzeichnen ersetzt (die Zelle eines Plans nach einer Änderung, die Karte nach „Raus“), fiele der Fokus beim
   Schließen auf die Seite. Gemerkt wird deshalb die Stelle (Eltern und Platz); ersatzweise bekommt das oberste noch offene Blatt den Fokus. */
export function merkeStelle(e) {
  const eltern = e && e !== document.body && e.parentElement;
  return eltern ? { eltern, platz: [...eltern.children].indexOf(e), tag: e.tagName } : null;
}
export function ersatzFokus(spur, knoten) {
  const gleichstelle = spur && spur.eltern.isConnected ? spur.eltern.children[spur.platz] : null;
  const blaetter = [...document.querySelectorAll('[aria-modal="true"][tabindex="-1"], [aria-modal="true"] [tabindex="-1"]')]
    .filter((x) => x.isConnected && !(knoten && (knoten === x || knoten.contains(x))));
  const hauptbereich = typeof document.querySelector === "function"
    ? document.querySelector('main[tabindex="-1"], [role="main"][tabindex="-1"], #inhalt, #m-inhalt')
    : null;
  const hauptOk = hauptbereich && hauptbereich.isConnected !== false
    && !(knoten && (knoten === hauptbereich || knoten.contains(hauptbereich)))
    && !hauptbereich.inert && !hauptbereich.closest?.("[inert]")
    ? hauptbereich : null;
  const kandidaten = [gleichstelle && gleichstelle.tagName === spur.tag ? gleichstelle : null, blaetter.pop(), hauptOk];
  for (const k of kandidaten) {
    if (!k || typeof k.focus !== "function") continue;
    k.focus({ preventScroll: true });
    if (document.activeElement === k) return;
  }
}

/* W42-SHEET-INERT-A11Y / FB7-03: Hintergrund beim offenen Blatt/Dialog inert setzen (Referenzzähler für verschachtelte
   Dialoge), ursprünglichen inert-Zustand respektieren und vor der Fokusrückgabe sauber wiederherstellen. */
const inertZaehler = new WeakMap();
export function hintergrundInertSetzen(knoten) {
  if (typeof document === "undefined" || !knoten) return () => {};
  const markiert = [];
  let aktuell = knoten;
  while (aktuell && aktuell.parentElement && aktuell !== document.body) {
    const eltern = aktuell.parentElement;
    for (const kind of Array.from(eltern.children || [])) {
      if (kind === aktuell) continue;
      let eintrag = inertZaehler.get(kind);
      if (!eintrag) {
        eintrag = { zaehler: 0, warInert: Boolean(kind.inert || kind.hasAttribute?.("inert")) };
        inertZaehler.set(kind, eintrag);
      }
      if (eintrag.zaehler === 0 && !eintrag.warInert) {
        kind.inert = true;
        kind.setAttribute?.("inert", "");
      }
      eintrag.zaehler += 1;
      markiert.push(kind);
    }
    aktuell = eltern;
  }
  let aufgeraeumt = false;
  return () => {
    if (aufgeraeumt) return;
    aufgeraeumt = true;
    for (const kind of markiert) {
      const eintrag = inertZaehler.get(kind);
      if (!eintrag) continue;
      eintrag.zaehler -= 1;
      if (eintrag.zaehler <= 0) {
        inertZaehler.delete(kind);
        if (!eintrag.warInert) {
          kind.inert = false;
          kind.removeAttribute?.("inert");
        }
      }
    }
  };
}

// stopPropagation hält weitere Listener derselben Phase am Dokument nicht auf.
// Nur der zuletzt geöffnete, noch bedienbare Dialog darf reagieren.
const dialogStapel = [];

/* zuoberst: für Fenster, die über einem offenen Blatt liegen — Escape schließt dann nur das Fenster, nicht auch das Blatt. */
export function useDialogFokus(ref, offen, onClose, zuoberst = false) {
  const schliessen = useRef(onClose);
  schliessen.current = onClose;

  useEffect(() => {
    if (!offen || typeof document === "undefined") return undefined;
    const vorher = document.activeElement;
    const knoten = ref.current;
    const spur = merkeStelle(vorher);
    const hintergrundFrei = hintergrundInertSetzen(knoten);
    if (knoten && typeof knoten.focus === "function") knoten.focus();

    const eintrag = { knoten };
    const taste = (e) => {
      if (e.key !== "Escape" && e.key !== "Tab") return;
      const oben = dialogStapel.slice().reverse().find(({ knoten: el }) => !el || (el.isConnected !== false && !el.closest?.("[inert]")));
      if (oben !== eintrag) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        if (schliessen.current) schliessen.current();
        return;
      }
      if (e.key !== "Tab" || !ref.current) return;
      const felder = [...ref.current.querySelectorAll(FOKUSIERBAR)].filter(istFokusierbar);
      if (felder.length === 0) { e.preventDefault(); ref.current.focus(); return; }
      const erste = felder[0];
      const letzte = felder[felder.length - 1];
      const innen = ref.current.contains(document.activeElement);
      if (!innen) { e.preventDefault(); (e.shiftKey ? letzte : erste).focus(); return; }
      if (e.shiftKey && (document.activeElement === erste || document.activeElement === ref.current)) { e.preventDefault(); letzte.focus(); }
      else if (!e.shiftKey && document.activeElement === letzte) { e.preventDefault(); erste.focus(); }
    };
    dialogStapel.push(eintrag);
    document.addEventListener("keydown", taste, zuoberst);
    return () => {
      document.removeEventListener("keydown", taste, zuoberst);
      const index = dialogStapel.indexOf(eintrag);
      if (index >= 0) dialogStapel.splice(index, 1);
      hintergrundFrei();
      if (vorher && typeof vorher.focus === "function" && document.contains(vorher)) vorher.focus();
      /* Der Auslöser war schon beim Öffnen weg (Fokus am body, etwa nach einer Rückfrage des Servers), ersetzt oder gesperrt: ein Ersatz. */
      if (!vorher || vorher === document.body || document.activeElement !== vorher) ersatzFokus(spur, knoten);
    };
  }, [offen]); // eslint-disable-line react-hooks/exhaustive-deps -- ref und onClose werden über Refs gelesen
}

/* Getippte Eingaben nicht ungefragt verwerfen: Hat der Nutzer im Blatt etwas eingegeben oder geändert, fragen Escape
   und Hintergrundklick erst nach; unberührte Blätter schließen wie bisher. erledigt: Das Blatt zeigt nach dem Absenden
   noch ein Ergebnis — dann gibt es nichts mehr zu verwerfen. nurEntwurf (sofort speichernd): nur data-entwurf zählt. */
export function verwerfMerker(nurEntwurf = false) {
  let geaendert = false;
  return {
    merke: (e) => { if (!nurEntwurf || e?.target?.closest?.("[data-entwurf]")) geaendert = true; },
    zuruecksetzen: () => { geaendert = false; },
    fragt: () => geaendert,
  };
}

/* Formularzustand eines Blatts, der außerhalb des Blatts liegt (er überlebt das Schließen): Mit dem dritten Wert setzt
   „Verwerfen“ ihn auf den Anfang zurück, sonst stehen die Eingaben beim nächsten Öffnen wieder da. */
export function useEntwurf(anfang) {
  const [wert, setWert] = useState(anfang);
  return [wert, setWert, () => setWert(anfang)];
}

export function useVerwerfSchutz(offen, onClose, erledigt = false, onVerwerfen = null, nurEntwurf = false) {
  const merker = useRef(null);
  if (!merker.current) merker.current = verwerfMerker(nurEntwurf);
  const [frage, setFrage] = useState(false);
  if (!offen || erledigt) merker.current.zuruecksetzen();
  useEffect(() => { if (!offen || erledigt) setFrage(false); }, [offen, erledigt]);
  return {
    frage: frage && offen && !erledigt,
    merke: merker.current.merke,
    schliessen: () => { if (merker.current.fragt()) setFrage(true); else onClose(); },
    weiter: () => setFrage(false),
    verwerfen: () => { setFrage(false); merker.current.zuruecksetzen(); (onVerwerfen || onClose)(); },
  };
}
