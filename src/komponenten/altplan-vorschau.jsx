/* ==========================================================================
   ALTPLAN-ÜBERNAHME: VORSCHAU (WP-I19, Oberfläche) — Karte der Leitung im Lagebild

   Nur Vorschau: POST /api/altplan-vorschau vergleicht mit dem gespeicherten Plan und ändert nichts. Keine Übernahme, keine
   Modellzuordnung. Sichtbar nur, wenn der Server `altplanVorschau` meldet. Text und Datei bleiben im Arbeitsspeicher.
   `start`: ein schon geladener Stand `{ tabelle, antwort }` (Prüfung).
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { ALTPLAN_LESEGRENZEN, altplanDekodieren, altplanTabelleAusText, altplanStelle } from "../lib/altplan-datei.js";
import { fKurz } from "../lib/datum.js";
import { Btn, Card, Field, Inp } from "../ui/bausteine.jsx";

const LESEFEHLER = {
  leer: "Bitte zuerst einen Altplan einfügen oder eine Datei wählen.",
  anfuehrung: "Ein Anführungszeichen wird nicht geschlossen.",
  zu_gross: `Der Altplan ist zu groß (höchstens ${ALTPLAN_LESEGRENZEN.zeilen} Zeilen und ${ALTPLAN_LESEGRENZEN.spalten} Spalten).`,
  zelle: `Eine Zelle ist länger als ${ALTPLAN_LESEGRENZEN.zelle} Zeichen.`,
  datei: "Diese Datei ist keine Textdatei. Bitte in der Tabellenkalkulation als CSV speichern.",
  dateigroesse: "Die Datei ist zu groß (höchstens 512 KB).",
};
export const NICHT_ERKANNT = Object.freeze({
  kopf: "Keine Kopfzeile erkannt. Erwartet werden eine Personenspalte und entweder „Datum“ und „Schicht“ oder je Tag eine Spalte.",
  jahr_fehlt: "Die Tagesspalten haben keine Jahreszahl. Bitte das Jahr angeben.",
  spalten_mehrdeutig: "Eine Spalte oder ein Tag kommt doppelt vor.",
  zu_gross: "Der Altplan hat mehr Dienste, als die Vorschau prüfen kann. Bitte einen kürzeren Zeitraum wählen.",
  leer: "Unter der Kopfzeile wurde kein Dienst gefunden.",
});
const KONFLIKT = {
  ruhezeit: "Ruhezeit unterschritten", folge: "zu viele Dienste in Folge", nachtfolge: "zu viele Nächte in Folge",
  qualifikation: "Qualifikation fehlt", aufgabe: "Aufgabe nicht besetzt", fachkraft: "Fachkraftquote nicht erfüllt",
};
const STAND = {
  gleich: "wie im heutigen Plan", neu: "heute ist nichts eingeplant", geaendert: "weicht vom heutigen Plan ab",
  entfaellt: "im Altplan frei, heute eingeplant", nicht_vergleichbar: "nicht vergleichbar (Abwesenheit, Entwurf oder externer Eintrag)",
};
const UEBERSPRUNGEN = { person: "ohne Angabe zur Person", datum: "Datum nicht lesbar", zu_lang: "Angabe zu lang" };

const tageAbstand = (a, b) => Math.abs(Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000));
/* Dieselbe Nähe wie bei der Einstufung des Servers: ohne Person der Tag, Folgen alle Zeilen der Person, sonst ±1 Tag. */
const betrifft = (b, d) => (b.personId === null ? b.datum === d.datum
  : b.personId === d.personId && (b.art === "folge" || b.art === "nachtfolge" || tageAbstand(b.datum, d.datum) <= 1));

