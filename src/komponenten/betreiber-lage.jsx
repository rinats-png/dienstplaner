/* ==========================================================================
   BETREIBERKONSOLE — Sicherungsstatus und Protokoll-Einsicht (Betreiber, Meldungen)

   Der Server (GET /lage, server/funktionen/lage.mjs) lieferte beides schon, die Konsole zeigte es nicht:
   - `meldungen.betrieb`: Zustand der Überwachung, darunter das Alter der letzten Sicherung
     (server/lib/betrieb-lage.mjs, nur Stufe und freigegebene Zahlen);
   - `protokoll`: die Zeilen des Betriebsprotokolls, nach Art und Ausgang gefiltert, ohne Personenbezug.
   Angezeigt wird nichts, was der Server nicht ausdrücklich freigibt: keine Zugangscodes, keine Herkunft, keine
   Betriebskennung; die Kennung einer Zeile ist auf acht Zeichen gekürzt. Nur vorhandene Bausteine und Tokens.
   ========================================================================== */
import { useState, useEffect } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Leer, Pill, Sel } from "../ui/bausteine.jsx";
import { C } from "../farben.js";

const NAMEN = { sperre: "Raumsperre", ablage: "Ablage", platz: "Plattenplatz", sicherung: "Sicherung", loeschlauf: "Löschlauf",
  loeschbuch: "Löschbuch",
  fehler: "Fehlerhäufung", anmeldebremse: "Anmeldeflut", planer: "Planungsrechnung", zustellung: "Zustellung",
  bestandgroesse: "Bestandsgröße", kapazitaet: "Kapazität", schluessel: "Schlüsselepoche", zustand: "Zustandsverzeichnis",
  widerrufbuch: "Widerrufbuch", kontowiderrufbuch: "Konto-Widerrufbuch", widerrufbuchsicherung: "Sicherung der Widerrufbücher",
  umgebung: "Umgebung", verwalter: "Verwalterzugang", zugangseintraege: "Zugangseinträge" };
export const pruefName = (k) => NAMEN[k] || k;

const ART = { anmelden: "Anmeldung", demo: "Demo", einrichten: "Einrichtung", schreiben: "Speichern", zustellen: "Zustellung",
  sicherung: "Sicherung", zugaenge: "Zugänge", starten: "Selbststart", fehler: "Fehler", registrierung: "Registrierung",
  verifizieren: "Bestätigung", kontakt: "Kontakt", lohnfreigabe: "Lohnfreigabe" };
export const artName = (a) => ART[a] || a;

export const TAGE = [["1", "Letzter Tag"], ["7", "Letzte 7 Tage"], ["30", "Letzte 30 Tage"]];

const ton = (stufe) => (stufe === "kritisch" ? "danger" : stufe === "warnung" ? "warn" : "ok");
const ausgangTon = (a) => (/fehler|kritisch/.test(a) ? "danger" : /abgewiesen|gebremst|gesperrt/.test(a) ? "warn" : undefined);
const zeitText = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }) : "—";
};
const dezimal = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
const zeile = () => ({ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center", padding: "10px var(--pad-x)",
  borderTop: `1px solid ${C.line}`, fontSize: 13.5, overflowWrap: "anywhere" });

/** Der Satz zu einer Prüfung — nur aus den Zahlen und festen Texten, die der Server freigibt. */
export function pruefDetail(p) {
  if (!p) return "";
  if (p.kennung === "sicherung") {
    if (typeof p.alterStunden === "number") return `Letzte erfolgreiche Sicherung vor ${dezimal(p.alterStunden)} Stunden`;
    return p.text || "Kein Sicherungsstand bekannt";
  }
  const teile = [];
  if (typeof p.alterStunden === "number") teile.push(`letzter Lauf vor ${dezimal(p.alterStunden)} Stunden`);
  if (typeof p.freiProzent === "number") teile.push(`${dezimal(p.freiProzent)} % frei`);
  if (typeof p.freiMb === "number") teile.push(`${p.freiMb} MB frei`);
  if (typeof p.fehler === "number" && p.fehler > 0) teile.push(`${p.fehler} Fehler`);
  if (typeof p.haengend === "number" && p.haengend > 0) teile.push(`${p.haengend} hängend`);
  if (p.text) teile.push(p.text);
  return teile.join(", ");
}

/** Karte „Betriebszustand und Sicherung“ (ohne Zustand, prüfbar ohne Server). */
export function BetriebszustandKarte({ b }) {
  if (!b || !Array.isArray(b.pruefungen)) return null;
  const rang = { kritisch: 0, warnung: 1, ok: 2 };
  const sicherung = b.pruefungen.find((p) => p.kennung === "sicherung");
  const uebrige = b.pruefungen.filter((p) => p.kennung !== "sicherung")
    .sort((x, y) => (rang[x.stufe] ?? 1) - (rang[y.stufe] ?? 1) || x.kennung.localeCompare(y.kennung));
  const zeilen = (liste) => liste.map((p) => (
    <div key={p.kennung} style={zeile()}>
      <Pill size="sm" tone={ton(p.stufe)}>{p.stufe}</Pill>
      <span style={{ fontWeight: 600 }}>{pruefName(p.kennung)}</span>
      {pruefDetail(p) && <span style={{ color: C.dim }}>{pruefDetail(p)}</span>}
    </div>));
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={b.zeit ? <span style={{ fontSize: 12, color: C.dim }}>{`Stand ${zeitText(b.zeit)}`}</span> : null}>
        Betriebszustand und Sicherung</CardHead>
      <div style={zeile()}>
        <Pill size="sm" tone={ton(b.stufe)}>{b.stufe}</Pill>
        <span style={{ fontWeight: 600 }}>Gesamtzustand</span>
      </div>
      {sicherung && zeilen([sicherung])}
      {zeilen(uebrige)}
      <div style={{ ...zeile(), color: C.dim }}>
        Die Sicherung außer Haus läuft auf dem Server; hier steht nur ihr gemeldeter Stand. Ein Ausfall des Servers selbst wird
        von innen nicht gemeldet.
      </div>
    </Card>);
}

