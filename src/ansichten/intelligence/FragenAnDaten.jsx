/* ==========================================================================
   FRAGEN AN DATEN (WP-I31 Rest, F6) — Karte für Planung und Leitung

   Eine Frage in einem Satz; die Antwort ist GERECHNET (server/lib/intelligence/funktionen/fragen-an-daten.mjs), aus einem geschlossenen Katalog von
   Abfragen. Die Karte zeigt die Tabelle, die der Server liefert, mit der Kennzeichnung der Herkunft (V-P18, so wie der Server sie nennt). Es wird
   nichts geändert oder gesendet.

   F1  Nur Leitung und Planung bekommen etwas gerendert; jede andere Rolle null (kein Platzhalter, auch kein Wort dazu).
   F2  Die Karte fragt zuerst den Server (status); ohne `verfuegbar: true` wird nichts gezeigt, auch nicht bei Fehler oder Zwischenzustand.
   F3  Gezeigt wird nur, was der Server liefert, je Abfrage mit festen Spalten; nie ein Grund, nie eine Abwesenheitsart; die Frage wird nicht wiederholt.
   F4  Texte nur als Text (React-Escaping), keine Links, kein Roh-HTML; umbrechender Text, nichts Klickbares kleiner als 24 px.
   F5  Kein console.*, kein Netz in dieser Datei: die Abrufe stehen in speicher.js.
   ========================================================================== */
import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Inp, Field } from "../../ui/bausteine.jsx";
import { fragenStatus, fragenLaden, zugangsdaten } from "../../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "./fehler-meldungen.js";

export const istDemoFragen = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};

export const FRAGEN_ROLLEN = Object.freeze(["leitung", "planer"]);
export const FRAGEN_TEXTE = Object.freeze({
  titel: "Fragen an die Daten",
  einfuehrung: "Stelle eine Frage in einem Satz, zum Beispiel zur Besetzung, zu freien Personen, Urlaub, Stunden oder ablaufenden Nachweisen. Die Antwort wird aus den Plandaten gerechnet.",
  frage: "Deine Frage", knopf: "Frage stellen", wartet: "Wird berechnet …", beispiele: "Das kannst du fragen",
  eingabe: "Bitte eine Frage von 3 bis 300 Zeichen eingeben.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  kontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  nichtBerechtigt: "Diese Abfrage steht für deine Rolle oder deinen Tarif derzeit nicht zur Verfügung.",
  nichtFreigeschaltet: "Diese Funktion ist derzeit nicht freigeschaltet oder pausiert.",
  geradeNichtVerfuegbar: "Die Abfrage ist gerade nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  fehler: "Die Frage konnte nicht beantwortet werden. Bitte noch einmal versuchen.",
  keineZeilen: "Keine Einträge.", gekuerzt: "Die Liste ist gekürzt.", nichtVerfuegbar: "nicht verfügbar", entwurf: "noch nicht veröffentlicht",
  laeuftAb: "läuft ab", abgelaufen: "abgelaufen",
});
const RAHMEN = { border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)", borderRadius: "var(--v4-r-klein)", padding: 12, maxWidth: "100%", overflowWrap: "anywhere" };
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const text = (w) => (typeof w === "string" ? w : "");
const zahl = (w) => (Number.isFinite(w) ? w : null);
const datumDe = (d) => (typeof d === "string" && TAG.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "");
const zeit = (a, b) => (text(a) && text(b) ? `${text(a)}–${text(b)}` : "");
const zeiten = (z) => { const y = z.zweiter ? zeit(z.zweiter.beginn, z.zweiter.ende) : ""; return `${zeit(z.beginn, z.ende)}${y ? ` · ${y}` : ""}`; };

/* Je Abfrage: wo die Zeilen stehen und welche Spalten gezeigt werden. Andere Felder erscheinen nie. */
const TABELLEN = Object.freeze({
  besetzung_tag: { zeilen: "dienste", spalten: [["Dienst", (z) => text(z.dienst)], ["Zeit", zeiten], ["Ist", (z) => String(zahl(z.ist) ?? "")], ["Soll", (z) => (zahl(z.soll) === null ? "" : String(z.soll))]] },
  frei_am_tag: { zeilen: "personen", spalten: [["Person", (z) => text(z.name)]] },
  stundenkonto: { zeilen: "personen", spalten: [["Person", (z) => text(z.name)], ["Stunden", (z) => (zahl(z.stunden) === null ? FRAGEN_TEXTE.nichtVerfuegbar : String(z.stunden))]] },
  urlaub_uebersicht: { zeilen: "eintraege", spalten: [["Person", (z) => text(z.name)], ["Von", (z) => datumDe(z.von)], ["Bis", (z) => datumDe(z.bis)]] },
  eigene_dienste: { zeilen: "dienste", spalten: [["Tag", (z) => datumDe(z.datum)], ["Dienst", (z) => text(z.dienst)], ["Zeit", zeiten], ["", (z) => (z.entwurf === true ? FRAGEN_TEXTE.entwurf : "")]] },
  qualifikation_ablauf: { zeilen: "eintraege", spalten: [["Person", (z) => text(z.name)], ["Nachweis", (z) => text(z.qualifikation)], ["Ablauf", (z) => datumDe(z.ablauf)],
    ["Stand", (z) => (z.stand === "abgelaufen" ? FRAGEN_TEXTE.abgelaufen : z.stand === "laeuft_ab" ? FRAGEN_TEXTE.laeuftAb : "")]] },
});