/** Antwort des Servers → Gruppen für die Anzeige. `nr` zählt die gelesenen Dienste, `herkunft` führt zur Stelle der Datei. */
export function altplanGruppen(antwort, tabelle) {
  const v = antwort.vorschau, n = v.nichtZugeordnet, e = v.einstufung;
  const diff = new Map(v.unterschied.zeilen.map((d) => [d.zeile, d]));
  const in_ = (l) => new Set(l || []);
  const doppelt = in_(n.zeilenDoppelt), ohnePerson = in_(n.zeilenOhnePerson), personMehr = in_(n.zeilenPersonMehrdeutig);
  const kuerzelMehr = in_(n.kuerzelMehrdeutig), zeit = in_(n.zeitAbweichung);
  const unbekannt = new Map((n.kuerzelUnbekannt || []).flatMap((u) => u.zeilen.map((nr) => [nr, u.index])));
  const zeile = (nr, gruende) => {
    const h = antwort.herkunft[nr - 1] || { zeile: nr };
    return { nr, ...h, ...altplanStelle(tabelle, h), diff: diff.get(nr) || null, gruende };
  };
  const g = { konflikt: [], unklar: [], sicher: e.sicher.map((nr) => zeile(nr, [])), abwesend: (n.zeilenAbwesenheit || []).map((nr) => zeile(nr, [])) };
  for (const nr of e.bittePruefen) {
    const d = diff.get(nr);
    const arten = d ? [...new Set(v.konflikte.filter((b) => betrifft(b, d)).map((b) => KONFLIKT[b.art] || b.art))] : [];
    const gruende = [];
    if (zeit.has(nr)) gruende.push("Uhrzeiten weichen von der Dienstart ab");
    if (d && d.status === "nicht_vergleichbar") gruende.push("nicht mit dem heutigen Plan vergleichbar");
    if (arten.length) g.konflikt.push(zeile(nr, [...arten, ...gruende]));
    else {
      if (!gruende.length) gruende.push(v.konflikteStatus === "ok" ? "bitte prüfen (z. B. Person nur über den Namen zugeordnet)" : "Konflikte nicht prüfbar");
      g.unklar.push(zeile(nr, gruende));
    }
  }
  for (const nr of e.nichtErkannt) {
    if (doppelt.has(nr)) g.konflikt.push(zeile(nr, ["Person an diesem Tag doppelt im Altplan"]));
    else g.unklar.push(zeile(nr, [ohnePerson.has(nr) ? "Person nicht gefunden" : personMehr.has(nr) ? "Person nicht eindeutig"
      : kuerzelMehr.has(nr) ? "Schichtkürzel nicht eindeutig" : unbekannt.has(nr) ? `unbekanntes Schichtkürzel Nr. ${unbekannt.get(nr)}`
        : "nicht zugeordnet"]));
  }
  for (const u of antwort.uebersprungen || [])
    g.unklar.push({ nr: `u${u.zeile}-${g.unklar.length}`, zeile: u.zeile, person: "", datum: "", diff: null, gruende: [UEBERSPRUNGEN[u.grund] || "nicht gelesen"] });
  for (const k of ["konflikt", "unklar"]) g[k].sort((a, b) => a.zeile - b.zeile || (a.spalte || 0) - (b.spalte || 0));
  return g;
}

function namen(mandant) {
  const personen = new Map((mandant.personen || []).map((p) => [String(p.id), [p.vorname, p.nachname].filter(Boolean).join(" ")]));
  const dienste = new Map((mandant.dienstarten || []).map((d) => [String(d.id), d.name || d.kurz]));
  return {
    person: (id) => personen.get(String(id)) || "",
    dienst: (id) => (id === null || id === undefined ? "frei" : dienste.get(String(id)) || "Dienst"),
  };
}