/** Arten und Ausgänge aus den Zählern der Lage (`art:ausgang` → Anzahl). */
export function filterOptionen(zaehl, art) {
  const arten = new Set();
  const ausgaenge = new Set();
  for (const k of Object.keys(zaehl || {})) {
    const [a, ...rest] = k.split(":");
    arten.add(a);
    if (!art || a === art) ausgaenge.add(rest.join(":"));
  }
  return { arten: [...arten].sort(), ausgaenge: [...ausgaenge].filter(Boolean).sort() };
}

/** Protokoll-Einsicht (ohne Zustand, prüfbar ohne Server). `d` ist die Antwort von GET /lage. */
export function ProtokollInhalt({ d, tage, art, ausgang, setze, laeuft }) {
  const o = filterOptionen(d && d.zaehl, art);
  const p = (d && d.protokoll) || { treffer: 0, zeilen: [] };
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead>Protokoll-Einsicht</CardHead>
      <div style={{ ...zeile(), alignItems: "flex-end" }}>
        <label style={{ display: "grid", gap: 4, fontSize: 12.5, color: C.dim }}>Zeitraum
          <Sel aria-label="Zeitraum des Protokolls" value={String(tage)} disabled={laeuft}
            onChange={(e) => setze({ tage: Number(e.target.value) })}>
            {TAGE.map(([w, t]) => <option key={w} value={w}>{t}</option>)}</Sel></label>
        <label style={{ display: "grid", gap: 4, fontSize: 12.5, color: C.dim }}>Art
          <Sel aria-label="Art der Protokollzeilen" value={art} disabled={laeuft}
            onChange={(e) => setze({ art: e.target.value, ausgang: "" })}>
            <option value="">Alle Arten</option>
            {o.arten.map((a) => <option key={a} value={a}>{artName(a)}</option>)}</Sel></label>
        <label style={{ display: "grid", gap: 4, fontSize: 12.5, color: C.dim }}>Ausgang
          <Sel aria-label="Ausgang der Protokollzeilen" value={ausgang} disabled={laeuft}
            onChange={(e) => setze({ ausgang: e.target.value })}>
            <option value="">Alle Ausgänge</option>
            {o.ausgaenge.map((a) => <option key={a} value={a}>{a}</option>)}</Sel></label>
        {(art || ausgang) && <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => setze({ art: "", ausgang: "" })}>Filter zurücksetzen</Btn>}
      </div>
      <div style={{ ...zeile(), color: C.dim }} role="status">
        {p.treffer === 0 ? "Keine Zeilen im gewählten Zeitraum."
          : `${p.treffer} ${p.treffer === 1 ? "Zeile" : "Zeilen"}${p.zeilen.length < p.treffer ? `, die neuesten ${p.zeilen.length} werden gezeigt` : ""}.`}
      </div>
      {p.zeilen.map((z, i) => (
        <div key={`${z.zeit}-${i}`} style={zeile()}>
          <span style={{ color: C.dim, whiteSpace: "nowrap" }}>{zeitText(z.zeit)}</span>
          <Pill size="sm">{artName(z.art)}</Pill>
          {z.ausgang && <Pill size="sm" tone={ausgangTon(z.ausgang)}>{z.ausgang}</Pill>}
          {z.rolle && <span style={{ color: C.dim }}>{z.rolle}</span>}
          {z.weg && <span style={{ color: C.dim }}>{z.weg}</span>}
          {z.zusatz && <span>{z.zusatz}</span>}
          {z.kennung && <span style={{ color: C.dimmer }} title="gekürzte Prüfsumme, keine Adresse">{`Kennung ${z.kennung}`}</span>}
        </div>))}
      <div style={{ ...zeile(), color: C.dim }}>
        Ohne Personenbezug: keine Namen, Adressen, Zugangscodes oder Arbeitszeiten. Kennungen sind gekürzte Prüfsummen.
      </div>
    </Card>);
}

/** Protokoll-Einsicht mit Laden und Filter. */
export function BetreiberProtokoll({ laden = SP.lageProtokoll }) {
  const [f, setF] = useState({ tage: 7, art: "", ausgang: "" });
  const [d, setD] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(true);
  useEffect(() => {
    let weg = false;
    setLaeuft(true); setFehler(null);
    laden({ ...f, zeilen: 100 })
      .then((x) => { if (!weg) setD(x); })
      .catch((e) => { if (!weg) setFehler((e && e.message) || "Das Protokoll konnte nicht geladen werden."); })
      .finally(() => { if (!weg) setLaeuft(false); });
    return () => { weg = true; };
  }, [f.tage, f.art, f.ausgang]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (<>
    {fehler && <div role="alert" style={{ color: C.danger, marginBottom: 12, fontSize: 13.5 }}>{fehler}</div>}
    {d ? <ProtokollInhalt d={d} laeuft={laeuft} setze={(x) => setF((alt) => ({ ...alt, ...x }))} {...f} />
      : !fehler && <Leer titel="Das Protokoll wird geladen." />}
  </>);
}
