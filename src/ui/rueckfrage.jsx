/* ==========================================================================
   CRYSTAL 1.5 — Zentrale Bestätigungs- und Eingabedialoge (<Fenster>)

   Ersetzt native Browser-Dialoge (window.confirm / window.prompt) durch
   barrierefreie <Fenster>-Modaldialoge mit Fokusfalle, Escape-Abbruch,
   inert-Hintergrund und Fokus-Rückgabe (useDialogFokus).

   In der laufenden Anwendung ist <RueckfrageHost /> einmal in App.jsx
   eingehängt; dann öffnet jeder Aufruf ausschließlich ein <Fenster>.
   Ohne gemounteten Host (etwa in isolierten Node-Komponententests) bleibt
   der Rückfall auf window.confirm/window.prompt erhalten, damit bestehende
   Verhaltenstests ohne Oberfläche unverändert laufen.
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import { Fenster } from "../ansichten/fenster.jsx";
import { Btn, Inp, Lab } from "./bausteine.jsx";
import { C } from "../farben.js";

let hostCallback = null;
const warteschlange = [];

const hatHost = () => typeof hostCallback === "function";

function naechstesOeffnen() {
  if (!hatHost()) return;
  hostCallback(warteschlange[0] || null);
}

function einreihen(eintrag) {
  return new Promise((resolve) => {
    let erledigt = false;
    const item = {
      ...eintrag,
      abschliessen: (wert) => {
        if (erledigt) return;
        erledigt = true;
        const idx = warteschlange.indexOf(item);
        if (idx >= 0) warteschlange.splice(idx, 1);
        naechstesOeffnen();
        resolve(wert);
      },
    };
    warteschlange.push(item);
    if (warteschlange.length === 1) naechstesOeffnen();
  });
}

/** True, wenn <RueckfrageHost /> in der aktiven Anwendung eingehängt ist. */
export function dialogHostAktiv() {
  return hatHost();
}

/** True, wenn ein Bestätigungsdialog verfügbar ist (<RueckfrageHost /> oder window.confirm im Test-Fallback). */
export function rueckfrageVerfuegbar() {
  return hatHost() || (typeof window !== "undefined" && typeof window.confirm === "function");
}

/**
 * Bestätigungsrückfrage als Crystal-1.5-<Fenster>.
 * Liefert true bei Bestätigung, false bei Abbruch/Escape.
 * @param {string} text
 * @param {{ titel?: string, jaText?: string, neinText?: string, gefahr?: boolean, breit?: number }} [opt]
 * @returns {Promise<boolean>}
 */
export function bestaetigeDialog(text, opt = {}) {
  if (hatHost()) {
    return einreihen({
      art: "bestaetigen",
      text: String(text ?? ""),
      titel: opt.titel || "Bestätigung",
      jaText: opt.jaText || "Bestätigen",
      neinText: opt.neinText || "Abbrechen",
      gefahr: !!opt.gefahr,
      breit: opt.breit || 480,
    });
  }
  const ja = typeof window !== "undefined" && typeof window.confirm === "function" && !!window.confirm(String(text ?? ""));
  return Promise.resolve(ja);
}

/**
 * Eingaberückfrage als Crystal-1.5-<Fenster>.
 * Liefert die eingegebene Zeichenkette bei Bestätigung, null bei Abbruch/Escape.
 * @param {string} text
 * @param {{
 *   titel?: string, vorgabe?: string, jaText?: string, neinText?: string,
 *   platzhalter?: string, label?: string, eingabetyp?: string, mehrzeilig?: boolean,
 *   gefahr?: boolean, breit?: number, inpProps?: Record<string, any>
 * }} [opt]
 * @returns {Promise<string|null>}
 */
export function eingabeDialog(text, opt = {}) {
  const vorgabe = opt.vorgabe === undefined || opt.vorgabe === null ? "" : String(opt.vorgabe);
  if (hatHost()) {
    return einreihen({
      art: "eingabe",
      text: String(text ?? ""),
      titel: opt.titel || "Eingabe",
      vorgabe,
      jaText: opt.jaText || "Übernehmen",
      neinText: opt.neinText || "Abbrechen",
      platzhalter: opt.platzhalter || "",
      label: opt.label || "",
      eingabetyp: opt.eingabetyp || "text",
      mehrzeilig: !!opt.mehrzeilig,
      gefahr: !!opt.gefahr,
      breit: opt.breit || 480, inpProps: opt.inpProps && typeof opt.inpProps === "object" ? opt.inpProps : null,
    });
  }
  if (typeof window !== "undefined" && typeof window.prompt === "function") {
    const wert = window.prompt(String(text ?? ""), vorgabe);
    return Promise.resolve(wert === null || wert === undefined ? null : String(wert));
  }
  return Promise.resolve(null);
}

/**
 * Führt `ausfuehren` erst nach Bestätigung aus. Mit gemountetem Host immer
 * asynchron über <Fenster>; ohne Host synchron über window.confirm (Node-Tests).
 */
