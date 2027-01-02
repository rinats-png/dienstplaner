/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect, useSyncExternalStore } from "react";
import * as SP from "../speicher.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { pufferZustandText } from "../stempelvorgang.js";
import { erneutMoeglich } from "../stempelpuffer.js";
import { zeitPlausibilitaetGemeldet, PLAUS_INFO_TITEL, PLAUS_INFO_TEXT } from "../lib/zeit-hinweise.js";
import { Btn } from "../ui/bausteine.jsx";

/* An freien Tagen und außerhalb der Startseite fehlt die Stempeluhr. Nur dann
   bietet der globale Hinweis die gleichen Aktionen für eigene Ablehnungen an. */
const uhrBeobachter = new Set();
let uhren = 0;
const uhrSichtbar = () => uhren > 0;
function uhrBeobachten(fn) {
  uhrBeobachter.add(fn);
  return () => uhrBeobachter.delete(fn);
}
function uhrMelden(delta) {
  uhren += delta;
  for (const fn of uhrBeobachter) fn();
}

function eigenerSchichtdienst() {
  const zugang = SP.zugangsdaten();
  if (!zugang?.inhaber || zugang.person == null || zugang.demo || zugang.rolle === "betreiber" || zugang.schreiben === "nein") return false;
  const betriebe = SP.gelesenerStand()?.mandanten;
  const betrieb = betriebe?.length === 1 ? betriebe[0] : betriebe?.[zugang.betrieb];
  if (!Array.isArray(betrieb?.personen)) return false;
  const person = betrieb.personen.find((p) => p && String(p.id) === String(zugang.person));
  return !!person && person.rolle === zugang.rolle && person.imSchichtdienst !== false;
}

/* WP-07: Stempel im Puffer des Geräts — vorläufig (offline gespeichert),
   bestätigt oder abgelehnt mit Grund. Nur die eigenen (Inhaber der Sitzung);
   ein abgelehnter verschwindet nicht still, sondern bleibt, bis die Person
   ihn erneut senden lässt oder zur Kenntnis nimmt. */
export function StempelPuffer({ akt }) {
  const [liste, setListe] = useState([]);
  const [dauerhaft, setDauerhaft] = useState(true);
  const [fehler, setFehler] = useState(null);
  useEffect(() => {
    uhrMelden(1);
    let lebt = true;
    let gemeldet = false;
    Promise.resolve(SP.stempelEreignisse())
      .then((l) => { if (lebt && !gemeldet) setListe(Array.isArray(l) ? l : []); })
      .catch(() => { if (lebt && !gemeldet) setFehler("Der lokale Stempelpuffer konnte auf diesem Gerät nicht gelesen werden."); });
    Promise.resolve(SP.stempelPufferDauerhaft())
      .then((d) => { if (lebt) setDauerhaft(!!d); })
      .catch(() => { if (lebt) setDauerhaft(false); });
    const ab = SP.stempelBeobachten((l) => { gemeldet = true; if (lebt) { setListe(Array.isArray(l) ? l : []); setFehler(null); } });
    return () => { lebt = false; ab(); uhrMelden(-1); };
  }, []);
  /* ZEIT-D (E5): Informationstext nur, wenn der Server die Prüfung meldet. */
  return (<>
    {fehler && <div role="alert">{fehler}</div>}
    {liste.length > 0 && <PufferListe akt={akt} liste={liste} dauerhaft={dauerhaft} />}
    {zeitPlausibilitaetGemeldet() && (
      <details style={{ marginTop: 8, fontSize: 12, color: C.dim, lineHeight: 1.45, textAlign: "left" }}>
        <summary>{PLAUS_INFO_TITEL}</summary>
        {PLAUS_INFO_TEXT.map((t) => <p key={t} style={{ margin: "6px 0 0" }}>{t}</p>)}
      </details>)}
  </>);
}