function Tabelle({ titel, zeilen, name, leer }) {
  if (!zeilen.length) return leer ? <p>{leer}</p> : null;
  return (
    <div className="altplan-rollfeld" role="region" aria-label={titel} tabIndex={0}>
      <table className="altplan-tabelle">
        <caption>{titel}</caption>
        <thead><tr><th scope="col">Stelle</th><th scope="col">Person</th><th scope="col">Tag</th><th scope="col">Heute → Altplan</th><th scope="col">Hinweis</th></tr></thead>
        <tbody>{zeilen.map((z) => (
          <tr key={z.nr}>
            <th scope="row">{`Zeile ${z.zeile}${z.spalte ? `, Spalte ${z.spalte}` : ""}`}</th>
            <td>{(z.diff && name.person(z.diff.personId)) || z.person || "–"}</td>
            <td>{z.diff ? fKurz(z.diff.datum) : z.datum || "–"}</td>
            <td>{z.diff ? `${z.diff.status === "nicht_vergleichbar" ? "–" : name.dienst(z.diff.heute)} → ${name.dienst(z.diff.vorschlag)}` : "–"}</td>
            <td>{[z.diff ? STAND[z.diff.status] : null, ...z.gruende].filter(Boolean).join("; ") || "–"}</td>
          </tr>))}
        </tbody>
      </table>
    </div>);
}

function Ergebnis({ antwort, tabelle, mandant }) {
  if (antwort.status !== "ok") return <p role="alert">{NICHT_ERKANNT[antwort.grund] || "Der Altplan wurde nicht erkannt."}</p>;
  const v = antwort.vorschau, g = altplanGruppen(antwort, tabelle), name = namen(mandant);
  const gekappt = v.konflikte.length >= 200 || (antwort.uebersprungen || []).length >= 200
    || Object.values(v.nichtZugeordnet).some((l) => l.length >= 200);
  return (
    <div className="altplan-ergebnis">
      <p role="status">{`Vorschau, nichts übernommen. Zeitraum ${fKurz(v.zeitraum.von)} bis ${fKurz(v.zeitraum.bis)}: ${g.sicher.length} sicher, ${g.unklar.length} unklar, ${g.konflikt.length} mit Konflikt, ${v.zahlen.abwesenheit} Abwesenheit.`}</p>
      {v.konflikteStatus !== "ok" && <p className="hinweisfeld warn">Die Konflikte ließen sich nicht berechnen; deshalb ist keine Zeile als sicher eingestuft.</p>}
      {gekappt && <p className="hinweisfeld warn">Bei sehr vielen Befunden werden nur die ersten 200 je Art genannt.</p>}
      <Tabelle titel="Konflikt" zeilen={g.konflikt} name={name} leer="Keine Zeile mit Konflikt." />
      {v.konflikte.length > 0 && (
        <details>
          <summary>{`Neue Befunde gegenüber dem heutigen Plan (${v.konflikte.length})`}</summary>
          <ul>{v.konflikte.map((b, i) => <li key={i}>{[fKurz(b.datum), KONFLIKT[b.art] || b.art, b.personId === null ? "" : name.person(b.personId)].filter(Boolean).join(" · ")}</li>)}</ul>
        </details>)}
      <Tabelle titel="Unklar" zeilen={g.unklar} name={name} leer="Keine unklare Zeile." />
      {g.sicher.length > 0 && (
        <details>
          <summary>{`Sicher zugeordnet (${g.sicher.length})`}</summary>
          <Tabelle titel="Sicher" zeilen={g.sicher} name={name} />
        </details>)}
      {v.abwesenheit && (
        <details>
          <summary>{`Abwesenheit, Art nicht übernommen (${v.abwesenheit.anzahl})`}</summary>
          <ul>{g.abwesend.map((z) => <li key={z.nr}>{[`Zeile ${z.zeile}${z.spalte ? `, Spalte ${z.spalte}` : ""}`, z.person, z.datum].filter(Boolean).join(" · ")}</li>)}</ul>
        </details>)}
      {v.zusammenfassung && v.zusammenfassung.verfuegbar === true
        && typeof v.zusammenfassung.text === "string" && v.zusammenfassung.text.trim()
        && v.zusammenfassung.kennzeichnung && v.zusammenfassung.kennzeichnung.kiGestuetzt === true
        && v.zusammenfassung.kennzeichnung.entwurf === true
        && v.zusammenfassung.kennzeichnung.veroeffentlicht === false && (
        <section className="hinweisfeld" aria-label="KI-Entwurf (nicht veröffentlicht)">
          <strong>KI-Entwurf (nicht veröffentlicht):</strong> {v.zusammenfassung.text}
        </section>
      )}
    </div>);
}

