/* ==========================================================================
   ÜBERSICHTEN NACH DER DESIGNREFERENZ (W8, zweiter Auftrag) — Oberfläche

     01 Ablauf        AblaufUebersicht: Schrittkacheln (erledigt / jetzt dran / danach) und Karte „Jetzt dran“
     06 Lagebild      SchichtRing: Besetzung je Dienst als Ring statt Zahl und Balken
     10 Jahresansicht JahresKarten: je Person eine Karte mit Säulen (Stunden je Monat, grün = Urlaub, blass = geplant)
     40 Datenmitnahme DatenKacheln: dunkle Karte „Alles auf einmal“ und eine Kachel je Tabelle
     41 Datenschutz   FristKachel, LoeschlaufRing: Fristen als Kacheln, Löschlauf mit Ring
     46 Telefon Mehr  MehrListe: jeder Eintrag als eigene Karte mit Symbol

   Nur bestehende Daten und Handlungen: Die Ansichten reichen ihre Werte und Aktionen herein (ABLAUF, vollExport,
   loeschVorschau, istStunden, urlaubskonto); Rechte prüft weiterhin die Ansicht bzw. src/app/navigation.js.
   Zahlen: uebersichten-daten.js. Aussehen: uebersichten-stil.js (nur Tokens). Test: pruefungen/w8-uebersichten-2.test.js.
   ========================================================================== */
import { Icon } from "../gestalt/icons.jsx";
import { klickbar } from "../ui/bausteine.jsx";
import { n1, sgn, zahl } from "../lib/format.js";
import { MON } from "../lib/datum.js";
import { sollStunden, urlaubskonto, BEDARF_OFFEN_TEXT } from "../lib/fachlogik.js";
import { UebersichtStil, Kopf, Ring, Saeulen } from "./uebersichten.jsx";
import { ablaufStand, besetzungAnteil, jahresSaeulen, kuerzelVon } from "./uebersichten-daten.js";

/* ------------------------------- 01 Ablauf ------------------------------ */
const SCHRITT_PILL = { erledigt: ["ok", "erledigt"], jetzt: ["warn", "jetzt dran"], danach: ["", "danach"] };

/** stationen: ABLAUF mit ok und mein (ablauf.jsx); rolleText: Rolle → Bezeichnung; gehZu: Ziel öffnen. */
export function AblaufUebersicht({ stationen, m, rolleText, gehZu }) {
  const a = ablaufStand(stationen);
  const jetzt = a.jetzt >= 0 ? a.schritte[a.jetzt] : null;
  return (
    <div className="uv uv-ablauf">   {/* W3-Abgleich: Schritte einreihig, „Jetzt dran“ darunter (Referenz 01) */}
      <UebersichtStil />
      <div className="uv uv-6 uv-innen">
        {a.schritte.map((s) => (
          <div key={s.id} className={`uv-k uv-schritt ${s.zustand}${s.mein ? "" : " fremd"}`}>
            <div className="uv-zeile-k">
              <span className="uv-leise" style={{ whiteSpace: "nowrap" }}>Schritt{"\u00a0"}{s.nr}</span>
              <span className={`uv-pill ${SCHRITT_PILL[s.zustand][0]}`}>{SCHRITT_PILL[s.zustand][1]}</span>
            </div>
            <b className="titel">{s.titel}</b>
            <small className="uv-leise">{s.ok ? s.stand(m) : s.kurz}</small>
            {!s.mein && <small className="uv-leise">{rolleText(s.rolle)}</small>}
          </div>))}
      </div>
      <div className="uv-k dunkel uv-jetzt">
        {jetzt ? (<>
          <Kopf icon="pfeil-rechts" titel={`Jetzt dran: ${jetzt.titel}`} sub={rolleText(jetzt.rolle)} />
          <p className="uv-text">{jetzt.was}</p>
          <div className="uv-eintrag dunkel"><span><b>Aktueller Stand</b><small>{jetzt.stand(m)}</small></span></div>
          {jetzt.mein
            ? <button type="button" className="uv-knopf voll uv-unten" onClick={() => gehZu(jetzt.ziel)}>Jetzt erledigen</button>
            : <small className="uv-unten uv-leise">Wartet auf die {rolleText(jetzt.rolle)}.</small>}
        </>) : (<>
          <Kopf icon="haken" titel="Alle Schritte erledigt" sub={`${a.erledigt} von ${a.gesamt}`} />
          <p className="uv-text">Der Betrieb ist eingerichtet, der Plan läuft.</p>
        </>)}
      </div>
    </div>);
}

