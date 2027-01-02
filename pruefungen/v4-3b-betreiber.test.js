/* ==========================================================================
   V4-3b (sechster Schnitt) — Hauptansicht Betreiberkonsole: Form-Literale und Farbliteral auf Tokens

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…), Farben aus der Palette C.
   Keine Neugestaltung. Zuordnung wie Plan, Personal, Zeit, Einstellungen und Lage (pruefungen/v4-radiusstufen.mjs).

   Die Betreiberkonsole ist sicherheitsrelevant (Mandantenanlage mit zweitem Faktor, Zugangscodes). Deshalb zusätzlich:
   Rückrechnung je Datei — der heutige Quelltext, mit den alten Werten aus der festen Tabelle zurückgesetzt, ergibt
   byte-gleich den Basis-Quelltext (SHA-256 aus der eingecheckten Fixture, ohne Git). Damit ist belegt: Der Schnitt
   ändert nur Radiuswerte und das eine Farbliteral, nichts an Fachlogik, Rollen, Accessible Names, Klassennamen, Fokus.

   Geprüft:
     - Messung (werkzeug/v4-inventar.mjs): keine Form- und keine Farbliterale; alle 14 Dateien mit V4-Form und
       „voll V4“ (= Form und Farbe ohne Literale; Inline-Stile zählen nicht);
     - feste Tabelle je Datei: Stufe jeder Stelle; die Regel prüft die Tabelle; alt/kante gegen die Basis aus der
       Fixture (auch ohne Git-Verlauf), git show als Gegenprobe;
     - Rückrechnung auf den Basis-Quelltext (siehe oben);
     - kein neuer Übergang (V4-2d): keine Datei der Hauptansicht hat einen Übergang, vorher wie nachher;
     - Farbe: Monatspreis-Kachel der Mandantenliste C.bg statt rgba(43,52,64,.06); Schriftkontrast darauf hell und
       dunkel nicht schlechter als vorher (1.4.3);
     - Darstellung (serverseitig gerendert): Mandantenliste und Mandantendetail mit Stufe klein, kein fester Radius in
       den betroffenen Stellen, Texte und Knöpfe unverändert; Mandantenanlage: Feld des zweiten Faktors unverändert.

   Keine Uhr im Prüfwert, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare } from "../werkzeug/v4-inventar.mjs";
import { v4AlsAltePalette } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { BetreiberMandanten } from "../src/ansichten/betreibermandanten.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { MandantNeuAnlegen } from "../src/ansichten/mandantneuanlegen.jsx";
import { demobestand } from "../src/lib/fachlogik.js";
import { C } from "../src/farben.js";
import { regelStufe, stufenIn, ladeBasisFixture, abgleichMitFixture, gitGegenprobe, sha256 } from "./v4-radiusstufen.mjs";
import { neuW107, ohneNeuW107, befundeNeuW107 } from "./w107-nachtrag.mjs";   // W107: Zuordnung nach dem ersten Navigationsweg
import { ohneRaumZugaenge } from "./raum-zugaenge-nachtrag.mjs";   // 17.12.: Karte „Zugänge anzeigen“ in Selbststarts und Mandanten (Kommentar dort)
import { ohneFb609 } from "./fb609-nachtrag.mjs";   // 20.12. (FB6-09): gemeinsamer Selektor src/lib/eigene-datenraeume.js (Kommentar dort)
import { ohneFb606 } from "./fb606-nachtrag.mjs";   // 20.12. (FB6-06): Steuersatz-/Monats-/Rechnungsausgang-Sync an ZahlungsstatusKarte
import { ohneFb610Betreiberdetail } from "./fb610-betreiberdetail-nachtrag.mjs";   // 20.12. (FB6-10): UI für POST /api/preisversion & POST /api/lohnfreigabe-standard
import { ohneFb316Pakete } from "./fb316-pakete-nachtrag.mjs";   // 20.12. (FB3-16): Paketpreis-Anzeige nach Vertragsversion in pakete.jsx
import { ohneNutzerablaeufe2 } from "./nutzerablaeufe-2-nachtrag.mjs";   // 17.12.: Abbrechen im Tarifwechsel verwirft die Eingaben (Kommentar dort)
import { ohneTelefonTeil7 } from "./telefon-teil7-nachtrag.mjs";   // 17.12. (WP-21 Teil 7): Rechnungstabelle als Scrollbereich, Zugangscodes brechen um (Kommentar dort)
import { ohneW215 } from "./w215-nachtrag.mjs";
import { ohneDemoRegistrierung } from "./demo-registrierung-nachtrag.mjs";   // 18.12. (B1): Kennzeichen „Demo“ in selbststarts.jsx   // W215: Karten Vertragsdaten und Aufbewahrungsregister (Betreiber › Selbststarts)
import { ohneW24Z5Betreiberdetail } from "./w24-z5-betreiberdetail-nachtrag.mjs";   // 19.12. (W24-Z5-E2E): Enterprise-Inklusivpaket 0,00 € & Grid min(100%,340px)
import { ohneW25Betreibermandanten } from "./w25-betreibermandanten-nachtrag.mjs";   // 19.12. (W25-COMM): + Paket in Monatspreis-Unterzeile
import { ohneW61Betreibermandanten } from "./w61-betreibermandanten-nachtrag.mjs";   // 19.12. (W61-C15-POLISH): Rollen-Minikarten Umbruch & Mindestbreite
import { ohneW71Nachtrag } from "./w71-nachtrag.mjs";   // 19.12. (W71): Betreiber-/Abrechnungs-Härtungen (innerste Schicht)
import { ohneCr05VisNachtrag } from "./cr05-vis-nachtrag.mjs";   // 20.12. (CR-05-VIS-FIX): Layout-Korrekturen Betreiberdetail/-mandanten/Preisgestaltung

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Plan bis Lage und REL-0-Installer #447). */
const BASIS = "7ca40646";
const SCHNITT = "Betreiberkonsole";

/** Feste Zuordnung je Stelle (Quelltextreihenfolge). alt = Radius vorher (px); kante = kleinere Kante, falls fest. */
const BETREIBER_ZUORDNUNG = {
  "src/ansichten/adressaenderungen.jsx": [],
  "src/ansichten/betreiber-tarife.jsx": [],
  "src/ansichten/betreiberdetail.jsx": [
    { wo: "Symbol Grundgebühr 24×24", alt: 8, kante: 24, stufe: "klein" },
    { wo: "Symbol zusätzliche Planer 24×24", alt: 8, kante: 24, stufe: "klein" },
    { wo: "Symbol Standortzuschlag 24×24", alt: 8, kante: 24, stufe: "klein" },
    { wo: "Symbol Paket 24×24", alt: 8, kante: 24, stufe: "klein" }],
  "src/ansichten/betreibermandanten.jsx": [{ wo: "Rollenkürzel 21×21", alt: 7, kante: 21, stufe: "klein" }],
  "src/ansichten/betreiberrechnungen.jsx": [],
  "src/ansichten/demozugaenge.jsx": [],
  "src/ansichten/mandantanlegen.jsx": [],
  "src/ansichten/mandantenrechner.jsx": [],
  "src/ansichten/mandantneuanlegen.jsx": [
    { wo: "Meldung Mandant angelegt", alt: 12, stufe: "mittel" },
    { wo: "Zugangscode", alt: 8, stufe: "klein" },
    { wo: "Auswahl Zugangsart", alt: 10, stufe: "mittel" },
    { wo: "Fehlermeldung (role=alert)", alt: 10, stufe: "mittel" }],
  "src/ansichten/pakete.jsx": [],
  "src/ansichten/preisgestaltung.jsx": [{ wo: "Zeile Aussetzung", alt: 10, stufe: "mittel" }],
  "src/ansichten/selbststarts.jsx": [],
};

/** Das eine Farbliteral der Basis (Monatspreis-Kachel der Mandantenliste) und sein Token. */
const FARBE = { datei: "src/ansichten/betreibermandanten.jsx",
  vorher: 'style={{ padding: "12px 14px", background: "rgba(43,52,64,.06)" }}',
  nachher: 'style={{ padding: "12px 14px", background: C.bg }}' };

