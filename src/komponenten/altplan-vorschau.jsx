/* ==========================================================================
   ALTPLAN-ÜBERNAHME: VORSCHAU (WP-I19, Oberfläche) — Karte der Leitung im Lagebild

   Nur Vorschau: POST /api/altplan-vorschau vergleicht mit dem gespeicherten Plan und ändert nichts. Keine Übernahme, keine
   Modellzuordnung. Sichtbar nur, wenn der Server `altplanVorschau` meldet. Text und Datei bleiben im Arbeitsspeicher.
   `start`: ein schon geladener Stand `{ tabelle, antwort }` (Prüfung).
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { sitzRolle } from "../lib/planer-oberflaeche.js";
import {
  ALTPLAN_LESEGRENZEN,
  altplanDekodieren,
  altplanMaskierterAusschnitt,
  altplanNutzlastBytes,
  altplanQuelleFormatieren,
  altplanStelle,
  altplanTabelleAusText,
} from "../lib/altplan-datei.js";
import { fKurz } from "../lib/datum.js";
import { Btn, Card, Field, Inp } from "../ui/bausteine.jsx";
import { AltplanVergleich } from "./altplan-vergleich.jsx";
import { istZeitfehler, strukturiertenFehlerText } from "../ansichten/intelligence/fehler-meldungen.js";

const fehlerAntwort = (e) => {
  if (!e || typeof e !== "object") return null;
  if (e.daten && typeof e.daten === "object") return e;
  return {
    daten: {
      ...(typeof e.code === "string" ? { code: e.code } : {}),
      ...(typeof e.grund === "string" ? { grund: e.grund } : {}),
    },
  };
};

const LESEFEHLER = {
  leer: "Bitte zuerst einen Altplan einfügen oder eine Datei wählen.",
  anfuehrung: "Ein Anführungszeichen wird nicht geschlossen.",
  zu_gross: `Der Altplan ist zu groß (höchstens ${ALTPLAN_LESEGRENZEN.zeilen} Zeilen und ${ALTPLAN_LESEGRENZEN.spalten} Spalten).`,
  zelle: `Eine Zelle ist länger als ${ALTPLAN_LESEGRENZEN.zelle} Zeichen.`,
  datei: "Diese Datei ist keine Textdatei. Bitte in der Tabellenkalkulation als CSV speichern.",
  dateigroesse: "Die Datei ist zu groß (höchstens 512 KB).",
  nutzlast_zu_gross: "Die Tabelle überschreitet als Übertragungsdaten das Limit von 512 KB (z. B. bei breiten Listen mit 5–6 Spalten). Bitte einen kürzeren Zeitraum wählen oder als kompakte Matrix einlesen.",
};
export const NICHT_ERKANNT = Object.freeze({
  kopf: "Keine Kopfzeile erkannt. Erwartet werden eine Personenspalte und entweder „Datum“ und „Schicht“ oder je Tag eine Spalte.",
  jahr_fehlt: "Die Tagesspalten haben keine Jahreszahl. Bitte das Jahr angeben.",
  spalten_mehrdeutig: "Eine Spalte oder ein Tag kommt doppelt vor.",
  wochentag_konflikt: "Datum und Wochentag widersprechen sich. Bitte prüfen.",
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
const UEBERSPRUNGEN = {
  person: "ohne Angabe zur Person",
  datum: "Datum nicht lesbar",
  zeit: "Uhrzeit nicht lesbar oder widersprüchlich",
  pause: "Pausenangabe nicht lesbar oder widersprüchlich",
  zu_lang: "Angabe zu lang",
};
const KLAERUNG_TEXT = {
  mehrdeutige_person: "mehrdeutige Personen",
  unbekannte_person: "unbekannte Personen",
  unbekanntes_kuerzel: "unbekannte Schichtkürzel",
  mehrdeutiges_kuerzel: "mehrdeutige Schichtkürzel",
  doppelte_belegung_oder_ueberlappung: "doppelte oder überlappende Dienste",
  doppelte_personenzeile: "doppelte Personenzeilen",
  zeit_unplausibel_oder_abweichend: "abweichende oder unplausible Zeiten",
  pause_unplausibel_oder_abweichend: "abweichende oder unplausible Pausen",
  nur_zeitfenster: "Zuordnung nur über Zeitfenster",
  legende_fehlt: "fehlende Legende bei unbekannten Kürzeln",
  legende_konflikt: "widersprüchliche Legende",
  mapping_neu_bestaetigen: "gespeicherte Zuordnungen neu bestätigen",
  konflikt_regelpruefung: "Regelkonflikte",
  konflikt_nicht_pruefbar: "Konflikte nicht vollständig prüfbar",
  entwurf_konflikt: "Überschneidung mit bestehendem Entwurf",
  historischer_plan_getrennt: "historische Daten (> 24 Monate) von Ist-Daten getrennt",
  uebersprungene_zeilen: "übersprungene Zeilen",
  schutz_bestand: "geschützte Bestandspläne oder Abwesenheiten",
};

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
  const pausenAbw = in_(n.pausenAbweichung), nurZeit = in_(n.zeilenNurZeitfenster), doppelPerson = in_(n.zeilenDoppeltePersonenzeile);
  const historisch = in_(n.zeilenHistorisch), entwurfKonflikt = in_(n.zeilenEntwurfKonflikt);
  const neuBest = new Set((n.neuBestaetigen || []).flatMap((x) => x.zeilen || []));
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
    if (zeit.has(nr)) gruende.push("Uhrzeiten weichen von der Dienstart ab oder sind unvollständig");
    if (pausenAbw.has(nr)) gruende.push("Pausenangabe weicht von der Dienstart oder gesetzlichen Vorgaben ab");
    if (nurZeit.has(nr)) gruende.push("nur über Zeitfenster zugeordnet (bitte Schichtkürzel prüfen)");
    if (doppelPerson.has(nr)) gruende.push("Person kommt in mehreren Tabellenzeilen vor");
    if (historisch.has(nr)) gruende.push("historischer Zeitraum (> 24 Monate), von Ist-Daten getrennt");
    if (entwurfKonflikt.has(nr)) gruende.push("trifft auf einen bestehenden Entwurf");
    if (neuBest.has(nr)) gruende.push("gespeicherte Zuordnung muss wegen geänderter Legende erneut bestätigt werden");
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

function parseAblaufMs(wert) {
  if (typeof wert === "number" && Number.isFinite(wert) && wert > 0) return wert;
  if (typeof wert === "string" && wert.trim()) {
    const ms = Date.parse(wert.trim());
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return null;
}

function korrekturLabelVon(id, optionen) {
  const treffer = (Array.isArray(optionen) ? optionen : []).find((o) => String(o.id) === String(id));
  return treffer ? treffer.label : String(id);
}

function baueVergleichDaten(antwort, tabelle, mandant, g, name, sammelZuordnung, optionen) {
  const v = antwort.vorschau;
  const unbekanntMap = new Map(
    ((v.nichtZugeordnet && v.nichtZugeordnet.kuerzelUnbekannt) || []).flatMap((u) =>
      (u.zeilen || []).map((nr) => [nr, u.index]),
    ),
  );
  const gekappt = v.konflikte.length >= 200 || (antwort.uebersprungen || []).length >= 200
    || Object.values(v.nichtZugeordnet).some((l) => l.length >= 200);
  const quelleVon = (z) => ({
    ...(typeof z.blatt === "string" && z.blatt ? { blatt: z.blatt } : {}),
    ...(Number.isInteger(z.seite) && z.seite > 0 ? { seite: z.seite } : {}),
    ...(typeof z.bereich === "string" && z.bereich ? { bereich: z.bereich } : {}),
    zeile: z.zeile,
    ...(Number.isInteger(z.spalte) && z.spalte > 0 ? { spalte: z.spalte } : {}),
  });
  const machEintrag = (z, gruppe, statusText, { istAbwesenheit = false, istUebersprungen = false } = {}) => {
    const entryId = `${gruppe}-${z.nr}`;
    const quelle = quelleVon(z);
    const maskiert = altplanMaskierterAusschnitt(tabelle, quelle, { istAbwesenheit, istUebersprungen });
    const unbekanntIdx = unbekanntMap.get(z.nr);
    // Sammelauflösung ausschließlich bei eindeutigem serverseitigem Gruppen-Index (`kuerzelUnbekannt[].index`).
    // Unterschiedliche mehrdeutige Kürzel oder Uhrzeitabweichungen werden niemals pauschal zusammengefasst.
    const sammelSchluessel = !istAbwesenheit && !istUebersprungen && unbekanntIdx !== undefined
      ? `kuerzel-unbekannt-${unbekanntIdx}`
      : undefined;
    const sammelLabel = sammelSchluessel ? `unbekanntes Schichtkürzel Nr. ${unbekanntIdx}` : undefined;
    const rohVormerkung = sammelSchluessel && sammelZuordnung && typeof sammelZuordnung === "object" && !Array.isArray(sammelZuordnung)
      ? sammelZuordnung[sammelSchluessel]
      : null;
    const vormerkungZiel = typeof rohVormerkung === "string"
      ? rohVormerkung
      : (rohVormerkung && typeof rohVormerkung === "object" && typeof rohVormerkung.zielId === "string"
        && (!Array.isArray(rohVormerkung.eintraegeIds) || rohVormerkung.eintraegeIds.includes(entryId))
        ? rohVormerkung.zielId
        : null);
    const erkannterBasis = istAbwesenheit
      ? "Abwesenheit (Art nicht übernommen)"
      : z.diff
        ? (z.diff.status === "nicht_vergleichbar"
          ? `Altplan: ${name.dienst(z.diff.vorschlag)}`
          : `Heute: ${name.dienst(z.diff.heute)} / Altplan: ${name.dienst(z.diff.vorschlag)}`)
        : "nicht erkannt";
    const erkannterWert = vormerkungZiel
      ? `${erkannterBasis} (Vormerkung: ${korrekturLabelVon(vormerkungZiel, optionen)})`
      : erkannterBasis;
    const grund = [z.diff ? STAND[z.diff.status] : null, ...(z.gruende || [])].filter(Boolean).join("; ") || "–";
    return {
      id: entryId,
      zeile: z.zeile,
      spalte: z.spalte || null,
      bereichId: quelle.blatt || quelle.bereich || (quelle.seite ? `seite-${quelle.seite}` : "tabelle"),
      gruppe,
      personText: (z.diff && name.person(z.diff.personId)) || z.person || "–",
      datumText: z.diff ? fKurz(z.diff.datum) : z.datum || "–",
      zeitraum: v.zeitraum && v.zeitraum.von && v.zeitraum.bis
        ? `${fKurz(v.zeitraum.von)} bis ${fKurz(v.zeitraum.bis)}`
        : undefined,
      quelle,
      originalText: maskiert.originalText,
      erkannterWert,
      statusText,
      grund,
      sammelSchluessel,
      sammelLabel,
    };
  };

  const eintraege = [
    ...g.konflikt.map((z) => machEintrag(z, "konflikt", "Konflikt")),
    ...g.unklar.map((z) => machEintrag(z, "unklar", "Unklar", { istUebersprungen: String(z.nr).startsWith("u") })),
    ...g.sicher.map((z) => machEintrag(z, "sicher", "Sicher")),
    ...g.abwesend.map((z) => machEintrag(z, "abwesend", "Abwesenheit", { istAbwesenheit: true })),
  ];

  const uebersprungen = (antwort.uebersprungen || []).map((u, idx) => ({
    id: `ub-${u.zeile}-${idx}`,
    bereichId: u.blatt || u.bereich || (u.seite ? `seite-${u.seite}` : "tabelle"),
    quelleLabel: altplanQuelleFormatieren({
      ...(typeof u.blatt === "string" && u.blatt ? { blatt: u.blatt } : {}),
      ...(Number.isInteger(u.seite) && u.seite > 0 ? { seite: u.seite } : {}),
      zeile: u.zeile,
    }),
    grund: UEBERSPRUNGEN[u.grund] || "nicht gelesen",
  }));

  const bereiche = Array.isArray(antwort.bereiche) && antwort.bereiche.length > 0
    ? antwort.bereiche.map((b, i) => ({
      id: String(b.id || b.name || `bereich-${i + 1}`),
      label: String(b.label || b.name || `Bereich ${i + 1}`),
      typ: b.typ === "seite" || b.typ === "blatt" ? b.typ : "bereich",
      status: b.status === "uebersprungen" || b.status === "teilweise" ? b.status : "verarbeitet",
      grund: typeof b.grund === "string" ? b.grund : undefined,
      anzahl: Number.isInteger(b.anzahl) ? b.anzahl : undefined,
    }))
    : [{
      id: "tabelle",
      label: "Eingelesene Tabelle",
      typ: "blatt",
      status: gekappt || uebersprungen.length > 0 ? "teilweise" : "verarbeitet",
      grund: gekappt
        ? "Es wurden mehr als 200 Befunde einer Art gefunden; die Anzeige ist gekappt."
        : uebersprungen.length > 0
          ? `${uebersprungen.length} Zeile(n) wurden übersprungen.`
          : undefined,
      anzahl: eintraege.length,
    }];

  const vollstaendigkeit = {
    vollstaendig: !gekappt && v.konflikteStatus === "ok",
    abgeschnitten: gekappt,
    hinweis: gekappt
      ? "Bei sehr vielen Befunden werden nur die ersten 200 je Art genannt. Bitte einen kürzeren Zeitraum wählen."
      : v.konflikteStatus !== "ok"
        ? "Die Konflikte ließen sich nicht vollständig prüfen; deshalb ist keine Zeile als sicher eingestuft."
        : undefined,
  };

  return {
    eintraege,
    uebersprungen,
    bereiche,
    vollstaendigkeit,
    zusammenfassung: {
      sicher: g.sicher.length,
      unklar: g.unklar.length,
      konflikt: g.konflikt.length,
      abwesend: v.zahlen.abwesenheit,
      uebersprungen: uebersprungen.length,
    },
    gekappt,
  };
}

function Ergebnis({ antwort, tabelle, mandant, sammelZuordnung, onSammelkorrektur, onSammelZuruecksetzen, onSprungZurQuelle, sprungHinweis }) {
  if (antwort.status !== "ok") return <p role="alert">{NICHT_ERKANNT[antwort.grund] || "Der Altplan wurde nicht erkannt."}</p>;
  const v = antwort.vorschau, g = altplanGruppen(antwort, tabelle), name = namen(mandant);
  const korrekturOptionen = [
    ...(mandant.dienstarten || []).map((d) => ({ id: String(d.id), label: d.name || d.kurz || String(d.id) })),
    { id: "frei", label: "Frei" },
    { id: "ueberspringen", label: "Bewusst überspringen" },
  ];
  const daten = baueVergleichDaten(antwort, tabelle, mandant, g, name, sammelZuordnung, korrekturOptionen);
  const neuBestaetigen = (v.nichtZugeordnet && Array.isArray(v.nichtZugeordnet.neuBestaetigen))
    ? v.nichtZugeordnet.neuBestaetigen
    : [];
  const ausMapping = v.zahlen && Number.isInteger(v.zahlen.ausMapping) ? v.zahlen.ausMapping : 0;
  const klaerung = v.klaerungspflicht && v.klaerungspflicht.erforderlich === true && Array.isArray(v.klaerungspflicht.gruende)
    ? v.klaerungspflicht.gruende
    : [];
  const legStatus = antwort.legendeStatus && typeof antwort.legendeStatus === "object" ? antwort.legendeStatus : null;
  const abgrenzung = v.datenabgrenzung && typeof v.datenabgrenzung === "object" ? v.datenabgrenzung : null;
  return (
    <div className="altplan-ergebnis">
      <p role="status">{`Vorschau, nichts übernommen. Zeitraum ${fKurz(v.zeitraum.von)} bis ${fKurz(v.zeitraum.bis)}: ${g.sicher.length} sicher, ${g.unklar.length} unklar, ${g.konflikt.length} mit Konflikt, ${v.zahlen.abwesenheit} Abwesenheit${ausMapping > 0 ? `, ${ausMapping} über gespeicherte Zuordnung` : ""}.`}</p>
      {klaerung.length > 0 && <p className="hinweisfeld warn">{`Klärungspflicht vor jeder weiteren Verarbeitung: ${klaerung.map((k) => KLAERUNG_TEXT[k] || k).join(", ")}.`}</p>}
      {legStatus && legStatus.legendeFehltBeiUnbekannt === true && <p className="hinweisfeld warn">Unbekannte oder mehrdeutige Schichtkürzel ohne erkannte Legende. Bitte betriebsspezifische Kürzel vorab zuordnen.</p>}
      {legStatus && legStatus.konflikteAnzahl > 0 && <p className="hinweisfeld warn">{`Die erkannte Legende enthält ${legStatus.konflikteAnzahl} Widerspruch/Widersprüche. Bitte prüfen.`}</p>}
      {abgrenzung && abgrenzung.historischTage > 0 && <p className="hinweisfeld warn">{`24-Monats-Abgrenzung: ${abgrenzung.historischTage} Tag(e) liegen vor ${abgrenzung.grenzDatum ? fKurz(abgrenzung.grenzDatum) : "der 24-Monats-Grenze"} und bleiben strikt von Ist-Daten getrennt.`}</p>}
      {neuBestaetigen.length > 0 && <p className="hinweisfeld warn">{`${neuBestaetigen.length} gespeicherte Zuordnung(en) müssen wegen geänderter Legende erneut bestätigt werden.`}</p>}
      {v.konflikteStatus !== "ok" && <p className="hinweisfeld warn">Die Konflikte ließen sich nicht berechnen; deshalb ist keine Zeile als sicher eingestuft.</p>}
      {daten.gekappt && <p className="hinweisfeld warn">Bei sehr vielen Befunden werden nur die ersten 200 je Art genannt.</p>}
      <AltplanVergleich
        eintraege={daten.eintraege}
        bereiche={daten.bereiche}
        uebersprungen={daten.uebersprungen}
        vollstaendigkeit={daten.vollstaendigkeit}
        zusammenfassung={daten.zusammenfassung}
        korrekturOptionen={korrekturOptionen}
        sammelZuordnung={sammelZuordnung}
        onSprungZurQuelle={onSprungZurQuelle}
        onSammelkorrektur={onSammelkorrektur}
        onSammelZuruecksetzen={onSammelZuruecksetzen}
        aktionswahlAnzeigen
        statusHinweis={sprungHinweis}
      />
      {v.konflikte.length > 0 && (
        <details>
          <summary>{`Neue Befunde gegenüber dem heutigen Plan (${v.konflikte.length})`}</summary>
          <ul>{v.konflikte.map((b, i) => <li key={i}>{[fKurz(b.datum), KONFLIKT[b.art] || b.art, b.personId === null ? "" : name.person(b.personId)].filter(Boolean).join(" · ")}</li>)}</ul>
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
  const rolle = sitzRolle(sitz);
  if (!auswertungAn("altplanVorschau") || !sitz || !sitz.person || rolle !== "leitung" || !sitz.mandant) return null;
  if (sitz.gueltig === false) return null;
  const ablaufMs = parseAblaufMs(sitz.ablauf);
  if (ablaufMs !== null && Date.now() >= ablaufMs) return null;
  const zugangsSchluessel = `${sitz.mandant.id || ""}|${sitz.person.id || ""}|${rolle}|${ablaufMs || ""}`;
  return <Karte key={zugangsSchluessel} mandant={sitz.mandant} api={api} start={start} zugangsSchluessel={zugangsSchluessel} ablaufMs={ablaufMs} />;
}

function Karte({ mandant, api, start, zugangsSchluessel, ablaufMs }) {
  const detailsRef = useRef(null);
  const textRef = useRef(null);
  const letzterSchluesselRef = useRef(zugangsSchluessel);
  const [text, setText] = useState("");
  const [jahr, setJahr] = useState("");
  const [stand, setStand] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [abgelaufen, setAbgelaufen] = useState(false);
  const [sammelZuordnung, setSammelZuordnung] = useState({});
  const [sprungHinweis, setSprungHinweis] = useState("");
  const [merkenAktiv, setMerkenAktiv] = useState(false);
  const [standortId, setStandortId] = useState("standard");
  const [vorlageId, setVorlageId] = useState("altplan");
  const [gespeichert, setGespeichert] = useState([]);
  const [merkeCode, setMerkeCode] = useState("");
  const [merkeZiel, setMerkeZiel] = useState("");
  const [merkeHinweis, setMerkeHinweis] = useState(null);
  const verwerfen = () => { setStand(null); setFehler(null); setSammelZuordnung({}); setSprungHinweis(""); };

  useEffect(() => {
    if (letzterSchluesselRef.current !== zugangsSchluessel) {
      letzterSchluesselRef.current = zugangsSchluessel;
      setText("");
      setJahr("");
      setStand(null);
      setFehler(null);
      setSammelZuordnung({});
      setMerkenAktiv(false);
      setGespeichert([]);
      setMerkeCode("");
      setMerkeZiel("");
      setMerkeHinweis(null);
      setAbgelaufen(false);
    }
  }, [zugangsSchluessel]);

  useEffect(() => {
    setGespeichert([]);
    if (!merkenAktiv || !standortId.trim() || !vorlageId.trim() || typeof api.altplanZuordnungenLaden !== "function") {
      return undefined;
    }
    let aktiv = true;
    api.altplanZuordnungenLaden({ standortId: standortId.trim(), vorlageId: vorlageId.trim() })
      .then((res) => { if (aktiv && res && Array.isArray(res.eintraege)) setGespeichert(res.eintraege); })
      .catch(() => { if (aktiv) setMerkeHinweis("Gespeicherte Zuordnungen konnten nicht geladen werden."); });
    return () => { aktiv = false; };
  }, [api, merkenAktiv, standortId, vorlageId]);

  useEffect(() => {
    if (ablaufMs === null) return undefined;
    const rest = ablaufMs - Date.now();
    if (rest <= 0) {
      setAbgelaufen(true);
      setStand(null);
      setText("");
      setSammelZuordnung({});
      return undefined;
    }
    const warten = Math.min(rest, 2_147_483_647);
    const timer = setTimeout(() => {
      setAbgelaufen(true);
      setStand(null);
      setText("");
      setSammelZuordnung({});
    }, warten);
    return () => clearTimeout(timer);
  }, [ablaufMs]);

  const springeZurQuelle = (eintrag) => {
    if (!eintrag || !Number.isInteger(eintrag.zeile) || eintrag.zeile < 1) return;
    if (detailsRef.current) detailsRef.current.open = true;
    const el = textRef.current;
    if (!el || typeof el.focus !== "function") return;
    el.focus();
    if (!text) return;
    const zeilen = text.split(/\r\n|\r|\n/);
    const idx = Math.min(eintrag.zeile - 1, Math.max(0, zeilen.length - 1));
    let startPos = 0;
    for (let i = 0; i < idx; i++) startPos += zeilen[i].length + 1;
    const endPos = startPos + (zeilen[idx] ? zeilen[idx].length : 0);
    if (typeof el.setSelectionRange === "function") el.setSelectionRange(startPos, endPos);
    setSprungHinweis(`Quelle im Eingabetext ausgewählt: Zeile ${eintrag.zeile}`);
  };

  const aufSammelkorrektur = ({ schluessel, zielId, eintraegeIds, bereich }) => {
    if (!schluessel || !zielId) return;
    const ids = Array.isArray(eintraegeIds) ? eintraegeIds.map((x) => String(x)).filter(Boolean) : [];
    setSammelZuordnung((alt) => ({
      ...alt,
      [schluessel]: {
        zielId: String(zielId),
        eintraegeIds: ids,
        ...(typeof bereich === "string" && bereich ? { bereich } : {}),
      },
    }));
  };

  const aufSammelZuruecksetzen = (schluessel) => {
    if (!schluessel) return;
    setSammelZuordnung((alt) => {
      const neu = { ...alt };
      delete neu[schluessel];
      return neu;
    });
  };

  if (abgelaufen) {
    return (
      <Card className="kachel-karte auswertung-karte" data-altplan-vorschau>
        <p role="alert">Sitzung abgelaufen — Altplan-Vorschau wurde aus Sicherheitsgründen zurückgesetzt.</p>
      </Card>
    );
  }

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
    const jahrZahl = jahr ? Number(jahr) : null;
    if (altplanNutzlastBytes(gelesen.tabelle, jahrZahl) > ALTPLAN_LESEGRENZEN.bytes) {
      setFehler(LESEFEHLER.nutzlast_zu_gross);
      return;
    }
    setLaeuft(true);
    try {
      const antwort = await api.altplanVorschau({
        tabelle: gelesen.tabelle,
        ...(jahrZahl ? { jahr: jahrZahl } : {}),
        ...(merkenAktiv && standortId.trim() && vorlageId.trim()
          ? { standortId: standortId.trim(), vorlageId: vorlageId.trim() }
          : {}),
      });
      setStand({ tabelle: gelesen.tabelle, antwort });
    } catch (e) {
      const status = e && typeof e.status === "number" ? e.status : 0;
      const strukt = status ? strukturiertenFehlerText(fehlerAntwort(e), status) : null;
      setFehler(
        istZeitfehler(e) || status === 504
          ? "Die Prüfung hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
          : status === 401
            ? "Die Anmeldung ist abgelaufen. Bitte neu anmelden."
            : strukt
              ? strukt
              : status === 503
                ? "Die Vorschau ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen."
                : e && [400, 413, 422].includes(status) && e.message
                  ? e.message
                  : "Die Vorschau ist gerade nicht möglich.",
      );
    } finally { setLaeuft(false); }
  };

  const zuordnungMerken = async (ev) => {
    ev.preventDefault();
    if (!merkenAktiv || typeof api.altplanZuordnungSpeichern !== "function") return;
    const code = merkeCode.trim();
    const sId = standortId.trim();
    const vId = vorlageId.trim();
    if (!code || !merkeZiel || !sId || !vId) {
      setMerkeHinweis("Bitte Standort, Vorlage, Kürzel und Ziel wählen.");
      return;
    }
    const ziel = merkeZiel === "dienstfrei"
      ? { rolle: "dienstfrei" }
      : { rolle: "dienst", dienstId: merkeZiel };
    try {
      const aktLegendeHash = stand && stand.antwort ? (stand.antwort.legendeHash ?? null) : null;
      const res = await api.altplanZuordnungSpeichern({
        standortId: sId,
        vorlageId: vId,
        typ: "kuerzel",
        rohCode: code,
        ziel,
        legendeHash: aktLegendeHash,
      });
      if (res && res.eintrag) {
        setGespeichert((alt) => [...alt.filter((x) => x.id !== res.eintrag.id), res.eintrag]);
        setMerkeCode("");
        setMerkeHinweis(
          aktLegendeHash
            ? "Zuordnung für diesen Standort und diese Vorlage gespeichert."
            : "Zuordnung gespeichert (ohne erkannte Legenden-Prüfsumme).",
        );
      }
    } catch (e) {
      setMerkeHinweis(e && e.message ? e.message : "Zuordnung konnte nicht gespeichert werden.");
    }
  };

  const zuordnungWiderrufen = async (id) => {
    if (typeof api.altplanZuordnungWiderrufen !== "function") return;
    try {
      const res = await api.altplanZuordnungWiderrufen({ id, standortId: standortId.trim(), vorlageId: vorlageId.trim() });
      if (res && res.eintrag) {
        setGespeichert((alt) => alt.map((x) => (x.id === id ? res.eintrag : x)));
        setMerkeHinweis("Zuordnung widerrufen.");
      }
    } catch (e) {
      setMerkeHinweis(e && e.message ? e.message : "Widerruf fehlgeschlagen.");
    }
  };

  return (
    <Card className="kachel-karte auswertung-karte" data-altplan-vorschau>
      <div className="kachel-karte-kopf"><strong>Altplan prüfen</strong></div>
      <div>Vergleicht einen bisherigen Dienstplan mit dem gespeicherten Plan. Nur Vorschau: Es wird nichts übernommen und der Altplan nicht gespeichert.</div>
      <div className="hinweisfeld warn">Datenschutzhinweis: Bitte keine Krankheits- oder Gesundheitsdaten (Art. 9 DSGVO, inkl. K/KK/BV/AU/MS) und keine Abwesenheitsgründe einfügen — sie sind ausnahmslos von der Übermittlung ausgeschlossen; Abwesenheitskürzel werden ohne Art verworfen. Eine optionale KI-Analyse übermittelt für die Analyse erforderliche Angaben einschließlich Klarnamen erst nach aktiver Freigabe (kein Modelltraining, Interactions-API-Speicherung aus [nur generateContent, kein store], Missbrauchskontrolle Google ≤ 55 Tage, 7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg).</div>
      <details ref={detailsRef} open={start ? true : undefined}>
        <summary>Altplan einlesen</summary>
        <form className="altplan-formular" onSubmit={pruefen}>
          <Field label="CSV- oder Textdatei wählen">
            <Inp type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" disabled={laeuft} onChange={dateiLesen} />
          </Field>
          <Field label="Oder Tabelle hier einfügen"
            hint="Mit Kopfzeile: Personalnummer oder Name, dazu Datum und Schicht – oder je Tag eine Spalte.">
            <textarea ref={textRef} className="inp altplan-text" rows={8} value={text} disabled={laeuft} spellCheck={false} autoComplete="off"
              onChange={(ev) => { setText(ev.target.value); verwerfen(); }} />
          </Field>
          <Field label="Jahr" hint="Nur nötig, wenn die Tagesspalten keine Jahreszahl tragen.">
            <Inp type="number" min={2000} max={2199} value={jahr} disabled={laeuft} onChange={(ev) => { setJahr(ev.target.value); verwerfen(); }} />
          </Field>
          <label className="altplan-merken-option">
            <input type="checkbox" checked={merkenAktiv} disabled={laeuft} onChange={(ev) => setMerkenAktiv(ev.target.checked)} />
            {" "}Für diesen Standort + Vorlage merken
          </label>
          {merkenAktiv && (
            <div data-altplan-zuordnungen>
              <Field label="Standort">
                <Inp type="text" maxLength={64} value={standortId} disabled={laeuft} onChange={(ev) => setStandortId(ev.target.value)} />
              </Field>
              <Field label="Vorlage">
                <Inp type="text" maxLength={64} value={vorlageId} disabled={laeuft} onChange={(ev) => setVorlageId(ev.target.value)} />
              </Field>
            </div>
          )}
          <Btn type="submit" disabled={laeuft || !text.trim()}>{laeuft ? "Prüft …" : "Vorschau anzeigen"}</Btn>
        </form>
        {merkenAktiv && (
          <div className="altplan-zuordnungen-liste" data-altplan-zuordnungen-liste>
            <form className="altplan-formular" onSubmit={zuordnungMerken}>
              <Field label="Kürzel merken">
                <Inp type="text" maxLength={64} value={merkeCode} onChange={(ev) => setMerkeCode(ev.target.value)} />
              </Field>
              <Field label="Ziel-Dienstart">
                <select className="inp" value={merkeZiel} onChange={(ev) => setMerkeZiel(ev.target.value)}>
                  <option value="">Bitte wählen</option>
                  {(mandant.dienstarten || []).map((d) => <option key={String(d.id)} value={String(d.id)}>{d.name || d.kurz || String(d.id)}</option>)}
                  <option value="dienstfrei">Frei</option>
                </select>
              </Field>
              <Btn type="submit">Zuordnung speichern</Btn>
            </form>
            {merkeHinweis && <p role="status">{merkeHinweis}</p>}
            {gespeichert.length > 0 && (
              <ul>
                {gespeichert.map((e) => {
                  const zielLabel = e.ziel && e.ziel.rolle === "dienst"
                    ? namen(mandant).dienst(e.ziel.dienstId)
                    : (e.ziel && e.ziel.rolle === "abwesenheit" ? "Abwesenheit (Art nicht übernommen)" : "Frei");
                  return (
                    <li key={e.id}>
                      {`${e.typ}: ${e.normCode} — ${zielLabel} (${e.status}) `}
                      {e.status === "aktiv" && <Btn type="button" onClick={() => zuordnungWiderrufen(e.id)}>Widerrufen</Btn>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </details>
      {laeuft && <p role="status">Wird geprüft …</p>}
      {stand && <Ergebnis antwort={stand.antwort} tabelle={stand.tabelle} mandant={mandant} sammelZuordnung={sammelZuordnung} onSammelkorrektur={aufSammelkorrektur} onSammelZuruecksetzen={aufSammelZuruecksetzen} onSprungZurQuelle={springeZurQuelle} sprungHinweis={sprungHinweis} />}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}