function PufferListe({ akt, liste, dauerhaft = true }) {
  const [fehler, setFehler] = useState(null);
  const aktion = (fn) => {
    setFehler(null);
    try {
      Promise.resolve(fn())
        .then((ok) => { if (ok === false) setFehler("Diese Aktion ist für den Stempel nicht mehr möglich. Bitte lade die Ansicht neu."); })
        .catch((e) => setFehler(String((e && e.message) || "Die Aktion konnte nicht ausgeführt werden.")));
    } catch (e) {
      setFehler(String((e && e.message) || "Die Aktion konnte nicht ausgeführt werden."));
    }
  };
  return (<>
    {fehler && <div role="alert">{fehler}</div>}
    <div role="status" aria-live="polite" style={{ marginTop: 10, fontSize: 12.5, lineHeight: 1.45, textAlign: "left" }}>
      {liste.map((ev) => {
        const zeit = new Date(ev.erfasstAm).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
        const ton = ev.zustand === "abgelehnt" ? C.danger : ev.zustand === "wartet" ? C.warn : C.ok;
        return (<div key={ev.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "3px 0", ...NUM }}>
          <span>{ev.art === "start" ? "Beginn" : "Ende"} {zeit}</span>
          <span style={{ color: ton, fontWeight: 600 }}>{pufferZustandText(ev)}</span>
          {erneutMoeglich(ev) && <Btn size="sm" kind="quiet" onClick={() => aktion(() => akt.stempelErneut(ev.id))}>Erneut senden</Btn>}
          {ev.zustand !== "wartet" && <Btn size="sm" kind="quiet" onClick={() => aktion(() => akt.stempelVerwerfen(ev.id))}>Zur Kenntnis</Btn>}
        </div>);
      })}
      {!dauerhaft && liste.some((e) => e.zustand === "wartet") && <div style={{ color: C.warn }}>
        Dieses Gerät kann den Stempel nicht dauerhaft ablegen — bitte die Anwendung offen lassen, bis das Netz zurück ist.</div>}
    </div>
  </>);
}

/** Text des Hinweises auf jeder Ansicht — leer, wenn nichts wartet und nichts abgelehnt ist. */
export function stempelHinweisText(liste) {
  const arr = Array.isArray(liste) ? liste : [];
  const n = (z) => arr.filter((e) => e && e.zustand === z).length;
  const wartet = n("wartet"), abgelehnt = n("abgelehnt");
  return [wartet ? `${wartet} Stempel ${wartet === 1 ? "wartet" : "warten"} noch auf das Senden` : "",
    abgelehnt ? `${abgelehnt} Stempel abgelehnt` : ""].filter(Boolean).join(" · ");
}

/** So lange bleibt ein bloß Wartendes ungemeldet: Ein gewöhnliches Stempeln mit Netz soll die Ansicht nicht verschieben. */
export const HINWEIS_NACH_MS = 3000;

/* Dieselben Ereignisse wie an der Stempeluhr. Erneut senden nur nach ausdrücklichem Klick. */
export function StempelHinweis() {
  const mitUhr = useSyncExternalStore(uhrBeobachten, uhrSichtbar, () => false);
  const [liste, setListe] = useState([]);
  const [reif, setReif] = useState(false);
  useEffect(() => {
    let lebt = true;
    let gemeldet = false;
    Promise.resolve(SP.stempelEreignisse()).then((l) => { if (lebt && !gemeldet) setListe(Array.isArray(l) ? l.filter((e) => e && typeof e === "object") : []); }).catch(() => {});
    const ab = SP.stempelBeobachten((l) => { gemeldet = true; if (lebt) setListe(Array.isArray(l) ? l.filter((e) => e && typeof e === "object") : []); });
    return () => { lebt = false; ab(); };
  }, []);
  const wartet = liste.some((e) => e.zustand === "wartet");
  useEffect(() => {
    if (!wartet) { setReif(false); return undefined; }
    const uhr = setTimeout(() => setReif(true), HINWEIS_NACH_MS);
    return () => clearTimeout(uhr);
  }, [wartet]);
  const text = stempelHinweisText(reif ? liste : liste.filter((e) => e.zustand !== "wartet"));
  if (!text) return null;
  const inhaber = SP.stempelInhaber();
  const abgelehnt = liste.filter((e) => e.zustand === "abgelehnt" && e.inhaber === inhaber);
  return (
    <div style={{ marginBottom: 12, fontSize: 12.5, lineHeight: 1.45, textAlign: "left" }}>
      <div role="status" style={{ color: abgelehnt.length ? C.danger : C.warn, fontWeight: 600 }}>
        {text} {mitUhr && <span style={{ color: C.dim, fontWeight: 400 }}>— Einzelheiten an der Stempeluhr.</span>}
      </div>
      {!mitUhr && abgelehnt.length > 0 && eigenerSchichtdienst() && (
        <details>
          <summary style={{ minHeight: "var(--v4-ziel)", cursor: "pointer", color: C.text }}>Abgelehnte Stempel ansehen</summary>
          <PufferListe akt={SP} liste={abgelehnt} />
        </details>)}
    </div>);
}