/** Deckende Mischung von rgba(43,52,64,a) auf `grund` (Hex), wie vorher dargestellt. */
const altMisch = (a, grund) => {
  const g = [1, 3, 5].map((i) => parseInt(grund.slice(i, i + 2), 16));
  return "#" + [43, 52, 64].map((c, i) => Math.round(c * a + g[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
};

/** Wiederholschutz Betreiberaktionen (12.12.2026): nur Vorgangskennung und Fehlertext, kein Radius, keine Farbe. Rückwärts
 *  angewandt; Prüfung des Inhalts: pruefungen/betreiber-vorgang.test.js. */
const NACHTRAG_EINMAL = { datei: "src/ansichten/mandantneuanlegen.jsx", stellen: [
  ["import { useState, useRef } from \"react\";\n",
    "import { useState } from \"react\";\n"],
  ["  const [angelegt, setAngelegt] = useState(null);\n  /* Wiederholschutz: Ein neuer Versuch mit denselben Angaben schickt denselben Inhalt unter derselben Vorgangskennung. */\n  const raumVorgang = useRef(null);\n  const zugangVorgang = useRef(null);\n",
    "  const [angelegt, setAngelegt] = useState(null);\n"],
  ["      const angaben = JSON.stringify([name.trim(), branche, anschrift, kontakt, extra]);\n      if (!angelegt && raumVorgang.current?.angaben !== angaben) {\n        const neuerBetrieb = mandantAnlegen({ name: name.trim(), branche, anschrift, kontakt, zusatzRollen: extra });\n        raumVorgang.current = { angaben, kennung: SP.vorgangKennung(), m: neuerBetrieb,\n          inhalt: { version: 5, mandanten: [neuerBetrieb], session: null,\n            tarife: db.tarife, betreiber: db.betreiber || BETREIBER_LEER, stand: 1 } };\n      }\n      const m = angelegt ? angelegt.m : raumVorgang.current.m;\n",
    "      const m = angelegt ? angelegt.m : mandantAnlegen({ name: name.trim(), branche, anschrift, kontakt,\n        zusatzRollen: extra });\n"],
  ["        const neu = await SP.bestandAnlegen(null, raumVorgang.current.inhalt, undefined,\n          { neu: true, vorgang: raumVorgang.current.kennung });\n",
    "        const neu = await SP.bestandAnlegen(null, { version: 5, mandanten: [m], session: null,\n          tarife: db.tarife, betreiber: db.betreiber || BETREIBER_LEER, stand: 1 }, undefined, { neu: true });\n"],
  ["      }\n      zugangVorgang.current ||= SP.vorgangKennung();\n",
    "      }\n"],
  ["        m.personen.map((p) => ({ rolle: p.rolle, personId: p.id, name: m.name })), faktor.trim(), zugangVorgang.current);\n",
    "        m.personen.map((p) => ({ rolle: p.rolle, personId: p.id, name: m.name })), faktor.trim());\n"],
  ["    } catch (e) {\n      /* Schon ausgeführt oder halb ausgeführt: Erst der nächste, bewusste Klick ist ein neuer Vorgang. */\n      const verbraucht = e.grund === \"schon_ausgefuehrt\" || e.grund === \"vorgang_unvollstaendig\";\n      if (verbraucht) { raumVorgang.current = null; zugangVorgang.current = null; }\n      setFehler(e.grund === \"schon_ausgefuehrt\"\n        ? `${e.message} Ein weiterer Klick erzeugt zusätzliche Codes — die früheren bleiben bestehen, bis sie gesperrt werden.`\n        : e.message);\n    }\n",
    "    } catch (e) { setFehler(e.message); }\n"],
] };

/** Liste „Mandanten“ (12.12.2026): Abschnitt für Betriebe in eigenen Datenräumen; kein Radius, keine Farbe außer C.*. Rückwärts
 *  angewandt; Prüfung des Inhalts: pruefungen/stumm-1212.test.js. */
const NACHTRAG_LISTE = { datei: "src/ansichten/betreibermandanten.jsx", stellen: [
  ["Kpi, Card, CardHead, Pill,", "Kpi, Card, Pill,"],
  ["/* Über „Neuer Mandant“ angelegte Betriebe liegen in eigenen Datenräumen, nicht in db.mandanten. */\nfunction EigeneDatenraeume({ protokoll }) {\n  const raeume = (protokoll || []).filter((p) => p && p.datenraum).map((p) => p.datenraum);\n  if (!raeume.length) return null;\n  return (\n    <Card style={{ marginTop: 20 }}>\n      <CardHead>Betriebe in eigenen Datenräumen</CardHead>\n      <div style={{ padding: \"14px var(--pad-x)\", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>\n        Über „Neuer Mandant“ angelegt. Sie stehen nicht in der Liste oben und zählen nicht in die Kennzahlen.\n      </div>\n      {raeume.map((r) => (\n        <div key={r.raum} style={{ padding: \"14px var(--pad-x)\", borderTop: `1px solid ${C.lineSoft}` }}>\n          <div style={{ fontSize: 15, fontWeight: 620 }}>{r.name}</div>\n          <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>\n            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {fDatum(r.angelegt.slice(0, 10))} ·\n            {\" \"}{zahl(r.zugaenge)} Zugänge · Datenraum <code style={{ ...NUM }}>{r.raum}</code>\n          </div>\n        </div>))}\n    </Card>);\n}\n\n", ""],
  ["      <EigeneDatenraeume protokoll={db.protokoll} />\n\n", ""],
  /* Hinweis, wo die Identitätsklärung steht (Durchspielen 12.12.2026); nur Text. */
  [" Identitätsklärung der Leitungen: unter „Selbststarts“.", ""],
] };

/** Betreiber unter Störungen (12.12.2026): nur Fehlerwege und Leerzustände, kein Radius, keine Farbe. Rückwärts angewandt;
 *  Prüfung des Inhalts: pruefungen/betreiber-stoerungen.test.js. */
const NACHTRAG_STOER = [
  { datei: "src/ansichten/demozugaenge.jsx", stellen: [
    ["setListe(await SP.demosStreng())", "setListe(await SP.demos())"],
    ["} catch (e) { await laden(); setFehler(e.message); }   // Liste zeigt, was wirklich gilt", "} catch (e) { setFehler(e.message); }"],
    ["} catch (e) { await laden(); setFehler(e.message); }", "} catch (e) { setFehler(e.message); }"],
    ["liste.length === 0 ? (!fehler &&\n", "liste.length === 0 ? (\n"],
    ["(konten.zugaenge || []).length === 0 ? (!kontenFehler &&\n", "(konten.zugaenge || []).length === 0 ? (\n"],
    ["right={konten && !kontenFehler && <Lab>", "right={konten && <Lab>"],
  ] },
  { datei: "src/ansichten/mandantneuanlegen.jsx", stellen: [
    ['<Btn kind="quiet" disabled={laeuft} onClick={onFertig}>', '<Btn kind="quiet" onClick={onFertig}>'],
  ] },
  { datei: "src/ansichten/selbststarts.jsx", stellen: [
    ["} catch (e) { await laden(); setFehler(e.message); }", "} catch (e) { setFehler(e.message); }"],
  ] },
];

/** W3 (2026-12-03, offener Punkt 3 der Belegfahrt, Auftrag des Koordinators): Pilot-Anzeige in pakete.jsx — Merkmalnamen statt
 *  Kennungen und Zustandstext aus paketZustandText („Im Pilot gebucht“ statt „Nicht buchbar“). Nur Text und Import, kein Radius,
 *  keine Farbe, kein neuer Inline-Stil. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal); danach
 *  muss der Text byte-gleich die Basis ergeben. Prüfung des Inhalts: pruefungen/pilot-anzeige.test.js. */
const NACHTRAG_PILOT = {
  datei: "src/ansichten/pakete.jsx",
  stellen: [
    ["paketAnzeige, merkmalName, paketZustandText } from \"../stufen.js\";", "PAKET_ZUSTAENDE, paketAnzeige } from \"../stufen.js\";"],
    ["{merkmalNutzbar(x) ? merkmalName(x) : `${merkmalName(x)} (in Vorbereitung)`}", "{merkmalNutzbar(x) ? x : `${x} (in Vorbereitung)`}"],
    ["color: C.dim }}>{paketZustandText(zustand, { an, pilot })}\n",
      "color: C.dim }}>In Vorbereitung – Zustand {zustand}:\n                            {\" \"}{PAKET_ZUSTAENDE[zustand]}. Nicht buchbar, wird nicht berechnet.\n"],
  ],
};

/** W4 (S-7, Betreiberentscheidung 03.12.): Raumkennung zufällig vom Server statt aus dem Namen. Nur Logik und Text, kein Radius,
 *  keine Farbe, kein neuer Inline-Stil. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal); danach
 *  muss der Text byte-gleich die Basis ergeben. Prüfung des Inhalts: pruefungen/s7-raumkennungen.test.js. */
const NACHTRAG_S7 = {
  datei: "src/ansichten/mandantneuanlegen.jsx",
  stellen: [
    ["  const [angelegt, setAngelegt] = useState(null);\n\n  const anlegen",
      "  const [angelegt, setAngelegt] = useState(null);\n\n  const raum = name.trim().toLowerCase()\n    .replace(/ä/g, \"ae\").replace(/ö/g, \"oe\").replace(/ü/g, \"ue\").replace(/ß/g, \"ss\")\n    .replace(/[^a-z0-9]+/g, \"-\").replace(/^-|-$/g, \"\").slice(0, 40);\n\n  const anlegen"],
    ["        zusatzRollen: extra });\n      /* Erst der Raum, dann die Zugänge. Andersherum gäbe es Codes, die\n         ins Leere führen. S-7: Die Raumkennung vergibt der Server zufällig, ohne den Namen. */\n      let zielRaum = angelegt ? angelegt.raum : null;\n      if (!angelegt) {\n        const neu = await SP.bestandAnlegen(null, { version: 5, mandanten: [m], session: null,\n          tarife: db.tarife, betreiber: db.betreiber || BETREIBER_LEER, stand: 1 }, undefined, { neu: true });\n        zielRaum = neu.bestand;\n        setAngelegt({ m, raum: zielRaum });\n      }\n      const codes",
      "        zusatzRollen: extra });\n      const zielRaum = angelegt ? angelegt.raum : raum;\n      /* Erst der Raum, dann die Zugänge. Andersherum gäbe es Codes, die\n         ins Leere führen. */\n      if (!angelegt) {\n        await SP.bestandAnlegen(raum, { version: 5, mandanten: [m], session: null,\n          tarife: db.tarife, betreiber: db.betreiber || BETREIBER_LEER, stand: 1 });\n        setAngelegt({ m, raum });\n      }\n      const codes"],
    ["Datenraum: <code style={{ ...NUM }}>{angelegt ? angelegt.raum : \"wird zufällig vergeben, ohne den Namen\"}</code>",
      "Datenraum: <code style={{ ...NUM }}>{raum}</code>"],
  ],
};

/* Nachtrag Preisquelle (Betreiberentscheidung 03.12.2026 P-1/P-7, W12 Schritt 2): Die Tarifansicht ist nur noch lesbar
   (Zahlen aus server/lib/preise.mjs, Migrationshinweis zur db.tarife-Kopie) — eine Neufassung der Datei ohne Radius- und
   Farbstellen, daher nicht als Einzelersetzung zurückrechenbar. Gepinnt wird stattdessen der neue Stand per Prüfsumme;
   die Basis-Prüfsumme der Fixture bleibt unverändert und wird mitgeprüft. Jede weitere Änderung braucht einen neuen Nachtrag.
   Nachtrag W14 L-1: KOPIE_FELDER um paketeFrei ergänzt (eine Kommentarzeile, ein Feld) — neuer Stand neu gepinnt. */
/* Nachtrag W69-KUNDENWEG-TARIF-AUDIT (19.12.2026): betreiber-tarife.jsx liest v.standortStaffel und zeigt opt-in 2026-12-19 (0 Farb-/Formliterale). */
/* Nachtrag CRYSTAL-R8 R2a/R5 (20.12.2026): betreiber-tarife.jsx Preisversion 2026-12-19 Standardanzeige (0 Farb-/Formliterale). */
/* Nachtrag P27-3 (21.12.2026): betreiber-tarife.jsx Preisversion 2026-12-21 Standardanzeige mit Null-Guards (0 Farb-/Formliterale). */
/* Nachtrag BE-02 (25.12.2026): betreiber-tarife.jsx BE-02-Credits/API-Budget/Zusatzpaket & archivierte PREISVERSION_2027 (0 Farb-/Formliterale). */
/* Nachtrag P0-PB33 (28.12.2026): betreiber-tarife.jsx Kundenstatus & Bestandsschutz (0 Farb-/Formliterale). */
/* Nachtrag OP09 (01.01.2027): betreiber-tarife.jsx bindet Preiswiedervorlage intern ein (0 Farb-/Formliterale, 0 Inline-Stile). */
const NACHTRAG_PREISQUELLE = {
  datei: "src/ansichten/betreiber-tarife.jsx",
  basis: "687503d0f43b3639706872606c85c3154a51ccc3605db7f0bed53654382199ac",
  neu: "e26003b66131720c9b07ace0d103f2a3f98e4c0e1c0219a402a56a2b4a51ec48",
};
/* Nachtrag CRYSTAL-R8 R2a/R5 (20.12.2026): mandantenrechner.jsx Preisversion 2026-12-19 Texte (0 Farb-/Formliterale).
   Nachtrag P0-ABRECHNUNG-01/-02 (20.12.2026): a.stufe.paketeFrei an leistungenAnzeige + korrigierter Sub-Planer-/BL-Hinweistext.
   Nachtrag S24-28 (20.12.2026): „beliebiger Größe“ entfernt, stimmig zu :79 & Preisversion 2026-12-19 (0 Farb-/Formliterale).
   Nachtrag FC-P2-FB211 (20.12.2026): Betreiberentscheid 20.12.2026 (1. BL kostenlos & nicht gegen Großkundenschwelle,
   15+1. BL = Standard / ab 16 = individuell, weitere BL & Sub-Planer mit Recht zählen, Sub-Planer ohne Recht kostenlos,
   jede natürliche Person 1×) in mandantenrechner.jsx (0 Farb-/Formliterale).
   Nachtrag P27-3 (22.12.2026): dynamisch aus preisversion(AKTUELLE_PREISVERSION) (2026-12-21), Individual-null-Guards,
   Mengensumme bei zuschlagspflichtigen Standorten (0 Farb-/Formliterale).
   Nachtrag L-P2-07 / L-P3-01 / L-P3-04 (22.12.2026): volle preisRechnen("2026-12-21")-Anbindung (BL, Pakete, Add-ons,
   Intelligence, Support, Einrichtung, Zahlweise), neutraler Quellenhinweis (0 Farb-/Formliterale).
   Nachtrag W-OP-52 (23.12.2026): TarifempfehlungKarte eingebunden (0 Farb-/Formliterale, 0 Preislogik-Änderung).
   Nachtrag BE-02 (25.12.2026): credits-Fallback, AKTUELLE_PREISVERSION-Kommentar & archivierte PREISVERSION_2027 (0 Farb-/Formliterale).
   Nachtrag W16 / B-04 (31.12.2026): Steuerhinweis auf „gesetzlicher Umsatzsteuer (19 %, Regelbesteuerung)“ präzisiert (0 Farb-/Formliterale). */
const NACHTRAG_RECHNER_1219 = {
  datei: "src/ansichten/mandantenrechner.jsx",
  basis: "350fd310a62aee0ed3bad1506ebb70fcff67444c70793dae93d91b958eaa8c83",
  neu: "59254cb710f38380efb439f3832de75eb0ddf0051a3c4bd887205d368cbb4562",
};
/* Nachtrag CRYSTAL-R8 R2a/W12 (20.12.2026): selbststarts.jsx A11y & 320px-Reflow (0 Farb-/Formliterale). */
const NACHTRAG_SELBSTSTARTS_W12 = {
  datei: "src/ansichten/selbststarts.jsx",
  basis: "baa402144d3db9f31ec6ff62458c0365cd9edaa015f07438fd44df01769b6e7f",
  neu: "14741eb85a16e62160648bf6b95d8c7fb84ec3d9b514d27496dd82031386bf8a",
};

/* Nachtrag W69-KUNDENWEG-TARIF-AUDIT (19.12.2026): NaN-Schutz, role="status"/aria-live, Singular/Plural und Preisversionshinweis in mandantenrechner.jsx; doppeltes Umsatzdiagramm/ungenutztes pct in betreiberdetail.jsx; Leerzustand in pakete.jsx. Kein Radius, keine Farbe. */
const NACHTRAG_W69_AUDIT = [
  {
    datei: "src/ansichten/mandantenrechner.jsx",
    stellen: [
      ['import { NUM } from "../ui/thema.js";\nimport { AKTUELLE_PREISVERSION, PREISVERSION_1219 } from "../../server/lib/preise.mjs";',
        'import { NUM } from "../ui/thema.js";'],
      ['  const aendereStandort = (i, wert) => setStandorte((s) => s.map((x, ix) => (ix === i ? (Number.isFinite(wert) ? Math.max(0, Math.round(wert)) : 0) : x)));',
        '  const aendereStandort = (i, wert) => setStandorte((s) => s.map((x, ix) => ix === i ? Math.max(0, wert) : x));'],
      ['          <div role="status">\n          <div style={{ fontSize: 15.5, fontWeight: 650, color: C.warn, marginBottom: 8 }}>',
        '          <div style={{ fontSize: 15.5, fontWeight: 650, color: C.warn, marginBottom: 8 }}>'],
      ['          </div>\n          </div>\n        </Card>)}',
        '          </div>\n        </Card>)}'],
      ['      <div aria-live="polite" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))", gap: 14 }}>',
        '      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))", gap: 14 }}>'],
      ['                  <span style={{ color: C.dimmer }}>{zahl(a.zuschlaege.posten.length)} zuschlagspflichtige{a.zuschlaege.posten.length === 1 ? "r Standort" : " Standorte"}</span>',
        '                  <span style={{ color: C.dimmer }}>{zahl(a.zuschlaege.posten.length)} zuschlagspflichtige Standorte</span>'],
      ['          Zuzüglich Umsatzsteuer. Berechnung auf Basis der aktuellen Preisversion {AKTUELLE_PREISVERSION}\n          {" "}(Quelle: <code>server/lib/preise.mjs</code>; opt-in Preisversion {PREISVERSION_1219} mit Basis 79 € / Enterprise 379 € und 2 Inklusivpaketen wird separat in der Tarifübersicht gezeigt).',
        '          Zuzüglich Umsatzsteuer. Die Bänder für Standortzuschläge stehen in\n          {" "}<code>src/standorte.js</code>, die Stufen in <code>STUFEN</code> hier.'],
    ],
  },
  {
    datei: "src/ansichten/betreiberdetail.jsx",
    stellen: [
      ['import { fDatum, heute } from "../lib/datum.js";',
        'import { fDatum, heute, MON } from "../lib/datum.js";'],
      ['      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 18 }}>',
        '      {(() => {\n        const rg = db.rechnungen.filter((r) => r.mandantId === s.id)\n          .sort((a, b) => (a.monat < b.monat ? -1 : 1)).slice(-12);\n        if (rg.length < 2) return null;\n        return (\n          <Card style={{ padding: 24, marginBottom: 18 }}>\n            <CardHead style={{ padding: 0, border: "none", marginBottom: 16 }}\n              right={<Lab>{rg.length} Monate</Lab>}>Umsatzentwicklung</CardHead>\n            <LinienDiagramm farbe={C.ok} nulllinie={false} einheit=" €"\n              daten={rg.map((r) => ({ label: MON[Number(r.monat.slice(5, 7)) - 1].slice(0, 3), y: r.brutto }))} />\n          </Card>);\n      })()}\n\n      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 18 }}>'],
      ['                const zusatz = Math.max(0, ist - inkl);\n                return (<div key={l} style={{ marginBottom: 18 }}>',
        '                const zusatz = Math.max(0, ist - inkl);\n                const pct = Math.min(100, (Math.min(ist, inkl) / Math.max(1, inkl)) * 100);\n                return (<div key={l} style={{ marginBottom: 18 }}>'],
    ],
  },
  {
    datei: "src/ansichten/pakete.jsx",
    stellen: [
      ['        {!m && <Card style={{ padding: 20, fontSize: 13.5, color: C.dim }}>Kein Betrieb ausgewählt.</Card>}\n        {m && (',
        '        {m && ('],
    ],
  },
];

/* Nachtrag Preisquelle in der Mandantenanlage (P-1, P-6): Tarifliste aus der Preisquelle statt db.tarife, Testbetrieb
   höchstens 30 Tage. Einzelersetzungen, rückwärts angewandt (wie NACHTRAG_PILOT). */
/* § 34a GewO (12.12.2026): nur der Hinweistext zu den Nachweisen in Sicherheitsbetrieben. */
const NACHTRAG_S34A = {
  datei: "src/ansichten/mandantanlegen.jsx",
  stellen: [
    ["              Ein Nachweis mit Ablauf warnt nicht von selbst. Sicherheitsbetriebe prüfen die Nachweise nach\n              § 34a GewO von Anfang an verbindlich für Bewachungsaufgaben; verwaltende und andere nicht bewachende\n              Dienstarten ordnet die Leitung unter Nachweise entsprechend ein.\n",
      "              Ein Nachweis mit Ablauf warnt nicht von selbst. Wer eine Qualifikation als\n              verbindlich führen will — etwa die Sachkunde nach § 34a GewO für die\n              Tätigkeiten, die sie verlangen —, setzt das unter Qualifikationen. CENTRIC\n              sperrt dann nicht, sondern warnt bei jedem Einsatz ohne sie.\n"],
  ],
};
const NACHTRAG_ANLEGEN = {
  datei: "src/ansichten/mandantanlegen.jsx",
  stellen: [
    ["import { Schrittleiste } from \"./schrittleiste.jsx\";\nimport { STUFEN } from \"../stufen.js\";\nimport { testbetriebRegeln } from \"../../server/lib/preise.mjs\";\n",
      "import { Schrittleiste } from \"./schrittleiste.jsx\";\n"],
    ["    /* Testbetrieb (P-6): höchstens 30 Tage, ohne Zahlungsdaten, ohne automatische Verlängerung, ohne Kosten. */\n    tarif: \"pro\", status: \"test\", testTage: 30,",
      "    tarif: \"pro\", status: \"test\", testTage: 90,"],
    ["  /* Preisquelle (P-1): ein neuer Vertrag bekommt die aktuelle Preisversion — die gespeicherte Tarifkopie bestimmt nichts. */\n  const tarif = STUFEN.find((t) => t.id === f.tarif) || STUFEN[0];",
      "  const tarif = db.tarife.find((t) => t.id === f.tarif) || db.tarife[0];"],
    ["{STUFEN.map((t) => <option key={t.id} value={t.id}>{t.name} — {eur0(t.grund)}</option>)}",
      "{db.tarife.map((t) => <option key={t.id} value={t.id}>{t.name} — {eur0(t.grund)}</option>)}"],
    ["<Field label=\"Testphase in Tagen\" hint={`Höchstens ${testbetriebRegeln().tage} Tage. Keine Kosten, keine Zahlungsdaten, keine automatische Verlängerung.`}>\n                  <Inp type=\"number\" min={1} max={testbetriebRegeln().tage} value={f.testTage}",
      "<Field label=\"Testphase in Tagen\" hint=\"In dieser Zeit wird nicht abgerechnet.\">\n                  <Inp type=\"number\" value={f.testTage}"],
  ],
};

/* P29-W03 (25.12.2026): Defensive Null-/Typ-Guards in 7 Betreiberkonsole-Ansichten (kein Radius, keine Farbe, keine Inline-Stile). */
const NACHTRAG_P29_W03 = {
  "src/ansichten/adressaenderungen.jsx": [
    ['  for (const m of (Array.isArray(db?.mandanten) ? db.mandanten : [])) {\n    if (!m || typeof m !== "object") continue;\n    for (const a of (Array.isArray(m.adressAenderungen) ? m.adressAenderungen : [])) {\n      if (!a || typeof a !== "object" || typeof a.zeit !== "string") continue;', '  for (const m of db.mandanten)\n    for (const a of (m.adressAenderungen || [])) {'],
    ['      const p = (Array.isArray(m.personen) ? m.personen : []).find((x) => x && x.id === a.personId);', '      const p = m.personen.find((x) => x.id === a.personId);'],
    ['    }\n  }\n  return out.sort', '    }\n  return out.sort'],
    ['              {a.rolle} · {/^\\d{4}-\\d{2}-\\d{2}/.test(a.zeit) ? fLang(a.zeit.slice(0, 10)) : "—"}</div>', '              {a.rolle} · {fLang(a.zeit.slice(0, 10))}</div>'],
  ],
  "src/ansichten/betreiberdetail.jsx": [
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((x) => x && typeof x === "object") : [];\n  const mRoh = mandanten.find((x) => x.id === mandantId);\n  if (!mRoh) return null;\n  const m = Array.isArray(mRoh.personen) && Array.isArray(mRoh.einheiten) && Array.isArray(mRoh.dienstarten)\n    ? mRoh : { ...mRoh, personen: Array.isArray(mRoh.personen) ? mRoh.personen : [], einheiten: Array.isArray(mRoh.einheiten) ? mRoh.einheiten : [], dienstarten: Array.isArray(mRoh.dienstarten) ? mRoh.dienstarten : [] };', '  const m = db.mandanten.find((x) => x.id === mandantId);\n  if (!m) return null;'],
    ['  const rgs = (Array.isArray(db?.rechnungen) ? db.rechnungen : []).filter((r) => r && r.mandantId === m.id);', '  const rgs = db.rechnungen.filter((r) => r.mandantId === m.id);'],
    ['        <Kpi label="Kunde seit" value={fDatum(typeof s.seit === "string" ? s.seit : "")} sub={(() => {\n          if (typeof s.seit !== "string" || !/^\\d{4}-\\d{2}-\\d{2}/.test(s.seit)) return "—";\n          const t = between(s.seit.slice(0, 10), heute());', '        <Kpi label="Kunde seit" value={fDatum(s.seit)} sub={(() => {\n          const t = between(s.seit, heute());'],
    ['        <Kpi label="Letzte Änderung" value={typeof s.letzteAenderung === "string" ? s.letzteAenderung.split(",")[0] : "—"}', '        <Kpi label="Letzte Änderung" value={s.letzteAenderung ? s.letzteAenderung.split(",")[0] : "—"}'],
    ['        <Kpi label="Bisheriger Umsatz" value={eur0(rgs.reduce((a, r) => a + (Number.isFinite(Number(r.brutto)) ? Number(r.brutto) : 0), 0))} sub={(() => { const n = rgs.length; return `${n} ${n === 1 ? "Rechnung" : "Rechnungen"}`; })()} />', '        <Kpi label="Bisheriger Umsatz" value={eur0(db.rechnungen.filter((r) => r.mandantId === s.id)\n          .reduce((a, r) => a + r.brutto, 0))} sub={(() => { const n = db.rechnungen.filter((r) => r.mandantId === s.id).length; return `${n} ${n === 1 ? "Rechnung" : "Rechnungen"}`; })()} />'],
    ['        const rg = rgs.slice().sort((a, b) => (String(a.monat || "") < String(b.monat || "") ? -1 : 1)).slice(-12);', '        const rg = db.rechnungen.filter((r) => r.mandantId === s.id)\n          .sort((a, b) => (a.monat < b.monat ? -1 : 1)).slice(-12);'],
    ['              <LinienDiagramm daten={rg.map((r) => ({ label: typeof r.monat === "string" ? r.monat.slice(5) : "", wert: Number.isFinite(Number(r.brutto)) ? Number(r.brutto) : 0 }))}', '              <LinienDiagramm daten={rg.map((r) => ({ label: r.monat.slice(5), wert: r.brutto }))}'],
  ],
  "src/ansichten/betreibermandanten.jsx": [
    ['export function TarifwechselFormular({ s, akt, offenVorgabe = false }) {\n  if (!s || typeof s !== "object") s = /** @type {any} */ ({});', 'export function TarifwechselFormular({ s, akt, offenVorgabe = false }) {'],
    ['  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== s?.tarif);', '  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== s.tarif);'],
    ['    <section aria-label={`Tarifwechsel ${s?.name || ""}`} style={{ flexBasis: "100%", display: "grid", gap: 12, maxWidth: 460 }}>', '    <section aria-label={`Tarifwechsel ${s.name}`} style={{ flexBasis: "100%", display: "grid", gap: 12, maxWidth: 460 }}>'],
    ['            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {fDatum(typeof r.angelegt === "string" ? r.angelegt.slice(0, 10) : "")} ·', '            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {fDatum(r.angelegt.slice(0, 10))} ·'],
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((m) => m && typeof m === "object") : [];\n  const hatPaketKuendigung = (s) => {\n    const m = mandanten.find((x) => x.id === s.id);', '  const hatPaketKuendigung = (s) => {\n    const m = db.mandanten.find((x) => x.id === s.id);'],
    ['  const sichten = mandanten.map((m) => betreiberSicht(db,\n    Array.isArray(m.personen) && Array.isArray(m.einheiten) && Array.isArray(m.dienstarten)\n      ? m : { ...m, personen: Array.isArray(m.personen) ? m.personen : [], einheiten: Array.isArray(m.einheiten) ? m.einheiten : [], dienstarten: Array.isArray(m.dienstarten) ? m.dienstarten : [] }));\n  const mrr = sichten.reduce((a, s) => a + (Number(s.preis?.wirksam) || 0), 0);\n  const zusatzPlaner = sichten.reduce((a, s) => a + (s.preis?.zusatzPlaner || 0), 0);\n  const zuschlagsstandorte = sichten.reduce((a, s) => a + (Array.isArray(s.preis?.standortzuschlaege?.posten) ? s.preis.standortzuschlaege.posten.length : 0), 0);', '  const sichten = db.mandanten.map((m) => betreiberSicht(db, m));\n  const mrr = sichten.reduce((a, s) => a + s.preis.wirksam, 0);\n  const zusatzPlaner = sichten.reduce((a, s) => a + (s.preis.zusatzPlaner || 0), 0);\n  const zuschlagsstandorte = sichten.reduce((a, s) => a + (s.preis.standortzuschlaege.posten.length || 0), 0);'],
    ['          sub={`${sichten.filter((s) => s.preis?.zahlt).length} von ${sichten.length} zahlend`} />', '          sub={`${sichten.filter((s) => s.preis.zahlt).length} von ${sichten.length} zahlend`} />'],
    ['                  const z = s.zugaenge?.[r.id] || 0;', '                  const z = s.zugaenge[r.id] || 0;'],
    ['                    color: (Array.isArray(s.preis?.standortzuschlaege?.posten) && s.preis.standortzuschlaege.posten.length) ? C.warn : C.text, ...NUM }}>', '                    color: s.preis.standortzuschlaege.posten.length ? C.warn : C.text, ...NUM }}>'],
    ['                      /{s.preis?.stufe?.standorteInklusive ?? 0} inkl.</span></div>', '                      /{s.preis.stufe.standorteInklusive} inkl.</span></div>'],
    ['                  <div style={{ fontSize: 20, fontWeight: 650, color: s.preis?.zahlt ? C.accent : C.dimmer, ...NUM }}>{eur(s.preis?.gesamt)}</div>', '                  <div style={{ fontSize: 20, fontWeight: 650, color: s.preis.zahlt ? C.accent : C.dimmer, ...NUM }}>{eur(s.preis.gesamt)}</div>'],
    ['                    {eur(s.preis?.grund)} Grund\n                    {s.preis?.summePlaner > 0 ? ` + ${eur(s.preis.summePlaner)} Planer` : ""}\n                    {s.preis?.summeStandorte > 0 ? ` + ${eur(s.preis.summeStandorte)} Standort` : ""}\n                    {s.preis?.summePakete > 0 ? ` + ${eur(s.preis.summePakete)} Paket` : ""}', '                    {eur(s.preis.grund)} Grund\n                    {s.preis.summePlaner > 0 ? ` + ${eur(s.preis.summePlaner)} Planer` : ""}\n                    {s.preis.summeStandorte > 0 ? ` + ${eur(s.preis.summeStandorte)} Standort` : ""}\n                    {s.preis.summePakete > 0 ? ` + ${eur(s.preis.summePakete)} Paket` : ""}'],
    ['      <EigeneDatenraeume protokoll={db?.protokoll} />', '      <EigeneDatenraeume protokoll={db.protokoll} />'],
  ],
  "src/ansichten/demozugaenge.jsx": [
    ['    try { const d = await SP.demosStreng(); setListe(Array.isArray(d) ? d : []); }\n    catch (e) { setFehler(e?.message || "Demozugänge konnten nicht geladen werden."); setListe([]); }\n    try { const k = await SP.zugaengeUebersicht(); setKonten(k && typeof k === "object" ? k : { zugaenge: [] }); }\n    catch (e) { setKontenFehler(e?.message || "Konten konnten nicht geladen werden."); setKonten({ zugaenge: [] }); }', '    try { setListe(await SP.demosStreng()); }\n    catch (e) { setFehler(e.message); setListe([]); }\n    try { setKonten(await SP.zugaengeUebersicht()); }\n    catch (e) { setKontenFehler(e.message); setKonten({ zugaenge: [] }); }'],
    ['      if (!r?.gesperrt) { setFehler("Kein Zugang gesperrt — vielleicht war er schon gesperrt."); return; }', '      if (!r.gesperrt) { setFehler("Kein Zugang gesperrt — vielleicht war er schon gesperrt."); return; }'],
    ['      if (!r?.gesperrt) { setFehler("Kein Zugang gesperrt — vielleicht war er schon zurückgezogen."); return; }', '      if (!r.gesperrt) { setFehler("Kein Zugang gesperrt — vielleicht war er schon zurückgezogen."); return; }'],
    ['  const demos = Array.isArray(liste) ? liste.filter((d) => d && typeof d === "object") : [];\n  const kontenListe = Array.isArray(konten?.zugaenge) ? konten.zugaenge.filter((z) => z && typeof z === "object") : [];\n  const gruppen = {};\n  for (const d of demos) (gruppen[d.gruppe || "Weitere"] = gruppen[d.gruppe || "Weitere"] || []).push(d);', '  const gruppen = {};\n  for (const d of liste || []) (gruppen[d.gruppe || "Weitere"] = gruppen[d.gruppe || "Weitere"] || []).push(d);'],
    ['  for (const d of demos) zaehl[schluessel(d)] = (zaehl[schluessel(d)] || 0) + 1;\n  const doppelte = demos.filter((d) => zaehl[schluessel(d)] > 1).length;', '  for (const d of liste || []) zaehl[schluessel(d)] = (zaehl[schluessel(d)] || 0) + 1;\n  const doppelte = (liste || []).filter((d) => zaehl[schluessel(d)] > 1).length;'],
    ['      ) : demos.length === 0 ? (!fehler &&', '      ) : liste.length === 0 ? (!fehler &&'],
    ['        <CardHead right={konten && !kontenFehler && <Lab>{zahl(kontenListe.length)} Konten', '        <CardHead right={konten && !kontenFehler && <Lab>{zahl((konten.zugaenge || []).length)} Konten'],
    ['        ) : kontenListe.length === 0 ? (!kontenFehler &&', '        ) : (konten.zugaenge || []).length === 0 ? (!kontenFehler &&'],
    ['        ) : kontenListe.map((z, i, alle) => {', '        ) : (konten.zugaenge || []).map((z, i, alle) => {'],
    ['      SP.zugaengeUebersicht()\n        .then((k) => { setKonten(k && typeof k === "object" ? k : { zugaenge: [] }); setKontenFehler(null); })\n        .catch((e) => { setKontenFehler(e?.message || "Konten konnten nicht aktualisiert werden."); });', '      SP.zugaengeUebersicht().then(setKonten).catch(() => {});'],
    ['        {kontenFehler && (\n          <div role="alert" style={{ padding: "14px var(--pad-x)", color: C.danger, fontSize: 14 }}>{kontenFehler}</div>)}', '        {kontenFehler && (\n          <div style={{ padding: "14px var(--pad-x)", color: C.danger, fontSize: 14 }}>{kontenFehler}</div>)}'],
  ],
  "src/ansichten/mandantneuanlegen.jsx": [
    ['            tarife: db?.tarife, betreiber: db?.betreiber || BETREIBER_LEER, stand: 1 } };', '            tarife: db.tarife, betreiber: db.betreiber || BETREIBER_LEER, stand: 1 } };'],
  ],
  "src/ansichten/pakete.jsx": [
    ['                    Betreiber auch noch nicht regulär freigegebene Pakete zubuchen. Ab Preisversion\n                    2026-12-21 (D-07) sind im Pilotzeitraum zusätzlich Grundtarif, Intelligence-Paket,\n                    Zusatzplaner, Zusatzbetriebsleiter und Zusatzstandorte auf 0 € gesetzt; Altversionen\n                    bleiben im Bestandsschutz.', '                    Betreiber auch noch nicht regulär freigegebene Pakete zubuchen.'],
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((x) => x && typeof x === "object") : [];\n  const [gewaehlt, setGewaehlt] = useState(mandanten[0] ? mandanten[0].id : null);\n  const m = mandanten.find((x) => x.id === gewaehlt);', '  const [gewaehlt, setGewaehlt] = useState(db.mandanten[0] ? db.mandanten[0].id : null);\n  const m = db.mandanten.find((x) => x.id === gewaehlt);'],
    ['          {mandanten.map((x) => (', '          {db.mandanten.map((x) => ('],
    ['                {(Array.isArray(x.pakete) ? x.pakete : []).length ? [...new Set((Array.isArray(x.pakete) ? x.pakete : []).map((p) => paketVon(p).name))].join(", ") : "nur Kern"}', '                {(x.pakete || []).length ? [...new Set((x.pakete || []).map((p) => paketVon(p).name))].join(", ") : "nur Kern"}'],
    ['              const anAliase = (Array.isArray(m.pakete) ? m.pakete : []).filter((id) => kanonischesPaket(id) === p.id);', '              const anAliase = (m.pakete || []).filter((id) => kanonischesPaket(id) === p.id);'],
    ['                    {pilotAktiv(m) && m?.preisgestaltung?.pilot?.seit && ` Aktiv seit ${m.preisgestaltung.pilot.seit}.`}', '                    {pilotAktiv(m) && ` Aktiv seit ${m.preisgestaltung.pilot.seit}.`}'],
  ],
  "src/ansichten/selbststarts.jsx": [
    ['    catch (e) { setFehler(e?.message || "Lage konnte nicht geladen werden."); }', '    catch (e) { setFehler(e.message); }'],
    ['  const liste = Array.isArray(stand?.selbststarts) ? stand.selbststarts.filter((s) => s && typeof s === "object") : [];\n  const auffaellig = Array.isArray(stand?.auffaellig) ? stand.auffaellig.filter((a) => a && typeof a === "object") : [];\n  const lohnfreigabe = Array.isArray(stand?.lohnfreigabe) ? stand.lohnfreigabe.filter((z) => z && typeof z === "object") : [];', '  const liste = (stand && stand.selbststarts) || [];'],
    ['              : va.laeuftAb ? `Verwalterschlüssel gültig bis ${String(va.laeuftAb).slice(0, 10)} (noch ${va.tageBisAblauf} Tage)`', '              : va.laeuftAb ? `Verwalterschlüssel gültig bis ${va.laeuftAb.slice(0, 10)} (noch ${va.tageBisAblauf} Tage)`'],
    ['                      <div style={{ ...NUM }}>{fKurz(typeof s.angelegt === "string" ? s.angelegt.slice(0, 10) : "")}</div>', '                      <div style={{ ...NUM }}>{fKurz(s.angelegt.slice(0, 10))}</div>'],
    ['                        {rest > 0 ? `Test bis ${fKurz(typeof s.laeuftAb === "string" ? s.laeuftAb.slice(0, 10) : "")}`\n                          : `abgelaufen ${fKurz(typeof s.laeuftAb === "string" ? s.laeuftAb.slice(0, 10) : "")}`}</div>', '                        {rest > 0 ? `Test bis ${fKurz(s.laeuftAb.slice(0, 10))}`\n                          : `abgelaufen ${fKurz(s.laeuftAb.slice(0, 10))}`}</div>'],
    ['                ["Auffällige Herkünfte", auffaellig.length,\n                  auffaellig.length ? "warn" : null]].map(', '                ["Auffällige Herkünfte", (stand.auffaellig || []).length,\n                  (stand.auffaellig || []).length ? "warn" : null]].map('],
    ['            {auffaellig.length > 0 && (', '            {(stand.auffaellig || []).length > 0 && ('],
    ['                  {auffaellig.slice(0, 8).map((a, i) => (\n                    <Pill key={i} size="sm" tone="warn">\n                      {String(a.kennung || "").slice(0, 10)}… · {a.versuche}×</Pill>))}', '                  {stand.auffaellig.slice(0, 8).map((a, i) => (\n                    <Pill key={i} size="sm" tone="warn">\n                      {a.kennung.slice(0, 10)}… · {a.versuche}×</Pill>))}'],
    ['            {lohnfreigabe.length > 0 && (', '            {(stand.lohnfreigabe || []).length > 0 && ('],
    ['                  {lohnfreigabe.slice(0, 8).map((z, i) => (', '                  {stand.lohnfreigabe.slice(0, 8).map((z, i) => ('],
  ],
};

/* W42-S206-UNIFY (01.01.2027): Kanonische Rechnungsvereinheitlichung db.rechnungen <-> Track B in BetreiberRechnungen und BetreiberDetail (ersetzt den vorläufigen W41-S206-Abgrenzungshinweis; vor W38-C06/W34/W25/W71 exakt einmal zurückrollen; 0 neue Inline-Stile/Farb-/Formliterale). */
const W42_S206_UNIFY = {
  "src/ansichten/betreiberrechnungen.jsx": [
    /* Release D (2027-01-02): Mandats-, Vorankündigungs- und Abstimmungsanzeige vor W42-S206 exakt einmal zurückrollen. */
    ["\n\nfunction mandatStatusLabel(mInfo, mandatsRef) {\n  const status = mInfo && typeof mInfo.mandatStatus === \"string\" ? mInfo.mandatStatus : (mandatsRef ? \"nicht_gefunden\" : null);\n  if (!status) return null;\n  if (status === \"aktiv\") return { ton: mInfo?.istEinzugsfaehig ? \"ok\" : \"warn\", text: mInfo?.istEinzugsfaehig ? \"Mandat aktiv\" : \"Mandat abgelaufen\" };\n  if (status === \"ausgesetzt\") return { ton: \"warn\", text: \"Mandat ausgesetzt\" };\n  if (status === \"widerrufen\") return { ton: \"danger\", text: \"Mandat widerrufen\" };\n  if (status === \"abgelaufen\") return { ton: \"neutral\", text: \"Mandat abgelaufen\" };\n  if (status === \"angefragt\") return { ton: \"neutral\", text: \"Mandat angefragt\" };\n  if (status === \"entwurf\") return { ton: \"neutral\", text: \"Mandat Entwurf\" };\n  if (status === \"fehler\") return { ton: \"danger\", text: \"Mandat Prüffehler\" };\n  return { ton: \"warn\", text: \"Referenz ohne Nachweis\" };\n}\n\nfunction vorankuendigungStatusLabel(mInfo) {\n  const status = mInfo && typeof mInfo.vorankuendigungZustellStatus === \"string\" ? mInfo.vorankuendigungZustellStatus : null;\n  if (!status) return null;\n  if (status === \"zugestellt\") return \"zugestellt (Nachweis vorhanden)\";\n  if (status === \"versendet\") return mInfo.vorankuendigungNachweisVorhanden ? \"versendet (Beleg erfasst)\" : \"versendet (ohne Empfangsbeleg)\";\n  if (status === \"unklar\") return \"unklar — Abstimmung vor Wiederholung\";\n  if (status === \"fehlgeschlagen\") return \"fehlgeschlagen\";\n  if (status === \"storniert\") return \"storniert\";\n  return \"Entwurf\";\n}\n\nfunction abstimmungStatusLabel(aInfo) {\n  const status = aInfo && typeof aInfo.status === \"string\" ? aInfo.status : null;\n  if (!status) return null;\n  if (status === \"abgestimmt_bezahlt\") return { ton: \"ok\", text: \"Abgestimmt: bezahlt\" };\n  if (status === \"ruecklastschrift_offen\") return { ton: \"danger\", text: \"Rücklastschrift offen\" };\n  if (status === \"gegenbuchung\") return { ton: \"warn\", text: \"Gegenbuchung erfasst\" };\n  if (status === \"storniert\") return { ton: \"neutral\", text: \"Storniert\" };\n  if (status === \"unklar_pruefung_vor_wiederholung\") return { ton: \"warn\", text: \"Unklar: Abstimmung vor Wiederholung\" };\n  if (status === \"ueberfaellig\") return { ton: \"warn\", text: \"Überfällig\" };\n  return { ton: \"neutral\", text: \"Offen\" };\n}", ""],
    ["              const mInfo = r?.mandatStatusInfo && typeof r.mandatStatusInfo === \"object\" ? r.mandatStatusInfo : null;\n              const mBadge = mandatStatusLabel(mInfo, r?.mandatsRef);\n              const pnText = vorankuendigungStatusLabel(mInfo);\n              const aInfo = r?.abstimmungInfo && typeof r.abstimmungInfo === \"object\" ? r.abstimmungInfo : null;\n              const aBadge = abstimmungStatusLabel(aInfo);\n              const refText = mInfo?.mandatReferenz || r?.mandatsRef || \"\";\n              const verText = Number.isInteger(mInfo?.mandatVersion) ? ` · v${mInfo.mandatVersion}` : \"\";\n", ""],
    ["                    {(refText || mBadge) && (\n                      <span className=\"c15-abr-zeile-meta\">\n                        {`SEPA-Mandat: ${refText || \"—\"}${verText} · ${mBadge ? mBadge.text : \"Referenz ohne Nachweis\"}`}\n                        {mInfo?.widerrufsDatum ? ` (Widerruf: ${fDatum(mInfo.widerrufsDatum)})` : \"\"}\n                        {mInfo?.aussetzungsDatum && !mInfo?.widerrufsDatum ? ` (Ausgesetzt: ${fDatum(mInfo.aussetzungsDatum)})` : \"\"}\n                      </span>\n                    )}\n                    {pnText && (\n                      <span className=\"c15-abr-zeile-meta\">\n                        {`Vorankündigung: ${pnText}${mInfo?.vorankuendigungVersandDatum ? ` (${fDatum(mInfo.vorankuendigungVersandDatum)})` : \"\"}`}\n                      </span>\n                    )}", "                    {r?.mandatsRef && (\n                      <span className=\"c15-abr-zeile-meta\">{`SEPA-Mandat: ${r.mandatsRef}`}</span>\n                    )}"],
    ["                    {mBadge && <Pill tone={mBadge.ton}>{mBadge.text}</Pill>}\n                    {aBadge && <Pill tone={aBadge.ton}>{aBadge.text}</Pill>}\n", ""],
    [
      `import { betreiberMandantenAuswahl } from "../lib/eigene-datenraeume.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { kanonischerRechnungsausgangZusammenfuehren } from "../../server/lib/abrechnung/rechnungen-kanonisch.mjs";`,
      `import { betreiberMandantenAuswahl } from "../lib/eigene-datenraeume.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";`,
    ],
    [
      `export function istTrackBRechnung(r) {
  if (!r || typeof r !== "object") return false;
  if (r.quelle === "bestand" || r.istBestandsrechnung === true) return false;
  if (r.quelle === "abrechnung") return true;`,
      `export function istTrackBRechnung(r) {
  if (!r || typeof r !== "object") return false;
  if (r.quelle === "abrechnung") return true;`,
    ],
    [
      `function siegelLabel(status) {
  if (status === "gueltig") return { ton: "ok", text: "Siegel gültig" };
  if (status === "ungueltig") return { ton: "danger", text: "Siegel ungültig" };
  if (status === "nicht_gefunden") return { ton: "warn", text: "Einzelbeleg fehlt" };
  if (status === "nicht_geprueft_limit") return { ton: "warn", text: "Limit nicht geprüft" };
  if (status === "fehler") return { ton: "danger", text: "Prüffehler" };
  if (status === "altbestand") return { ton: "neutral", text: "Altbestand (ohne GoBD-Einzelbeleg)" };
  return { ton: "neutral", text: "Siegel ungeprüft" };
}

export function RechnungsAusgabeAktionen({ rechnung, akt }) {`,
      `function siegelLabel(status) {
  if (status === "gueltig") return { ton: "ok", text: "Siegel gültig" };
  if (status === "ungueltig") return { ton: "danger", text: "Siegel ungültig" };
  if (status === "nicht_gefunden") return { ton: "warn", text: "Einzelbeleg fehlt" };
  if (status === "nicht_geprueft_limit") return { ton: "warn", text: "Limit nicht geprüft" };
  if (status === "fehler") return { ton: "danger", text: "Prüffehler" };
  return { ton: "neutral", text: "Siegel ungeprüft" };
}

function RechnungsAusgabeAktionen({ rechnung, akt }) {`,
    ],
    [
      `          else if (r?.siegelStatus === "nicht_gefunden") { nichtGefunden += 1; anzahlGeprueft += 1; }
          else if (r?.siegelStatus !== "altbestand") { nichtGeprueftLimit += 1; }`,
      `          else if (r?.siegelStatus === "nicht_gefunden") { nichtGefunden += 1; anzahlGeprueft += 1; }
          else { nichtGeprueftLimit += 1; }`,
    ],
    [
      `          <div className="c15-abr-liste" role="list" aria-labelledby={\`\${basisId}-titel\`}>
            {eintraege.map((r) => {
              const nummer = String(r?.rechnungsNummer || r?.id || "").trim();
              const istAltbestand = r?.quelle === "bestand" || r?.siegelStatus === "altbestand";
              const siegel = siegelLabel(istAltbestand ? "altbestand" : r?.siegelStatus);
              const bruttoWert = Number.isSafeInteger(r?.bruttoCent) ? euroFormat(r.bruttoCent / 100) : "—";
              const artLabel = istAltbestand ? "Bestandsrechnung" : (r?.istEntwurf === true ? "Entwurf" : (r?.istTestrechnung === true ? "Testrechnung" : "Rechnung"));
              const artTon = istAltbestand ? "neutral" : (r?.istEntwurf === true ? "warn" : (r?.istTestrechnung === true ? "neutral" : "accent"));
              return (
                <div key={r?.id || nummer} className="c15-abr-zeile" role="listitem">
                  <div className="c15-abr-zeile-info">
                    <strong>{\`\${nummer || "—"} · \${r?.mandantId || "—"}\`}</strong>
                    <span className="c15-abr-zeile-meta">
                      {\`Ausgestellt: \${r?.ausgestelltAm ? fDatum(r.ausgestelltAm) : "—"} · Fällig: \${r?.faelligAm ? fDatum(r.faelligAm) : "—"}\`}
                    </span>
                    {r?.mandatsRef && (
                      <span className="c15-abr-zeile-meta">{\`SEPA-Mandat: \${r.mandatsRef}\`}</span>
                    )}
                  </div>
                  <div className="c15-abr-aktionen">
                    <Pill tone={artTon}>{artLabel}</Pill>
                    <Pill tone={siegel.ton}>{siegel.text}</Pill>
                    <span className="c15-abr-betrag">{bruttoWert}</span>
                    <Btn
                      type="button"
                      size="sm"
                      disabled={istDemo || istAltbestand || Boolean(downloadAktiv) || !nummer}
                      onClick={() => dokumentLaden(nummer, "pdf")}
                    >
                      {downloadAktiv === \`\${nummer}:pdf\` ? "Lädt…" : "PDF"}
                    </Btn>
                    <Btn
                      type="button"
                      size="sm"
                      kind="quiet"
                      disabled={istDemo || istAltbestand || Boolean(downloadAktiv) || !nummer}
                      onClick={() => dokumentLaden(nummer, "xrechnung")}
                    >
                      {downloadAktiv === \`\${nummer}:xrechnung\` ? "Lädt…" : "XRechnung"}
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>`,
      `          <div className="c15-abr-liste" role="list" aria-labelledby={\`\${basisId}-titel\`}>
            {eintraege.map((r) => {
              const nummer = String(r?.rechnungsNummer || r?.id || "").trim();
              const siegel = siegelLabel(r?.siegelStatus);
              const bruttoWert = Number.isSafeInteger(r?.bruttoCent) ? euroFormat(r.bruttoCent / 100) : "—";
              const artLabel = r?.istEntwurf === true ? "Entwurf" : (r?.istTestrechnung === true ? "Testrechnung" : "Rechnung");
              const artTon = r?.istEntwurf === true ? "warn" : (r?.istTestrechnung === true ? "neutral" : "accent");
              return (
                <div key={r?.id || nummer} className="c15-abr-zeile" role="listitem">
                  <div className="c15-abr-zeile-info">
                    <strong>{\`\${nummer || "—"} · \${r?.mandantId || "—"}\`}</strong>
                    <span className="c15-abr-zeile-meta">
                      {\`Ausgestellt: \${r?.ausgestelltAm ? fDatum(r.ausgestelltAm) : "—"} · Fällig: \${r?.faelligAm ? fDatum(r.faelligAm) : "—"}\`}
                    </span>
                    {r?.mandatsRef && (
                      <span className="c15-abr-zeile-meta">{\`SEPA-Mandat: \${r.mandatsRef}\`}</span>
                    )}
                  </div>
                  <div className="c15-abr-aktionen">
                    <Pill tone={artTon}>{artLabel}</Pill>
                    <Pill tone={siegel.ton}>{siegel.text}</Pill>
                    <span className="c15-abr-betrag">{bruttoWert}</span>
                    <Btn
                      type="button"
                      size="sm"
                      disabled={istDemo || Boolean(downloadAktiv) || !nummer}
                      onClick={() => dokumentLaden(nummer, "pdf")}
                    >
                      {downloadAktiv === \`\${nummer}:pdf\` ? "Lädt…" : "PDF"}
                    </Btn>
                    <Btn
                      type="button"
                      size="sm"
                      kind="quiet"
                      disabled={istDemo || Boolean(downloadAktiv) || !nummer}
                      onClick={() => dokumentLaden(nummer, "xrechnung")}
                    >
                      {downloadAktiv === \`\${nummer}:xrechnung\` ? "Lädt…" : "XRechnung"}
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>`,
    ],
    [
      `  const [abrechnungSperren, setAbrechnungSperren] = useState(SPERREN_STANDARD);
  const [trackBEintraege, setTrackBEintraege] = useState(() => (Array.isArray(db?.trackBRechnungen) ? db.trackBRechnungen : []));
  const stichtag = heute();
  const istDemo = typeof zugangsdaten === "function" && zugangsdaten()?.demo === true;
  useEffect(() => {
    if (istDemo || typeof fetch !== "function") return undefined;
    let aktiv = true;
    (async () => {
      try {
        const res = await fetch("/api/abrechnung/uebersicht", {
          method: "GET",
          headers: sitzungsKopf(),
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!aktiv) return;
        if (!res || !res.ok || !json || json.ok === false || !json.sperren || typeof json.sperren !== "object" || Array.isArray(json.sperren)) {
          setAbrechnungSperren(SPERREN_STANDARD);
          return;
        }
        setAbrechnungSperren(sperrenAusServerNormalisieren(json.sperren));
      } catch {
        if (aktiv) setAbrechnungSperren(SPERREN_STANDARD);
      }
    })();
    (async () => {
      try {
        const res = await fetch("/api/abrechnung/rechnungen", {
          method: "GET",
          headers: sitzungsKopf(),
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!aktiv || !res || !res.ok || !json || json.ok === false) return;
        const daten = json.daten && typeof json.daten === "object" ? json.daten : json;
        if (Array.isArray(daten.eintraege)) setTrackBEintraege(daten.eintraege);
      } catch {
        /* Fail-closed auf Bestandsrechnungen bleiben */
      }
    })();
    return () => { aktiv = false; };
  }, [istDemo, abrechnungRefreshKey]);
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];
  const trackBQuelle = Array.isArray(db?.trackBRechnungen) ? db.trackBRechnungen : trackBEintraege;
  const rechnungen = kanonischerRechnungsausgangZusammenfuehren({
    bestandRechnungen: Array.isArray(db?.rechnungen) ? db.rechnungen : [],
    trackBRechnungen: trackBQuelle,
    mandanten,
  });`,
      `  const [abrechnungSperren, setAbrechnungSperren] = useState(SPERREN_STANDARD);
  const stichtag = heute();
  const istDemo = typeof zugangsdaten === "function" && zugangsdaten()?.demo === true;
  useEffect(() => {
    if (istDemo || typeof fetch !== "function") return undefined;
    let aktiv = true;
    (async () => {
      try {
        const res = await fetch("/api/abrechnung/uebersicht", {
          method: "GET",
          headers: sitzungsKopf(),
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!aktiv) return;
        if (!res || !res.ok || !json || json.ok === false || !json.sperren || typeof json.sperren !== "object" || Array.isArray(json.sperren)) {
          setAbrechnungSperren(SPERREN_STANDARD);
          return;
        }
        setAbrechnungSperren(sperrenAusServerNormalisieren(json.sperren));
      } catch {
        if (aktiv) setAbrechnungSperren(SPERREN_STANDARD);
      }
    })();
    return () => { aktiv = false; };
  }, [istDemo, abrechnungRefreshKey]);
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];
  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];`,
    ],
    [
      `        <CardHead>Rechnungsausgang</CardHead>
        <div className="c15-abr-bereich" role="note">
          <p className="c15-abr-hinweis">
            <strong>Kanonische Rechnungsübersicht (S2-06):</strong>{" "}
            Bestandsrechnungen (db.rechnungen) und Track-B-Buchhaltungsbelege (/api/abrechnung/rechnungen) werden hier sowie in Zahlungsstatus, Bankabgleich und Mandantensicht dublettenfrei zusammengeführt (GoBD-Siegel &amp; XRechnung für Track-B-Belege, PDF/Word für Altbestand; alle Live-Zahlungs- und Versandschalter bleiben geschlossen).
          </p>
        </div>`,
      `        <CardHead>Rechnungsausgang</CardHead>`,
    ],
  ],
  "src/ansichten/betreiberdetail.jsx": [
    [
      `/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef, useEffect } from "react";`,
      `/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef } from "react";`,
    ],
    [
      `import { paketKuendigung, paketGekuendigtZum, paketTag, pilotAktiv, pilotModusVon } from "../../server/lib/paketstand.mjs";
import { CODEFELD } from "../lib/eingabefelder.js";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import { RechnungsAusgabeAktionen } from "./betreiberrechnungen.jsx";
import { kanonischerRechnungsausgangZusammenfuehren } from "../../server/lib/abrechnung/rechnungen-kanonisch.mjs";`,
      `import { paketKuendigung, paketGekuendigtZum, paketTag, pilotAktiv, pilotModusVon } from "../../server/lib/paketstand.mjs";
import { CODEFELD } from "../lib/eingabefelder.js";`,
    ],
    [
      `export function BetreiberDetail({ db, akt, mandantId, zurueck, ym = null, oeffneKiKosten = null }) {
  const [trackBEintraege, setTrackBEintraege] = useState(() => (Array.isArray(db?.trackBRechnungen) ? db.trackBRechnungen : []));
  const istDemo = typeof zugangsdaten === "function" && zugangsdaten()?.demo === true;
  useEffect(() => {
    if (istDemo || !mandantId || typeof fetch !== "function") return undefined;
    let aktiv = true;
    (async () => {
      try {
        const res = await fetch(\`/api/abrechnung/rechnungen?mandantId=\${encodeURIComponent(String(mandantId))}\`, {
          method: "GET",
          headers: sitzungsKopf(),
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!aktiv || !res || !res.ok || !json || json.ok === false) return;
        const daten = json.daten && typeof json.daten === "object" ? json.daten : json;
        if (Array.isArray(daten.eintraege)) setTrackBEintraege(daten.eintraege);
      } catch {
        /* Fail-closed auf Bestandsrechnungen bleiben */
      }
    })();
    return () => { aktiv = false; };
  }, [istDemo, mandantId]);
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((x) => x && typeof x === "object") : [];
  const rechnungen = kanonischerRechnungsausgangZusammenfuehren({
    bestandRechnungen: Array.isArray(db?.rechnungen) ? db.rechnungen : [],
    trackBRechnungen: Array.isArray(db?.trackBRechnungen) ? db.trackBRechnungen : trackBEintraege,
    mandanten,
  });`,
      `export function BetreiberDetail({ db, akt, mandantId, zurueck, ym = null, oeffneKiKosten = null }) {
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((x) => x && typeof x === "object") : [];
  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];`,
    ],
    [
      `                  <span style={{ fontSize: 14, fontWeight: 600, ...NUM }}>{eur(r.brutto)}</span>
                  <RechnungsAusgabeAktionen rechnung={r} akt={akt} />
                </div>))}`,
      `                  <span style={{ fontSize: 14, fontWeight: 600, ...NUM }}>{eur(r.brutto)}</span>
                  <Btn size="sm" onClick={() => akt.rechnungPDF(r)}>PDF</Btn>
                  <Btn size="sm" kind="quiet" onClick={() => akt.rechnungWord(r)}>Word</Btn>
                </div>))}`,
    ],
  ],
};

/* W38-C06-RECHNUNGEN (01.01.2027): Echten Server-Sperrstatus aus /api/abrechnung/uebersicht (fail-closed Rückfall SPERREN_STANDARD) laden, optionales initialHubTab durchreichen und BankAbgleichKarte direkt in zahlungenSlot einhängen (vor W34/W25/W71 exakt einmal zurückrollen; 0 neue Inline-Stile/Farb-/Formliterale). */
const W38_C06_RECHNUNGEN = {
  datei: "src/ansichten/betreiberrechnungen.jsx",
  stellen: [
    [
      `function sperrenAusServerNormalisieren(sperrenRoh) {
  const basis = { ...SPERREN_STANDARD };
  if (!sperrenRoh || typeof sperrenRoh !== "object" || Array.isArray(sperrenRoh)) {
    return basis;
  }
  for (const k of Object.keys(SPERREN_STANDARD)) {
    basis[k] = sperrenRoh[k] === true;
  }
  for (const [k, v] of Object.entries(sperrenRoh)) {
    if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k)) {
      basis[k] = v === true;
    }
  }
  return basis;
}

export function BetreiberRechnungen({ db, akt, initialHubTab = "uebersicht" }) {
  const [monat, setMonat] = useState(heute().slice(0, 7));
  const [abrechnungRefreshKey, setAbrechnungRefreshKey] = useState(0);
  const [abrechnungSperren, setAbrechnungSperren] = useState(SPERREN_STANDARD);
  const stichtag = heute();
  const istDemo = typeof zugangsdaten === "function" && zugangsdaten()?.demo === true;
  useEffect(() => {
    if (istDemo || typeof fetch !== "function") return undefined;
    let aktiv = true;
    (async () => {
      try {
        const res = await fetch("/api/abrechnung/uebersicht", {
          method: "GET",
          headers: sitzungsKopf(),
          credentials: "same-origin",
        });
        const json = await res.json().catch(() => null);
        if (!aktiv) return;
        if (!res || !res.ok || !json || json.ok === false || !json.sperren || typeof json.sperren !== "object" || Array.isArray(json.sperren)) {
          setAbrechnungSperren(SPERREN_STANDARD);
          return;
        }
        setAbrechnungSperren(sperrenAusServerNormalisieren(json.sperren));
      } catch {
        if (aktiv) setAbrechnungSperren(SPERREN_STANDARD);
      }
    })();
    return () => { aktiv = false; };
  }, [istDemo, abrechnungRefreshKey]);`,
      `export function BetreiberRechnungen({ db, akt }) {
  const [monat, setMonat] = useState(heute().slice(0, 7));
  const [abrechnungRefreshKey, setAbrechnungRefreshKey] = useState(0);
  const stichtag = heute();`,
    ],
    [
      `        <BetreiberAbrechnungHub
          initialTab={initialHubTab}
          standardMonat={monat}
          stichtag={stichtag}
          sperren={abrechnungSperren}
          refreshKey={abrechnungRefreshKey}
          onDatenGeaendert={() => setAbrechnungRefreshKey((k) => k + 1)}
          dashboardSlot={<AbrechnungDashboard stichtag={stichtag} />}
          kundenVertraegeSlot={({ bereich, stichtag: hubStichtag, sperren: hubSperren, refreshKey: hubRefreshKey, onDatenGeaendert: hubRefresh }) => (
            <KundenVertraegePanel
              key={bereich}
              initialTab={bereich}
              stichtag={hubStichtag || stichtag}
              sperren={hubSperren ?? abrechnungSperren}
              refreshKey={hubRefreshKey}
              onDatenGeaendert={hubRefresh}
            />
          )}
          rechnungenSlot={
            <TrackBRechnungenListe
              standardMonat={monat}
              refreshKey={abrechnungRefreshKey}
            />
          }
          zahlungenSlot={
            <BankAbgleichKarte
              rechnungen={rechnungen}
              standardMonat={monat}
            />
          }
        />`,
      `        <BankAbgleichKarte
          rechnungen={rechnungen}
          standardMonat={monat}
        />
        <BetreiberAbrechnungHub
          standardMonat={monat}
          stichtag={stichtag}
          sperren={SPERREN_STANDARD}
          refreshKey={abrechnungRefreshKey}
          onDatenGeaendert={() => setAbrechnungRefreshKey((k) => k + 1)}
          dashboardSlot={<AbrechnungDashboard stichtag={stichtag} />}
          kundenVertraegeSlot={({ bereich, stichtag: hubStichtag, sperren: hubSperren, refreshKey: hubRefreshKey, onDatenGeaendert: hubRefresh }) => (
            <KundenVertraegePanel
              key={bereich}
              initialTab={bereich}
              stichtag={hubStichtag || stichtag}
              sperren={hubSperren ?? SPERREN_STANDARD}
              refreshKey={hubRefreshKey}
              onDatenGeaendert={hubRefresh}
            />
          )}
          rechnungenSlot={
            <TrackBRechnungenListe
              standardMonat={monat}
              refreshKey={abrechnungRefreshKey}
            />
          }
          zahlungenSlot={
            <Card className="c15-abr-karte">
              <CardHead>Zahlungsstatus &amp; Bankabgleich</CardHead>
              <div className="c15-abr-bereich">
                <div className="c15-abr-kpis">
                  <div className="c15-abr-kachel c15-abr-kachel-zahlung">
                    <span className="c15-abr-kachel-label">Zahlungsziel</span>
                    <span className="c15-abr-kachel-wert">{\`\${zahlungsziel} Tage\`}</span>
                    <span className="c15-abr-kachel-sub">Aus Betreiberangaben</span>
                  </div>
                  <div className="c15-abr-kachel c15-abr-kachel-zahlung">
                    <span className="c15-abr-kachel-label">IBAN-Stammdaten</span>
                    <span className="c15-abr-kachel-wert">{betreiber.iban ? "Hinterlegt" : "Fehlt"}</span>
                    <span className="c15-abr-kachel-sub">Bankverbindung auf der Rechnung</span>
                  </div>
                  <div className="c15-abr-kachel c15-abr-kachel-warn">
                    <span className="c15-abr-kachel-label">Live-Zahlung</span>
                    <span className="c15-abr-kachel-wert">Gesperrt</span>
                    <span className="c15-abr-kachel-sub">LIVE_GESPERRT · kein automatischer Einzug</span>
                  </div>
                </div>
                <p className="c15-abr-hinweis">
                  GRENKE-/EBICS-Status, Rücklastschriften und XML-Import werden in der Zahlungsstatus- und Bankabgleichskarte verwaltet.
                </p>
              </div>
            </Card>
          }
        />`,
    ],
  ],
};

/* W34-IMPRESSUM-RECHNUNGEN (31.12.2026): Steuerkennungen-/Bestätigungs-/Herkunftsfelder in betreiberrechnungen.jsx vor W25/W71-Rückrechnung exakt einmal zurückrollen. */
const W34_IMPRESSUM_RECHNUNGEN = {
  datei: "src/ansichten/betreiberrechnungen.jsx",
  stellen: [
    [
      `          <Field label="Firma"><Inp value={betreiber.firma} onChange={(e) => akt.setzeBetreiber("firma", e.target.value)} /></Field>
          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={betreiber.ustId} onChange={(e) => {
            const w = e.target.value;
            akt.setzeBetreiber("ustId", w);
            if (betreiber.ustId !== w && betreiber.ustIdBestaetigt) akt.setzeBetreiber("ustIdBestaetigt", false);
          }} /></Field>
          <Field label="USt-IdNr. Herkunft / Bescheid-Referenz"><Inp value={betreiber.ustIdHerkunft || ""} onChange={(e) => akt.setzeBetreiber("ustIdHerkunft", e.target.value)} /></Field>
          <Field label="Steuernummer"><Inp value={betreiber.steuernummer || ""} onChange={(e) => {
            const w = e.target.value;
            akt.setzeBetreiber("steuernummer", w);
            if ((betreiber.steuernummer || "") !== w && betreiber.steuernummerBestaetigt) akt.setzeBetreiber("steuernummerBestaetigt", false);
          }} /></Field>
          <Field label="Steuernummer Herkunft / Bescheid-Referenz"><Inp value={betreiber.steuernummerHerkunft || ""} onChange={(e) => akt.setzeBetreiber("steuernummerHerkunft", e.target.value)} /></Field>
          <Field label="Wirtschafts-IdNr."><Inp value={betreiber.wirtschaftsIdNr || ""} onChange={(e) => {
            const w = e.target.value;
            akt.setzeBetreiber("wirtschaftsIdNr", w);
            if ((betreiber.wirtschaftsIdNr || "") !== w && betreiber.wirtschaftsIdNrBestaetigt) akt.setzeBetreiber("wirtschaftsIdNrBestaetigt", false);
          }} /></Field>
          <Field label="W-IdNr. Herkunft / Bescheid-Referenz"><Inp value={betreiber.wirtschaftsIdNrHerkunft || ""} onChange={(e) => akt.setzeBetreiber("wirtschaftsIdNrHerkunft", e.target.value)} /></Field>
          <Field label="SEPA-Gläubiger-ID"><Inp value={betreiber.glaeubigerId || ""} onChange={(e) => akt.setzeBetreiber("glaeubigerId", e.target.value)} /></Field>
          <Field label="IBAN"><Inp value={betreiber.iban} onChange={(e) => akt.setzeBetreiber("iban", e.target.value)} /></Field>
          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={betreiber.steuersatz}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("steuersatz", v); }} /></Field>
          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={betreiber.zahlungsziel}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("zahlungsziel", v); }} /></Field>
          <Field label="Anschrift"><textarea className="inp" rows={3} value={betreiber.anschrift}
            onChange={(e) => akt.setzeBetreiber("anschrift", e.target.value)} /></Field>
          <label className="c15-zahl-check"><input type="checkbox" checked={betreiber.ustIdBestaetigt === true}
            onChange={(e) => akt.setzeBetreiber("ustIdBestaetigt", e.target.checked)} />USt-IdNr. amtlich bestätigt</label>
          <label className="c15-zahl-check"><input type="checkbox" checked={betreiber.steuernummerBestaetigt === true}
            onChange={(e) => akt.setzeBetreiber("steuernummerBestaetigt", e.target.checked)} />Steuernummer amtlich bestätigt</label>
          <label className="c15-zahl-check"><input type="checkbox" checked={betreiber.wirtschaftsIdNrBestaetigt === true}
            onChange={(e) => akt.setzeBetreiber("wirtschaftsIdNrBestaetigt", e.target.checked)} />W-IdNr. amtlich bestätigt</label>
          <p className="c15-zahl-hinweis" style={{ gridColumn: "1 / -1", margin: 0 }}>
            Maßgebliche, amtlich bestätigte Steuerkennungen für Impressum und Track B werden in der 2FA-geschützten Stammdatenkarte unten gepflegt. Formatprüfung ersetzt keinen Zuteilungsnachweis; keine Dateinamen als Herkunft eintragen.
          </p>`,
      `          <Field label="Firma"><Inp value={(db?.betreiber || BETREIBER_LEER).firma} onChange={(e) => akt.setzeBetreiber("firma", e.target.value)} /></Field>
          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db?.betreiber || BETREIBER_LEER).ustId} onChange={(e) => akt.setzeBetreiber("ustId", e.target.value)} /></Field>
          <Field label="IBAN"><Inp value={(db?.betreiber || BETREIBER_LEER).iban} onChange={(e) => akt.setzeBetreiber("iban", e.target.value)} /></Field>
          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).steuersatz}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("steuersatz", v); }} /></Field>
          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).zahlungsziel}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("zahlungsziel", v); }} /></Field>
          <Field label="Anschrift"><textarea className="inp" rows={3} value={(db?.betreiber || BETREIBER_LEER).anschrift}
            onChange={(e) => akt.setzeBetreiber("anschrift", e.target.value)} /></Field>`,
    ],
  ],
};

/* W25-UI (25.12.2026): Demo-Absturzfix in betreiberrechnungen.jsx (Array.isArray-Guards für db?.rechnungen / db?.mandanten / db?.betreiber; kein Radius, keine Farbe). */
const NACHTRAG_W25_UI_RECHNUNGEN = {
  datei: "src/ansichten/betreiberrechnungen.jsx",
  stellen: [
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];\n  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];\n  const offen = mandanten.filter((m) => stat(m?.status).zahlt);\n  const summe = rechnungen.reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0);\n  const betreiber = db?.betreiber || BETREIBER_LEER;',
     '  const offen = db.mandanten.filter((m) => stat(m.status).zahlt);\n  const summe = db.rechnungen.reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0);\n  const betreiber = db.betreiber || BETREIBER_LEER;'],
    ['        <Kpi label="Erzeugte Rechnungen" value={rechnungen.length} />',
     '        <Kpi label="Erzeugte Rechnungen" value={db.rechnungen.length} />'],
    ['        {rechnungen.length === 0', '        {db.rechnungen.length === 0'],
    ['              <tbody>{rechnungen.map((r, i) => (\n                <tr key={r?.nummer || `${r?.mandantId || ""}-${r?.monat || ""}-${i}`} className="row">', '              <tbody>{db.rechnungen.map((r) => (\n                <tr key={r.nummer} className="row">'],
    ['          <Field label="Firma"><Inp value={(db?.betreiber || BETREIBER_LEER).firma}', '          <Field label="Firma"><Inp value={(db.betreiber || BETREIBER_LEER).firma}'],
    ['          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db?.betreiber || BETREIBER_LEER).ustId}', '          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db.betreiber || BETREIBER_LEER).ustId}'],
    ['          <Field label="IBAN"><Inp value={(db?.betreiber || BETREIBER_LEER).iban}', '          <Field label="IBAN"><Inp value={(db.betreiber || BETREIBER_LEER).iban}'],
    ['          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).steuersatz}', '          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).steuersatz}'],
    ['          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).zahlungsziel}', '          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).zahlungsziel}'],
    ['          <Field label="Anschrift"><textarea className="inp" rows={3} value={(db?.betreiber || BETREIBER_LEER).anschrift}', '          <Field label="Anschrift"><textarea className="inp" rows={3} value={(db.betreiber || BETREIBER_LEER).anschrift}'],
    ['          rechnungsausgang={rechnungen}', '          rechnungsausgang={db.rechnungen || []}'],
  ],
};

/* W26-W13 (25.12.2026): Defensive Array.isArray/?.-Guards in Betreiber-Tabs (kein Radius, keine Farbe). */
const NACHTRAG_W26_W13 = {
  "src/ansichten/adressaenderungen.jsx": [
    ['import { fLang, heute } from "../lib/datum.js";\nimport { betriebstag } from "../../server/lib/betriebszeit.mjs";\nimport { addDays } from "../regelwerk.js";\nimport { ROLLEN } from "../lib/rollen.js";\n\nconst berlinTag = (iso) => {\n  const s = String(iso || "");\n  if (/^\\d{4}-\\d{2}-\\d{2}$/.test(s)) return s;\n  const d = new Date(s);\n  return Number.isNaN(d.getTime()) ? s.slice(0, 10) : betriebstag(d);\n};',
     'import { fLang, heute } from "../lib/datum.js";\nimport { addDays } from "../regelwerk.js";\nimport { ROLLEN } from "../lib/rollen.js";'],
    ['      if (berlinTag(a.zeit) < grenze) continue;', '      if (a.zeit.slice(0, 10) < grenze) continue;'],
    ['              {a.rolle} · {/^\\d{4}-\\d{2}-\\d{2}/.test(a.zeit) ? fLang(berlinTag(a.zeit)) : "—"}</div>',
     '              {a.rolle} · {/^\\d{4}-\\d{2}-\\d{2}/.test(a.zeit) ? fLang(a.zeit.slice(0, 10)) : "—"}</div>'],
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];\n  for (const m of mandanten) {\n    if (!m || typeof m !== "object") continue;\n    const personen = Array.isArray(m.personen) ? m.personen : [];\n    for (const a of (Array.isArray(m.adressAenderungen) ? m.adressAenderungen : [])) {\n      if (!a || typeof a.zeit !== "string") continue;',
     '  for (const m of db.mandanten)\n    for (const a of (m.adressAenderungen || [])) {'],
    ['      const p = personen.find((x) => x && x.id === a.personId);',
     '      const p = m.personen.find((x) => x.id === a.personId);'],
    ['  }\n  return out.sort((a, b) => String(b.zeit || "").localeCompare(String(a.zeit || "")));',
     '  return out.sort((a, b) => b.zeit.localeCompare(a.zeit));'],
  ],
  "src/ansichten/betreiberdetail.jsx": [
    ['              {rgs.map((r, i) => (\n                <div key={r.nummer || `${r.mandantId || m.id}-${r.monat || ""}-${i}`} className="row"', '              {rgs.map((r) => (\n                <div key={r.nummer} className="row"'],
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];\n  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];\n  const m = mandanten.find((x) => x?.id === mandantId);',
     '  const m = db.mandanten.find((x) => x.id === mandantId);'],
    ['  const pPakete = Array.isArray(p?.pakete) ? p.pakete : [];\n  const abgelaufenePakete = (Array.isArray(m.pakete) ? m.pakete : [])\n    .filter((id) => id !== "kern" && !pPakete.some((pk) => pk.id === id) && paketGekuendigtZum(m, id, monat))',
     '  const abgelaufenePakete = (Array.isArray(m.pakete) ? m.pakete : [])\n    .filter((id) => id !== "kern" && !p.pakete.some((pk) => pk.id === id) && paketGekuendigtZum(m, id, monat))'],
    ['  const rgs = rechnungen.filter((r) => r && r.mandantId === m.id);',
     '  const rgs = db.rechnungen.filter((r) => r.mandantId === m.id);'],
    ['        <Kpi label="Bisheriger Umsatz" value={eur0(rgs\n          .reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0))} sub={(() => { const n = rgs.length; return `${n} ${n === 1 ? "Rechnung" : "Rechnungen"}`; })()} />',
     '        <Kpi label="Bisheriger Umsatz" value={eur0(db.rechnungen.filter((r) => r.mandantId === s.id)\n          .reduce((a, r) => a + r.brutto, 0))} sub={(() => { const n = db.rechnungen.filter((r) => r.mandantId === s.id).length; return `${n} ${n === 1 ? "Rechnung" : "Rechnungen"}`; })()} />'],
    ['        const rg = [...rgs]\n          .sort((a, b) => (String(a.monat || "") < String(b.monat || "") ? -1 : 1)).slice(-12);',
     '        const rg = db.rechnungen.filter((r) => r.mandantId === s.id)\n          .sort((a, b) => (a.monat < b.monat ? -1 : 1)).slice(-12);'],
    ['              <LinienDiagramm daten={rg.map((r) => ({ label: String(r.monat || "").slice(5), wert: Number.isFinite(Number(r.brutto)) ? Number(r.brutto) : 0 }))}',
     '              <LinienDiagramm daten={rg.map((r) => ({ label: r.monat.slice(5), wert: r.brutto }))}'],
    ['            {(Array.isArray(p?.standortzuschlaege?.posten) ? p.standortzuschlaege.posten : []).map((posten, i) => {',
     '            {p.standortzuschlaege.posten.map((posten, i) => {'],
    ['            {[...pPakete, ...abgelaufenePakete].map((pk) => {',
     '            {[...p.pakete, ...abgelaufenePakete].map((pk) => {'],
    ['                      {enthalten && <span style={{ color: C.dimmer }}> · {pk.id === "pflege" && pPakete.some((x) => x.id === "klinik" && !(p.paketeNichtBerechnet || []).some((y) => y.id === "klinik"))',
     '                      {enthalten && <span style={{ color: C.dimmer }}> · {pk.id === "pflege" && p.pakete.some((x) => x.id === "klinik" && !(p.paketeNichtBerechnet || []).some((y) => y.id === "klinik"))'],
    ['            {(Array.isArray(p?.rechnung?.posten) ? p.rechnung.posten : [])',
     '            {(p.rechnung ? p.rechnung.posten : [])'],
  ],
  "src/ansichten/betreibermandanten.jsx": [
    ['            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {typeof r.angelegt === "string" ? fDatum(r.angelegt.slice(0, 10)) : "—"} ·',
     '            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {fDatum(r.angelegt.slice(0, 10))} ·'],
    ['  const monat = paketTag().slice(0, 7);\n  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];\n  const hatPaketKuendigung = (s) => {\n    const m = mandanten.find((x) => x?.id === s.id);',
     '  const monat = paketTag().slice(0, 7);\n  const hatPaketKuendigung = (s) => {\n    const m = db.mandanten.find((x) => x.id === s.id);'],
    ['  const sichten = mandanten.filter((m) => m && typeof m === "object").map((m) => betreiberSicht(db, m));\n  const mrr = sichten.reduce((a, s) => a + (Number.isFinite(Number(s?.preis?.wirksam)) ? Number(s.preis.wirksam) : 0), 0);\n  const zusatzPlaner = sichten.reduce((a, s) => a + (s?.preis?.zusatzPlaner || 0), 0);\n  const zuschlagsstandorte = sichten.reduce((a, s) => a + (Array.isArray(s?.preis?.standortzuschlaege?.posten) ? s.preis.standortzuschlaege.posten.length : 0), 0);',
     '  const sichten = db.mandanten.map((m) => betreiberSicht(db, m));\n  const mrr = sichten.reduce((a, s) => a + s.preis.wirksam, 0);\n  const zusatzPlaner = sichten.reduce((a, s) => a + (s.preis.zusatzPlaner || 0), 0);\n  const zuschlagsstandorte = sichten.reduce((a, s) => a + (s.preis.standortzuschlaege.posten.length || 0), 0);'],
    ['                  const z = s.zugaenge?.[r.id] || 0;',
     '                  const z = s.zugaenge[r.id] || 0;'],
    ['                    color: Array.isArray(s.preis?.standortzuschlaege?.posten) && s.preis.standortzuschlaege.posten.length ? C.warn : C.text, ...NUM }}>\n                    {s.standorte}<span style={{ fontSize: 12, color: C.dimmer, fontWeight: 400 }}>\n                      /{s.preis?.stufe?.standorteInklusive ?? "—"} inkl.</span></div>',
     '                    color: s.preis.standortzuschlaege.posten.length ? C.warn : C.text, ...NUM }}>\n                    {s.standorte}<span style={{ fontSize: 12, color: C.dimmer, fontWeight: 400 }}>\n                      /{s.preis.stufe.standorteInklusive} inkl.</span></div>'],
    ['      <EigeneDatenraeume protokoll={db?.protokoll} />',
     '      <EigeneDatenraeume protokoll={db.protokoll} />'],
  ],
  "src/ansichten/demozugaenge.jsx": [
    ['  const eintraegeListe = Array.isArray(liste) ? liste : [];\n  const kontenListe = Array.isArray(konten?.zugaenge) ? konten.zugaenge : [];\n  /* Nach Gruppen, wie auf der Startseite — so erkennt man Doppelte sofort. */\n  const gruppen = {};\n  for (const d of eintraegeListe) (gruppen[d.gruppe || "Weitere"] = gruppen[d.gruppe || "Weitere"] || []).push(d);\n  /* Doppelte markieren: gleicher Raum, gleicher Betrieb, gleiche Rolle. */\n  const schluessel = (d) => `${d.bestand}·${d.betrieb ?? 0}·${d.rolle}`;\n  const zaehl = {};\n  for (const d of eintraegeListe) zaehl[schluessel(d)] = (zaehl[schluessel(d)] || 0) + 1;\n  const doppelte = eintraegeListe.filter((d) => zaehl[schluessel(d)] > 1).length;',
     '  /* Nach Gruppen, wie auf der Startseite — so erkennt man Doppelte sofort. */\n  const gruppen = {};\n  for (const d of liste || []) (gruppen[d.gruppe || "Weitere"] = gruppen[d.gruppe || "Weitere"] || []).push(d);\n  /* Doppelte markieren: gleicher Raum, gleicher Betrieb, gleiche Rolle. */\n  const schluessel = (d) => `${d.bestand}·${d.betrieb ?? 0}·${d.rolle}`;\n  const zaehl = {};\n  for (const d of liste || []) zaehl[schluessel(d)] = (zaehl[schluessel(d)] || 0) + 1;\n  const doppelte = (liste || []).filter((d) => zaehl[schluessel(d)] > 1).length;'],
    ['        <CardHead right={konten && !kontenFehler && <Lab>{zahl(kontenListe.length)} Konten',
     '        <CardHead right={konten && !kontenFehler && <Lab>{zahl((konten.zugaenge || []).length)} Konten'],
    ['        ) : kontenListe.length === 0 ? (!kontenFehler &&\n          <Leer titel="Keine Konten" text="In diesem Raum gibt es keine Zugänge." />\n        ) : kontenListe.map((z, i, alle) => {',
     '        ) : (konten.zugaenge || []).length === 0 ? (!kontenFehler &&\n          <Leer titel="Keine Konten" text="In diesem Raum gibt es keine Zugänge." />\n        ) : (konten.zugaenge || []).map((z, i, alle) => {'],
  ],
  "src/ansichten/mandantneuanlegen.jsx": [
    ['            tarife: db?.tarife, betreiber: db?.betreiber || BETREIBER_LEER, stand: 1 } };',
     '            tarife: db.tarife, betreiber: db.betreiber || BETREIBER_LEER, stand: 1 } };'],
  ],
  "src/ansichten/pakete.jsx": [
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];\n  const [gewaehlt, setGewaehlt] = useState(mandanten[0] ? mandanten[0].id : null);\n  const m = mandanten.find((x) => x?.id === gewaehlt);',
     '  const [gewaehlt, setGewaehlt] = useState(db.mandanten[0] ? db.mandanten[0].id : null);\n  const m = db.mandanten.find((x) => x.id === gewaehlt);'],
    ['          {mandanten.map((x) => (',
     '          {db.mandanten.map((x) => ('],
    ['                {(Array.isArray(x.pakete) ? x.pakete : []).length ? [...new Set((Array.isArray(x.pakete) ? x.pakete : []).map((p) => paketVon(p).name))].join(", ") : "nur Kern"}',
     '                {(x.pakete || []).length ? [...new Set((x.pakete || []).map((p) => paketVon(p).name))].join(", ") : "nur Kern"}'],
    ['              const anAliase = (Array.isArray(m.pakete) ? m.pakete : []).filter((id) => kanonischesPaket(id) === p.id);',
     '              const anAliase = (m.pakete || []).filter((id) => kanonischesPaket(id) === p.id);'],
    ['  const kosten = (m ? mandantPaketkosten(m, tarifInklusive) : null) || { summe: 0, frei: [] };',
     '  const kosten = m ? mandantPaketkosten(m, tarifInklusive) : null;'],
    ['                {tarifInklusive > 0 && (Array.isArray(kosten?.frei) && kosten.frei.length',
     '                {tarifInklusive > 0 && (kosten.frei.length'],
    ['                    {pilotAktiv(m) && ` Aktiv seit ${m.preisgestaltung?.pilot?.seit || "—"}.`}',
     '                    {pilotAktiv(m) && ` Aktiv seit ${m.preisgestaltung.pilot.seit}.`}'],
  ],
  "src/ansichten/selbststarts.jsx": [
    ['  const liste = Array.isArray(stand?.selbststarts) ? stand.selbststarts : [];',
     '  const liste = (stand && stand.selbststarts) || [];'],
    ['                      <div style={{ ...NUM }}>{typeof s.angelegt === "string" ? fKurz(s.angelegt.slice(0, 10)) : "—"}</div>\n                      <div style={{ marginTop: 4 }}>\n                        {typeof s.laeuftAb === "string"\n                          ? (rest > 0 ? `Test bis ${fKurz(s.laeuftAb.slice(0, 10))}` : `abgelaufen ${fKurz(s.laeuftAb.slice(0, 10))}`)\n                          : "—"}</div>',
     '                      <div style={{ ...NUM }}>{fKurz(s.angelegt.slice(0, 10))}</div>\n                      <div style={{ marginTop: 4 }}>\n                        {rest > 0 ? `Test bis ${fKurz(s.laeuftAb.slice(0, 10))}`\n                          : `abgelaufen ${fKurz(s.laeuftAb.slice(0, 10))}`}</div>'],
    ['                ["Auffällige Herkünfte", (Array.isArray(stand.auffaellig) ? stand.auffaellig : []).length,\n                  (Array.isArray(stand.auffaellig) ? stand.auffaellig : []).length ? "warn" : null]].map(',
     '                ["Auffällige Herkünfte", (stand.auffaellig || []).length,\n                  (stand.auffaellig || []).length ? "warn" : null]].map('],
    ['            {Array.isArray(stand.auffaellig) && stand.auffaellig.length > 0 && (',
     '            {(stand.auffaellig || []).length > 0 && ('],
    ['                      {String(a?.kennung || "").slice(0, 10)}… · {a?.versuche ?? 0}×</Pill>))}',
     '                      {a.kennung.slice(0, 10)}… · {a.versuche}×</Pill>))}'],
    ['            {Array.isArray(stand.lohnfreigabe) && stand.lohnfreigabe.length > 0 && (',
     '            {(stand.lohnfreigabe || []).length > 0 && ('],
  ],
};