/** Wohlgeformte Anfrage aus der Eingabe, sonst null (der Server prüft ohnehin alles noch einmal). */
export function fragenAnfrage(frage) {
  if (typeof frage !== "string") return null;
  const f = frage.trim();
  const n = [...f].length;
  return n >= 3 && n <= 300 ? { frage: f } : null;
}

/** Nur ein ausdrückliches „ja“ des Servers zeigt die Karte. */
export const fragenFrei = (s) => !!s && typeof s === "object" && s.verfuegbar === true && Array.isArray(s.katalog);

/** Stellt die Frage. Gibt { ergebnis, meldung } zurück: nach 200 mit Antwort oder Ablehnung das Ergebnis, sonst ein Satz in Worten. */
export async function fragenAusfuehren(anfrage, laden) {
  if (!anfrage) return { ergebnis: null, meldung: FRAGEN_TEXTE.eingabe };
  try {
    const r = await laden(anfrage);
    if (r && r.status === 200 && r.daten && typeof r.daten === "object" && typeof r.daten.status === "string") return { ergebnis: r.daten, meldung: "" };
    const strukt = r ? strukturiertenFehlerText(r, r.status, {
      zuViele: FRAGEN_TEXTE.zuViele,
      kontingent: FRAGEN_TEXTE.kontingent,
      verboten: FRAGEN_TEXTE.nichtBerechtigt,
      aus: FRAGEN_TEXTE.nichtFreigeschaltet,
    }) : null;
    if (strukt) return { ergebnis: null, meldung: strukt };
    if (r && r.status === 400) return { ergebnis: null, meldung: FRAGEN_TEXTE.eingabe };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: FRAGEN_TEXTE.geradeNichtVerfuegbar };
    return { ergebnis: null, meldung: FRAGEN_TEXTE.fehler };
  } catch (err) {
    if (istZeitfehler(err)) return { ergebnis: null, meldung: FRAGEN_TEXTE.geradeNichtVerfuegbar };
    return { ergebnis: null, meldung: FRAGEN_TEXTE.fehler };
  }
}

/** Anzeige der Serverantwort. */
export function FragenAntwort({ rolle, ergebnis }) {
  if (!FRAGEN_ROLLEN.includes(rolle)) return null;
  const e = ergebnis;
  if (!e || typeof e !== "object") return null;
  if (e.status !== "ok") {
    const liste = Array.isArray(e.verfuegbareAbfragen) ? e.verfuegbareAbfragen : [];
    return (
      <div>
        <p role="status">{text(e.text) || FRAGEN_TEXTE.fehler}</p>
        {liste.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{liste.map((a, i) => <li key={`${text(a && a.id)}|${i}`}>{text(a && a.beispiel) || text(a && a.titel)}</li>)}</ul> : null}
      </div>);
  }
  const t = e.abfrage && Object.prototype.hasOwnProperty.call(TABELLEN, e.abfrage.id) ? TABELLEN[e.abfrage.id] : null;
  const zeilen = t && e.antwort && Array.isArray(e.antwort[t.zeilen]) ? e.antwort[t.zeilen].filter((z) => z && typeof z === "object") : [];
  const herkunft = e.herkunft && e.herkunft.antwort && typeof e.herkunft.antwort === "object" ? text(e.herkunft.antwort.text) : "";
  return (
    <div>
      <h4 style={{ margin: "10px 0 4px" }}>{text(e.abfrage && e.abfrage.titel)}</h4>
      {!t ? <p role="status">{FRAGEN_TEXTE.fehler}</p> : zeilen.length === 0 ? <p>{FRAGEN_TEXTE.keineZeilen}</p> : (
        <div role="region" tabIndex={0} aria-label="Antworttabelle" style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", maxWidth: "100%" }}>
            <thead><tr>{t.spalten.map(([k], i) => <th key={i} style={{ textAlign: "left", padding: "2px 10px 2px 0" }}>{k}</th>)}</tr></thead>
            <tbody>{zeilen.map((z, i) => <tr key={i}>{t.spalten.map(([, f], j) => <td key={j} style={{ padding: "2px 10px 2px 0" }}>{f(z)}</td>)}</tr>)}</tbody>
          </table>
        </div>)}
      {e.antwort && e.antwort.gekuerzt === true ? <p>{FRAGEN_TEXTE.gekuerzt}</p> : null}
      {text(e.hinweis) ? <p>{text(e.hinweis)}</p> : null}
      {e.modell && typeof e.modell === "object" && e.modell.status === "fertig" && text(e.modell.text).trim()
        && e.modell.kennzeichnung && typeof e.modell.kennzeichnung === "object"
        && e.modell.kennzeichnung.kiGestuetzt === true && e.modell.kennzeichnung.entwurf === true
        && e.modell.kennzeichnung.veroeffentlicht !== true
        ? (
          <section aria-label="Sprachvorschlag (Entwurf, nicht veröffentlicht)">
            <p><strong>Sprachvorschlag (Entwurf, nicht veröffentlicht):</strong> {text(e.modell.text)}</p>
            {e.herkunft && e.herkunft.modellText && text(e.herkunft.modellText.text) ? <p role="note">{text(e.herkunft.modellText.text)}</p> : null}
          </section>) : null}
      {herkunft ? <p role="note">{herkunft}</p> : null}
    </div>);
}