/* ------------------------------ 06 Lagebild ----------------------------- */
/** Ring der Besetzung eines Dienstes: b aus besetzung(), sollText aus sollAnzeige(b). */
export function SchichtRing({ b, sollText, name }) {
  /* W79 F7: ohne festgelegten Bedarf neutral (grau) und „Bedarf nicht festgelegt“ — nie „ok“/„besetzt“. */
  const ton = b.bedarfOffen ? "grau" : b.diff < 0 ? (b.status === "danger" ? "rot" : "warn") : "ok";
  return (
    <div className="uv-schichtring">
      <UebersichtStil />
      <Ring anteil={besetzungAnteil(b)} gross={`${b.anzahl}/${sollText}`} groesse={78} staerke={8} ton={`klein ${ton}`}
        label={`${name}: ${b.anzahl} von ${sollText} besetzt`} />
      <small className="uv-leise">{b.bedarfOffen ? BEDARF_OFFEN_TEXT : b.diff < 0 ? `${Math.abs(b.diff)} fehlen` : !(b.soll > 0) && !b.anzahl ? "kein Bedarf" : "besetzt"}</small>
    </div>);
}

/* ---------------------------- 10 Jahresansicht -------------------------- */
/** Karten je Person; die Karte öffnet die Person (oeffnePerson), wie die Zeile der bisherigen Darstellung. */
export function JahresKarten({ m, leute, jahr, ymHeute, oeffnePerson }) {
  return (
    <>
      <UebersichtStil />
      <div className="uv uv-4">
        {leute.map((p) => {
          const monate = jahresSaeulen(m, p, jahr, ymHeute);
          const ohneIst = monate.some((x) => x.stunden === null);
          const ist = monate.reduce((a, x) => a + (x.stunden || 0), 0);
          const sollJe = monate.map((x) => sollStunden(m, p, x.ym));
          const soll = sollJe.some((x) => x === null || x === undefined) ? null : sollJe.reduce((a, x) => a + x, 0);
          const url = urlaubskonto(m, p, jahr);
          return (
            <div key={p.id} className="uv-k uv-jahr" {...klickbar(() => oeffnePerson(p.id))}>
              <div className="uv-kopf">
                <span className="uv-ava" aria-hidden="true">{kuerzelVon(p)}</span>
                <div><h2>{p.vorname} {p.nachname}</h2><small>{p.funktion || (p.springer ? "Springer" : "")}</small></div>
                <span className="rechts uv-jahr-h">{ohneIst ? "–" : `${zahl(Math.round(ist))} h`}</span>
              </div>
              <Saeulen hoehe={64} beschriftung={`Stunden je Monat ${jahr}, ${p.vorname} ${p.nachname}`}
                werte={monate.map((x) => ({ key: x.mo, label: MON[x.mo].slice(0, 1), text: "",
                  wert: x.stunden, ton: x.urlaub ? "ok" : x.geplant ? "blass" : "",
                  titel: `${MON[x.mo]} ${jahr}: ${x.stunden === null ? "Ist nicht verfügbar" : `${n1(x.stunden)} h`}${x.urlaub ? " · mit Urlaub" : ""}${x.geplant ? " · geplant" : ""}` }))} />
              <div className="uv-zeile-k uv-leise uv-jahr-fuss">
                <span>{url.anspruch === null ? "Urlaub –" : `Urlaub ${url.genommen}/${url.anspruch}`}</span>
                <span>{ohneIst || soll === null ? "Saldo –" : `${sgn(ist - soll)} h`}</span>
              </div>
            </div>);
        })}
      </div>
    </>);
}

/* ---------------------------- 40 Datenmitnahme -------------------------- */
const TABELLE_ICON = { personen: ["personen", "blau"], dienstplan: ["kalender", ""], abwesenheiten: ["sonne", "warn"],
  erfassung: ["uhr", "violett"], anfragen: ["haken", "warn"], qualifikationen: ["stern", "rot"], protokoll: ["buch", "blau"] };