/* FB6-15 (20.12.2026): QaTestausgangKarte in betreiberrechnungen.jsx nur bei Server-Flag qaTestausgang (kein Radius, keine Farbe). */
const NACHTRAG_FB615_RECHNUNGEN = {
  datei: "src/ansichten/betreiberrechnungen.jsx",
  stellen: [
    ['\nimport { auswertungAn } from "../lib/auswertung-schalter.js";', ''],
    ['{auswertungAn("qaTestausgang") && <QaTestausgangKarte aktiv />}', '<QaTestausgangKarte />'],
  ],
};

/* W11-UI (28.12.2026): BankAbgleichKarte in betreiberrechnungen.jsx (kein Radius, keine Farbe). */
const NACHTRAG_W11_BANK = {
  datei: "src/ansichten/betreiberrechnungen.jsx",
  stellen: [
    ['\nimport { BankAbgleichKarte } from "../komponenten/bank-abgleich-karte.jsx";', ''],
    ['\n        <BankAbgleichKarte\n          rechnungen={rechnungen}\n          standardMonat={monat}\n        />', ''],
  ],
};

/* WR-07..09 / Track B (28.12.2026): BetreiberAbrechnungHub in betreiberrechnungen.jsx (kein Radius, keine Farbe).
   W-B05 (28.12.2026): stichtag/sperren/refreshKey und Live-Zusammenfassungsslots statt statischer Leer-Platzhalter.
   PR #931 (28.12.2026): W-R18[1] TrackBRechnungenListe & W-R10[0] RechnungsAusgabeAktionen (einheitlicher PDF/XRechnung-Weg). */