/** Eingabe und Antwort; ohne eigenen Zustand (der Behälter FragenKarte hält ihn). */
export function FragenFormular({ rolle, katalog, frage, busy, meldung, ergebnis, onFrage, onLos }) {
  if (!FRAGEN_ROLLEN.includes(rolle)) return null;
  /* Eine Absage nennt die möglichen Fragen schon selbst (FragenAntwort); die Liste darunter käme sonst ein zweites Mal. */
  const antwortNenntFragen = !!ergebnis && typeof ergebnis === "object" && ergebnis.status !== "ok"
    && Array.isArray(ergebnis.verfuegbareAbfragen) && ergebnis.verfuegbareAbfragen.length > 0;
  const beispiele = antwortNenntFragen ? [] : (Array.isArray(katalog) ? katalog : []).map((a) => text(a && a.beispiel)).filter(Boolean);
  return (
    <section aria-label={FRAGEN_TEXTE.titel} style={RAHMEN}>
      <h3 style={{ marginTop: 0 }}>{FRAGEN_TEXTE.titel}</h3>
      <p>{FRAGEN_TEXTE.einfuehrung}</p>
      <form onSubmit={(ev) => { ev.preventDefault(); if (!busy) onLos(); }}>
        <Field label={FRAGEN_TEXTE.frage}><Inp type="text" maxLength={300} value={frage} onChange={(ev) => onFrage(ev.target.value)} /></Field>
        <div style={{ marginTop: 10 }}><Btn type="submit" disabled={busy}>{FRAGEN_TEXTE.knopf}</Btn></div>
      </form>
      <p role="status" aria-live="polite">{busy ? FRAGEN_TEXTE.wartet : meldung}</p>
      <FragenAntwort rolle={rolle} ergebnis={ergebnis} />
      {beispiele.length ? (<><h4 style={{ margin: "10px 0 4px" }}>{FRAGEN_TEXTE.beispiele}</h4>
        <ul style={{ margin: 0, paddingLeft: 18 }}>{beispiele.map((b, i) => <li key={i}>{b}</li>)}</ul></>) : null}
    </section>);
}

/* Karte (Einhängepunkt Prioritäten). Nein, unklar oder Fehler des Status heißt: nichts zeigen, auch keinen Platzhalter. */
export function FragenKarte({ rolle, status = fragenStatus, laden = fragenLaden }) {
  const [katalog, setKatalog] = useState(null);
  const [frage, setFrage] = useState("");
  const [busy, setBusy] = useState(false);
  const [antwort, setAntwort] = useState(null);
  const [meldung, setMeldung] = useState("");
  const aktiv = useRef(true);
  const ladenSeq = useRef(0);
  const vorherRef = useRef({ rolle, status });
  useEffect(() => {
    aktiv.current = true;
    let abgebrochen = false;
    if (vorherRef.current.rolle !== rolle || vorherRef.current.status !== status) {
      vorherRef.current = { rolle, status };
      ladenSeq.current += 1;
      setKatalog(null); setAntwort(null); setMeldung(""); setBusy(false);
    }
    if (istDemoFragen()) return () => { abgebrochen = true; aktiv.current = false; ladenSeq.current += 1; };
    /* Andere Rollen fragen den Server gar nicht erst. */
    if (FRAGEN_ROLLEN.includes(rolle)) status().then((s) => { if (aktiv.current && !abgebrochen && fragenFrei(s)) setKatalog(s.katalog); }).catch(() => {});
    return () => { abgebrochen = true; aktiv.current = false; ladenSeq.current += 1; };
  }, [status, rolle]);
  const los = useCallback(async () => {
    const seq = ++ladenSeq.current;
    const a = fragenAnfrage(frage);
    setBusy(true); setMeldung(""); setAntwort(null);
    const r = await fragenAusfuehren(a, laden);
    if (aktiv.current && seq === ladenSeq.current) { setAntwort(r.ergebnis); setMeldung(r.meldung); setBusy(false); }
  }, [frage, laden]);
  if (!katalog || !FRAGEN_ROLLEN.includes(rolle)) return null;
  return (
    <div className="abschnitt">
      <FragenFormular rolle={rolle} katalog={katalog} frage={frage} busy={busy} meldung={meldung} ergebnis={antwort} onFrage={setFrage} onLos={los} />
    </div>);
}