/** tabellen: vollExport(m); namen: Schlüssel → Bezeichnung; akt.exportAlles / akt.exportTabelle wie bisher. */
export function DatenKacheln({ tabellen, namen, akt }) {
  const eintraege = Object.entries(tabellen);
  const summe = eintraege.reduce((a, [, t]) => a + t.length, 0);
  return (
    <div className="uv uv-daten">
      <UebersichtStil />
      <div className="uv-k dunkel uv-alles">
        <Kopf icon="export" titel="Alles auf einmal" sub={`${zahl(summe)} Zeilen · CSV mit Semikolon`} />
        <p className="uv-text">Jede Tabelle als eigene Datei, Personalnummern bleiben erhalten.</p>
        <button type="button" className="uv-knopf voll uv-unten" onClick={akt.exportAlles}>
          <Icon n="export" size={16} />Alles herunterladen</button>
      </div>
      <div className="uv uv-3 uv-innen">
        {eintraege.map(([k, t]) => {
          const [icon, ton] = TABELLE_ICON[k] || ["export", ""];
          return (
            <div key={k} className="uv-k uv-tabelle">
              <div className="uv-zeile-k">
                <span className={`uv-chip${ton ? ` ${ton}` : ""}`}><Icon n={icon} size={18} /></span>
                <button type="button" className="uv-knopf klein" disabled={!t.length}
                  aria-label={`CSV: ${namen[k] || k} einzeln herunterladen`} onClick={() => akt.exportTabelle(k, t)}>
                  <Icon n="export" size={14} />CSV</button>
              </div>
              <span><b className="titel">{namen[k] || k}</b><small className="uv-leise">{zahl(t.length)} {t.length === 1 ? "Zeile" : "Zeilen"}</small></span>
            </div>);
        })}
      </div>
    </div>);
}

/* ----------------------------- 41 Datenschutz --------------------------- */
/** Frist als Kachel: große Zahl, Beschriftung, Hinweis; children ist das Eingabefeld der Ansicht. */
export function FristKachel({ label, wert, hint, children }) {
  return (
    <div className="uv-k uv-frist">
      <span className="uv-rubrik">{label}</span>
      <span className="uv-zahl">{wert}<small>Monate</small></span>
      {children}
      <small className="uv-leise">{hint}</small>
    </div>);
}
export function FristReihe({ children }) {
  return <div className="uv uv-3 uv-innen"><UebersichtStil />{children}</div>;
}

/** Löschlauf als Ring: heute fällige Einträge (loeschVorschau, gesamt), letzter Lauf. */
export function LoeschlaufRing({ gesamt, zuletzt }) {
  return (
    <div className="uv-ringzeile">
      <UebersichtStil />
      <Ring anteil={1} gross={zahl(gesamt)} klein="fällig" groesse={112} staerke={11} ton={gesamt ? "warn" : "ok"}
        label={`${gesamt} Einträge heute fällig`} />
      <div className="uv-liste uv-fuellt">
        <div className="uv-eintrag"><span><b>Letzter Lauf</b><small>{zuletzt || "noch nie ausgeführt"}</small></span></div>
        <div className="uv-eintrag"><span><b>Heute fällig</b>
          <small>{gesamt ? `${zahl(gesamt)} Einträge über der Frist` : "nichts zu löschen"}</small></span></div>
      </div>
    </div>);
}

/* ---------------------------- 46 Telefon Mehr --------------------------- */
/** eintraege: [{ key, icon, ton, titel, unten, rechts, onClick }] — jede Zeile eine eigene Karte. */
export function MehrListe({ eintraege }) {
  return (
    <div className="uv uv-mehr">
      <UebersichtStil />
      {eintraege.filter(Boolean).map((e) => (
        <button key={e.key} type="button" className="uv-k uv-mehr-k" onClick={e.onClick}>
          <span className={`uv-chip${e.ton ? ` ${e.ton}` : ""}`}><Icon n={e.icon} size={18} /></span>
          <span className="text"><b>{e.titel}</b>{e.unten && <small>{e.unten}</small>}</span>
          {e.rechts !== undefined && e.rechts !== null && e.rechts !== false && <span className="rechts">{e.rechts}</span>}
          <span className="uv-leise" aria-hidden="true"><Icon n="chevron-rechts" size={18} /></span>
        </button>))}
    </div>);
}