const NACHTRAG_WR_ABRECHNUNG = {
  datei: "src/ansichten/betreiberrechnungen.jsx",
  stellen: [
    ["import { useState, useEffect, useCallback, useId, useRef } from \"react\";", "import { useState } from \"react\";"],
    ["import { H1, Inp, Btn, Pill, KpiRow, Kpi, Card, CardHead, Leer, Lab, Field } from \"../ui/bausteine.jsx\";", "import { H1, Inp, Btn, KpiRow, Kpi, Card, CardHead, Leer, Lab, Field } from \"../ui/bausteine.jsx\";"],
    ["\nimport { euroFormat } from \"../lib/testrechnung-html.js\";\nimport { sitzungsKopf, zugangsdaten } from \"../speicher.js\";", ""],
    ["\nimport { BetreiberAbrechnungHub } from \"../komponenten/abrechnung/betreiber-abrechnung-hub.jsx\";\nimport { AbrechnungDashboard } from \"../komponenten/abrechnung/abrechnung-dashboard.jsx\";\nimport { KundenVertraegePanel, SPERREN_STANDARD } from \"../komponenten/abrechnung/kunden-vertraege-panel.jsx\";", ""],
    ["\n\nconst TRACKB_NUMMER_RE = /^(?:TEST|ENTWURF|RE)-\\d{4}-\\d+$/;\n\nfunction dateinameSicher(wert, rueckfall) {\n  const sauber = String(wert || \"\").replace(/[^A-Za-z0-9._-]/g, \"_\").slice(0, 120);\n  return sauber || rueckfall;\n}\n\nexport function istTrackBRechnung(r) {\n  if (!r || typeof r !== \"object\") return false;\n  if (r.quelle === \"abrechnung\") return true;\n  if (typeof r.siegel === \"string\" && r.siegel.trim()) return true;\n  if (typeof r.rechnungsNummer === \"string\" && r.rechnungsNummer.trim()) return true;\n  if (typeof r.vertragId === \"string\" && r.vertragId.trim()) return true;\n  if (Number.isSafeInteger(r.bruttoCent)) return true;\n  return TRACKB_NUMMER_RE.test(String(r.nummer || \"\").trim());\n}\n\nfunction antwortZuDownloadBlob(payload) {\n  if (payload && payload.kodierung === \"base64\" && typeof payload.inhaltBase64 === \"string\") {\n    const bin = atob(payload.inhaltBase64);\n    const bytes = new Uint8Array(bin.length);\n    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);\n    return new Blob([bytes], { type: payload.mime || \"application/octet-stream\" });\n  }\n  if (payload && payload.kodierung === \"utf8\" && typeof payload.inhalt === \"string\") {\n    return new Blob([payload.inhalt], { type: payload.mime || \"application/xml; charset=utf-8\" });\n  }\n  return null;\n}\n\nexport async function abrechnungDokumentHerunterladen({\n  nummer,\n  format,\n  headers = null,\n  apiBase = \"/api/abrechnung\",\n}) {\n  const sauberNummer = String(nummer || \"\").trim();\n  const formatNorm = String(format || \"\").trim().toLowerCase();\n  if (!sauberNummer) throw new Error(\"Rechnungsnummer fehlt.\");\n  if (formatNorm !== \"pdf\" && formatNorm !== \"xrechnung\") {\n    throw new Error(\"Erlaubte Formate: pdf, xrechnung.\");\n  }\n  const basisClean = typeof apiBase === \"string\" ? apiBase.trim().replace(/\\/+$/, \"\") : \"\";\n  const basisPfad = /^\\/[A-Za-z0-9/_-]*$/.test(basisClean) && !basisClean.startsWith(\"//\")\n    ? basisClean\n    : \"/api/abrechnung\";\n  const urlPfad = `${basisPfad}/rechnungen?nummer=${encodeURIComponent(sauberNummer)}&format=${encodeURIComponent(formatNorm)}`;\n  const res = await fetch(urlPfad, {\n    method: \"GET\",\n    headers: sitzungsKopf(headers),\n    credentials: \"same-origin\",\n  });\n  const contentType = res.headers && typeof res.headers.get === \"function\"\n    ? (res.headers.get(\"content-type\") || \"\")\n    : \"\";\n  if (!res.ok) {\n    const json = await res.json().catch(() => null);\n    if (res.status === 404) {\n      throw new Error((json && json.fehler) || \"Rechnung ist nicht im Abrechnungssystem hinterlegt (Altbestand ggf. als Word-Dokument laden).\");\n    }\n    throw new Error((json && json.fehler) || \"Rechnungsdokument konnte nicht geladen werden.\");\n  }\n  const endung = formatNorm === \"xrechnung\" ? \"xml\" : \"pdf\";\n  let dateiname = `${sauberNummer}.${endung}`;\n  let blob = null;\n  if (contentType.includes(\"application/json\")) {\n    const json = await res.json().catch(() => null);\n    if (!json || json.ok === false) {\n      throw new Error((json && json.fehler) || \"Rechnungsdokument konnte nicht geladen werden.\");\n    }\n    const payload = json.daten && typeof json.daten === \"object\" ? json.daten : json;\n    blob = antwortZuDownloadBlob(payload);\n    if (!blob) throw new Error(\"Rechnungsdokument konnte nicht gelesen werden.\");\n    if (typeof payload.dateiname === \"string\" && payload.dateiname) dateiname = payload.dateiname;\n  } else {\n    blob = await res.blob();\n  }\n  if (typeof URL !== \"undefined\" && typeof document !== \"undefined\") {\n    const blobUrl = URL.createObjectURL(blob);\n    const a = document.createElement(\"a\");\n    a.href = blobUrl;\n    a.download = dateinameSicher(dateiname, `rechnung.${endung}`);\n    document.body.appendChild(a);\n    a.click();\n    a.remove();\n    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);\n  }\n  return { dateiname, format: formatNorm };\n}\n\nfunction siegelLabel(status) {\n  if (status === \"gueltig\") return { ton: \"ok\", text: \"Siegel gültig\" };\n  if (status === \"ungueltig\") return { ton: \"danger\", text: \"Siegel ungültig\" };\n  if (status === \"nicht_gefunden\") return { ton: \"warn\", text: \"Einzelbeleg fehlt\" };\n  if (status === \"nicht_geprueft_limit\") return { ton: \"warn\", text: \"Limit nicht geprüft\" };\n  if (status === \"fehler\") return { ton: \"danger\", text: \"Prüffehler\" };\n  return { ton: \"neutral\", text: \"Siegel ungeprüft\" };\n}\n\nfunction RechnungsAusgabeAktionen({ rechnung, akt }) {\n  const istDemo = typeof zugangsdaten === \"function\" && zugangsdaten()?.demo === true;\n  const [laeuft, setLaeuft] = useState(null);\n  const [fehler, setFehler] = useState(null);\n  const nummer = String(rechnung?.rechnungsNummer || rechnung?.nummer || rechnung?.id || \"\").trim();\n  const trackB = istTrackBRechnung(rechnung);\n\n  const laden = async (format) => {\n    if (istDemo || laeuft || !nummer) return;\n    setLaeuft(format);\n    setFehler(null);\n    try {\n      await abrechnungDokumentHerunterladen({ nummer, format });\n    } catch (e) {\n      setFehler(e?.message || \"Dokument konnte nicht geladen werden.\");\n    } finally {\n      setLaeuft(null);\n    }\n  };\n\n  return (\n    <>\n      <div className=\"c15-abr-aktionen\">\n        {!trackB && typeof akt?.rechnungPDF === \"function\" ? (\n          <Btn size=\"sm\" disabled={Boolean(laeuft)} onClick={() => akt.rechnungPDF(rechnung)}>\n            PDF\n          </Btn>\n        ) : (\n          <Btn size=\"sm\" disabled={istDemo || Boolean(laeuft) || !nummer} onClick={() => laden(\"pdf\")}>\n            {laeuft === \"pdf\" ? \"Lädt…\" : \"PDF\"}\n          </Btn>\n        )}\n        {trackB && (\n          <Btn size=\"sm\" kind=\"quiet\" disabled={istDemo || Boolean(laeuft) || !nummer} onClick={() => laden(\"xrechnung\")}>\n            {laeuft === \"xrechnung\" ? \"Lädt…\" : \"XRechnung\"}\n          </Btn>\n        )}\n        {!trackB && typeof akt?.rechnungWord === \"function\" && (\n          <Btn size=\"sm\" kind=\"quiet\" disabled={Boolean(laeuft)} onClick={() => akt.rechnungWord(rechnung)}>\n            Word (Altbestand)\n          </Btn>\n        )}\n      </div>\n      {fehler && <p className=\"c15-abr-meldung-fehler\" role=\"alert\">{fehler}</p>}\n    </>\n  );\n}\n\nexport function TrackBRechnungenListe({\n  standardMonat = \"\",\n  refreshKey = 0,\n  demo = false,\n  headers = null,\n  apiBase = \"/api/abrechnung\",\n  initialEintraege = null,\n  initialSiegelPruefung = null,\n}) {\n  const basisId = useId();\n  const istDemo = demo === true || (typeof zugangsdaten === \"function\" && zugangsdaten()?.demo === true);\n  const hatInitial = Array.isArray(initialEintraege);\n  const basisClean = typeof apiBase === \"string\" ? apiBase.trim().replace(/\\/+$/, \"\") : \"\";\n  const basisPfad = /^\\/[A-Za-z0-9/_-]*$/.test(basisClean) && !basisClean.startsWith(\"//\")\n    ? basisClean\n    : \"/api/abrechnung\";\n\n  const [eintraege, setEintraege] = useState(hatInitial ? initialEintraege : []);\n  const [siegelPruefung, setSiegelPruefung] = useState(initialSiegelPruefung || null);\n  const [ladeStatus, setLadeStatus] = useState(istDemo ? \"demo\" : (hatInitial ? \"geladen\" : \"bereit\"));\n  const [fehler, setFehler] = useState(null);\n  const [meldung, setMeldung] = useState(null);\n  const [downloadAktiv, setDownloadAktiv] = useState(null);\n\n  const headersRef = useRef(headers);\n  headersRef.current = headers;\n  const eintraegeRef = useRef(eintraege);\n  eintraegeRef.current = eintraege;\n\n  const laden = useCallback(async ({ pruefeSiegel = false, siegelOffset = 0 } = {}) => {\n    if (istDemo) return;\n    setLadeStatus(\"laedt\");\n    setFehler(null);\n    if (pruefeSiegel && siegelOffset === 0) setMeldung(null);\n    try {\n      const qs = pruefeSiegel\n        ? `?pruefeSiegel=1${siegelOffset > 0 ? `&siegelOffset=${encodeURIComponent(String(siegelOffset))}` : \"\"}`\n        : \"\";\n      const res = await fetch(`${basisPfad}/rechnungen${qs}`, {\n        method: \"GET\",\n        headers: sitzungsKopf(headersRef.current),\n        credentials: \"same-origin\",\n      });\n      const json = await res.json().catch(() => null);\n      if (!res.ok || !json || json.ok === false) {\n        throw new Error((json && json.fehler) || \"Rechnungen konnten nicht geladen werden.\");\n      }\n      const daten = json.daten && typeof json.daten === \"object\" ? json.daten : json;\n      const neueListe = Array.isArray(daten.eintraege) ? daten.eintraege : [];\n      const neuSp = daten.siegelPruefung && typeof daten.siegelPruefung === \"object\" ? daten.siegelPruefung : null;\n      if (pruefeSiegel && siegelOffset > 0 && neuSp) {\n        const vorMap = new Map();\n        for (const alt of eintraegeRef.current) {\n          const k = String(alt?.rechnungsNummer || alt?.id || \"\").trim();\n          if (k && alt?.siegelStatus && alt.siegelStatus !== \"unprueft_liste\" && alt.siegelStatus !== \"nicht_geprueft_limit\") {\n            vorMap.set(k, alt.siegelStatus);\n          }\n        }\n        const merged = neueListe.map((r) => {\n          const k = String(r?.rechnungsNummer || r?.id || \"\").trim();\n          if (r?.siegelStatus === \"unprueft_liste\" && k && vorMap.has(k)) {\n            return { ...r, siegelStatus: vorMap.get(k) };\n          }\n          return r;\n        });\n        let gueltig = 0;\n        let ungueltig = 0;\n        let fehlerAnz = 0;\n        let nichtGefunden = 0;\n        let nichtGeprueftLimit = 0;\n        let anzahlGeprueft = 0;\n        for (const r of merged) {\n          if (r?.siegelStatus === \"gueltig\") { gueltig += 1; anzahlGeprueft += 1; }\n          else if (r?.siegelStatus === \"ungueltig\") { ungueltig += 1; anzahlGeprueft += 1; }\n          else if (r?.siegelStatus === \"fehler\") { fehlerAnz += 1; anzahlGeprueft += 1; }\n          else if (r?.siegelStatus === \"nicht_gefunden\") { nichtGefunden += 1; anzahlGeprueft += 1; }\n          else { nichtGeprueftLimit += 1; }\n        }\n        const gesamt = Number.isInteger(neuSp.gesamt) ? neuSp.gesamt : merged.length;\n        const geprueftBis = Number.isInteger(neuSp.geprueftBis) ? neuSp.geprueftBis : anzahlGeprueft;\n        const hatWeitere = neuSp.hatWeitere === true;\n        const spAgg = {\n          ...neuSp,\n          gesamt,\n          geprueftBis,\n          anzahlGeprueft,\n          gueltig,\n          ungueltig,\n          fehler: fehlerAnz,\n          nichtGefunden,\n          nichtGeprueftLimit,\n          vollstaendig: !hatWeitere && nichtGeprueftLimit === 0,\n          warnung: ungueltig === 0 && fehlerAnz === 0 && (nichtGefunden > 0 || nichtGeprueftLimit > 0),\n          ok: ungueltig === 0 && fehlerAnz === 0 && nichtGefunden === 0 && nichtGeprueftLimit === 0 && !hatWeitere,\n        };\n        setEintraege(merged);\n        setSiegelPruefung(spAgg);\n        setLadeStatus(\"geladen\");\n        setMeldung(\n          `Siegelprüfung (${geprueftBis}/${gesamt}): ${gueltig} gültig, ${ungueltig} ungültig, ${fehlerAnz} Prüffehler, ${nichtGefunden} ohne Einzelbeleg, ${nichtGeprueftLimit} ungeprüft (Limit).`,\n        );\n        return;\n      }\n      setEintraege(neueListe);\n      setSiegelPruefung(neuSp);\n      setLadeStatus(\"geladen\");\n      if (pruefeSiegel && neuSp) {\n        const sp = neuSp;\n        const fortschritt = Number.isInteger(sp.gesamt) && Number.isInteger(sp.geprueftBis) && sp.gesamt > 0\n          ? ` (${sp.geprueftBis}/${sp.gesamt})`\n          : \"\";\n        setMeldung(\n          `Siegelprüfung abgeschlossen${fortschritt}: ${sp.gueltig || 0} gültig, ${sp.ungueltig || 0} ungültig, ${sp.fehler || 0} Prüffehler, ${sp.nichtGefunden || 0} ohne Einzelbeleg, ${sp.nichtGeprueftLimit || 0} ungeprüft (Limit).`,\n        );\n      }\n    } catch (e) {\n      setLadeStatus(\"fehler\");\n      setFehler(e?.message || \"Rechnungen konnten nicht geladen werden.\");\n    }\n  }, [basisPfad, istDemo]);\n\n  useEffect(() => {\n    if (!istDemo && !hatInitial) laden();\n  }, [istDemo, hatInitial, refreshKey, laden]);\n\n  const dokumentLaden = async (nummer, format) => {\n    if (istDemo || downloadAktiv || !nummer) return;\n    const key = `${nummer}:${format}`;\n    setDownloadAktiv(key);\n    setFehler(null);\n    setMeldung(null);\n    try {\n      const erg = await abrechnungDokumentHerunterladen({ nummer, format, headers: headersRef.current, apiBase: basisPfad });\n      setMeldung(`Dokument „${erg.dateiname}“ (${format === \"xrechnung\" ? \"XRechnung\" : \"PDF\"}) heruntergeladen.`);\n    } catch (e) {\n      setFehler(e?.message || \"Dokument konnte nicht geladen werden.\");\n    } finally {\n      setDownloadAktiv(null);\n    }\n  };\n\n  const gesamtBruttoCent = eintraege.reduce(\n    (summe, r) => summe + (Number.isSafeInteger(r?.bruttoCent) ? r.bruttoCent : 0),\n    0,\n  );\n  const anzahlTest = eintraege.filter((r) => r?.istTestrechnung === true || r?.istEntwurf === true).length;\n\n  return (\n    <Card className=\"c15-abr-karte\">\n      <CardHead>{standardMonat ? `Rechnungen (${standardMonat})` : \"Rechnungen\"}</CardHead>\n      <div className=\"c15-abr-bereich\" aria-busy={ladeStatus === \"laedt\" ? \"true\" : undefined}>\n        <div className=\"c15-abr-kopf\">\n          <h3 id={`${basisId}-titel`} className=\"c15-abr-titel\">Abrechnungsrechnungen (PDF &amp; XRechnung)</h3>\n          <div className=\"c15-abr-kopf-gruppe\">\n            {siegelPruefung && siegelPruefung.geprueft && (() => {\n              const spUng = siegelPruefung.ungueltig || 0;\n              const spFeh = siegelPruefung.fehler || 0;\n              const spNf = siegelPruefung.nichtGefunden || 0;\n              const spLim = siegelPruefung.nichtGeprueftLimit || 0;\n              const spBis = Number.isInteger(siegelPruefung.geprueftBis) ? siegelPruefung.geprueftBis : null;\n              const spGes = Number.isInteger(siegelPruefung.gesamt) ? siegelPruefung.gesamt : null;\n              const spFortschritt = spBis !== null && spGes !== null && spGes > 0 ? ` ${spBis}/${spGes}` : \"\";\n              const spTon = spUng > 0 || spFeh > 0 ? \"danger\" : (spNf > 0 || spLim > 0 ? \"warn\" : \"ok\");\n              const spText = spTon === \"ok\"\n                ? `Siegel geprüft (${siegelPruefung.gueltig || 0}${spFortschritt ? ` ·${spFortschritt}` : \"\"})`\n                : spTon === \"warn\"\n                  ? `Siegel unvollständig${spFortschritt} (${spNf} fehlend, ${spLim} Limit)`\n                  : `Siegelprüfung auffällig${spFortschritt} (${spUng} ungültig, ${spFeh} Fehler, ${spNf} fehlend, ${spLim} Limit)`;\n              return <Pill tone={spTon}>{spText}</Pill>;\n            })()}\n            <Btn type=\"button\" size=\"sm\" kind=\"quiet\" disabled={istDemo || ladeStatus === \"laedt\" || Boolean(downloadAktiv)} onClick={() => laden({ pruefeSiegel: true, siegelOffset: 0 })}>\n              Siegel prüfen\n            </Btn>\n            {siegelPruefung && siegelPruefung.geprueft && siegelPruefung.hatWeitere === true && Number.isInteger(siegelPruefung.naechsterOffset) && (\n              <Btn\n                type=\"button\"\n                size=\"sm\"\n                kind=\"quiet\"\n                disabled={istDemo || ladeStatus === \"laedt\" || Boolean(downloadAktiv)}\n                onClick={() => laden({ pruefeSiegel: true, siegelOffset: siegelPruefung.naechsterOffset })}\n              >\n                {`Nächste ${siegelPruefung.limit || 50} prüfen`}\n              </Btn>\n            )}\n            <Btn type=\"button\" size=\"sm\" kind=\"quiet\" disabled={istDemo || ladeStatus === \"laedt\" || Boolean(downloadAktiv)} onClick={() => laden()}>\n              Aktualisieren\n            </Btn>\n          </div>\n        </div>\n\n        {istDemo && (\n          <p className=\"c15-abr-hinweis\" role=\"status\">\n            Demo-Ansicht: Keine Serverabfragen für Abrechnungsrechnungen und keine Live-Dokumentdownloads.\n          </p>\n        )}\n        {fehler && <p className=\"c15-abr-meldung-fehler\" role=\"alert\">{fehler}</p>}\n        {meldung && <p className=\"c15-abr-meldung-ok\" role=\"status\" aria-live=\"polite\">{meldung}</p>}\n\n        <div className=\"c15-abr-kpis\">\n          <div className=\"c15-abr-kachel c15-abr-kachel-fakturiert\">\n            <span className=\"c15-abr-kachel-label\">Erfasste Rechnungen</span>\n            <span className=\"c15-abr-kachel-wert\">{zahl(eintraege.length)}</span>\n            <span className=\"c15-abr-kachel-sub\">Abrechnungssystem</span>\n          </div>\n          <div className=\"c15-abr-kachel c15-abr-kachel-fakturiert\">\n            <span className=\"c15-abr-kachel-label\">Gesamtbetrag brutto</span>\n            <span className=\"c15-abr-kachel-wert\">{euroFormat(gesamtBruttoCent / 100)}</span>\n            <span className=\"c15-abr-kachel-sub\">Summe der Liste</span>\n          </div>\n          <div className=\"c15-abr-kachel c15-abr-kachel-vertraege\">\n            <span className=\"c15-abr-kachel-label\">Entwürfe &amp; Testrechnungen</span>\n            <span className=\"c15-abr-kachel-wert\">{zahl(anzahlTest)}</span>\n            <span className=\"c15-abr-kachel-sub\">Produktivlauf gesperrt</span>\n          </div>\n        </div>\n\n        {ladeStatus === \"laedt\" && eintraege.length === 0 ? (\n          <p className=\"c15-abr-hinweis\" role=\"status\">Rechnungen werden geladen…</p>\n        ) : eintraege.length === 0 ? (\n          <Leer\n            titel=\"Keine Abrechnungsrechnungen\"\n            text=\"Im Abrechnungssystem liegen derzeit noch keine gespeicherten Rechnungen vor.\"\n          />\n        ) : (\n          <div className=\"c15-abr-liste\" role=\"list\" aria-labelledby={`${basisId}-titel`}>\n            {eintraege.map((r) => {\n              const nummer = String(r?.rechnungsNummer || r?.id || \"\").trim();\n              const siegel = siegelLabel(r?.siegelStatus);\n              const bruttoWert = Number.isSafeInteger(r?.bruttoCent) ? euroFormat(r.bruttoCent / 100) : \"—\";\n              const artLabel = r?.istEntwurf === true ? \"Entwurf\" : (r?.istTestrechnung === true ? \"Testrechnung\" : \"Rechnung\");\n              const artTon = r?.istEntwurf === true ? \"warn\" : (r?.istTestrechnung === true ? \"neutral\" : \"accent\");\n              return (\n                <div key={r?.id || nummer} className=\"c15-abr-zeile\" role=\"listitem\">\n                  <div className=\"c15-abr-zeile-info\">\n                    <strong>{`${nummer || \"—\"} · ${r?.mandantId || \"—\"}`}</strong>\n                    <span className=\"c15-abr-zeile-meta\">\n                      {`Ausgestellt: ${r?.ausgestelltAm ? fDatum(r.ausgestelltAm) : \"—\"} · Fällig: ${r?.faelligAm ? fDatum(r.faelligAm) : \"—\"}`}\n                    </span>\n                    {r?.mandatsRef && (\n                      <span className=\"c15-abr-zeile-meta\">{`SEPA-Mandat: ${r.mandatsRef}`}</span>\n                    )}\n                  </div>\n                  <div className=\"c15-abr-aktionen\">\n                    <Pill tone={artTon}>{artLabel}</Pill>\n                    <Pill tone={siegel.ton}>{siegel.text}</Pill>\n                    <span className=\"c15-abr-betrag\">{bruttoWert}</span>\n                    <Btn\n                      type=\"button\"\n                      size=\"sm\"\n                      disabled={istDemo || Boolean(downloadAktiv) || !nummer}\n                      onClick={() => dokumentLaden(nummer, \"pdf\")}\n                    >\n                      {downloadAktiv === `${nummer}:pdf` ? \"Lädt…\" : \"PDF\"}\n                    </Btn>\n                    <Btn\n                      type=\"button\"\n                      size=\"sm\"\n                      kind=\"quiet\"\n                      disabled={istDemo || Boolean(downloadAktiv) || !nummer}\n                      onClick={() => dokumentLaden(nummer, \"xrechnung\")}\n                    >\n                      {downloadAktiv === `${nummer}:xrechnung` ? \"Lädt…\" : \"XRechnung\"}\n                    </Btn>\n                  </div>\n                </div>\n              );\n            })}\n          </div>\n        )}\n      </div>\n    </Card>\n  );\n}", ""],
    ["\n  const [abrechnungRefreshKey, setAbrechnungRefreshKey] = useState(0);\n  const stichtag = heute();", ""],
    ["<RechnungsAusgabeAktionen rechnung={r} akt={akt} />", "<Btn size=\"sm\" onClick={() => akt.rechnungPDF(r)}>PDF</Btn>{\" \"}\n                    <Btn size=\"sm\" kind=\"quiet\" onClick={() => akt.rechnungWord(r)}>Word</Btn>"],
    ["\n        <BetreiberAbrechnungHub\n          standardMonat={monat}\n          stichtag={stichtag}\n          sperren={SPERREN_STANDARD}\n          refreshKey={abrechnungRefreshKey}\n          onDatenGeaendert={() => setAbrechnungRefreshKey((k) => k + 1)}\n          dashboardSlot={<AbrechnungDashboard stichtag={stichtag} />}\n          kundenVertraegeSlot={({ bereich, stichtag: hubStichtag, sperren: hubSperren, refreshKey: hubRefreshKey, onDatenGeaendert: hubRefresh }) => (\n            <KundenVertraegePanel\n              key={bereich}\n              initialTab={bereich}\n              stichtag={hubStichtag || stichtag}\n              sperren={hubSperren ?? SPERREN_STANDARD}\n              refreshKey={hubRefreshKey}\n              onDatenGeaendert={hubRefresh}\n            />\n          )}\n          rechnungenSlot={\n            <TrackBRechnungenListe\n              standardMonat={monat}\n              refreshKey={abrechnungRefreshKey}\n            />\n          }\n          zahlungenSlot={\n            <Card className=\"c15-abr-karte\">\n              <CardHead>Zahlungsstatus &amp; Bankabgleich</CardHead>\n              <div className=\"c15-abr-bereich\">\n                <div className=\"c15-abr-kpis\">\n                  <div className=\"c15-abr-kachel c15-abr-kachel-zahlung\">\n                    <span className=\"c15-abr-kachel-label\">Zahlungsziel</span>\n                    <span className=\"c15-abr-kachel-wert\">{`${zahlungsziel} Tage`}</span>\n                    <span className=\"c15-abr-kachel-sub\">Aus Betreiberangaben</span>\n                  </div>\n                  <div className=\"c15-abr-kachel c15-abr-kachel-zahlung\">\n                    <span className=\"c15-abr-kachel-label\">IBAN-Stammdaten</span>\n                    <span className=\"c15-abr-kachel-wert\">{betreiber.iban ? \"Hinterlegt\" : \"Fehlt\"}</span>\n                    <span className=\"c15-abr-kachel-sub\">Bankverbindung auf der Rechnung</span>\n                  </div>\n                  <div className=\"c15-abr-kachel c15-abr-kachel-warn\">\n                    <span className=\"c15-abr-kachel-label\">Live-Zahlung</span>\n                    <span className=\"c15-abr-kachel-wert\">Gesperrt</span>\n                    <span className=\"c15-abr-kachel-sub\">LIVE_GESPERRT · kein automatischer Einzug</span>\n                  </div>\n                </div>\n                <p className=\"c15-abr-hinweis\">\n                  GRENKE-/EBICS-Status, Rücklastschriften und XML-Import werden in der Zahlungsstatus- und Bankabgleichskarte verwaltet.\n                </p>\n              </div>\n            </Card>\n          }\n        />", ""],
  ],
};

/* W65/W68 Sammelintegration (19.12.2026): ZahlungsstatusKarte + QaTestausgangKarte in betreiberrechnungen.jsx + Mobil-Monatsfeld (kein Radius, keine Farbe). */
const NACHTRAG_W65_RECHNUNGEN = {
  datei: "src/ansichten/betreiberrechnungen.jsx",
  stellen: [
    ['\nimport { ZahlungsstatusKarte } from "../komponenten/zahlungsstatus-karte.jsx";\nimport { QaTestausgangKarte } from "../komponenten/qa-testausgang-karte.jsx";', ''],
    ['style={{ minWidth: 185, maxWidth: "100%" }}', 'style={{ width: 168 }}'],
    ['\n\n      <div style={{ marginTop: 18, display: "grid", gap: 18 }}>\n        <ZahlungsstatusKarte modus="betreiber" mandanten={db.mandanten || []} />\n        <QaTestausgangKarte />\n      </div>', ''],
  ],
};

/* Nachtrag Preisquelle im Mandantenrechner (P-1): die Stufen der aktuellen Preisversion statt der db.tarife-Kopie. */
const NACHTRAG_RECHNER = {
  datei: "src/ansichten/mandantenrechner.jsx",
  stellen: [
    ["  /* Preisquelle (P-1): die Stufen der aktuellen Version, nicht die db.tarife-Kopie. */\n  const alle = useMemo(() => STUFEN.map((t) => preisFuer(t, planer, standorte)), [planer, standorte]);",
      "  const alle = useMemo(() => db.tarife.map((t) => preisFuer(t, planer, standorte)), [db, planer, standorte]);"],
  ],
};

/* W66-PERF-499MA (19.12.2026): Stufen-Segmente in mandantenrechner.jsx auf eigene Zeile mit overflowX: auto, damit „Enterprise“ auf 390px nicht abgeschnitten wird. Kein Radius, keine Farbe. */
const NACHTRAG_W66_MANDANTENRECHNER = {
  datei: "src/ansichten/mandantenrechner.jsx",
  stellen: [[
    `        <div style={{ marginBottom: 24, maxWidth: "100%" }}>
          <Lab style={{ marginBottom: 9 }}>Stufe</Lab>
          <div style={{ maxWidth: "100%", overflowX: "auto" }}>
            <Seg value={stufeId} onChange={setStufeId}
              options={STUFEN.map((s) => ({ id: s.id, label: s.name }))} />
          </div>
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 10, lineHeight: 1.5 }}>
            {zahl(stufe.planerInklusive)} {stufe.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und
            {" "}{zahl(stufe.standorteInklusive)} Standort{stufe.standorteInklusive === 1 ? "" : "e"} beliebiger
            Größe sind enthalten.
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 26 }}>`,
    `        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 26 }}>
          <div>
            <Lab style={{ marginBottom: 9 }}>Stufe</Lab>
            <Seg value={stufeId} onChange={setStufeId}
              options={STUFEN.map((s) => ({ id: s.id, label: s.name }))} />
            <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 10, lineHeight: 1.5 }}>
              {zahl(stufe.planerInklusive)} {stufe.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und
              {" "}{zahl(stufe.standorteInklusive)} Standort{stufe.standorteInklusive === 1 ? "" : "e"} beliebiger
              Größe sind enthalten.
            </div>
          </div>`,
  ]],
};

/* Nachtrag Preisquelle in der Kundenverwaltung (Koordinator 03.12.: Vertragsversion nur lesend): eine Zeile mit der
   Preisversion des Monats und, falls schon ein Wechsel vereinbart ist, der vereinbarten Version. Kein Radius, keine Farbe. */
const NACHTRAG_DETAIL = {
  datei: "src/ansichten/betreiberdetail.jsx",
  stellen: [
    /* Nachtrag Review C-2 (P-7): der Nachlass trägt seine Art (Jahresvorauszahlung, Pilotrabatt, vereinbart) und zeigt Nachkommastellen (12,3 %). */
    ["import { preisversionFuer } from \"../../server/lib/preise.mjs\";\nimport { nachlassProzentText } from \"../preisgestaltung.js\";\n",
      "import { preisversionFuer } from \"../../server/lib/preise.mjs\";\n"],
    ["<span>{{ jahresvorauszahlung: \"Jahresvorauszahlung\", pilot: \"Pilotrabatt\" }[p.gestaltung.rabattArt] || \"Vereinbarter Nachlass\"}</span>\n"
      + "                  <span style={NUM}>−{nachlassProzentText(p.gestaltung.rabatt)}</span></div>)}",
      "<span>Vereinbarter Nachlass</span>\n                  <span style={NUM}>−{Math.round(p.gestaltung.rabatt * 100)} %</span></div>)}"],
    ["import { paketAnzeige, leistungenAnzeige } from \"../stufen.js\";\nimport { preisversionFuer } from \"../../server/lib/preise.mjs\";\n",
      "import { paketAnzeige, leistungenAnzeige } from \"../stufen.js\";\n"],
    ["                {/* Preisquelle (P-1, P-7): Version des Vertrags, nur lesbar — gewechselt wird nur über POST /api/preisversion. */}\n"
      + "                <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 14, ...NUM }}>Preisversion {p.preisversion}\n"
      + "                  {preisversionFuer(m) !== p.preisversion ? ` · vereinbart ${preisversionFuer(m)}, gilt ab dem Folgemonat` : \"\"}</div>\n"
      + "                <Lab style={{ marginBottom: 10 }}>Im Tarif enthalten</Lab>\n",
      "                <Lab style={{ marginBottom: 10 }}>Im Tarif enthalten</Lab>\n"],
  ],
};

/* Nachtrag W14 I-1 (Betreibermandanten): die Tarifauswahl kommt aus der Preisquelle (Stufen der Vertragsversion),
   nicht aus der db.tarife-Kopie. Nur Import und Datenquelle, kein Radius, keine Farbe.
   Nachtrag W12b (Review L4): liegt der gespeicherte Tarif nicht in der Preisversion, steht er als zusätzliche, gekennzeichnete
   (deaktivierte) Option vorn (stufen.js tarifAusserhalb) — kein stiller Sprung auf den ersten Tarif. Nur Import, eine Option und
   `s.tarif ?? ""`; kein Radius, keine Farbe, kein neuer Inline-Stil. Prüfung des Inhalts: pruefungen/preise-verdrahtung.test.js (L4). */
const NACHTRAG_MANDANTEN = {
  datei: "src/ansichten/betreibermandanten.jsx",
  stellen: [
    ["<Sel value={s.tarif ?? \"\"} onChange={(e) => akt.setzeTarif(s.id, e.target.value)} style={{ width: 152 }}>\n"
      + "                    {tarifAusserhalb(s.tarif, preisversionFuer(s)) && <option value={tarifAusserhalb(s.tarif, preisversionFuer(s)).id} disabled>\n"
      + "                      {tarifAusserhalb(s.tarif, preisversionFuer(s)).name}</option>}\n",
      "<Sel value={s.tarif} onChange={(e) => akt.setzeTarif(s.id, e.target.value)} style={{ width: 152 }}>\n"],
    ["import { MandantAnlegen } from \"../ansichten/mandantanlegen.jsx\";\nimport { stufenFuer, tarifAusserhalb } from \"../stufen.js\";\nimport { preisversionFuer } from \"../../server/lib/preise.mjs\";\n",
      "import { MandantAnlegen } from \"../ansichten/mandantanlegen.jsx\";\n"],
    ["{stufenFuer(preisversionFuer(s)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>",
      "{db.tarife.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>"],
  ],
};