export function AltplanVorschau({ sitz, api = SP, start = null }) {
  if (!auswertungAn("altplanVorschau") || !sitz || !sitz.person || sitz.person.rolle !== "leitung" || !sitz.mandant) return null;
  return <Karte mandant={sitz.mandant} api={api} start={start} />;
}

function Karte({ mandant, api, start }) {
  const [text, setText] = useState("");
  const [jahr, setJahr] = useState("");
  const [stand, setStand] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const verwerfen = () => { setStand(null); setFehler(null); };

  const dateiLesen = async (ev) => {
    const feld = ev.target, datei = feld.files && feld.files[0];
    if (!datei) return;
    verwerfen();
    try {
      if (datei.size > ALTPLAN_LESEGRENZEN.bytes) { setFehler(LESEFEHLER.dateigroesse); return; }
      const inhalt = altplanDekodieren(await datei.arrayBuffer());
      if (inhalt === null) setFehler(LESEFEHLER.datei); else setText(inhalt);
    } catch { setFehler("Die Datei ließ sich nicht lesen."); }
    finally { feld.value = ""; }
  };

  const pruefen = async (ev) => {
    ev.preventDefault();
    verwerfen();
    const gelesen = altplanTabelleAusText(text);
    if (gelesen.fehler) { setFehler(LESEFEHLER[gelesen.fehler]); return; }
    setLaeuft(true);
    try {
      const antwort = await api.altplanVorschau({ tabelle: gelesen.tabelle, ...(jahr ? { jahr: Number(jahr) } : {}) });
      setStand({ tabelle: gelesen.tabelle, antwort });
    } catch (e) {
      setFehler(e && [400, 413, 422, 429].includes(e.status) && e.message ? e.message : "Die Vorschau ist gerade nicht möglich.");
    } finally { setLaeuft(false); }
  };

  return (
    <Card className="kachel-karte auswertung-karte" data-altplan-vorschau>
      <div className="kachel-karte-kopf"><strong>Altplan prüfen</strong></div>
      <div>Vergleicht einen bisherigen Dienstplan mit dem gespeicherten Plan. Nur Vorschau: Es wird nichts übernommen und der Altplan nicht gespeichert.</div>
      <details open={start ? true : undefined}>
        <summary>Altplan einlesen</summary>
        <form className="altplan-formular" onSubmit={pruefen}>
          <Field label="CSV- oder Textdatei wählen">
            <Inp type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" disabled={laeuft} onChange={dateiLesen} />
          </Field>
          <Field label="Oder Tabelle hier einfügen"
            hint="Mit Kopfzeile: Personalnummer oder Name, dazu Datum und Schicht – oder je Tag eine Spalte.">
            <textarea className="inp altplan-text" rows={8} value={text} disabled={laeuft} spellCheck={false} autoComplete="off"
              onChange={(ev) => { setText(ev.target.value); verwerfen(); }} />
          </Field>
          <Field label="Jahr" hint="Nur nötig, wenn die Tagesspalten keine Jahreszahl tragen.">
            <Inp type="number" min={2000} max={2199} value={jahr} disabled={laeuft} onChange={(ev) => { setJahr(ev.target.value); verwerfen(); }} />
          </Field>
          <Btn type="submit" disabled={laeuft || !text.trim()}>{laeuft ? "Prüft …" : "Vorschau anzeigen"}</Btn>
        </form>
      </details>
      {laeuft && <p role="status">Wird geprüft …</p>}
      {stand && <Ergebnis antwort={stand.antwort} tabelle={stand.tabelle} mandant={mandant} />}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}
