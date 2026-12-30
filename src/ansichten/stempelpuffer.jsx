/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect } from "react";
import * as SP from "../speicher.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { pufferZustandText } from "../stempelvorgang.js";
import { zeitPlausibilitaetGemeldet, PLAUS_INFO_TITEL, PLAUS_INFO_TEXT } from "../lib/zeit-hinweise.js";
import { Btn } from "../ui/bausteine.jsx";

/* WP-07: Stempel im Puffer des Geräts — vorläufig (offline gespeichert),
   bestätigt oder abgelehnt mit Grund. Nur die eigenen (Inhaber der Sitzung);
   ein abgelehnter verschwindet nicht still, sondern bleibt, bis die Person
   ihn erneut senden lässt oder zur Kenntnis nimmt. */
export function StempelPuffer({ akt }) {
  const [liste, setListe] = useState([]);
  const [dauerhaft, setDauerhaft] = useState(true);
  const [fehler, setFehler] = useState(null);
  useEffect(() => {
    let lebt = true;
    Promise.resolve(SP.stempelEreignisse())
      .then((l) => { if (lebt) setListe(Array.isArray(l) ? l : []); })
      .catch(() => { if (lebt) setFehler("Der lokale Stempelpuffer konnte auf diesem Gerät nicht gelesen werden."); });
    Promise.resolve(SP.stempelPufferDauerhaft())
      .then((d) => { if (lebt) setDauerhaft(!!d); })
      .catch(() => { if (lebt) setDauerhaft(false); });
    const ab = SP.stempelBeobachten((l) => { if (lebt) { setListe(Array.isArray(l) ? l : []); setFehler(null); } });
    return () => { lebt = false; ab(); };
  }, []);
  const aktion = (fn) => {
    setFehler(null);
    try {
      Promise.resolve(fn()).catch((e) => setFehler(String((e && e.message) || "Die Aktion konnte nicht ausgeführt werden.")));
    } catch (e) {
      setFehler(String((e && e.message) || "Die Aktion konnte nicht ausgeführt werden."));
    }
  };
  /* ZEIT-D (E5): Informationstext nur, wenn der Server die Prüfung meldet; sonst Ausgabe wie bisher. */
  const info = zeitPlausibilitaetGemeldet() ? (
    <details style={{ marginTop: 8, fontSize: 12, color: C.dim, lineHeight: 1.45, textAlign: "left" }}>
      <summary>{PLAUS_INFO_TITEL}</summary>
      {PLAUS_INFO_TEXT.map((t) => <p key={t} style={{ margin: "6px 0 0" }}>{t}</p>)}
    </details>) : null;
  if (!liste.length) return (<>{fehler && <div role="alert">{fehler}</div>}{info}</>);
  return (<>
    {fehler && <div role="alert">{fehler}</div>}
    <div role="status" aria-live="polite" style={{ marginTop: 10, fontSize: 12.5, lineHeight: 1.45, textAlign: "left" }}>
      {liste.map((ev) => {
        const zeit = new Date(ev.erfasstAm).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
        const ton = ev.zustand === "abgelehnt" ? C.danger : ev.zustand === "wartet" ? C.warn : C.ok;
        return (<div key={ev.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "3px 0", ...NUM }}>
          <span>{ev.art === "start" ? "Beginn" : "Ende"} {zeit}</span>
          <span style={{ color: ton, fontWeight: 600 }}>{pufferZustandText(ev)}</span>
          {ev.zustand === "abgelehnt" && <Btn size="sm" kind="quiet" onClick={() => aktion(() => akt.stempelErneut(ev.id))}>Erneut senden</Btn>}
          {ev.zustand !== "wartet" && <Btn size="sm" kind="quiet" onClick={() => aktion(() => akt.stempelVerwerfen(ev.id))}>Zur Kenntnis</Btn>}
        </div>);
      })}
      {!dauerhaft && liste.some((e) => e.zustand === "wartet") && <div style={{ color: C.warn }}>
        Dieses Gerät kann den Stempel nicht dauerhaft ablegen — bitte die Anwendung offen lassen, bis das Netz zurück ist.</div>}
    </div>
    {info}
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

/* Dieselben Ereignisse wie an der Stempeluhr, nur gezählt — ändert nichts am Senden. */
export function StempelHinweis() {
  const [liste, setListe] = useState([]);
  const [reif, setReif] = useState(false);
  useEffect(() => {
    let lebt = true;
    Promise.resolve(SP.stempelEreignisse()).then((l) => { if (lebt) setListe(Array.isArray(l) ? l.filter((e) => e && typeof e === "object") : []); }).catch(() => {});
    const ab = SP.stempelBeobachten((l) => { if (lebt) setListe(Array.isArray(l) ? l.filter((e) => e && typeof e === "object") : []); });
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
  return (
    <div role="status" style={{ marginBottom: 12, fontSize: 12.5, lineHeight: 1.45, textAlign: "left",
      color: liste.some((e) => e.zustand === "abgelehnt") ? C.danger : C.warn, fontWeight: 600 }}>
      {text} <span style={{ color: C.dim, fontWeight: 400 }}>— Einzelheiten an der Stempeluhr.</span>
    </div>);
}