/* Nachtrag W52-Review (d), Auftrag des Koordinators 04.12.2026: Betreiberhinweis „Recht zur Lohnfreigabe vergeben oder
   entzogen“ in der Betriebslage (selbststarts.jsx) — ein zusätzlicher Abschnitt nach dem Muster der auffälligen Herkünfte,
   ohne Radius, ohne Farbliteral, ohne neue Form. Die Rückrechnung entfernt genau diesen Abschnitt; danach muss der Text
   byte-gleich die Basis ergeben. Prüfung des Inhalts: pruefungen/s7-person-lohnfreigabe.test.js („(d) Vergabe und Entzug“). */
const NACHTRAG_W52_LAGE = {
  datei: "src/ansichten/selbststarts.jsx",
  stellen: [
    ["            {/* W52-Review (d): Betreiberhinweis — Vergabe und Entzug des Einzelrechts „Lohnfreigabe“ (nur mit Schalter belegt). */}\n            {(stand.lohnfreigabe || []).length > 0 && (\n              <div style={{ padding: \"0 var(--pad-x) 18px\" }}>\n                <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55, marginBottom: 10 }}>\n                  Recht zur Lohnfreigabe vergeben oder entzogen — bei Unklarheit mit dem Betrieb klären.\n                </div>\n                <div style={{ display: \"flex\", gap: 8, flexWrap: \"wrap\" }}>\n                  {stand.lohnfreigabe.slice(0, 8).map((z, i) => (\n                    <Pill key={i} size=\"sm\" tone={z.ausgang === \"erfolg\" ? \"warn\" : undefined}>\n                      {String(z.zeit || \"\").slice(0, 10)} · {String(z.zusatz || z.ausgang || \"\")}</Pill>))}\n                </div>\n              </div>)}\n", ""],
  ],
};

/* Nachtrag W55 (Betreiberentscheidung 04.12.2026 nach 09:00 Nr. 5): In „Selbststarts“ eine Karte mit dem Ablauf des
   Verwalterzugangs (/lage, verwalterablauf) und dem Hinweis ab 21 Tagen. Nur eingefügt: kein Radius, keine neue Farbe
   (nur die Tokens C.warn, C.lineSoft, C.dim). Rückwärts angewandt ergibt sich die Basis byte-gleich.
   Prüfung des Inhalts: pruefungen/w55-verwalter-90.test.js (V7). */
const NACHTRAG_W55 = {
  datei: "src/ansichten/selbststarts.jsx",
  stellen: [
    ["      {/* W55 (Betreiberentscheidung 04.12. Nr. 5): Ablauf des Verwalterzugangs; Hinweis ab 21 Tagen vor Ablauf. */}\n"
      + "      {stand && stand.verwalterablauf && !stand.verwalterablauf.fehler && ((va) => (\n"
      + "        <Card style={{ marginBottom: 20, padding: \"18px var(--pad-x)\", borderColor: va.stufe === \"warnung\" ? C.warn : C.lineSoft }}>\n"
      + "          <div style={{ display: \"flex\", alignItems: \"center\", gap: 9, flexWrap: \"wrap\", fontSize: 14 }}>\n"
      + "            <span>{!va.aktiv ? \"Verwalterschlüssel: keiner aktiv\"\n"
      + "              : va.laeuftAb ? `Verwalterschlüssel gültig bis ${va.laeuftAb.slice(0, 10)} (noch ${va.tageBisAblauf} Tage)`\n"
      + "                : \"Verwalterschlüssel unbefristet (vor der 90-Tage-Regel ausgestellt)\"}</span>\n"
      + "            {va.stufe === \"warnung\" && <Pill size=\"sm\" tone=\"warn\">Erneuerung fällig</Pill>}\n"
      + "          </div>\n"
      + "          {va.hinweis && <div style={{ fontSize: 13, color: C.dim, marginTop: 6 }}>{va.hinweis}</div>}\n"
      + "        </Card>))(stand.verwalterablauf)}\n", ""],
  ],
};

/* Nachtrag W71 Z11 (Koordinator 04.12.2026, E-8 „ein personengebundener Betreiberzugang“): In „Selbststarts“ eine Karte,
   nur wenn /lage mehr als einen aktiven Betreibercode meldet (betreibercodes). Nach dem Muster der W55-Karte: kein Radius,
   keine neue Farbe (nur C.warn, C.dim), keine neue Form. Rückwärts angewandt ergibt sich die Basis byte-gleich.
   Prüfung des Inhalts: pruefungen/w71-z11-betreibercodes.test.js. */
const NACHTRAG_W71 = {
  datei: "src/ansichten/selbststarts.jsx",
  stellen: [
    ["/* W71 Z11 (E-8: ein personengebundener Betreiberzugang): Karte nur, wenn /lage mehr als einen aktiven Betreibercode meldet. */\n"
      + "export function BetreibercodesHinweis({ lage }) {\n"
      + "  if (!lage || lage.stufe !== \"warnung\") return null;\n"
      + "  return (\n"
      + "    <Card style={{ marginBottom: 20, padding: \"18px var(--pad-x)\", borderColor: C.warn }}>\n"
      + "      <div style={{ display: \"flex\", alignItems: \"center\", gap: 9, flexWrap: \"wrap\", fontSize: 14 }}>\n"
      + "        <span>Mehr als ein Betreibercode aktiv</span>\n"
      + "        <Pill size=\"sm\" tone=\"warn\">{`${lage.aktiv} aktiv`}</Pill>\n"
      + "      </div>\n"
      + "      {lage.hinweis && <div style={{ fontSize: 13, color: C.dim, marginTop: 6 }}>{lage.hinweis}</div>}\n"
      + "    </Card>);\n"
      + "}\n\n", ""],
    ["      {stand && <BetreibercodesHinweis lage={stand.betreibercodes} />}\n", ""],
  ],
};

/* Nachtrag W72 (Auftrag des Koordinators 04.12.2026): Oberfläche der Betreiberfreigabe des Lohnfreigaberechts in „Selbststarts“ —
   nur der Import und die Einbindung der eigenen Karte (src/ansichten/lohnfreigabe-freigaben.jsx, dunkel: ohne Schalter 404,
   dann keine Karte). Kein Radius, keine Farbe, keine neue Form in selbststarts.jsx. Rückwärts angewandt ergibt sich die Basis
   byte-gleich. Prüfung des Inhalts: pruefungen/w72-freigabeansicht.test.js, Browser: e2e/dunkel-flaechen.spec.mjs (W72). */
const NACHTRAG_W72 = {
  datei: "src/ansichten/selbststarts.jsx",
  stellen: [
    ["import { LohnfreigabeFreigaben } from \"./lohnfreigabe-freigaben.jsx\";\n", ""],
    ["      {/* W72: Betreiberfreigabe des Lohnfreigaberechts (dunkel: ohne Schalter 404, dann keine Karte). */}\n"
      + "      <LohnfreigabeFreigaben />\n", ""],
  ],
};

/* Nachtrag W89 (Koordinator 04.12.2026, nach dem Opus-Review zu F2): In der Mandantenliste ersetzt ein schlichtes Formular
   für POST /api/tarifwechsel die Tarifauswahl, nur wenn die Betreibersicht den Tarifverlauf trägt (Schalter
   CENTRIC_TARIFWECHSEL_ZUSTIMMUNG an); ohne Schalter bleibt die Ansicht wie heute. Nur vorhandene Bausteine (Field, Inp, Sel, Btn,
   Pill), kein Radius, keine neue Farbe (nur C.danger), kein Übergang. Rückwärts angewandt ergibt sich der Stand vor W89 byte-gleich;
   danach greift NACHTRAG_MANDANTEN. Prüfung des Inhalts: pruefungen/w89-tarifwechsel-konsole.test.js. */
const NACHTRAG_W89 = {
  datei: "src/ansichten/betreibermandanten.jsx",
  stellen: [
    ["import { H1, Btn, KpiRow, Kpi, Card, Pill, Sel, Field, Inp } from \"../ui/bausteine.jsx\";\n",
      "import { H1, Btn, KpiRow, Kpi, Card, Pill, Sel } from \"../ui/bausteine.jsx\";\n"],
    ["import { AKTUELLE_PREISVERSION } from \"../../server/lib/preise.mjs\";\nimport { betriebstag } from \"../../server/lib/betriebszeit.mjs\";\nimport { CODEFELD } from \"../lib/eingabefelder.js\";\n",
      ""],
    ["/* W89 (F2, dunkel hinter CENTRIC_TARIFWECHSEL_ZUSTIMMUNG): Tarifwechsel über den eigenen Weg (POST /api/tarifwechsel) statt der\n   Tarifauswahl — nur wenn die Betreibersicht den Verlauf trägt (Schalter an). Vorhandene Bausteine, kein Radius, keine Farbe außer\n   C.*. Tarif aus der aktuellen Preisversion, Bezug auf die Zustimmung des Kunden, Wirkung nur ab dem Folgemonat (bis zwölf Monate\n   danach, Betriebstag Europe/Berlin wie der Server), frischer Code. Der Server prüft alles; jeder Code gilt einmal. */\nconst monatPlus = (monat, n) => {\n  const z = Number(monat.slice(0, 4)) * 12 + Number(monat.slice(5, 7)) - 1 + n;\n  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, \"0\")}`;\n};\nexport function TarifwechselFormular({ s, akt, offenVorgabe = false }) {\n  const laufend = betriebstag().slice(0, 7);\n  const monate = Array.from({ length: 13 }, (_, i) => monatPlus(laufend, i + 1));\n  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== s.tarif);\n  const [offen, setOffen] = useState(offenVorgabe);\n  const [zu, setZu] = useState(tarife[0] ? tarife[0].id : \"\");\n  const [zustimmung, setZustimmung] = useState(\"\");\n  const [ab, setAb] = useState(monate[0]);\n  const [code, setCode] = useState(\"\");\n  const [fehler, setFehler] = useState(null);\n  const [laeuft, setLaeuft] = useState(false);\n  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === \"string\" && e.ab > laufend);\n  const name = (stufenFuer(preisversionFuer(s)).find((t) => t.id === s.tarif) || { name: s.tarif || \"—\" }).name;\n  const senden = async () => {\n    setFehler(null); setLaeuft(true);\n    try {\n      await akt.tarifWechseln(s.id, { zu, zustimmung: zustimmung.trim(), ab, zweifaktor: code.trim() });\n      setOffen(false); setZustimmung(\"\");\n    } catch (e) { setFehler(e.message); } finally { setCode(\"\"); setLaeuft(false); }\n  };\n  if (!offen) return (<>\n    <Pill size=\"sm\">{vorgemerkt ? `${name} ab ${vorgemerkt.ab}` : name}</Pill>\n    <Btn size=\"sm\" disabled={!!vorgemerkt} onClick={() => setOffen(true)}>Tarif wechseln</Btn>\n  </>);\n  return (\n    <section aria-label={`Tarifwechsel ${s.name}`} style={{ flexBasis: \"100%\", display: \"grid\", gap: 12, maxWidth: 460 }}>\n      <Field label=\"Neuer Tarif\" hint={`Preisversion ${AKTUELLE_PREISVERSION}; vereinbart ist ${name}.`}>\n        <Sel value={zu} onChange={(e) => setZu(e.target.value)}>\n          {tarife.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel></Field>\n      <Field label=\"Bezug auf die Zustimmung des Kunden\" hint=\"Freitext oder Aktenzeichen, keine weiteren Personendaten (höchstens 120 Zeichen).\">\n        <Inp value={zustimmung} maxLength={120} onChange={(e) => setZustimmung(e.target.value)} /></Field>\n      <Field label=\"Wirkt ab\" hint=\"Frühestens ab dem Folgemonat, nie rückwirkend.\">\n        <Sel value={ab} onChange={(e) => setAb(e.target.value)}>\n          {monate.map((m) => <option key={m} value={m}>{m}</option>)}</Sel></Field>\n      <Field label=\"Code aus der Authenticator-App (zweiter Faktor)\" hint=\"Jeder Code gilt nur einmal.\">\n        <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder=\"6-stelliger Code\" /></Field>\n      {fehler && <div role=\"alert\" style={{ fontSize: 13.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}\n      <div style={{ display: \"flex\", gap: 10, justifyContent: \"flex-end\" }}>\n        <Btn kind=\"quiet\" disabled={laeuft} onClick={() => { setOffen(false); setFehler(null); setCode(\"\"); }}>Abbrechen</Btn>\n        <Btn kind=\"primary\" disabled={laeuft || !zu || !zustimmung.trim() || !code.trim()} onClick={senden}>Tarif wechseln</Btn>\n      </div>\n    </section>);\n}\n\n",
      ""],
    ["                  {/* W89 (F2, dunkel): trägt die Sicht den Tarifverlauf (Schalter an), ersetzt der eigene Weg die Tarifauswahl. */}\n                  {Array.isArray(s.tarifVerlauf) ? <TarifwechselFormular s={s} akt={akt} /> : <Sel value={s.tarif ?? \"\"}",
      "                  <Sel value={s.tarif ?? \"\"}"],
    ["{t.name}</option>)}</Sel>}\n",
      "{t.name}</option>)}</Sel>\n"],
  ],
};

/* Nachtrag Tariftext (Textabgleich 11.12.2026, Beschlusslage 03.12. P-1/P-5): der Hilfetext unter „Fester Monatspreis statt Tarifrechnung“
   nennt Grundgebühr, Zusatzplaner und Zusatzstandorte statt der abgeschafften Standortpreise und Mengenstaffel. Nur Text, kein Radius,
   keine Farbe. Rückwärts angewandt ergibt sich der vorherige Stand byte-gleich. */
const NACHTRAG_TARIFTEXT = {
  datei: "src/ansichten/preisgestaltung.jsx",
  stellen: [
    ["Ersetzt Grundgebühr, Zusatzplaner, Zusatzstandorte und Pakete. Der Tarifwert", "Ersetzt Standortpreise, Mengenstaffel und Pakete. Der Tarifwert"],
  ],
};

/* Nachtrag W38 (Inklusivpaket-Auswahl bei Enterprise-Tarif mit paketeInklusive > 0): nutzt bestehende Bausteine Field/Sel und
   C.lineSoft; keine neuen Farben, Radien, Schatten oder Übergänge. Rückwärts angewandt byte-gleich. */
const NACHTRAG_W38_INKLUSIV = {
  datei: "src/ansichten/preisgestaltung.jsx",
  stellen: [
    ["import { Card, CardHead, Lab, Field, Inp, Btn, Sel } from \"../ui/bausteine.jsx\";\n",
      "import { Card, CardHead, Lab, Field, Inp, Btn } from \"../ui/bausteine.jsx\";\n"],
    ["import { ROLLEN, ROLLEN_VORGABE } from \"../lib/rollen.js\";\nimport { preisversion, preisversionFuer, tarifVon, inklusivPaketVon } from \"../../server/lib/preise.mjs\";\nimport { paketVon } from \"../stufen.js\";\n",
      "import { ROLLEN, ROLLEN_VORGABE } from \"../lib/rollen.js\";\n"],
    ["  const sonder = !!g.sonderpreis;\n  const pv = preisversion(preisversionFuer(m));\n  const tarifInfo = tarifVon(pv, m && m.tarif);\n  const hatInklusiv = !!(tarifInfo && tarifInfo.paketeInklusive > 0);\n  const buchbarePakete = Array.isArray(m && m.pakete)\n    ? [...new Set(m.pakete.filter((id) => typeof id === \"string\" && id !== \"\" && id !== \"kern\"))]\n    : [];\n",
      "  const sonder = !!g.sonderpreis;\n"],
    ["\n          {/* ------------------------- Inklusivpaket -------------------- */}\n          {hatInklusiv && (\n            <div style={{ paddingTop: 16, borderTop: `1px solid ${C.lineSoft}` }}>\n              <Field label=\"Inklusivpaket (Enterprise)\"\n                hint={buchbarePakete.length > 0\n                  ? `Enthält ${tarifInfo.paketeInklusive} ${tarifInfo.paketeInklusive === 1 ? \"Branchenpaket\" : \"Branchenpakete\"} nach Wahl.`\n                  : \"Derzeit sind keine zusätzlichen Branchenpakete gebucht.\"}>\n                <Sel value={inklusivPaketVon(m) || \"\"}\n                  onChange={(e) => akt.setzeGestaltung(m.id, \"inklusivPaket\", e.target.value || null)}>\n                  <option value=\"\">Automatisch (teuerstes berechenbares Paket)</option>\n                  {buchbarePakete.map((id) => (\n                    <option key={id} value={id}>{paketVon(id)?.name || id}</option>))}\n                </Sel></Field>\n            </div>)}\n",
      ""],
  ],
};

/* Nachtrag W9-B (Rollennamen-Eingabe): `.trim()` erst auf onBlur statt während onChange, damit mehrteilige Rollenbezeichnungen
   mit Leerzeichen tippbar sind. Keine Änderung an Radius, Farbe, Inline-Stil oder Übergängen. Rückwärts angewandt byte-gleich. */
const NACHTRAG_ROLLENNAMEN = {
  datei: "src/ansichten/preisgestaltung.jsx",
  stellen: [
    [
      "                onChange={(e) => {\n" +
      "                  const wert = e.target.value;\n" +
      "                  const alt = { ...(m.rollennamen || {}) };\n" +
      "                  if (wert.trim()) alt[r.id] = wert; else delete alt[r.id];\n" +
      "                  akt.setzeMandantFeld(m.id, \"rollennamen\", alt);\n" +
      "                }}\n" +
      "                onBlur={(e) => {\n" +
      "                  const roh = e.target.value;\n" +
      "                  const wert = roh.trim();\n" +
      "                  if (wert === roh) return;\n" +
      "                  const alt = { ...(m.rollennamen || {}) };\n" +
      "                  if (wert) alt[r.id] = wert; else delete alt[r.id];\n" +
      "                  akt.setzeMandantFeld(m.id, \"rollennamen\", alt);\n" +
      "                }} /></Field>))}",
      "                onChange={(e) => {\n" +
      "                  const wert = e.target.value.trim();\n" +
      "                  const alt = { ...(m.rollennamen || {}) };\n" +
      "                  if (wert) alt[r.id] = wert; else delete alt[r.id];\n" +
      "                  akt.setzeMandantFeld(m.id, \"rollennamen\", alt);\n" +
      "                }} /></Field>))}",
    ],
  ],
};

/* Nachtrag Konsolendurchgang 13.12.: Anlagedialog ohne Zugangsversprechen, Zugangsdatei mit echten Zeilenumbrüchen, lange
   Namen und Adressen in „Selbststarts“ umbrechen (390 px). Nur Text, overflowWrap und umbrechende Zeilen der Anlage (390 px), kein Radius, keine Farbe. */
const NACHTRAG_KONSOLE_1213 = [
  { datei: "src/ansichten/mandantanlegen.jsx", stellen: [
    ["hint=\"Nur als Kontakt gespeichert; es wird nichts versendet.\"", "hint=\"Diese Person richtet alles Weitere selbst ein.\""],
    ["f.kontakt ? `Kontakt: ${f.kontakt}` : \"Ohne Kontakt-E-Mail — bitte nachtragen\",\n              \"Keine Zugangscodes. Betriebe mit Zugängen entstehen unter „Neuer Mandant“.\",",
      "f.kontakt ? `Hauptzugang an ${f.kontakt}` : \"Hauptzugang ohne E-Mail — bitte nachtragen\","],
    [">Mandant anlegen</Btn>", ">Anlegen und Zugang erzeugen</Btn>"],
    ["<div style={{ display: \"grid\", gridTemplateColumns: \"repeat(auto-fit,minmax(140px,1fr))\", gap: 12, alignItems: \"end\" }}>",
      "<div style={{ display: \"grid\", gridTemplateColumns: \"2fr 1fr 1fr auto\", gap: 12, alignItems: \"end\" }}>"],
    ["<div key={i} style={{ display: \"flex\", flexWrap: \"wrap\", gap: 11,\n                alignItems: \"center\", marginBottom: 10 }}>",
      "<div key={i} style={{ display: \"grid\", gridTemplateColumns: \"2fr 90px 130px auto auto auto\", gap: 11,\n                alignItems: \"center\", marginBottom: 10 }}>"],
    ["<Inp value={q.name} placeholder=\"Bezeichnung\" style={{ flex: \"1 1 200px\", width: \"auto\" }}\n",
      "<Inp value={q.name} placeholder=\"Bezeichnung\"\n"],
    ["<Inp value={q.kurz} maxLength={4} placeholder=\"Kürzel\" style={{ width: 90 }}\n",
      "<Inp value={q.kurz} maxLength={4} placeholder=\"Kürzel\"\n"],
    ["<Sel value={q.gueltigMonate === null ? \"\" : q.gueltigMonate} style={{ width: 140 }}\n",
      "<Sel value={q.gueltigMonate === null ? \"\" : q.gueltigMonate}\n"],
    ["<div style={{ flexBasis: \"100%\", marginTop: -4, marginBottom: 4,\n                  display: \"flex\", flexWrap: \"wrap\", gap: 8 }}>",
      "<div style={{ gridColumn: \"1 / -1\", marginTop: -4, marginBottom: 4,\n                  display: \"grid\", gridTemplateColumns: \"1fr 190px 190px\", gap: 8 }}>"],
    ["style={{ fontSize: 12.5, flex: \"1 1 220px\", width: \"auto\" }} />",
      "style={{ fontSize: 12.5 }} />"],
    ["<Sel value={q.ebene || \"betrieb\"} style={{ fontSize: 12.5, width: 190, maxWidth: \"100%\" }}",
      "<Sel value={q.ebene || \"betrieb\"} style={{ fontSize: 12.5 }}"],
    ["<Sel value={q.bezug || \"person\"} style={{ fontSize: 12.5, width: 190, maxWidth: \"100%\" }}",
      "<Sel value={q.bezug || \"person\"} style={{ fontSize: 12.5 }}"],
  ] },
  { datei: "src/ansichten/mandantneuanlegen.jsx", stellen: [["].join(\"\\n\");", "].join(\"\\\\n\");"]] },
  { datei: "src/ansichten/selbststarts.jsx", stellen: [
    ["fontWeight: 620, overflowWrap: \"anywhere\" }}>{s.name}", "fontWeight: 620 }}>{s.name}"],
    ["fontWeight: 550, overflowWrap: \"anywhere\" }}", "fontWeight: 550 }}"],
  ] },
];

/* WP-19.R (13.12.2026): Branchenempfehlung Rettungsdienst wie der Server (branchen.mjs: Paket „pflege“); nur eine Zeichenkette. */
const NACHTRAG_RETTUNG = { datei: "src/ansichten/pakete.jsx", stellen: [['rettung: ["pflege"],', 'rettung: ["klinik"],']] };
/* BE-12 (24.12.2026): Branchenempfehlung für die 4 neuen aktiven Z3-Pakete (logistik, ambulante_pflege, werk_objektschutz, komplexe_wechselschicht); kein Stil, kein Radius, keine Farbe. */
const NACHTRAG_BE12_PAKETE = {
  datei: "src/ansichten/pakete.jsx",
  stellen: [[
    '  produktion: ["industrie"], logistik: ["logistik"], rettung: ["pflege"],\n'
    + '  ambulante_pflege: ["ambulante_pflege"], werk_objektschutz: ["werk_objektschutz"],\n'
    + '  komplexe_wechselschicht: ["komplexe_wechselschicht"],\n',
    '  produktion: ["industrie"], logistik: ["industrie"], rettung: ["pflege"],\n',
  ]],
};

/* W37-INKLUSIV-GUARD-UND-PAKETE-NETTO (19.12.2026): tarifangepasster monatlicher Paketaufpreis (inkl.
   Enterprise-Freiplatzabzug) und konkreter Inklusivpaket-Hinweis in pakete.jsx. Nur Logik und Text, kein Stil,
   kein Radius, keine Farbe, kein Übergang. Rückwärts angewandt ergibt sich byte-gleich der Vorzustand vor W36. */
const NACHTRAG_W37_PAKETE = {
  datei: "src/ansichten/pakete.jsx",
  stellen: [
    [
      'import { mandantPaketkosten, folgemonatsanfang, paketTag } from "../paketlogik.js";\n'
      + 'import { paketKuendigung, paketGekuendigtZum } from "../../server/lib/paketstand.mjs";\n'
      + 'import { preisversion, preisversionImMonat, tarifImMonat, tarifVon } from "../../server/lib/preise.mjs";\n',
      'import { mandantPaketkosten, folgemonatsanfang, paketTag, paketAufpreisSumme } from "../paketlogik.js";\n'
      + 'import { paketKuendigung, paketGekuendigtZum } from "../../server/lib/paketstand.mjs";\n',
    ],
    [
      "  const m = db.mandanten.find((x) => x.id === gewaehlt);\n"
      + "  const monat = m ? paketTag().slice(0, 7) : null;\n"
      + "  const tarif = m && monat ? tarifVon(preisversion(preisversionImMonat(m, monat)), tarifImMonat(m, monat)) : null;\n"
      + "  const tarifInklusive = tarif ? tarif.paketeInklusive || 0 : 0;\n"
      + "  const kosten = m ? mandantPaketkosten(m, tarifInklusive) : null;\n",
      "  const m = db.mandanten.find((x) => x.id === gewaehlt);\n",
    ],
    [
      "                {eur0(kosten.summe)}\n"
      + "              </div>\n"
      + "              <div style={{ fontSize: 12.5, color: C.dim, marginTop: 8, lineHeight: 1.55 }}>\n"
      + "                Zusätzlich zur Grundgebühr und den Zugängen. Neue Buchungen werden ab dem Folgemonat\n"
      + "                monatlich berechnet; Kündigungen wirken zum Monatsende. Im Pilotbetrieb und für noch\n"
      + "                nicht regulär freigegebene Pakete werden keine Gebühren berechnet.\n"
      + "                {tarifInklusive > 0 && (kosten.frei.length\n"
      + '                  ? ` Im Tarif ${tarif.name} inklusive (bereits abgezogen): ${kosten.frei.map((x) => x.name).join(", ")}.`\n'
      + "                  : ` Im Tarif ${tarif.name} ${tarifInklusive === 1\n"
      + '                    ? "ist ein Branchenpaket inklusive (wird direkt abgezogen)."\n'
      + '                    : `sind ${tarifInklusive} Branchenpakete inklusive (werden direkt abgezogen).`}`)}\n',
      "                {eur0(paketAufpreisSumme(m))}\n"
      + "              </div>\n"
      + "              <div style={{ fontSize: 12.5, color: C.dim, marginTop: 8, lineHeight: 1.55 }}>\n"
      + "                Zusätzlich zur Grundgebühr und den Zugängen. Neue Buchungen werden ab dem Folgemonat\n"
      + "                monatlich berechnet; Kündigungen wirken zum Monatsende. Im Pilotbetrieb und für noch\n"
      + "                nicht regulär freigegebene Pakete werden keine Gebühren berechnet.\n"
      + '                {m.tarif === "enterprise" && " Im Tarif Enterprise ist ein Branchenpaket inklusive (Summe oben vor Freiplatzabzug)."}\n',
    ],
  ],
};

/* W36-KUNDEN-UX-FIX (19.12.2026): Planer-Zugänge-Umlaut in mandantanlegen.jsx/mandantenrechner.jsx
   sowie eindeutiger Kundentext (statt „unter Zustand 5“) + Enterprise-Inklusivpaket-Hinweis in pakete.jsx.
   Nur Text, kein Stil, kein Radius, keine Farbe, kein Übergang. Rückwärts angewandt ergibt sich byte-gleich
   der Vorzustand vor den übrigen Nachträgen. Prüfung: pruefungen/w36-kunden-ux-fix.test.js. */
/* S24-28 (20.12.2026): Alttext in mandantanlegen.jsx auf Preisversion 2026-12-19 korrigiert
   (100/200/500 MA, 1/2/4 St., 1. BL kostenlos, Sub-Planer mit Planungsrecht zählen). Nur Text, 0 Farb-/Formliterale. */