export function mitBestaetigung(text, opt, ausfuehren, abbruchWert = undefined, onAbbruch = null) {
  if (hatHost()) {
    return bestaetigeDialog(text, opt).then((ja) => {
      if (ja) return ausfuehren();
      if (typeof onAbbruch === "function") onAbbruch();
      return abbruchWert;
    });
  }
  const ja = typeof window !== "undefined" && typeof window.confirm === "function" && !!window.confirm(String(text ?? ""));
  if (ja) return ausfuehren();
  if (typeof onAbbruch === "function") onAbbruch();
  return abbruchWert;
}

/**
 * Führt `verarbeiten(eingabe)` erst nach bestätigter Eingabe (nicht null) aus.
 * Mit gemountetem Host immer asynchron über <Fenster>; ohne Host synchron über
 * window.prompt (Node-Tests).
 */
export function mitEingabe(text, opt, verarbeiten, abbruchWert = undefined, onAbbruch = null) {
  const vorgabe = opt && opt.vorgabe !== undefined && opt.vorgabe !== null ? String(opt.vorgabe) : "";
  if (hatHost()) {
    return eingabeDialog(text, opt).then((wert) => {
      if (wert !== null) return verarbeiten(wert);
      if (typeof onAbbruch === "function") onAbbruch();
      return abbruchWert;
    });
  }
  const wert = typeof window !== "undefined" && typeof window.prompt === "function"
    ? window.prompt(String(text ?? ""), vorgabe)
    : null;
  if (wert !== null && wert !== undefined) return verarbeiten(String(wert));
  if (typeof onAbbruch === "function") onAbbruch();
  return abbruchWert;
}

/** Globaler Host für Crystal-1.5-Bestätigungs- und Eingabedialoge (einmal in App.jsx einhängen). */
export function RueckfrageHost() {
  const [aktiv, setAktiv] = useState(null);
  const [wert, setWert] = useState("");
  const letzterRef = useRef(null);

  useEffect(() => {
    const empfangen = (eintrag) => {
      if (eintrag && eintrag !== letzterRef.current) {
        letzterRef.current = eintrag;
        setWert(eintrag.art === "eingabe" ? eintrag.vorgabe : "");
      } else if (!eintrag) {
        letzterRef.current = null;
      }
      setAktiv(eintrag);
    };
    hostCallback = empfangen;
    if (warteschlange.length > 0) empfangen(warteschlange[0]);
    return () => {
      if (hostCallback === empfangen) hostCallback = null;
      while (warteschlange.length > 0) {
        const offen = warteschlange.shift();
        if (offen && typeof offen.abschliessen === "function") {
          offen.abschliessen(offen.art === "eingabe" ? null : false);
        }
      }
    };
  }, []);

  if (!aktiv) return null;
  const absaetze = String(aktiv.text || "").split("\n\n").filter((x) => x.length > 0);
  const abbrechen = () => { setWert(""); aktiv.abschliessen(aktiv.art === "eingabe" ? null : false); };

  if (aktiv.art === "eingabe") {
    const absenden = (e) => {
      if (e && typeof e.preventDefault === "function") e.preventDefault();
      const aktuell = wert; setWert(""); aktiv.abschliessen(aktuell);
    };
    return (
      <Fenster titel={aktiv.titel} breit={aktiv.breit} onClose={abbrechen}>
        <form onSubmit={absenden} style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
          {absaetze.map((absatz, i) => (
            <p key={i} style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.6, whiteSpace: "pre-line" }}>{absatz}</p>))}
          <div style={{ display: "grid", gap: 6 }}>
            {aktiv.label && <Lab>{aktiv.label}</Lab>}
            {aktiv.mehrzeilig
              ? <textarea className="inp" rows={3} autoFocus value={wert} placeholder={aktiv.platzhalter}
                  aria-label={aktiv.label || aktiv.titel} onChange={(e) => setWert(e.target.value)}
                  style={{ width: "100%" }} />
              : <Inp {...(aktiv.inpProps || {})} type={aktiv.eingabetyp} autoFocus value={wert} placeholder={aktiv.platzhalter}
                  aria-label={aktiv.label || aktiv.titel} onChange={(e) => setWert(e.target.value)} />}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
            <Btn type="button" kind="quiet" onClick={abbrechen}>{aktiv.neinText}</Btn>
            <Btn type="submit" kind={aktiv.gefahr ? "danger" : "primary"}>{aktiv.jaText}</Btn>
          </div>
        </form>
      </Fenster>);
  }

  return (
    <Fenster titel={aktiv.titel} breit={aktiv.breit} onClose={abbrechen}>
      <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
        {absaetze.map((absatz, i) => (
          <p key={i} style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.6, whiteSpace: "pre-line" }}>{absatz}</p>))}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
          <Btn type="button" kind="quiet" onClick={abbrechen}>{aktiv.neinText}</Btn>
          <Btn type="button" kind={aktiv.gefahr ? "danger" : "primary"} onClick={() => aktiv.abschliessen(true)}>{aktiv.jaText}</Btn>
        </div>
      </div>
    </Fenster>);
}