const NACHTRAG_FC_P2_FB211 = [
  {
    datei: "src/ansichten/mandantanlegen.jsx",
    stellen: [[
      '                Der erste Betriebsleiter ist kostenlos und zählt nicht zur Großkundenschwelle; weitere Betriebsleiter und\n'
      + '                Sub-Planer mit eigenen Planungsrechten zählen als Planer-Zugang (jede natürliche Person nur einmal).\n'
      + '                Sub-Planer ohne eigene Planungsrechte, Beschäftigte ohne Planungsrecht und Betriebsrat bleiben kostenlos (0 €).\n'
      + '                15 gezählte Planer + erster Betriebsleiter = Standardangebot; ab 16 gezählten Planern = individuelles Angebot.',
      '                Der erste Betriebsleiter ist kostenlos; weitere Betriebsleiter und Sub-Planer mit Planungsrecht zählen als Planer-Zugang,\n'
      + '                Sub-Planer ohne Planungsrecht und Betriebsrat zählen nicht mit (0 €).',
    ]],
  },
  {
    datei: "src/ansichten/betreibermandanten.jsx",
    stellen: [
      [
        '/* Preis-Kurzhinweis je Rollenkarte nach der tatsächlichen Preisversion des Mandanten\n'
        + '   (ab 2026-12-19: 1. BL kostenlos und nicht gegen die 15/16-Großkundenschwelle,\n'
        + '   weitere BL und Sub-Planer mit eigenen Planungsrechten zählen als Planer; Altversionen bleiben „kostenfrei“). */\n'
        + 'export function rollenPreisHinweis(rolleId, s) {\n'
        + '  const preis = (s && s.preis) || {};\n'
        + '  const pz = preis.planerZaehlung;\n'
        + '  const freiBL = pz ? pz.kostenloseBetriebsleiter : (Number(preis.stufe && preis.stufe.kostenloseBetriebsleiter) || 0);\n'
        + '  if (rolleId === "planer") {\n'
        + '    return preis.zusatzPlaner > 0 ? `${preis.zusatzPlaner} zusätzlich` : "im Kontingent";\n'
        + '  }\n'
        + '  if (freiBL <= 0) return "kostenfrei";\n'
        + '  if (rolleId === "leitung") {\n'
        + '    const bl = pz ? pz.betriebsleiter : ((s && s.zugaenge && s.zugaenge.leitung) || 0);\n'
        + '    const blZaehlt = Math.max(0, bl - freiBL);\n'
        + '    return blZaehlt > 0 ? `${freiBL} frei, ${blZaehlt} als Planer` : "1. kostenlos, ab 2. Planer";\n'
        + '  }\n'
        + '  if (rolleId === "subplaner") {\n'
        + '    const mitRecht = pz ? pz.subplaner : 0;\n'
        + '    const ohneRecht = pz ? pz.subplanerOhneRecht : 0;\n'
        + '    if (mitRecht > 0 && ohneRecht > 0) return `${mitRecht} als Planer, ${ohneRecht} frei`;\n'
        + '    if (mitRecht > 0) return "als Planer gezählt";\n'
        + '    if (ohneRecht > 0) return "ohne Planungsrecht frei";\n'
        + '    return "mit Planungsrecht gezählt";\n'
        + '  }\n'
        + '  if (rolleId === "mitarbeiter") return "zählt zur Tarifstufe";\n'
        + '  return "kostenfrei";\n'
        + '}\n\n'
        + 'export function BetreiberMandanten({ db, akt, oeffne }) {',
        'export function BetreiberMandanten({ db, akt, oeffne }) {',
      ],
      [
        '                {ROLLEN.filter((r) => !r.extern).map((r) => {\n'
        + '                  const z = s.zugaenge[r.id] || 0;\n'
        + '                  return (',
        '                {ROLLEN.filter((r) => !r.extern).map((r) => {\n'
        + '                  const z = s.zugaenge[r.id] || 0;\n'
        + '                  const planerZeile = r.id === "planer";\n'
        + '                  return (',
      ],
      [
        '                        <span style={{ fontSize: 11, color: C.dimmer, ...NUM }}>\n'
        + '                          {rollenPreisHinweis(r.id, s)}</span>',
        '                        <span style={{ fontSize: 11, color: C.dimmer, ...NUM }}>\n'
        + '                          {planerZeile\n'
        + '                            ? (s.preis.zusatzPlaner > 0 ? `${s.preis.zusatzPlaner} zusätzlich` : "im Kontingent")\n'
        + '                            : "kostenfrei"}</span>',
      ],
    ],
  },
];
/* SURGE-W85 (BE-02 2026-12-24): Textaktualisierung in mandantanlegen.jsx (50/150/300/500 MA, Individual). Nur Text, 0 Farb-/Formliterale. */
/* SURGE-W84 (Corporate 3. Inklusivpaket): dynamischer Tarifname & „3. unabhängiger Platz“ in preisgestaltung.jsx. Nur Text, 0 Farb-/Formliterale. */
/* PROD-06 (BE-02-Alias-Schutz & Specialized-Anrechnung): Nur Logik/Text in preisgestaltung.jsx, 0 Farb-/Form-/Inline-Literale. */
const NACHTRAG_PROD06_PREISGESTALTUNG = {
  datei: "src/ansichten/preisgestaltung.jsx",
  stellen: [
    [
      "  folgemonatsanfang,\n  kanonischesPaket,\n  paketBuchbar,",
      "  folgemonatsanfang,\n  paketBuchbar,",
    ],
    [
      "  const paketPreis = (id) => (Object.hasOwn(pv.pakete, id) ? pv.pakete[id] : pv.pakete[kanonischesPaket(id)]);\n  const gebuchtePakete = (() => {\n    const aus = [];\n    const gesehen = new Set();\n    for (const roh of (Array.isArray(m && m.pakete) ? m.pakete : [])) {\n      if (typeof roh !== \"string\" || roh === \"\" || roh === \"kern\") continue;\n      const kId = kanonischesPaket(roh);\n      const zielId = Object.hasOwn(pv.pakete, kId) ? kId : (Object.hasOwn(pv.pakete, roh) ? roh : \"\");\n      if (!zielId || gesehen.has(kId) || paketGekuendigtZum(m, roh, wirksamAb)) continue;\n      gesehen.add(kId);\n      aus.push(zielId);\n    }\n    return aus;\n  })();",
      "  const gebuchtePakete = Array.isArray(m && m.pakete)\n    ? [...new Set(m.pakete.filter((id) => typeof id === \"string\" && id !== \"\" && id !== \"kern\" && Object.hasOwn(pv.pakete, id) && !paketGekuendigtZum(m, id, wirksamAb)))]\n    : [];",
    ],
    [
      "    return abrechnungsGrund(m, id, wirksamAb, paketPreis(id)) !== null;\n  };\n  const gespeicherteAuswahl = inklusivPaketeVon(m);\n  const wahlAktiv = Array.isArray(gespeicherteAuswahl)\n    ? [...new Set(gespeicherteAuswahl.map((id) => kanonischesPaket(id)))].slice(0, maxInkl)\n    : [];",
      "    return abrechnungsGrund(m, id, wirksamAb, pv.pakete[id]) !== null;\n  };\n  const gespeicherteAuswahl = inklusivPaketeVon(m);\n  const wahlAktiv = Array.isArray(gespeicherteAuswahl) ? gespeicherteAuswahl.slice(0, maxInkl) : [];",
    ],
    [
      "                              : ` (${eur(paketPreis(id))})`;",
      "                              : ` (${eur(pv.pakete[id])})`;",
    ],
    [
      "                    <span style={{ color: C.dimmer }}>\n                      {auswahlIst.posten.some((x) => x.status === \"angerechnet\") ? \"Inklusive / Anrechnung\" : \"Inklusive (0,00 €)\"}\n                    </span>\n                    <span style={{ color: C.ok, fontWeight: 550 }}>\n                      {auswahlIst.inklusive.length > 0\n                        ? auswahlIst.inklusive.map((id) => {\n                            const posten = auswahlIst.posten.find((x) => x.id === id);\n                            const art = auswahlIst.gewuenscht.includes(id) ? \"manuell\" : \"automatisch\";\n                            return posten && posten.status === \"angerechnet\" && typeof posten.anrechnung === \"number\"\n                              ? `${paketName(id)} (${eur(posten.anrechnung)} angerechnet, ${art})`\n                              : `${paketName(id)} (${art})`;\n                          }).join(\", \")\n                        : \"—\"}\n                    </span>\n                  </div>\n                  <div style={{ display: \"flex\", justifyContent: \"space-between\", gap: 10, flexWrap: \"wrap\" }}>\n                    <span style={{ color: C.dimmer }}>Berechnet</span>\n                    <span style={{ color: C.dim, ...NUM }}>\n                      {(() => {\n                        const angerechnete = auswahlIst.posten\n                          .filter((x) => x.status === \"angerechnet\" && x.betrag > 0)\n                          .map((x) => `${paketName(x.id)} (${eur(x.betrag)} Restbetrag)`);\n                        const vollBerechnet = auswahlIst.berechnet.map((id) => `${paketName(id)} (${eur(paketPreis(id))})`);\n                        const teile = [...angerechnete, ...vollBerechnet];\n                        return teile.length > 0 ? teile.join(\", \") : \"0,00 € (keine weiteren Pakete)\";\n                      })()}\n                    </span>",
      "                    <span style={{ color: C.dimmer }}>Inklusive (0,00 €)</span>\n                    <span style={{ color: C.ok, fontWeight: 550 }}>\n                      {auswahlIst.inklusive.length > 0\n                        ? auswahlIst.inklusive.map((id) => `${paketName(id)} (${auswahlIst.gewuenscht.includes(id) ? \"manuell\" : \"automatisch\"})`).join(\", \")\n                        : \"—\"}\n                    </span>\n                  </div>\n                  <div style={{ display: \"flex\", justifyContent: \"space-between\", gap: 10, flexWrap: \"wrap\" }}>\n                    <span style={{ color: C.dimmer }}>Berechnet</span>\n                    <span style={{ color: C.dim, ...NUM }}>\n                      {auswahlIst.berechnet.length > 0\n                        ? auswahlIst.berechnet.map((id) => `${paketName(id)} (${eur(pv.pakete[id])})`).join(\", \")\n                        : \"0,00 € (keine weiteren Pakete)\"}\n                    </span>",
    ],
  ],
};
const NACHTRAG_SURGE_W84_PREISGESTALTUNG = {
  datei: "src/ansichten/preisgestaltung.jsx",
  stellen: [
    [
      '                  {maxInkl === 1\n'
      + '                    ? `Inklusivpaket (${(tarifInfo && tarifInfo.name) || "Enterprise"})`\n'
      + '                    : `Inklusivpakete (${(tarifInfo && tarifInfo.name) || "Enterprise"} · ${maxInkl} Plätze)`}',
      '                  {maxInkl === 1 ? "Inklusivpaket (Enterprise)" : `Inklusivpakete (Enterprise · ${maxInkl} Plätze)`}',
    ],
    [
      '                    hint={idx === 0 && maxInkl > 1\n'
      + '                      ? "Vorrangiger Inklusivplatz"\n'
      + '                      : (maxInkl > 1 ? (idx === 1 ? "Zweiter unabhängiger Platz" : `${idx + 1}. unabhängiger Platz`) : undefined)}>',
      '                    hint={idx === 0 && maxInkl > 1 ? "Vorrangiger Inklusivplatz" : (maxInkl > 1 ? "Zweiter unabhängiger Platz" : undefined)}>',
    ],
  ],
};
const NACHTRAG_SURGE_W85_ANLEGEN = {
  datei: "src/ansichten/mandantanlegen.jsx",
  stellen: [
    [
      'import { AKTUELLE_PREISVERSION, testbetriebRegeln } from "../../server/lib/preise.mjs";',
      'import { testbetriebRegeln } from "../../server/lib/preise.mjs";',
    ],
    [
      '                {tarif.id === "individual"\n'
      + '                  ? `Individuelles Angebot nach Bedarf (über 500 MA oder ab 16 gezählten Planern) nach Preisversion ${AKTUELLE_PREISVERSION}`\n'
      + '                  : `Enthält ${zahl(tarif.planerInklusive)} ${tarif.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und ${zahl(tarif.standorteInklusive)} Standort${tarif.standorteInklusive === 1 ? "" : "e"} nach Preisversion ${AKTUELLE_PREISVERSION}`}\n'
      + '                {" "}(Basis bis 50 MA / 1 St., Business bis 150 MA / 2 St., Enterprise bis 300 MA / 4 St., Corporate bis 500 MA / 6 St., Individual nach Angebot).',
      '                Enthält {zahl(tarif.planerInklusive)} {tarif.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und\n'
      + '                {" "}{zahl(tarif.standorteInklusive)} Standort{tarif.standorteInklusive === 1 ? "" : "e"} nach Preisversion 2026-12-19\n'
      + '                (Basis bis 100 MA / 1 St., Business bis 200 MA / max. 100 je St. bei 2 St., Enterprise bis 500 MA / 4 St.).',
    ],
  ],
};
const NACHTRAG_S24_28_ANLEGEN = {
  datei: "src/ansichten/mandantanlegen.jsx",
  stellen: [[
    '                {" "}{zahl(tarif.standorteInklusive)} Standort{tarif.standorteInklusive === 1 ? "" : "e"} nach Preisversion 2026-12-19\n'
    + '                (Basis bis 100 MA / 1 St., Business bis 200 MA / max. 100 je St. bei 2 St., Enterprise bis 500 MA / 4 St.).\n'
    + '                Der erste Betriebsleiter ist kostenlos; weitere Betriebsleiter und Sub-Planer mit Planungsrecht zählen als Planer-Zugang,\n'
    + '                Sub-Planer ohne Planungsrecht und Betriebsrat zählen nicht mit (0 €).',
    '                {" "}{zahl(tarif.standorteInklusive)} Standort{tarif.standorteInklusive === 1 ? "" : "e"} beliebiger Größe.\n'
    + '                Mitarbeiter, Sub-Planer, Betriebsrat und Organisationsleitung sind unbegrenzt und kostenfrei —\n'
    + '                die Zahl der Beschäftigten ändert diesen Preis nicht.',
  ]],
};
const NACHTRAG_W36_ANLEGEN = {
  datei: "src/ansichten/mandantanlegen.jsx",
  stellen: [[
    'Enthält {zahl(tarif.planerInklusive)} {tarif.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und',
    'Enthält {zahl(tarif.planerInklusive)} Planer-Zugang{tarif.planerInklusive === 1 ? "" : "e"} und',
  ]],
};
const NACHTRAG_W36_RECHNER = {
  datei: "src/ansichten/mandantenrechner.jsx",
  stellen: [[
    '{zahl(stufe.planerInklusive)} {stufe.planerInklusive === 1 ? "Planer-Zugang" : "Planer-Zugänge"} und',
    '{zahl(stufe.planerInklusive)} Planer-Zugang{stufe.planerInklusive === 1 ? "" : "e"} und',
  ]],
};
const NACHTRAG_W36_PAKETE = {
  datei: "src/ansichten/pakete.jsx",
  stellen: [
    [
      "                Zusätzlich zur Grundgebühr und den Zugängen. Neue Buchungen werden ab dem Folgemonat\n"
      + "                monatlich berechnet; Kündigungen wirken zum Monatsende. Im Pilotbetrieb und für noch\n"
      + "                nicht regulär freigegebene Pakete werden keine Gebühren berechnet.\n"
      + '                {m.tarif === "enterprise" && " Im Tarif Enterprise ist ein Branchenpaket inklusive (Summe oben vor Freiplatzabzug)."}\n',
      "                Zusätzlich zur Grundgebühr und den Zugängen. Neue Buchungen werden ab dem Folgemonat\n"
      + "                monatlich berechnet; Kündigungen wirken zum Monatsende. Im Pilotbetrieb und unter\n"
      + "                Zustand 5 werden Pakete nie berechnet.\n",
    ],
    [
      "                    berechnet“ mit nutzbaren und noch nicht nutzbaren Funktionen; im Pilot darf der\n"
      + "                    Betreiber auch noch nicht regulär freigegebene Pakete zubuchen.\n",
      "                    berechnet“ mit nutzbaren und noch nicht nutzbaren Funktionen; im Pilot darf der\n"
      + "                    Betreiber Pakete auch unter Zustand 5 zubuchen.\n",
    ],
  ],
};

/* W33-PAKETE-BILLING-UX (19.12.2026): Abrechnungstext korrigiert, Pilot-Hinweis unter Zustand 5 sowie
   Monatsende-Kündigung/Rücknahme in pakete.jsx. Nur Logik, Text und bestehende Bausteine (Btn), kein Radius,
   keine neue Farbe (nur C.dim), kein Übergang. Rückwärts angewandt ergibt sich die Basis byte-gleich.
   Prüfung des Inhalts: pruefungen/w33-pakete-ux-konsistenz.test.js. */
const NACHTRAG_W33_PAKETE = {
  datei: "src/ansichten/pakete.jsx",
  stellen: [
    ["import { mandantPaketkosten, folgemonatsanfang, paketTag, paketAufpreisSumme } from \"../paketlogik.js\";\n"
      + "import { paketKuendigung, paketGekuendigtZum } from \"../../server/lib/paketstand.mjs\";\n",
      "import { mandantPaketkosten, folgemonatsanfang, paketTag, paketAufpreisSumme } from \"../paketlogik.js\";\n"],
    ["              const empfohlen = nutzbar && paketeFuerBranche(m.branche).includes(p.id);\n"
      + "              const kuendigung = !p.pflicht && an ? paketKuendigung(m, p.id) : null;\n"
      + "              const kuendigungRuecknehmbar = !!kuendigung && !paketGekuendigtZum(m, p.id, paketTag());\n",
      "              const empfohlen = nutzbar && paketeFuerBranche(m.branche).includes(p.id);\n"],
    ["                        : <div style={{ fontSize: 13, color: C.dim }}>im Grundpreis</div>}\n"
      + "                      {!p.pflicht && nutzbar && pilot && an && (\n"
      + "                        <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>\n"
      + "                          Pilot – freigeschaltet, nicht berechnet.\n"
      + "                        </div>)}\n",
      "                        : <div style={{ fontSize: 13, color: C.dim }}>im Grundpreis</div>}\n"],
    ["                      {!p.pflicht && (nutzbar || an || pilot) && (\n"
      + "                        <div style={{ marginTop: 12 }}>\n"
      + "                          <Schalter an={an} label={`Paket ${p.name}`}\n"
      + "                            onChange={() => akt.setzePaket(m.id, p.id, !an)} />\n"
      + "                        </div>)}\n"
      + "                      {!p.pflicht && an && nutzbar && !kuendigung && (\n"
      + "                        <div style={{ marginTop: 10 }}>\n"
      + "                          <Btn size=\"sm\" kind=\"quiet\" onClick={() => akt.paketKuendigenZumMonatsende(m.id, p.id)}>\n"
      + "                            Zum Monatsende kündigen\n"
      + "                          </Btn>\n"
      + "                        </div>)}\n"
      + "                      {kuendigung && (\n"
      + "                        <div style={{ marginTop: 10, fontSize: 12.5, color: C.dim }}>\n"
      + "                          gekündigt zum {kuendigung.zum} (aktiv bis {kuendigung.bis})\n"
      + "                          {kuendigungRuecknehmbar && (\n"
      + "                            <div style={{ marginTop: 6 }}>\n"
      + "                              <Btn size=\"sm\" kind=\"quiet\" onClick={() => akt.paketKuendigungZuruecknehmen(m.id, p.id)}>\n"
      + "                                Kündigung zurücknehmen\n"
      + "                              </Btn>\n"
      + "                            </div>)}\n"
      + "                        </div>)}\n",
      "                      {!p.pflicht && (nutzbar || an || pilot) && (\n"
      + "                        <div style={{ marginTop: 12 }}>\n"
      + "                          <Schalter an={an} label={`Paket ${p.name}`}\n"
      + "                            onChange={() => akt.setzePaket(m.id, p.id, !an)} />\n"
      + "                        </div>)}\n"],
    ["                Zusätzlich zur Grundgebühr und den Zugängen. Neue Buchungen werden ab dem Folgemonat\n"
      + "                monatlich berechnet; Kündigungen wirken zum Monatsende. Im Pilotbetrieb und unter\n"
      + "                Zustand 5 werden Pakete nie berechnet.\n",
      "                Zusätzlich zur Grundgebühr und den Zugängen. Pakete lassen sich jederzeit zu- und\n"
      + "                abschalten — abgerechnet wird tagesgenau. Pakete unter Zustand 5 werden nie berechnet.\n"],
  ],
};

/* Nachtrag W14 (Stabilisierung 14.12.2026): Löschen aus „Selbststarts“ erst nach der Vorschau des Servers und mit der darin
   verlangten Eingabe (src/lib/raumloeschfrage.js). Nur Ablauf und Text, kein Radius, keine Farbe.
   Prüfung des Inhalts: pruefungen/w14-loeschvorschau.test.js und betreiber-stoerungen.test.js. */
const NACHTRAG_W14 = { datei: "src/ansichten/selbststarts.jsx", stellen: [
  ['import { loeschFrage } from "../lib/raumloeschfrage.js";\n', ""],
  ["  /* Einen Testbetrieb endgültig löschen — Bestand, Monate, Sicherungen,\n     Zugangscodes, Sitzungen und der Vermerk in dieser Liste. Bis hierher\n     gab es dafür keinen Knopf: Selbststarts sind keine Mandanten der\n     Konsole, und nur für die gab es einen. Erst die Vorschau des Servers,\n     dann die Eingabe, die sie verlangt (W14) — ein Selbststart, der\n     inzwischen Kunde ist, erscheint dort als Kundenraum. */\n  const raumLoeschen = async (s) => {\n    setLoescht(s.raum); setFehler(null); setHinweis(null);\n    try {\n      const v = await SP.raumLoeschVorschau(s.raum);\n      const eingabe = window.prompt(loeschFrage(v, s.name));\n      if (eingabe === null) return;\n      if (eingabe.trim() !== v.bestaetigung) { setFehler(\"Löschung abgebrochen — die Eingabe stimmte nicht.\"); return; }\n      const r = await SP.raumLoeschen(s.raum, v.bestaetigung, v.stand);\n      setHinweis(`Datenraum „${s.raum}\" gelöscht (${r.geloescht} Einträge).`);\n      await laden();\n    } catch (e) { await laden(); setFehler(e.message); }\n    finally { setLoescht(null); }\n  };\n\n",
    "  /* Einen Testbetrieb endgültig löschen — Bestand, Monate, Sicherungen,\n     Zugangscodes, Sitzungen und der Vermerk in dieser Liste. Bis hierher\n     gab es dafür keinen Knopf: Selbststarts sind keine Mandanten der\n     Konsole, und nur für die gab es einen. Der Server verlangt den Namen\n     noch einmal; deshalb wird er hier abgefragt und nicht nur bestätigt. */\n  const raumLoeschen = async (s) => {\n    const eingabe = window.prompt(`Löscht den Testbetrieb „${s.name}\" unwiderruflich — `\n      + \"Personal, Pläne, Sicherungen und alle Zugangscodes.\\n\\n\"\n      + `Zur Bestätigung den Raumnamen eingeben:\\n\\n${s.raum}`);\n    if (eingabe === null) return;\n    if (eingabe.trim() !== s.raum) { setFehler(\"Löschung abgebrochen — der Raumname stimmte nicht.\"); return; }\n    setLoescht(s.raum); setFehler(null); setHinweis(null);\n    try {\n      const r = await SP.raumLoeschen(s.raum);\n      setHinweis(`Datenraum „${s.raum}\" gelöscht (${r.geloescht} Einträge).`);\n      await laden();\n    } catch (e) { await laden(); setFehler(e.message); }\n    finally { setLoescht(null); }\n  };\n\n"],
] };

/* W40-BETREIBER-WCAG-FIX (19.12.2026): fehlende aria-label-Namen für Status-/Tarif-Auswahl in
   betreibermandanten.jsx (select-name) sowie Verzicht auf überlagerndes aria-label in pakete.jsx
   (label-content-name-mismatch). Kein Radius, keine Farbe, kein neuer Stil, kein Übergang.
   Rückwärts angewandt ergibt sich byte-gleich die Basis. */
const NACHTRAG_W40_WCAG = [
  { datei: "src/ansichten/betreibermandanten.jsx", stellen: [
    ['<Sel value={s.status} aria-label={`Status für ${s.name}`} onChange={(e) => akt.setzeStatus(s.id, e.target.value)} style={{ width: 146 }}>',
      '<Sel value={s.status} onChange={(e) => akt.setzeStatus(s.id, e.target.value)} style={{ width: 146 }}>'],
    ['<Sel value={s.tarif ?? ""} aria-label={`Tarif für ${s.name}`} onChange={(e) => akt.setzeTarif(s.id, e.target.value)} style={{ width: 152 }}>',
      '<Sel value={s.tarif ?? ""} onChange={(e) => akt.setzeTarif(s.id, e.target.value)} style={{ width: 152 }}>'],
  ] },
  { datei: "src/ansichten/pakete.jsx", stellen: [
    ['<div key={x.id} aria-pressed={x.id === gewaehlt} {...klickbar(() => setGewaehlt(x.id))}',
      '<div key={x.id} aria-pressed={x.id === gewaehlt} {...klickbar(() => setGewaehlt(x.id), x.name)}'],
  ] },
];

/** Heutiger Quelltext mit den alten Werten der Tabelle (und dem alten Farbliteral) zurückgesetzt. */
/* Restkonsole 13.12.: der wirkungslose Knopf „Alle löschen“ im Rechnungsausgang ist entfernt (Aufbewahrungspflicht). */
const NACHTRAG_RECHNUNGSKNOPF = { datei: "src/ansichten/betreiberrechnungen.jsx", stellen: [
  ["        <CardHead>Rechnungsausgang</CardHead>\n",
    "        <CardHead right={db.rechnungen.length > 0 && <Btn size=\"sm\" kind=\"danger\" onClick={akt.rechnungenLeeren}>Alle löschen</Btn>}>\n          Rechnungsausgang</CardHead>\n"],
] };
/* W44 (Abrechnung-Fix): Rechnungsausgang liest r.personen statt des von RECHNUNG_FELDER verbotenen r.zugaenge. */
const NACHTRAG_W44_PERSONEN = { datei: "src/ansichten/betreiberrechnungen.jsx", stellen: [
  ["{zahl(r.personen)}</td>", "{zahl(r.zugaenge)}</td>"],
] };
/* W45 (Parität-Cleanup): Betreiberdetail liest r.personen statt r.zugaenge (wie betreiberrechnungen.jsx). */
const NACHTRAG_W45_DETAIL_PERSONEN = { datei: "src/ansichten/betreiberdetail.jsx", stellen: [
  ["· {zahl(r.personen)} Zugänge</div>", "· {zahl(r.zugaenge)} Zugänge</div>"],
] };

/* Nachtrag P0-ABRECHNUNG-01/-02 (20.12.2026): betreiberdetail.jsx (Klinik->Pflege-Hinweis, Planer/BL-Aufschlüsselung, paketeFrei)
   und preisgestaltung.jsx (2-Platz-Inklusivpaket-Auswahl mit Crystal-1.5-Zusammenfassungsklasse .c15-pg-zusammenfassung).
   0 Farb-/Formliterale, 1 Radiusstufe in preisgestaltung.jsx wie vorher; rückwärts auf den Stand vor diesem Schnitt angewandt. */
const NACHTRAG_P0_ABRECHNUNG = [
  {
    datei: "src/ansichten/betreiberdetail.jsx",
    stellen: [
      [
        `                  {enthalten && <span style={{ color: C.dimmer }}> · {pk.id === "pflege" && p.pakete.some((x) => x.id === "klinik" && !(p.paketeNichtBerechnet || []).some((y) => y.id === "klinik"))\n` +
        `                    ? "in Klinik enthalten (kein 2. Inklusivplatz)"\n` +
        `                    : "in anderem Paket enthalten"}</span>}`,
        `                  {enthalten && <span style={{ color: C.dimmer }}> · in anderem Paket enthalten</span>}`,
      ],
      [
        `                  {l === "Planer-Zugänge" && p.planerZaehlung && p.planerZaehlung.kostenloseBetriebsleiter > 0 && (\n` +
        `                    <div style={{ fontSize: 12, color: C.dimmer, marginTop: 6 }}>\n` +
        `                      {zahl(p.planerZaehlung.betriebsleiter)} Betriebsleiter ({zahl(Math.min(p.planerZaehlung.betriebsleiter, p.planerZaehlung.kostenloseBetriebsleiter))} kostenlos{preisversion(p.preisversion).individuellAb.planer !== null ? ", nicht gegen die 15/16-Grenze" : ""}) · {zahl(p.planerZaehlung.planer)} Planer · {zahl(p.planerZaehlung.subplaner)} Sub-Planer mit Planungsrecht\n` +
        `                    </div>)}\n`,
        ``,
      ],
      [
        `{leistungenAnzeige(p.t.leistungen, undefined, undefined, p.t.paketeFrei).map(`,
        `{leistungenAnzeige(p.t.leistungen).map(`,
      ],
    ],
  },
  {
    datei: "src/ansichten/preisgestaltung.jsx",
    stellen: [
      [
        `import { fDatum, heute } from "../lib/datum.js";\n`,
        `import { heute } from "../lib/datum.js";\n`,
      ],
      [
        `import {\n  preisversion,\n  preisversionFuer,\n  tarifVon,\n  inklusivPaketeVon,\n  inklusivPaketeAuswaehlen,\n} from "../../server/lib/preise.mjs";\n`,
        `import { preisversion, preisversionFuer, tarifVon, inklusivPaketVon } from "../../server/lib/preise.mjs";\n`,
      ],
      [
        `import {\n  PAKET_FREIGABEN,\n  abrechnungsGrund,\n  folgemonatsanfang,\n  paketBuchbar,\n  paketGekuendigtZum,\n  pilotImZeitraum,\n} from "../../server/lib/paketstand.mjs";\nimport { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";\nimport "../crystal15/betreiber-mobil.css";\n`,
        ``,
      ],
      [
        `  const heuteTag = heute();\n` +
        `  const wirksamAb = folgemonatsanfang(heuteTag);\n` +
        `  const wirkungsMonat = wirksamAb.slice(0, 7);\n` +
        `  const pv = preisversion(preisversionFuer(m, wirkungsMonat));\n` +
        `  const tarifInfo = tarifVon(pv, m && m.tarif);\n` +
        `  const maxInkl = tarifInfo && tarifInfo.paketeInklusive > 0 ? tarifInfo.paketeInklusive : 0;\n` +
        `  const hatInklusiv = maxInkl > 0;\n` +
        `  const gebuchtePakete = Array.isArray(m && m.pakete)\n` +
        `    ? [...new Set(m.pakete.filter((id) => typeof id === "string" && id !== "" && id !== "kern" && Object.hasOwn(pv.pakete, id) && !paketGekuendigtZum(m, id, wirksamAb)))]\n` +
        `    : [];\n` +
        `  const hatAbrechnungsgruende = !!(\n` +
        `    (Array.isArray(m && m.paketZustimmungen) && m.paketZustimmungen.length > 0)\n` +
        `    || (Array.isArray(m && m.paketGrundlage) && m.paketGrundlage.length > 0)\n` +
        `    || pilotImZeitraum(m, wirksamAb)\n` +
        `  );\n` +
        `  const berechenbar = (id) => {\n` +
        `    if (pilotImZeitraum(m, wirksamAb)) return false;\n` +
        `    if (!paketBuchbar(id, BRANCHENMODULE, PAKET_FREIGABEN)) return false;\n` +
        `    if (!hatAbrechnungsgruende) return true;\n` +
        `    return abrechnungsGrund(m, id, wirksamAb, pv.pakete[id]) !== null;\n` +
        `  };\n` +
        `  const gespeicherteAuswahl = inklusivPaketeVon(m);\n` +
        `  const wahlAktiv = Array.isArray(gespeicherteAuswahl) ? gespeicherteAuswahl.slice(0, maxInkl) : [];\n` +
        `  const auswahlAuto = hatInklusiv\n` +
        `    ? inklusivPaketeAuswaehlen(pv, gebuchtePakete, { inklPakete: maxInkl, berechenbar })\n` +
        `    : null;\n` +
        `  const auswahlIst = hatInklusiv\n` +
        `    ? inklusivPaketeAuswaehlen(pv, gebuchtePakete, { inklPakete: maxInkl, berechenbar, inklusivPakete: wahlAktiv.length ? wahlAktiv : null })\n` +
        `    : null;\n` +
        `  const paketName = (id) => (paketVon(id)?.name || id);\n` +
        `  const istEnthalten = (id) => !!(auswahlIst && auswahlIst.enthalten.includes(id));\n` +
        `  const enthaeltQuelle = (id) => (pv.paketEnthaelt && Object.keys(pv.paketEnthaelt).find((x) => gebuchtePakete.includes(x) && berechenbar(x) && (pv.paketEnthaelt[x] || []).includes(id))) || "klinik";\n` +
        `  const slotWerte = Array.from({ length: maxInkl }, (_, idx) => wahlAktiv[idx] || "");\n` +
        `  const setzeInklusivSlot = (idx, wert) => {\n` +
        `    const neuSlots = [...slotWerte];\n` +
        `    neuSlots[idx] = wert;\n` +
        `    const bereinigt = [];\n` +
        `    for (const id of neuSlots) {\n` +
        `      if (id && !bereinigt.includes(id) && gebuchtePakete.includes(id) && !istEnthalten(id)) bereinigt.push(id);\n` +
        `    }\n` +
        `    akt.setzeGestaltung(m.id, "inklusivPakete", bereinigt.length ? bereinigt : null);\n` +
        `  };\n` +
        `  const differenzVsAuto = auswahlIst && auswahlAuto ? Math.round((auswahlIst.summe - auswahlAuto.summe) * 100) / 100 : 0;\n` +
        `  const modusText = !auswahlIst\n` +
        `    ? ""\n` +
        `    : auswahlIst.gewuenscht.length === 0\n` +
        `      ? "Automatisch (teuerste berechenbare Pakete)"\n` +
        `      : auswahlIst.automatisch.length > 0\n` +
        `        ? "Teilweise manuell gewählt (freier Platz automatisch)"\n` +
        `        : "Manuell gewählt";\n` +
        `  const basisOhnePakete = p && p.rechnung && Array.isArray(p.rechnung.posten)\n` +
        `    ? Math.round(p.rechnung.posten.filter((x) => x.art !== "paket").reduce((a, x) => a + x.betrag, 0) * 100) / 100\n` +
        `    : null;\n` +
        `  const gesamtWirkung = basisOhnePakete !== null && auswahlIst\n` +
        `    ? Math.round((basisOhnePakete + auswahlIst.summe) * 100) / 100\n` +
        `    : null;\n`,
        `  const pv = preisversion(preisversionFuer(m));\n` +
        `  const tarifInfo = tarifVon(pv, m && m.tarif);\n` +
        `  const hatInklusiv = !!(tarifInfo && tarifInfo.paketeInklusive > 0);\n` +
        `  const buchbarePakete = Array.isArray(m && m.pakete)\n` +
        `    ? [...new Set(m.pakete.filter((id) => typeof id === "string" && id !== "" && id !== "kern"))]\n` +
        `    : [];\n`,
      ],
      [
        `\n          {/* ------------------------- Inklusivpakete ------------------- */}\n` +
        `          {hatInklusiv && (\n` +
        `            <div style={{ paddingTop: 16, borderTop: \`1px solid \${C.lineSoft}\`, display: "grid", gap: 12, minWidth: 0 }}>\n` +
        `              <div>\n` +
        `                <Lab style={{ marginBottom: 4 }}>\n` +
        `                  {maxInkl === 1 ? "Inklusivpaket (Enterprise)" : \`Inklusivpakete (Enterprise · \${maxInkl} Plätze)\`}\n` +
        `                </Lab>\n` +
        `                <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>\n` +
        `                  {gebuchtePakete.length > 0\n` +
        `                    ? \`Enthält \${maxInkl} \${maxInkl === 1 ? "eigenständiges Branchenpaket" : "eigenständige Branchenpakete"} nach Wahl. Ohne Auswahl gelten automatisch die teuersten berechenbaren Pakete.\`\n` +
        `                    : "Derzeit sind keine zusätzlichen Branchenpakete gebucht."}\n` +
        `                </div>\n` +
        `              </div>\n\n` +
        `              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,210px),1fr))", gap: 12 }}>\n` +
        `                {slotWerte.map((wert, idx) => (\n` +
        `                  <Field\n` +
        `                    key={\`inkl-slot-\${idx}\`}\n` +
        `                    label={maxInkl === 1 ? "Inklusivpaket" : \`\${idx + 1}. Inklusivpaket\`}\n` +
        `                    hint={idx === 0 && maxInkl > 1 ? "Vorrangiger Inklusivplatz" : (maxInkl > 1 ? "Zweiter unabhängiger Platz" : undefined)}>\n` +
        `                    <Sel\n` +
        `                      value={wert}\n` +
        `                      aria-label={maxInkl === 1 ? "Inklusivpaket auswählen" : \`\${idx + 1}. Inklusivpaket auswählen\`}\n` +
        `                      onChange={(e) => setzeInklusivSlot(idx, e.target.value || "")}>\n` +
        `                      <option value="">Automatisch (teuerstes berechenbares Paket)</option>\n` +
        `                      {gebuchtePakete.map((id) => {\n` +
        `                        const enthalten = istEnthalten(id);\n` +
        `                        const anderswo = slotWerte.some((s, j) => j !== idx && s === id);\n` +
        `                        const nichtBerech = !!(auswahlIst && auswahlIst.nichtBerechnet.includes(id));\n` +
        `                        const hinweis = enthalten\n` +
        `                          ? \` — in \${paketName(enthaeltQuelle(id))} enthalten (kein 2. Platz)\`\n` +
        `                          : anderswo\n` +
        `                            ? " — bereits im anderen Platz gewählt"\n` +
        `                            : nichtBerech\n` +
        `                              ? " — derzeit nicht berechenbar"\n` +
        `                              : \` (\${eur(pv.pakete[id])})\`;\n` +
        `                        return (\n` +
        `                          <option key={id} value={id} disabled={enthalten || anderswo}>\n` +
        `                            {\`\${paketName(id)}\${hinweis}\`}\n` +
        `                          </option>);\n` +
        `                      })}\n` +
        `                    </Sel>\n` +
        `                  </Field>\n` +
        `                ))}\n` +
        `              </div>\n\n` +
        `              {auswahlIst && (\n` +
        `                <div className="c15-pg-zusammenfassung">\n` +
        `                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>\n` +
        `                    <span style={{ color: C.dimmer }}>Auswahlmodus</span>\n` +
        `                    <span style={{ color: C.dim, fontWeight: 550 }}>{modusText}</span>\n` +
        `                  </div>\n` +
        `                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>\n` +
        `                    <span style={{ color: C.dimmer }}>Inklusive (0,00 €)</span>\n` +
        `                    <span style={{ color: C.ok, fontWeight: 550 }}>\n` +
        `                      {auswahlIst.inklusive.length > 0\n` +
        `                        ? auswahlIst.inklusive.map((id) => \`\${paketName(id)} (\${auswahlIst.gewuenscht.includes(id) ? "manuell" : "automatisch"})\`).join(", ")\n` +
        `                        : "—"}\n` +
        `                    </span>\n` +
        `                  </div>\n` +
        `                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>\n` +
        `                    <span style={{ color: C.dimmer }}>Berechnet</span>\n` +
        `                    <span style={{ color: C.dim, ...NUM }}>\n` +
        `                      {auswahlIst.berechnet.length > 0\n` +
        `                        ? auswahlIst.berechnet.map((id) => \`\${paketName(id)} (\${eur(pv.pakete[id])})\`).join(", ")\n` +
        `                        : "0,00 € (keine weiteren Pakete)"}\n` +
        `                    </span>\n` +
        `                  </div>\n` +
        `                  {auswahlIst.enthalten.length > 0 && (\n` +
        `                    <div style={{ color: C.dim, paddingTop: 6, borderTop: \`1px solid \${C.lineSoft}\` }}>\n` +
        `                      {auswahlIst.enthalten.map((id) => (\n` +
        `                        <div key={id}>\n` +
        `                          {paketName(id)} ist in {paketName(enthaeltQuelle(id))} enthalten — kein 2. Inklusivplatz erforderlich, keine Doppelberechnung (0,00 €).\n` +
        `                        </div>\n` +
        `                      ))}\n` +
        `                    </div>\n` +
        `                  )}\n` +
        `                  {auswahlIst.nichtBerechnet.length > 0 && (\n` +
        `                    <div style={{ color: C.dimmer }}>\n` +
        `                      Nicht berechnet (belegt keinen Inklusivplatz): {auswahlIst.nichtBerechnet.map((id) => paketName(id)).join(", ")}\n` +
        `                      {pilotImZeitraum(m, wirksamAb) ? " (Pilotbetrieb)." : " (Zustimmung/Grundlage fehlt oder nicht buchbar)."}\n` +
        `                    </div>\n` +
        `                  )}\n` +
        `                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap",\n` +
        `                    paddingTop: 6, borderTop: \`1px solid \${C.lineSoft}\` }}>\n` +
        `                    <span style={{ color: C.dimmer }}>Preisänderung ggü. Automatik</span>\n` +
        `                    <span style={{ color: differenzVsAuto > 0 ? C.warn : C.ok, fontWeight: 600, ...NUM }}>\n` +
        `                      {differenzVsAuto > 0 ? \`+\${eur(differenzVsAuto)}\` : eur(differenzVsAuto)} / Monat\n` +
        `                    </span>\n` +
        `                  </div>\n` +
        `                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>\n` +
        `                    <span style={{ color: C.dimmer }}>Paketkosten netto / Monat</span>\n` +
        `                    <span style={{ color: C.dim, fontWeight: 600, ...NUM }}>{eur(auswahlIst.summe)}</span>\n` +
        `                  </div>\n` +
        `                  {gesamtWirkung !== null && (\n` +
        `                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>\n` +
        `                      <span style={{ color: C.dimmer }}>Gesamtrechnungswirkung (Tarif + Pakete, vor Rabatt)</span>\n` +
        `                      <span style={{ color: C.dim, fontWeight: 650, ...NUM }}>{eur(gesamtWirkung)} netto / Monat</span>\n` +
        `                    </div>\n` +
        `                  )}\n` +
        `                  <div style={{ color: C.dimmer }}>\n` +
        `                    Wirksam ab {fDatum(wirksamAb)} (keine Rückwirkung auf abgeschlossene Monate).\n` +
        `                  </div>\n` +
        `                </div>\n` +
        `              )}\n` +
        `            </div>)}\n`,
        `\n          {/* ------------------------- Inklusivpaket -------------------- */}\n` +
        `          {hatInklusiv && (\n` +
        `            <div style={{ paddingTop: 16, borderTop: \`1px solid \${C.lineSoft}\` }}>\n` +
        `              <Field label="Inklusivpaket (Enterprise)"\n` +
        `                hint={buchbarePakete.length > 0\n` +
        `                  ? \`Enthält \${tarifInfo.paketeInklusive} \${tarifInfo.paketeInklusive === 1 ? "Branchenpaket" : "Branchenpakete"} nach Wahl.\`\n` +
        `                  : "Derzeit sind keine zusätzlichen Branchenpakete gebucht."}>\n` +
        `                <Sel value={inklusivPaketVon(m) || ""}\n` +
        `                  onChange={(e) => akt.setzeGestaltung(m.id, "inklusivPaket", e.target.value || null)}>\n` +
        `                  <option value="">Automatisch (teuerstes berechenbares Paket)</option>\n` +
        `                  {buchbarePakete.map((id) => (\n` +
        `                    <option key={id} value={id}>{paketVon(id)?.name || id}</option>))}\n` +
        `                </Sel></Field>\n` +
        `            </div>)}\n`,
      ],
    ],
  },
];

function ohneFcP2Fb211(datei, text) {
  let t = text;
  for (const n of NACHTRAG_FC_P2_FB211) if (datei === n.datei)
    for (const [neu, alt] of n.stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  return t;
}

function ohneP272Betreiberdetail(datei, text) {
  if (datei !== "src/ansichten/betreiberdetail.jsx") return text;
  const neu = `                      {nichtBerechnet && (() => {
                        const anzeige = paketAnzeige(pk.id, { pilot: p.pilot,
                          zustimmungFehlt: (p.paketeOhneGrund || []).some((x) => x.id === pk.id) });
                        return <span style={{ color: C.dimmer }}> · {anzeige}{/nicht berechnet/i.test(anzeige) ? "" : " Nicht berechnet."} Keine Zahlungsaufforderung.</span>;
                      })()}`;
  const alt = `                      {nichtBerechnet
                        && <span style={{ color: C.dimmer }}> · {paketAnzeige(pk.id, { pilot: p.pilot,
                          zustimmungFehlt: (p.paketeOhneGrund || []).some((x) => x.id === pk.id) })} Nicht berechnet. Keine Zahlungsaufforderung.</span>}`;
  return text.split(neu).length === 2 ? text.replace(neu, () => alt) : text;
}

function ohneP27AbnahmeBetreiberdetail(datei, text) {
  if (datei !== "src/ansichten/betreiberdetail.jsx") return text;
  let t = text;
  const stellen = [
    [`            {p.standortzuschlaege.posten.map((posten, i) => {
              const istPauschale = typeof posten.menge === "number" && posten.personen === undefined;
              return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>+</span>
                <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                  {istPauschale ? (posten.text || "Zusätzliche Standorte") : "Standort über dem Kontingent"}
                  <span style={{ color: C.dimmer, ...NUM }}> · {istPauschale ? \`\${zahl(posten.menge)}×\` : \`\${zahl(posten.personen)} Personen\`}</span></span>
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(posten.zuschlag)}</span>
              </div>);
            })}`,
     `            {p.standortzuschlaege.posten.map((posten, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>+</span>
                <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                  Standort über dem Kontingent
                  <span style={{ color: C.dimmer, ...NUM }}> · {zahl(posten.personen)} Personen</span></span>
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(posten.zuschlag)}</span>
              </div>))}`],
    [`                      {!nichtBerechnet && !frei && !enthalten && pk.angerechnet && (
                        <span style={{ color: C.dimmer }}> · {eur(pk.aufpreis)} − {eur(pk.anrechnung)} Inklusanrechnung</span>)}
                      {kuendigung && \` · gekündigt zum \${kuendigung.zum} (aktiv bis \${kuendigung.bis})\`}</span>
                    <span style={{ fontSize: 13.5, minWidth: 76, flexShrink: 0, whiteSpace: "nowrap", textAlign: "right", ...NUM }}>
                      {nichtBerechnet || frei || enthalten ? eur(0) : eur(pk.angerechnet ? pk.restbetrag : pk.aufpreis)}</span>`,
     `                      {kuendigung && \` · gekündigt zum \${kuendigung.zum} (aktiv bis \${kuendigung.bis})\`}</span>
                    <span style={{ fontSize: 13.5, minWidth: 76, flexShrink: 0, whiteSpace: "nowrap", textAlign: "right", ...NUM }}>
                      {nichtBerechnet || frei || enthalten ? eur(0) : eur(pk.aufpreis)}</span>`],
    [`            })}
            {(p.rechnung ? p.rechnung.posten : [])
              .filter((y) => ["betriebsleiter", "addon", "support", "intelligence", "creditZusatzpaket", "creditNachbuchung"].includes(y.art))
              .map((zp, i) => (
                <div key={\`\${zp.art}-\${zp.id || i}\`} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                  <span className="c15-bd-plus">+</span>
                  <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                    {zp.text || zp.art}
                    {zp.menge ? <span style={{ color: C.dimmer, ...NUM }}> · {zahl(zp.menge)}×</span> : null}</span>
                  <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(zp.betrag)}</span>
                </div>
              ))}
            <div style={{ marginTop: 16, paddingTop: 15, borderTop: \`1px solid \${C.lineSoft}\` }}>`,
     `            })}
            <div style={{ marginTop: 16, paddingTop: 15, borderTop: \`1px solid \${C.lineSoft}\` }}>`],
  ];
  for (const [neu, alt] of stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  return t;
}

function ohneW12PilotModus(datei, text) {
  let t = text;
  if (datei === "src/ansichten/pakete.jsx") {
    const stellen = [
      [`import { H1, Card, CardHead, klickbar, Pill, Schalter, Btn, Rubrik, Seg } from "../ui/bausteine.jsx";`,
       `import { H1, Card, CardHead, klickbar, Pill, Schalter, Btn, Rubrik } from "../ui/bausteine.jsx";`],
      [`import { mandantPaketkosten, folgemonatsanfang, paketTag, pilotModusVon } from "../paketlogik.js";`,
       `import { mandantPaketkosten, folgemonatsanfang, paketTag } from "../paketlogik.js";`],
      [`                <Schalter an={pilotAktiv(m)} label="Pilotbetrieb" onChange={() => akt.setzePilot(m.id, !pilotAktiv(m))} />
              </div>
              {pilotAktiv(m) && (
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: \`1px solid \${C.lineSoft}\`, display: "grid", gap: 8 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>Onboarding-Modus</div>
                  <Seg
                    value={pilotModusVon(m) || ""}
                    options={[
                      { id: "parallelbetrieb", label: "Parallelbetrieb" },
                      { id: "fuehrend", label: "Führend" },
                    ]}
                    onChange={(v) => akt.setzePilotModus && akt.setzePilotModus(m.id, v)}
                  />
                  <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.5 }}>
                    {pilotModusVon(m) === "fuehrend"
                      ? "CENTRIC wird im Pilotbetrieb als führendes Planungssystem genutzt."
                      : pilotModusVon(m) === "parallelbetrieb"
                        ? "CENTRIC läuft im Pilotbetrieb parallel zum bisherigen Verfahren."
                        : "Bitte festlegen, ob CENTRIC führend oder im Parallelbetrieb getestet wird."}
                  </div>
                </div>
              )}
            </Card>`,
       `                <Schalter an={pilotAktiv(m)} label="Pilotbetrieb" onChange={() => akt.setzePilot(m.id, !pilotAktiv(m))} />
              </div>
            </Card>`],
    ];
    for (const [neu, alt] of stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  }
  if (datei === "src/ansichten/betreiberdetail.jsx") {
    const stellen = [
      [`import { paketKuendigung, paketGekuendigtZum, paketTag, pilotAktiv, pilotModusVon } from "../../server/lib/paketstand.mjs";`,
       `import { paketKuendigung, paketGekuendigtZum, paketTag } from "../../server/lib/paketstand.mjs";`],
      [`              {!p.zahlt && <div style={{ marginTop: 11 }}><Pill tone="warn">Status „{stat(m.status).label}" — wird nicht berechnet</Pill></div>}
              {pilotAktiv(m) && (
                <div style={{ marginTop: 11 }}>
                  <Pill tone="accent">
                    {pilotModusVon(m) === "fuehrend"
                      ? "Pilotbetrieb · Führend"
                      : pilotModusVon(m) === "parallelbetrieb"
                        ? "Pilotbetrieb · Parallelbetrieb"
                        : "Pilotbetrieb · Modus offen"}
                  </Pill>
                </div>
              )}
              {(p.gestaltung.frei || p.gestaltung.ausgesetzt) && (`,
       `              {!p.zahlt && <div style={{ marginTop: 11 }}><Pill tone="warn">Status „{stat(m.status).label}" — wird nicht berechnet</Pill></div>}
              {(p.gestaltung.frei || p.gestaltung.ausgesetzt) && (`],
    ];
    for (const [neu, alt] of stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  }
  return t;
}

function ohneW4W5PaketeAlias(datei, text) {
  let t = text;
  if (datei === "src/ansichten/pakete.jsx") {
    const stellen = [
      [`import { kanonischesPaket, paketKuendigung, paketGekuendigtZum } from "../../server/lib/paketstand.mjs";`,
       `import { paketKuendigung, paketGekuendigtZum } from "../../server/lib/paketstand.mjs";`],
      [`{(x.pakete || []).length ? [...new Set((x.pakete || []).map((p) => paketVon(p).name))].join(", ") : "nur Kern"}`,
       `{(x.pakete || []).length ? (x.pakete || []).map((p) => paketVon(p).name).join(", ") : "nur Kern"}`],
      [`              const anAliase = (m.pakete || []).filter((id) => kanonischesPaket(id) === p.id);
              const an = p.pflicht || anAliase.length > 0;`,
       `              const an = p.pflicht || (m.pakete || []).includes(p.id);`],
      [`              const pkObj = m.preisgestaltung && typeof m.preisgestaltung === "object"
                && m.preisgestaltung.paketKuendigungen && typeof m.preisgestaltung.paketKuendigungen === "object"
                ? m.preisgestaltung.paketKuendigungen
                : null;
              const kuendigungKey = (pkObj && Object.keys(pkObj).find((k) => kanonischesPaket(k) === p.id && paketKuendigung(m, k)))
                || anAliase.find((id) => paketKuendigung(m, id))
                || p.id;
              const kuendigung = !p.pflicht && an ? paketKuendigung(m, kuendigungKey) : null;
              const kuendigungRuecknehmbar = !!kuendigung && !paketGekuendigtZum(m, kuendigungKey, paketTag());`,
       `              const kuendigung = !p.pflicht && an ? paketKuendigung(m, p.id) : null;
              const kuendigungRuecknehmbar = !!kuendigung && !paketGekuendigtZum(m, p.id, paketTag());`],
    ];
    for (const [neu, alt] of stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  }
  return t;
}

/* INT-3 (25.12.2026): Zusammengeführte Zeilen aus W26-W13 und P29-W03 (beide Seiten erhalten; kein Radius, keine Farbe). */
const NACHTRAG_INT3_W25F = {
  "src/ansichten/adressaenderungen.jsx": [
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];\n  for (const m of mandanten) {\n    if (!m || typeof m !== "object") continue;\n    const personen = Array.isArray(m.personen) ? m.personen : [];\n    for (const a of (Array.isArray(m.adressAenderungen) ? m.adressAenderungen : [])) {\n      if (!a || typeof a !== "object" || typeof a.zeit !== "string") continue;',
     '  for (const m of db.mandanten)\n    for (const a of (m.adressAenderungen || [])) {'],
  ],
  "src/ansichten/betreiberdetail.jsx": [
    ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((x) => x && typeof x === "object") : [];\n  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];\n  const mRoh = mandanten.find((x) => x.id === mandantId);\n  if (!mRoh) return null;\n  const m = Array.isArray(mRoh.personen) && Array.isArray(mRoh.einheiten) && Array.isArray(mRoh.dienstarten)\n    ? mRoh : { ...mRoh, personen: Array.isArray(mRoh.personen) ? mRoh.personen : [], einheiten: Array.isArray(mRoh.einheiten) ? mRoh.einheiten : [], dienstarten: Array.isArray(mRoh.dienstarten) ? mRoh.dienstarten : [] };',
     '  const m = db.mandanten.find((x) => x.id === mandantId);\n  if (!m) return null;'],
  ],
  "src/ansichten/betreibermandanten.jsx": [
    ['  const monat = paketTag().slice(0, 7);\n  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((m) => m && typeof m === "object") : [];\n  const hatPaketKuendigung = (s) => {\n    const m = mandanten.find((x) => x.id === s.id);',
     '  const monat = paketTag().slice(0, 7);\n  const hatPaketKuendigung = (s) => {\n    const m = db.mandanten.find((x) => x.id === s.id);'],
    ['  const sichten = mandanten.map((m) => betreiberSicht(db,\n    Array.isArray(m.personen) && Array.isArray(m.einheiten) && Array.isArray(m.dienstarten)\n      ? m : { ...m, personen: Array.isArray(m.personen) ? m.personen : [], einheiten: Array.isArray(m.einheiten) ? m.einheiten : [], dienstarten: Array.isArray(m.dienstarten) ? m.dienstarten : [] }));\n  const mrr = sichten.reduce((a, s) => a + (Number.isFinite(Number(s?.preis?.wirksam)) ? Number(s.preis.wirksam) : 0), 0);\n  const zusatzPlaner = sichten.reduce((a, s) => a + (s?.preis?.zusatzPlaner || 0), 0);\n  const zuschlagsstandorte = sichten.reduce((a, s) => a + (Array.isArray(s?.preis?.standortzuschlaege?.posten) ? s.preis.standortzuschlaege.posten.length : 0), 0);',
     '  const sichten = db.mandanten.map((m) => betreiberSicht(db, m));\n  const mrr = sichten.reduce((a, s) => a + s.preis.wirksam, 0);\n  const zusatzPlaner = sichten.reduce((a, s) => a + (s.preis.zusatzPlaner || 0), 0);\n  const zuschlagsstandorte = sichten.reduce((a, s) => a + (s.preis.standortzuschlaege.posten.length || 0), 0);'],
  ],
  "src/ansichten/selbststarts.jsx": [
    ['import { loeschFrage, pilotRaumFreigabeErfragen } from "../lib/raumloeschfrage.js";',
     'import { loeschFrage } from "../lib/raumloeschfrage.js";'],
    ['  const raumLoeschen = async (s, opt = undefined) => {',
     '  const raumLoeschen = async (s) => {'],
    ['      const pf = await pilotRaumFreigabeErfragen(v, opt);\n      if (!pf.ok) { setFehler(pf.grund); return; }\n      const r = pf.zusatz\n        ? await SP.raumLoeschen(s.raum, v.bestaetigung, v.stand, pf.zusatz)\n        : await SP.raumLoeschen(s.raum, v.bestaetigung, v.stand);',
     '      const r = await SP.raumLoeschen(s.raum, v.bestaetigung, v.stand);'],
    ['                  {auffaellig.slice(0, 8).map((a, i) => (\n                    <Pill key={i} size="sm" tone="warn">\n                      {String(a?.kennung || "").slice(0, 10)}… · {a?.versuche ?? 0}×</Pill>))}',
     '                  {stand.auffaellig.slice(0, 8).map((a, i) => (\n                    <Pill key={i} size="sm" tone="warn">\n                      {a.kennung.slice(0, 10)}… · {a.versuche}×</Pill>))}'],
  ],
};

/* W43-A2 (ID 63): 60-Tage-Pilotstatus- und Vertragsverknüpfungs-Anzeige in betreibermandanten.jsx (vor S2-38/W19-01 exakt einmal zurückrollen; 0 neue Farb-/Formliterale). */
const W43_A2_PILOTSTATUS = {
  "src/ansichten/betreibermandanten.jsx": [
    [
      `import { AKTUELLE_PREISVERSION, tarifImMonat } from "../../server/lib/preise.mjs";
import { PILOT_FREITAGE, datumGueltig, pilotVertragsbeginn, pilotrabattZulaessig, testphaseZustand, preisversion } from "../../server/lib/preise.mjs";`,
      `import { AKTUELLE_PREISVERSION, tarifImMonat } from "../../server/lib/preise.mjs";`,
    ],
    [
      `import { paketKuendigung, paketGekuendigtZum, paketTag, pilotAktiv, pilotModusVon } from "../../server/lib/paketstand.mjs";`,
      `import { paketKuendigung, paketGekuendigtZum, paketTag } from "../../server/lib/paketstand.mjs";`,
    ],
    [
      `const istPilotObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/* Einheitliche 60-Tage-Pilotstatus- und Vertragsverknüpfungs-Ableitung (ID 63, fail-closed, ohne personenbezogene Daten). */
export function pilotStatusInfo(m, stichtag = betriebstag()) {
  const obj = istPilotObjekt(m) ? m : null;
  if (!obj) {
    return {
      hatBezug: false,
      zustand: "keiner",
      label: "Kein Pilotbetrieb",
      tone: undefined,
      detail: "Kein Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft.",
      verknuepfung: "noch nicht mit Vertrag verknüpft",
      seit: null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }
  const pg = istPilotObjekt(obj.preisgestaltung) ? obj.preisgestaltung : {};
  const pilotRoh = istPilotObjekt(pg.pilot) ? pg.pilot : null;
  const aktiv = pilotAktiv(obj);
  const hist = Array.isArray(pg.pilotHistorie)
    ? pg.pilotHistorie.filter((h) => istPilotObjekt(h) && datumGueltig(h.seit))
    : [];
  const letzterHist = hist.length
    ? [...hist].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1)
    : null;
  const prRoh = istPilotObjekt(pg.pilotrabatt) ? pg.pilotrabatt : null;
  const versionId = preisversionFuer(obj);
  const version = preisversion(versionId);
  const prGueltig = !!(prRoh && datumGueltig(prRoh.seit) && pilotrabattZulaessig(prRoh.nummer, version));
  const prNummer = prRoh && Number.isInteger(prRoh.nummer) && prRoh.nummer >= 1 ? prRoh.nummer : null;
  const modus = aktiv ? pilotModusVon(obj) : null;
  const modusText = modus === "fuehrend" ? " · führend" : modus === "parallelbetrieb" ? " · Parallelbetrieb" : "";

  const seit = aktiv ? pg.pilot.seit : (letzterHist ? letzterHist.seit : null);
  const bis = !aktiv && letzterHist && datumGueltig(letzterHist.bis) ? letzterHist.bis : null;
  const vertragsbeginn = seit ? pilotVertragsbeginn(versionId, seit) : null;
  const bezugstag = typeof stichtag === "string" && datumGueltig(stichtag) ? stichtag : betriebstag();

  const verknuepfung = (() => {
    if (prGueltig) {
      if (vertragsbeginn && prRoh.seit === vertragsbeginn) {
        return \`Verknüpft mit Pilotvertrag #\${prRoh.nummer} (ab \${fDatum(prRoh.seit)})\`;
      }
      if (vertragsbeginn) {
        return \`Pilotvertrag #\${prRoh.nummer} ab \${fDatum(prRoh.seit)} (weicht von \${fDatum(vertragsbeginn)} ab)\`;
      }
      return \`Pilotrabatt #\${prRoh.nummer} ab \${fDatum(prRoh.seit)}\`;
    }
    if (prRoh) {
      return prNummer !== null
        ? \`Pilotrabatt-Verknüpfung #\${prNummer} unvollständig — noch nicht gültig mit Vertrag verknüpft\`
        : "Pilotrabatt-Verknüpfung unvollständig — noch nicht gültig mit Vertrag verknüpft";
    }
    return "noch nicht mit Vertrag verknüpft";
  })();

  if (aktiv && seit) {
    if (!vertragsbeginn) {
      return {
        hatBezug: true,
        zustand: "aktiv_ohne_60",
        label: \`Pilotbetrieb aktiv\${modusText}\`,
        tone: "accent",
        detail: \`Pilotstart \${fDatum(seit)} · Preisversion \${versionId} ohne 60-Tage-Frist hinterlegt · \${verknuepfung}.\`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn: null,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: null,
        tagNr: null,
        modus,
      };
    }
    const z = testphaseZustand({ istPilot: true, startDatum: seit, stichtag: bezugstag });
    if (z.tagNr === 0) {
      return {
        hatBezug: true,
        zustand: "geplant",
        label: \`Pilot geplant\${modusText}\`,
        tone: "accent",
        detail: \`60-Tage-Pilotphase startet am \${fDatum(seit)} · möglicher Vertragsbeginn \${fDatum(vertragsbeginn)} · \${verknuepfung} (keine automatische Umwandlung).\`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: null,
        tagNr: 0,
        modus,
      };
    }
    if (z.aktiv) {
      const restLabel = z.restTage === 0
        ? \`letzter Tag (\${z.tagNr}/\${PILOT_FREITAGE})\`
        : \`noch \${z.restTage} Tag\${z.restTage === 1 ? "" : "e"} (\${z.tagNr}/\${PILOT_FREITAGE})\`;
      return {
        hatBezug: true,
        zustand: "aktiv",
        label: \`Pilot · \${restLabel}\`,
        tone: z.restTage <= 7 ? "warn" : "accent",
        detail: \`Seit \${fDatum(seit)}\${modusText} · möglicher Vertragsbeginn \${fDatum(vertragsbeginn)} · \${verknuepfung} (keine automatische Umwandlung).\`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: z.restTage,
        tagNr: z.tagNr,
        modus,
      };
    }
    if (z.abgelaufen) {
      return {
        hatBezug: true,
        zustand: "abgelaufen",
        label: "Pilot · 60 Tage abgelaufen",
        tone: "warn",
        detail: \`Seit \${fDatum(seit)}\${modusText} · 60-Tage-Frist beendet · möglicher Vertragsbeginn \${fDatum(vertragsbeginn)} · \${verknuepfung} (keine automatische Umwandlung).\`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: 0,
        tagNr: z.tagNr,
        modus,
      };
    }
    return {
      hatBezug: true,
      zustand: "aktiv_ohne_60",
      label: \`Pilotbetrieb aktiv\${modusText}\`,
      tone: "accent",
      detail: \`Pilotstart \${fDatum(seit)} · möglicher Vertragsbeginn \${fDatum(vertragsbeginn)} · \${verknuepfung}.\`,
      verknuepfung,
      seit,
      bis: null,
      vertragsbeginn,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus,
    };
  }

  if (letzterHist && seit) {
    const vbTeil = vertragsbeginn
      ? \` · möglicher Vertragsbeginn \${fDatum(vertragsbeginn)}\`
      : \` · Preisversion \${versionId} ohne 60-Tage-Frist\`;
    return {
      hatBezug: true,
      zustand: "beendet",
      label: "Pilotphase beendet",
      tone: "neutral",
      detail: \`Pilotzeitraum \${fDatum(seit)}\${bis ? \` bis \${fDatum(bis)}\` : ""}\${vbTeil} · \${verknuepfung}.\`,
      verknuepfung,
      seit,
      bis,
      vertragsbeginn,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  if (pilotRoh) {
    return {
      hatBezug: true,
      zustand: "unvollstaendig",
      label: "Pilotstart unvollständig",
      tone: "warn",
      detail: \`Eintrag im Pilotfeld unvollständig (Startdatum/Grund erforderlich) · \${verknuepfung}.\`,
      verknuepfung,
      seit: datumGueltig(pilotRoh.seit) ? pilotRoh.seit : null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  if (prRoh) {
    return {
      hatBezug: true,
      zustand: "nur_rabatt",
      label: prGueltig ? \`Pilotrabatt #\${prRoh.nummer}\` : "Pilotrabatt unvollständig",
      tone: prGueltig ? "accent" : "warn",
      detail: \`Kein 60-Tage-Pilotstart hinterlegt · \${verknuepfung}.\`,
      verknuepfung,
      seit: null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  return {
    hatBezug: obj.status === "test",
    zustand: "keiner",
    label: obj.status === "test" ? "Noch nicht mit Vertrag verknüpft" : "Kein Pilotbetrieb",
    tone: undefined,
    detail: obj.status === "test"
      ? "Kein 60-Tage-Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft."
      : "Kein Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft.",
    verknuepfung: "noch nicht mit Vertrag verknüpft",
    seit: null,
    bis: null,
    vertragsbeginn: null,
    pilotNummer: null,
    restTage: null,
    tagNr: null,
    modus: null,
  };
}

`,
      ``,
    ],
    [
      `function eigRaumPilotStatus(r, stichtag) {
  if (!eigRaumPilot(r)) return null;
  const pObj = istPilotObjekt(r?.pilot) ? r.pilot : null;
  const pv = typeof r?.preisversion === "string" ? r.preisversion.trim() : "";
  if (pObj && datumGueltig(pObj.seit)) {
    const mSynth = {
      ...(pv ? { preisversion: pv } : {}),
      preisgestaltung: {
        pilot: pObj,
        ...(istPilotObjekt(r?.pilotrabatt) ? { pilotrabatt: r.pilotrabatt } : {}),
      },
    };
    if (pv && preisversionFuer(mSynth) === pv && pilotAktiv(mSynth)) {
      return pilotStatusInfo(mSynth, stichtag);
    }
    return {
      label: "Pilotstatus im Datenraum",
      tone: "warn",
      detail: \`Pilotstart im Vermerk: \${fDatum(pObj.seit)} — 60-Tage-Frist und Vertragsverknüpfung im Datenraum prüfen (keine Schätzung).\`,
      vertragsbeginn: null,
    };
  }
  return {
    label: "Pilotstatus im Datenraum",
    tone: "warn",
    detail: "60-Tage-Pilotstatus und Vertragsverknüpfung im Datenraum prüfen (im Protokollvermerk nicht hinterlegt).",
    vertragsbeginn: null,
  };
}
`,
      ``,
    ],
    [
      `function EigeneDatenraeume({ protokoll }) {
  const raeume = eigeneDatenraeumeAusProtokoll(protokoll);
  const heuteTag = betriebstag();
  if (!raeume.length) return null;`,
      `function EigeneDatenraeume({ protokoll }) {
  const raeume = eigeneDatenraeumeAusProtokoll(protokoll);
  if (!raeume.length) return null;`,
    ],
    [
      `        const istPilot = eigRaumPilot(r);
        const pilotInfo = eigRaumPilotStatus(r, heuteTag);
        const fehlend = [!tf.vermerkt ? "Tarif" : null, !st.vermerkt ? "Status" : null].filter(Boolean);`,
      `        const istPilot = eigRaumPilot(r);
        const fehlend = [!tf.vermerkt ? "Tarif" : null, !st.vermerkt ? "Status" : null].filter(Boolean);`,
    ],
    [
      `          {pilotInfo && (
            <div style={{ fontSize: 12.5, color: C.dim, marginTop: 6, lineHeight: 1.45 }}>
              <Pill size="sm" tone={pilotInfo.tone}>{pilotInfo.label}</Pill>{" "}
              <span>{pilotInfo.detail}</span>
            </div>
          )}
`,
      ``,
    ],
    [
      `export function BetreiberMandanten({ db, akt, oeffne }) {
  const [neu, setNeu] = useState(false);
  const heuteTag = betriebstag();
  const monat = paketTag().slice(0, 7);`,
      `export function BetreiberMandanten({ db, akt, oeffne }) {
  const [neu, setNeu] = useState(false);
  const monat = paketTag().slice(0, 7);`,
    ],
    [
      `        {sichten.map((s, idx) => {
          const st = stat(s.status);
          const pilotInfo = pilotStatusInfo(mandanten[idx], heuteTag);`,
      `        {sichten.map((s) => {
          const st = stat(s.status);`,
    ],
    [
      `              {pilotInfo.hatBezug && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: \`1px solid \${C.lineSoft}\`, display: "grid", gap: 4 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Pill size="sm" tone={pilotInfo.tone}>{pilotInfo.label}</Pill>
                    {pilotInfo.vertragsbeginn && (
                      <span style={{ fontSize: 12, color: C.dim, ...NUM }}>
                        Vertragsbeginn {fDatum(pilotInfo.vertragsbeginn)}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>{pilotInfo.detail}</div>
                </div>
              )}

`,
      ``,
    ],
  ],
};

function rueckgerechnet(datei) {
  const stellen = BETREIBER_ZUORDNUNG[datei];
  let i = 0;
  /* W2-B / W2-C: Rücknahme vor W43-A2 / W42-S206 / W38-C06, damit nachgelagerte Nachträge exakt auf dem Stand vor Welle 2 greifen. */
  const rohQuelleW2 = (() => {
    const q0 = lies(datei);
    if (datei === "src/ansichten/pakete.jsx") {
      const neu = "                Zusätzlich zur Grundgebühr und den Zugängen. Neue Paketbuchungen und Herabstufungen werden ab dem Folgemonat\n"
        + "                monatlich berechnet; autorisierte Tarif-Upgrades wirken sofort (bei Jahresvorauszahlung anteilig taggenau);\n"
        + "                Kündigungen wirken zum Monatsende. Im Pilotbetrieb und für noch";
      const alt = "                Zusätzlich zur Grundgebühr und den Zugängen. Neue Buchungen werden ab dem Folgemonat\n"
        + "                monatlich berechnet; Kündigungen wirken zum Monatsende. Im Pilotbetrieb und für noch";
      if (q0.split(neu).length !== 2) throw new Error("W2-B-Nachtrag in pakete.jsx nicht genau einmal");
      return q0.replace(neu, () => alt);
    }
    if (datei === "src/ansichten/betreibermandanten.jsx") {
      const paare = [
        ['import { AKTUELLE_PREISVERSION, tarifImMonat, istTarifUpgrade } from "../../server/lib/preise.mjs";', 'import { AKTUELLE_PREISVERSION, tarifImMonat } from "../../server/lib/preise.mjs";'],
        ['  const [ab, setAb] = useState(monate[0]);\n  const [sofort, setSofort] = useState(false);\n  const [code, setCode] = useState("");\n  const [fehler, setFehler] = useState(null);\n  const [laeuft, setLaeuft] = useState(false);\n  const sperreRef = useRef(false);\n  const istUpgrade = istTarifUpgrade(AKTUELLE_PREISVERSION, aktuellTarif || "", zu);\n  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const stufen = stufenFuer(preisversionFuer(s));\n  const name = (stufen.find((t) => t.id === aktuellTarif) || { name: aktuellTarif || "—" }).name;\n  const zielName = vorgemerkt ? (stufen.find((t) => t.id === vorgemerkt.zu_tarif) || { name: vorgemerkt.zu_tarif || "—" }).name : null;\n  const senden = async () => {\n    if (sperreRef.current) return;\n    sperreRef.current = true;\n    setFehler(null); setLaeuft(true);\n    try {\n      const effSofort = istUpgrade && sofort;\n      await akt.tarifWechseln(s.id, { zu, zustimmung: zustimmung.trim(), ab: effSofort ? laufend : ab, ...(effSofort ? { sofort: true } : {}), zweifaktor: code.trim() });\n      setOffen(false); setZustimmung(""); setSofort(false);\n    } catch (e) { setFehler(e.message); } finally { sperreRef.current = false; setCode(""); setLaeuft(false); }\n  };',
          '  const [ab, setAb] = useState(monate[0]);\n  const [code, setCode] = useState("");\n  const [fehler, setFehler] = useState(null);\n  const [laeuft, setLaeuft] = useState(false);\n  const sperreRef = useRef(false);\n  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const stufen = stufenFuer(preisversionFuer(s));\n  const name = (stufen.find((t) => t.id === aktuellTarif) || { name: aktuellTarif || "—" }).name;\n  const zielName = vorgemerkt ? (stufen.find((t) => t.id === vorgemerkt.zu_tarif) || { name: vorgemerkt.zu_tarif || "—" }).name : null;\n  const senden = async () => {\n    if (sperreRef.current) return;\n    sperreRef.current = true;\n    setFehler(null); setLaeuft(true);\n    try {\n      await akt.tarifWechseln(s.id, { zu, zustimmung: zustimmung.trim(), ab, zweifaktor: code.trim() });\n      setOffen(false); setZustimmung("");\n    } catch (e) { setFehler(e.message); } finally { sperreRef.current = false; setCode(""); setLaeuft(false); }\n  };'],
        ['      <Field label="Wirkt ab" hint={istUpgrade ? "Upgrades können sofort (ab heute, bei Jahresvorauszahlung taggenau anteilig) oder ab einem Monatsersten wirken." : "Herabstufungen wirken frühestens ab dem Folgemonat, nie rückwirkend."}>\n        <Sel value={ab} disabled={istUpgrade && sofort} onChange={(e) => setAb(e.target.value)}>\n          {monate.map((m) => <option key={m} value={m}>{m}</option>)}</Sel></Field>\n      {istUpgrade && (\n        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, color: C.text }}>\n          <input type="checkbox" checked={sofort} onChange={(e) => setSofort(e.target.checked)} />\n          <span>Sofort wirksam (ab heute, Upgrade auf höheren Tarif)</span>\n        </label>\n      )}',
          '      <Field label="Wirkt ab" hint="Frühestens ab dem Folgemonat, nie rückwirkend.">\n        <Sel value={ab} onChange={(e) => setAb(e.target.value)}>\n          {monate.map((m) => <option key={m} value={m}>{m}</option>)}</Sel></Field>'],
        ['        <Btn kind="quiet" disabled={laeuft} onClick={() => { setOffen(false); setFehler(null); setCode(""); setZustimmung(""); setSofort(false); setZu(tarife[0] ? tarife[0].id : ""); setAb(monate[0]); }}>Abbrechen</Btn>',
          '        <Btn kind="quiet" disabled={laeuft} onClick={() => { setOffen(false); setFehler(null); setCode(""); setZustimmung(""); setZu(tarife[0] ? tarife[0].id : ""); setAb(monate[0]); }}>Abbrechen</Btn>'],
      ];
      return paare.reduce((acc, [neu, alt]) => {
        if (acc.split(neu).length !== 2) throw new Error(`W2-B-Nachtrag in betreibermandanten.jsx nicht genau einmal: ${neu.slice(0, 60)}`);
        return acc.replace(neu, () => alt);
      }, q0);
    }
    if (datei === "src/ansichten/betreiberrechnungen.jsx") {
      const neu = '            <BankAbgleichKarte\n              rechnungen={rechnungen}\n              standardMonat={monat}\n              mandanten={betreiberMandantenAuswahl(db)}\n            />';
      const alt = '            <BankAbgleichKarte\n              rechnungen={rechnungen}\n              standardMonat={monat}\n            />';
      if (q0.split(neu).length !== 2) throw new Error("W2-C-Nachtrag in betreiberrechnungen.jsx nicht genau einmal");
      return q0.replace(neu, () => alt);
    }
    return q0;
  })();
  /* S2-38 (W39b): entfernte ungenutzte Variablen/Props in betreibermandanten.jsx & selbststarts.jsx exakt zurücksetzen. */
  const rohS238 = (() => {
    const q = Object.hasOwn(W43_A2_PILOTSTATUS, datei)
      ? W43_A2_PILOTSTATUS[datei].reduce((acc, [neu, alt]) => {
        if (acc.split(neu).length !== 2) throw new Error(`W43-A2-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
        return acc.replace(neu, () => alt);
      }, rohQuelleW2)
      : rohQuelleW2;
    if (datei === "src/ansichten/betreibermandanten.jsx") {
      const neu = 'export function BetreiberMandanten({ db, akt, oeffne }) {\n  const [neu, setNeu] = useState(false);\n  const monat = paketTag().slice(0, 7);';
      const alt = 'export function BetreiberMandanten({ db, akt, oeffne }) {\n  const [neu, setNeu] = useState(false);\n  const [form, setForm] = useState({ name: "", branche: "sicherheit", tarif: "pro", kontakt: "", anschrift: "" });\n  const monat = paketTag().slice(0, 7);';
      if (q.split(neu).length !== 2) throw new Error("S2-38-Nachtrag in betreibermandanten.jsx nicht genau einmal");
      return q.replace(neu, () => alt);
    }
    if (datei === "src/ansichten/selbststarts.jsx") {
      const paare = [
        ['export function Selbststarts() {', 'export function Selbststarts({ db, akt }) {'],
        ['  const laeuftAus = liste.filter((s) => { const r = restTage(s.laeuftAb);\n    return r > 0 && r <= 7; });\n  const mitMail = liste.filter((s) => s.email);',
          '  const laeuftAus = liste.filter((s) => { const r = restTage(s.laeuftAb);\n    return r > 0 && r <= 7; });\n  const abgelaufen = liste.filter((s) => restTage(s.laeuftAb) <= 0);\n  const mitMail = liste.filter((s) => s.email);'],
      ];
      return paare.reduce((acc, [neu, alt]) => {
        if (acc.split(neu).length !== 2) throw new Error("S2-38-Nachtrag in selbststarts.jsx nicht genau einmal");
        return acc.replace(neu, () => alt);
      }, q);
    }
    return q;
  })();
  /* W19-01 (Tarif Cutover UX): transparente Tarif-/Pilot-/Status-Anzeige & Datenraum-Hinweis in EigeneDatenraeume (0 Farb-/Formliterale). */
  const rohW19 = datei === "src/ansichten/betreibermandanten.jsx"
    ? (() => {
        const quell = rohS238;
        const neuEig = `/* Über „Neuer Mandant“ angelegte Betriebe liegen in eigenen Datenräumen, nicht in db.mandanten. */
function eigRaumStatusInfo(r) {
  const roh = typeof r?.status === "string" ? r.status.trim() : "";
  if (!roh) return { label: "Status im Datenraum", tone: undefined, vermerkt: false };
  const bekannt = STATUS.find((x) => x.id === roh);
  return bekannt ? { label: bekannt.label, tone: bekannt.tone, vermerkt: true } : { label: roh, tone: undefined, vermerkt: true };
}
function eigRaumTarifInfo(r) {
  const roh = typeof r?.tarif === "string" ? r.tarif.trim() : "";
  if (!roh) return { label: "Tarif im Datenraum", tone: "warn", vermerkt: false };
  const pv = typeof r?.preisversion === "string" && r.preisversion.trim() ? r.preisversion.trim() : AKTUELLE_PREISVERSION;
  let stufen = [];
  try { stufen = stufenFuer(pv); } catch { stufen = []; }
  const st = stufen.find((t) => t.id === roh);
  return { label: st ? \`Tarif \${st.name}\` : \`Tarif \${roh}\`, tone: undefined, vermerkt: true };
}
function eigRaumPilot(r) {
  return r?.pilot === true
    || (!!r?.pilot && typeof r.pilot === "object"
      && (r.pilot.aktiv === true || (typeof r.pilot.seit === "string" && r.pilot.seit.trim() !== "")));
}
function EigeneDatenraeume({ protokoll }) {
  const raeume = eigeneDatenraeumeAusProtokoll(protokoll);
  if (!raeume.length) return null;
  return (
    <Card style={{ marginTop: 20 }}>
      <CardHead>Betriebe in eigenen Datenräumen</CardHead>
      <div style={{ padding: "14px var(--pad-x)", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
        Über „Neuer Mandant“ angelegt. Sie stehen nicht in der Liste oben und zählen nicht in die Kennzahlen.
        {" "}Tarif-, Pilot- und Statusdaten liegen isoliert im jeweiligen Datenraum und werden hier nur angezeigt, sofern sie im Protokollvermerk stehen — niemals geschätzt.
      </div>
      {raeume.map((r) => {
        const st = eigRaumStatusInfo(r);
        const tf = eigRaumTarifInfo(r);
        const istPilot = eigRaumPilot(r);
        const fehlend = [!tf.vermerkt ? "Tarif" : null, !st.vermerkt ? "Status" : null].filter(Boolean);
        return (
        <div key={r.raum} style={{ padding: "14px var(--pad-x)", borderTop: \`1px solid \${C.lineSoft}\` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 15, fontWeight: 620 }}>{r.name}</span>
            <Pill size="sm" tone={st.tone}>{st.label}</Pill>
            <Pill size="sm" tone={tf.tone}>{tf.label}</Pill>
            {istPilot && <Pill size="sm" tone="warn">Pilot</Pill>}
          </div>
          <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {typeof r.angelegt === "string" ? fDatum(r.angelegt.slice(0, 10)) : "—"} ·
            {" "}{zahl(r.zugaenge)} Zugänge · Datenraum <code style={{ ...NUM }}>{r.raum}</code>
          </div>
          <div style={{ fontSize: 12, color: C.dimmer, marginTop: 4, lineHeight: 1.45 }}>
            {fehlend.length > 0
              ? <>Hinweis: {fehlend.join(" und ")} {fehlend.length === 1 ? "ist" : "sind"} im Protokollvermerk nicht hinterlegt. Für verbindliche Vertragsdaten oder eine Tarifzuweisung bitte direkt im Datenraum prüfen (mit Betreiber-Sitzung und zweitem Faktor).</>
              : <>Aus Protokollvermerk; verbindliche Tarif-, Pilot- und Statusänderungen nur im Datenraum (mit Betreiber-Sitzung und zweitem Faktor).</>}
          </div>
          <RaumZugaenge raum={r.raum} />
        </div>);
      })}
    </Card>);
}`;
        const altEig = `/* Über „Neuer Mandant“ angelegte Betriebe liegen in eigenen Datenräumen, nicht in db.mandanten. */
function EigeneDatenraeume({ protokoll }) {
  const raeume = eigeneDatenraeumeAusProtokoll(protokoll);
  if (!raeume.length) return null;
  return (
    <Card style={{ marginTop: 20 }}>
      <CardHead>Betriebe in eigenen Datenräumen</CardHead>
      <div style={{ padding: "14px var(--pad-x)", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
        Über „Neuer Mandant“ angelegt. Sie stehen nicht in der Liste oben und zählen nicht in die Kennzahlen.
      </div>
      {raeume.map((r) => (
        <div key={r.raum} style={{ padding: "14px var(--pad-x)", borderTop: \`1px solid \${C.lineSoft}\` }}>
          <div style={{ fontSize: 15, fontWeight: 620 }}>{r.name}</div>
          <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {typeof r.angelegt === "string" ? fDatum(r.angelegt.slice(0, 10)) : "—"} ·
            {" "}{zahl(r.zugaenge)} Zugänge · Datenraum <code style={{ ...NUM }}>{r.raum}</code>
          </div>
          <RaumZugaenge raum={r.raum} />
        </div>))}
    </Card>);
}`;
        if (quell.split(neuEig).length !== 2) throw new Error("W19-01-Nachtrag in betreibermandanten.jsx nicht genau einmal");
        return quell.replace(neuEig, () => altEig);
      })()
    : rohS238;
  const rohW42 = Object.hasOwn(W42_S206_UNIFY, datei)
    ? W42_S206_UNIFY[datei].reduce((acc, [neu, alt]) => {
      if (acc.split(neu).length !== 2) throw new Error(`W42-S206-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
      return acc.replace(neu, () => alt);
    }, rohW19)
    : rohW19;
  const rohInt3 = Object.hasOwn(NACHTRAG_INT3_W25F, datei)
    ? NACHTRAG_INT3_W25F[datei].reduce((acc, [neu, alt]) => {
      if (acc.split(neu).length !== 2) throw new Error(`INT3-W25F-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
      return acc.replace(neu, () => alt);
    }, rohW42)
    : rohW42;
  const rohW38 = datei === W38_C06_RECHNUNGEN.datei
    ? W38_C06_RECHNUNGEN.stellen.reduce((acc, [neu, alt]) => {
      if (acc.split(neu).length !== 2) throw new Error(`W38-C06-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
      return acc.replace(neu, () => alt);
    }, rohInt3)
    : rohInt3;
  const rohW34 = datei === W34_IMPRESSUM_RECHNUNGEN.datei
    ? W34_IMPRESSUM_RECHNUNGEN.stellen.reduce((acc, [neu, alt]) => {
      if (acc.split(neu).length !== 2) throw new Error(`W34-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
      return acc.replace(neu, () => alt);
    }, rohW38)
    : rohW38;
  const rohW25 = datei === NACHTRAG_W25_UI_RECHNUNGEN.datei
    ? NACHTRAG_W25_UI_RECHNUNGEN.stellen.reduce((acc, [neu, alt]) => {
      if (acc.split(neu).length !== 2) throw new Error(`W25-UI-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
      return acc.replace(neu, () => alt);
    }, rohW34)
    : rohW34;
  const rohW26VorTarif = Object.hasOwn(NACHTRAG_W26_W13, datei)
    ? NACHTRAG_W26_W13[datei].reduce((acc, [neu, alt]) => (acc.split(neu).length === 2 ? acc.replace(neu, () => alt) : acc), rohW25)
    : rohW25;
  const rohW26 = datei === "src/ansichten/betreibermandanten.jsx"
    ? [
        ['import { AKTUELLE_PREISVERSION, tarifImMonat } from "../../server/lib/preise.mjs";', 'import { AKTUELLE_PREISVERSION } from "../../server/lib/preise.mjs";'],
        ['  const aktuellTarif = tarifImMonat(s, laufend);\n  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== aktuellTarif);', '  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== s?.tarif);'],
        ['  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const stufen = stufenFuer(preisversionFuer(s));\n  const name = (stufen.find((t) => t.id === aktuellTarif) || { name: aktuellTarif || "—" }).name;\n  const zielName = vorgemerkt ? (stufen.find((t) => t.id === vorgemerkt.zu_tarif) || { name: vorgemerkt.zu_tarif || "—" }).name : null;', '  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const name = (stufenFuer(preisversionFuer(s)).find((t) => t.id === s.tarif) || { name: s.tarif || "—" }).name;'],
        ['    <Pill size="sm">{vorgemerkt ? `${zielName} ab ${vorgemerkt.ab}` : name}</Pill>', '    <Pill size="sm">{vorgemerkt ? `${name} ab ${vorgemerkt.ab}` : name}</Pill>'],
      ].reduce((acc, [neu, alt]) => (acc.split(neu).length === 2 ? acc.replace(neu, () => alt) : acc), rohW26VorTarif)
    : datei === "src/ansichten/preisgestaltung.jsx"
      ? [
          ['  tarifImMonat,\n  tarifVon,', '  tarifVon,'],
          ['  const heuteTag = heute();\n  const laufenderMonat = heuteTag.slice(0, 7);\n  const wirksamAb = folgemonatsanfang(heuteTag);\n  const wirkungsMonat = wirksamAb.slice(0, 7);\n  const pv = preisversion(preisversionFuer(m, wirkungsMonat));\n  const tarifInfo = tarifVon(pv, m ? tarifImMonat(m, laufenderMonat) : undefined);', '  const heuteTag = heute();\n  const wirksamAb = folgemonatsanfang(heuteTag);\n  const wirkungsMonat = wirksamAb.slice(0, 7);\n  const pv = preisversion(preisversionFuer(m, wirkungsMonat));\n  const tarifInfo = tarifVon(pv, m && m.tarif);'],
        ].reduce((acc, [neu, alt]) => (acc.split(neu).length === 2 ? acc.replace(neu, () => alt) : acc), rohW26VorTarif)
      : rohW26VorTarif;
  const roh = Object.hasOwn(NACHTRAG_P29_W03, datei)
    ? NACHTRAG_P29_W03[datei].reduce((acc, [neu, alt]) => (acc.split(neu).length === 2 ? acc.replace(neu, () => alt) : acc), rohW26)
    : rohW26;
  let t = ohneRaumZugaenge(datei, ohneFb316Pakete(datei, ohneFb610Betreiberdetail(datei, ohneFb609(datei, ohneFb606(datei, ohneNutzerablaeufe2(datei, ohneTelefonTeil7(datei, ohneW71Nachtrag(datei, ohneCr05VisNachtrag(datei, ohneFcP2Fb211(datei, ohneP272Betreiberdetail(datei, ohneP27AbnahmeBetreiberdetail(datei, ohneW4W5PaketeAlias(datei, ohneW12PilotModus(datei, roh)))))))))))))).replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
    const s = stellen[i++];
    if (!s || s.stufe !== stufe) return m;          // fällt unten über die Prüfsumme auf
    return `borderRadius: ${s.alt}`;
  });
  if (datei === FARBE.datei) t = t.replace(FARBE.nachher, FARBE.vorher);
  if (datei === NACHTRAG_W37_PAKETE.datei)
    for (const [neu, alt] of NACHTRAG_W37_PAKETE.stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  if (datei === NACHTRAG_W36_PAKETE.datei)
    for (const [neu, alt] of NACHTRAG_W36_PAKETE.stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  if (datei === NACHTRAG_W33_PAKETE.datei)
    for (const [neu, alt] of NACHTRAG_W33_PAKETE.stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  if (datei === NACHTRAG_PILOT.datei)
    for (const [neu, alt] of NACHTRAG_PILOT.stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  for (const n of [NACHTRAG_PROD06_PREISGESTALTUNG, NACHTRAG_SURGE_W84_PREISGESTALTUNG, NACHTRAG_SURGE_W85_ANLEGEN, NACHTRAG_S24_28_ANLEGEN, ...NACHTRAG_P0_ABRECHNUNG, ...NACHTRAG_W69_AUDIT, ...NACHTRAG_W40_WCAG, NACHTRAG_W36_ANLEGEN, NACHTRAG_W66_MANDANTENRECHNER, NACHTRAG_W36_RECHNER, NACHTRAG_W14, ...NACHTRAG_KONSOLE_1213, NACHTRAG_LISTE, NACHTRAG_S34A, NACHTRAG_EINMAL, ...NACHTRAG_STOER, NACHTRAG_TARIFTEXT, NACHTRAG_W38_INKLUSIV, NACHTRAG_ROLLENNAMEN, NACHTRAG_W89, NACHTRAG_S7, NACHTRAG_ANLEGEN, NACHTRAG_FB615_RECHNUNGEN, NACHTRAG_WR_ABRECHNUNG, NACHTRAG_W11_BANK, NACHTRAG_W65_RECHNUNGEN, NACHTRAG_RECHNER, NACHTRAG_DETAIL, NACHTRAG_MANDANTEN, NACHTRAG_W52_LAGE, NACHTRAG_W55, NACHTRAG_W71, NACHTRAG_W72, NACHTRAG_RECHNUNGSKNOPF, NACHTRAG_W44_PERSONEN, NACHTRAG_W45_DETAIL_PERSONEN, NACHTRAG_BE12_PAKETE, NACHTRAG_RETTUNG]) if (datei === n.datei)
    for (const [neu, alt] of n.stellen) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  t = ohneW215(datei, t);   // W215: zuerst zurück, danach greifen die älteren Nachträge wie bisher
  return { text: t, ersetzt: i };
}

describe("V4-3b Betreiberkonsole: Messung", () => {
  it("keine Form- und keine Farbliterale, alle 14 Dateien mit V4-Form und „voll V4“", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[SCHNITT];
    expect(e.sichtbar).toBe(21); /* W-KIM-04 (28.12.2026): +betreiber-ki-kosten.jsx (0 Form-/Farbliterale, 3 dynamische Balkenbreiten). Vorher 20. */ /* M22 W10 (22.12.2026): +betreiber-ki-loeschkontrolle.jsx (0 Form-/Farbliterale, 0 Inline-Stile). Vorher 19. */ /* FB6-14 (20.12.2026): +betreiber-governance.jsx (0 Form-/Farbliterale, 0 Inline-Stile). Vorher 18. */ /* FB6-08 (20.12.2026): +betreiberdienstmodelle.jsx (0 Form-/Farbliterale). Vorher 17. */ /* W65 Sammelintegration (19.12.2026): +betreibergrosskunden.jsx, +betreiberrabatte.jsx, +einrichtungszugriff.jsx (0 Form-/Farbliterale). Vorher 14. */
    expect(e.ohneForm).toEqual([]);
    expect(e.farbLiterale).toBe(0);
    expect(e.farbrein).toBe(e.sichtbar);
    expect(e.formErreicht).toBe(e.sichtbar);
    const mitLiteral = inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT && x.formLiterale > 0).map((x) => x.datei);
    expect(mitLiteral).toEqual([]);
    expect(e.voll).toBe(e.sichtbar);
  }, 60000);

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel", async () => {
    const inv = await inventar();
    const dateien = ohneNeuW107(SCHNITT, inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei).sort());
    /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs NEU_SEIT_BASIS_W107): lohnfreigabe-freigaben.jsx hat keine Basis (kein alter Wert); streng geprüft in befundeNeuW107. */
    expect(neuW107(SCHNITT)).toEqual(["src/ansichten/betreiber-governance.jsx", "src/ansichten/betreiber-ki-kosten.jsx", "src/ansichten/betreiber-ki-loeschkontrolle.jsx", "src/ansichten/betreiberdienstmodelle.jsx", "src/ansichten/betreibergrosskunden.jsx", "src/ansichten/betreibermeldungen.jsx", "src/ansichten/betreiberrabatte.jsx", "src/ansichten/einrichtungszugriff.jsx", "src/ansichten/lohnfreigabe-freigaben.jsx"]);
    expect(befundeNeuW107(SCHNITT, inv, ladeBasisFixture(WURZEL), lies)).toEqual([]);
    expect(Object.keys(BETREIBER_ZUORDNUNG).sort()).toEqual(dateien);
    for (const [datei, stellen] of Object.entries(BETREIBER_ZUORDNUNG)) {
      for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${datei}: ${s.wo} (${s.alt})`).toBe(s.stufe);
      expect(stufenIn(lies(datei)), datei).toEqual(stellen.map((s) => s.stufe));
    }
    expect(Object.values(BETREIBER_ZUORDNUNG).flat()).toHaveLength(10);
  }, 60000);

  it("Tabellenwerte alt/kante stimmen mit der Basis überein, ohne Git aus der Fixture (Review #442 B2, #443 B1)", () => {
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte[SCHNITT].basis.startsWith(BASIS)).toBe(true);
    expect(abgleichMitFixture(fx, SCHNITT, BETREIBER_ZUORDNUNG, lies)).toEqual([]);
  });

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf sichtbar übersprungen", (ctx) => {
    const g = gitGegenprobe(WURZEL, ladeBasisFixture(WURZEL), SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("Rückrechnung: nur Radiuswerte und das Farbliteral geändert, sonst byte-gleich zur Basis (ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    for (const datei of Object.keys(BETREIBER_ZUORDNUNG)) {
      const r = rueckgerechnet(datei);
      expect(r.ersetzt, `${datei}: Anzahl Stufen`).toBe(BETREIBER_ZUORDNUNG[datei].length);
      if (datei === NACHTRAG_PREISQUELLE.datei) {
        expect(fx.dateien[datei].sha256, `${datei}: Basis der Fixture`).toBe(NACHTRAG_PREISQUELLE.basis);
        expect(sha256(r.text), `${datei}: Stand des Nachtrags Preisquelle`).toBe(NACHTRAG_PREISQUELLE.neu);
        continue;
      }
      if (datei === NACHTRAG_RECHNER_1219.datei) {
        expect(fx.dateien[datei].sha256, `${datei}: Basis der Fixture`).toBe(NACHTRAG_RECHNER_1219.basis);
        expect(sha256(r.text), `${datei}: Stand des Nachtrags Rechner 2026-12-19`).toBe(NACHTRAG_RECHNER_1219.neu);
        continue;
      }
      if (datei === NACHTRAG_SELBSTSTARTS_W12.datei) {
        expect(fx.dateien[datei].sha256, `${datei}: Basis der Fixture`).toBe(NACHTRAG_SELBSTSTARTS_W12.basis);
        expect(sha256(r.text), `${datei}: Stand des Nachtrags Selbststarts W12`).toBe(NACHTRAG_SELBSTSTARTS_W12.neu);
        continue;
      }
      expect(sha256(ohneDemoRegistrierung(datei, ohneW24Z5Betreiberdetail(datei, ohneW25Betreibermandanten(datei, ohneW61Betreibermandanten(datei, r.text))))), `${datei}: zurückgerechnet = Basis`).toBe(fx.dateien[datei].sha256);
    }
  });

  it("Mutation der Tabelle (alt, kante, Stufe) fällt ohne Git auf", () => {
    const fx = ladeBasisFixture(WURZEL);
    const d = "src/ansichten/mandantneuanlegen.jsx";
    const echt = BETREIBER_ZUORDNUNG[d];
    const t = (stellen) => ({ [d]: stellen });
    expect(abgleichMitFixture(fx, SCHNITT, t(echt), lies)).toEqual([]);
    expect(abgleichMitFixture(fx, SCHNITT, t(echt.map((s, i) => (i === 2 ? { ...s, alt: 12 } : s))), lies))
      .toEqual([`${d}: Auswahl Zugangsart: Basis 10, Tabelle alt 12`]);
    const m = "src/ansichten/betreibermandanten.jsx";
    expect(abgleichMitFixture(fx, SCHNITT, { [m]: [{ ...BETREIBER_ZUORDNUNG[m][0], kante: 22 }] }, lies))
      .toEqual([`${m}: Rollenkürzel 21×21: kante 22 nicht im Stilobjekt der Basis`]);
    /* Stufe: 10 liegt gleich weit von klein (8) und mittel (12); die Regel nimmt die größere. */
    expect(regelStufe(10)).toBe("mittel");
    expect(regelStufe(7, 21)).toBe("klein");
  });

  it("kein neuer Übergang (V4-2d): keine Datei der Hauptansicht hat einen Übergang", () => {
    for (const datei of Object.keys(BETREIBER_ZUORDNUNG)) {
      expect((ohneKommentare(lies(datei)).match(/transition/gi) || []).length, datei).toBe(0);
    }
  });
});

describe("V4-3b Betreiberkonsole: Farbe", () => {
  it("Monatspreis-Kachel: C.bg statt rgba-Literal, sonst unverändert", () => {
    const q = ohneKommentare(lies(FARBE.datei));
    expect(q).not.toMatch(/rgba?\(|#[0-9a-fA-F]{3,8}\b/);
    expect(q.split(FARBE.nachher)).toHaveLength(2);
  });

  it("Schrift auf der Kachel hell und dunkel nicht schlechter als vorher (1.4.3); Kachel gegen Fläche festgeschrieben", () => {
    const werte = {};
    for (const thema of ["hell", "dunkel"]) {
      const p = v4AlsAltePalette(thema);
      const vorher = altMisch(0.06, p.flaeche);
      /* V4-Tokens Version 2 (Designreferenz 2026-12-03): Der Referenzgrund (hell #d9e4e8) ist kräftiger als die alte
         6-%-Tönung; „nicht schlechter als vorher“ gilt gegen die überholte Palette nicht mehr. Es bleibt die
         Anforderung selbst: jede Schrift auf der Kachel >= 4,5:1 (1.4.3). */
      for (const f of ["text", "dim", "dimmer", "accent"]) {
        expect(kontrastVon(p[f], p.bg), `${thema}: ${f}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(kontrastVon(p.dimmer, p.bg), `${thema}: kleinste Schrift (10,5 px) >= 4,5:1`).toBeGreaterThanOrEqual(4.5);
      const r = (x) => Math.round(x * 1000) / 1000;
      werte[thema] = { vorher: r(kontrastVon(vorher, p.flaeche)), jetzt: r(kontrastVon(p.bg, p.flaeche)) };
    }
    /* Kachel gegen die Kartenfläche (kein 1.4.11-Fall: die Kachel trägt den Rahmen der Klasse .karte, unverändert):
       hell praktisch gleich, dunkel war die Tönung vorher kaum sichtbar. V4-Tokens Version 2 (Designreferenz): neu
       festgeschrieben (vorher hell 1,111/1,11, dunkel 1,003/1,224); die Kachel hebt sich in beiden Themes ab. */
    /* Version 4 (Crystal 1.5): neu festgeschrieben; Version 3 hell 1,111/1,295, dunkel 1,014/1,096. */
    expect(werte).toEqual({ hell: { vorher: 1.112, jetzt: 1.142 }, dunkel: { vorher: 1.02, jetzt: 1.141 } });
  });
});

describe("V4-3b Betreiberkonsole: Darstellung", () => {
  const db = () => demobestand();

  it("Mandantenliste: Rollenkürzel klein, Monatspreis-Kachel C.bg, kein fester Radius, Texte unverändert", () => {
    const x = renderToStaticMarkup(h(BetreiberMandanten, { db: db(), akt: {}, oeffne: () => {} }));
    expect(x).toContain("border-radius:var(--v4-r-klein)");
    expect(x).not.toMatch(/border-radius:7px/);
    expect(x).not.toContain("rgba(43,52,64");
    expect(x).toContain(`background:${C.bg}`);
    expect(x).toContain("Monatspreis");
    expect(x).toContain("Mandant anlegen");
    expect(x).toContain("Diese Ansicht enthält keine personenbezogenen Daten.");
  });

  it("Mandantendetail: Symbole der Abrechnung klein, kein fester Radius 8, Überschrift unverändert", () => {
    const b = db();
    const x = renderToStaticMarkup(h(BetreiberDetail, { db: b, akt: {}, mandantId: b.mandanten[0].id, zurueck: () => {} }));
    expect(x).toContain("Aktuelle Abrechnung");
    expect(x).toContain("width:24px;height:24px;border-radius:var(--v4-r-klein)");
    expect(x).not.toMatch(/border-radius:8px/);
  });

  it("Mandantenanlage: Feld des zweiten Faktors und Knöpfe unverändert, kein fester Radius aus der Datei", () => {
    const x = renderToStaticMarkup(h(MandantNeuAnlegen, { db: db(), akt: {}, onFertig: () => {} }));
    expect(x).toContain("Code aus der Authenticator-App (zweiter Faktor)");
    expect(x).toContain("Anlegen und Zugänge erzeugen");
    expect(x).toContain("Abbrechen");
    expect(x).toContain("border-radius:var(--v4-r-mittel)");
    expect(x).not.toMatch(/border-radius:10px/);
  });

  it("Rechnungen: Spalte Zugänge zeigt r.personen (kein „–“ bei fehlendem r.zugaenge)", () => {
    const b = db();
    const rg = {
      nummer: "202702-AABBCCDD1122",
      mandant: "Synth GmbH",
      zeitraum: "Februar 2027",
      personen: 14,
      netto: 69,
      steuer: 13.11,
      brutto: 82.11,
      faellig: "2027-02-15",
    };
    const x = renderToStaticMarkup(h(BetreiberRechnungen, { db: { ...b, rechnungen: [rg] }, akt: {} }));
    expect(x).toContain('data-label="Zugänge"');
    expect(x).toMatch(/data-label="Zugänge"[^>]*>14<\/td>/);
    expect(x).not.toMatch(/data-label="Zugänge"[^>]*>–<\/td>/);
  });

  it("Mandantendetail: Rechnungszeile zeigt r.personen (kein „–“ bei fehlendem r.zugaenge)", () => {
    const b = db();
    const m = b.mandanten[0];
    const rg = {
      nummer: "202702-AABBCCDD1122",
      mandantId: m.id,
      mandant: m.name,
      zeitraum: "Februar 2027",
      personen: 14,
      netto: 69,
      steuer: 13.11,
      brutto: 82.11,
      faellig: "2027-02-15",
    };
    const x = renderToStaticMarkup(h(BetreiberDetail, { db: { ...b, rechnungen: [rg] }, akt: {}, mandantId: m.id, zurueck: () => {} }));
    expect(x).toContain("Februar 2027 · 14 Zugänge");
    expect(x).not.toContain("Februar 2027 · – Zugänge");
  });
});
