#!/usr/bin/env node
/* ==========================================================================
   WP-48 — MESSUNG TEILSPEICHERUNG (Entwurf, nur lesend/synthetisch)

   Misst, wie groß die Teile eines Bestands sind und was das heutige
   Vollspeichern gegenüber einem Teilspeichern (nur geänderte Monatsscherben
   plus Kern) kostet. Ändert keinen Produktcode und keine echten Daten:
   Der Bestand ist synthetisch, geschrieben wird nur in ein frisches
   Verzeichnis unter dem Temp-Ordner, das am Ende gelöscht wird.

     node werkzeug/wp48-messung.mjs                       Matrix 60/150/400 × 12/24/36
     node werkzeug/wp48-messung.mjs --personen 150 --monate 12
     node werkzeug/wp48-messung.mjs --ohne-ablage         nur Größen und Rechenzeiten
     node werkzeug/wp48-messung.mjs --json                Ergebnis zusätzlich als JSON
     node werkzeug/wp48-messung.mjs --abschluss [--personen 400 --monate 36]
                                                          Monatsabschluss über den echten Handler: voller Weg,
                                                          Stufe a, Stufe b (WP-48.7); Sonde an der Raumsperre
     node werkzeug/wp48-messung.mjs --teilput [--wiederholungen 3]
                                                          GET, Teil-PUT, Voll-PUT, Abschluss über den Handler
     node werkzeug/wp48-messung.mjs --abnahme [--wiederholungen 20]
                                                          W122 (WP-48.9): je Zelle Teil-PUT mit p95 und Abschluss,
                                                          bewertet nach Abschnitt 4.4 (ABNAHME_ZIELE), JSON je Zeile
     node werkzeug/wp48-messung.mjs --teilput|--abnahme [--b-modus dauer|oberflaeche] [--b-takt <ms>]
                                                          [--bremsen an|ohne-lesen|ohne-schreiben|ohne-alle] [--inkrementell]
                                                          W217: Nebenbetrieb B ununterbrochen oder auf Oberflächenrate; Lese-/
                                                          Schreibbremse des Produkts für den Messlauf aus; Fehlerstatus und
                                                          Antwortkörper von B (bFehlerStatus, bFehlerProben)
     node werkzeug/wp48-messung.mjs --stempel [--parallel 50 --runden 2 --ohne-abschluss --fehler]
                                                          W133: parallele Stempel (Runde 1 samt einem Abschluss) über
                                                          den Handler mit der echten Stempelbremse; Stempel p50/p95/max,
                                                          Statuszählung, Schleife, anderer Betrieb, /gesund, Platte je Raum

     node werkzeug/wp48-messung.mjs --server [--personen 150 --monate 24]
                                                          echter Server (nur über werkzeug/isoliert.sh): heute, Teilweg,
                                                          Lesefenster; Zeiten, Antwortgrößen, Spitzenspeicher, Gleichzeitigkeit

   Datenmenge: ein Betrieb in der Gestalt des Demobestands (src/App.jsx,
   baueMandant: Pflegebetrieb, Personen mit Qualifikationen, Nachweisen,
   Verfügbarkeitsraster, Einschränkungen …), hochskaliert auf n Personen in
   8 Einheiten. Schichtfolge F F S S N N - - - je Einheit versetzt. Je
   Diensttag eine bestätigte Ist-Zeit (erfassung, ~60 B) und ein Stempel
   (einstempeln, ~300 B wie /api/stempeln ihn ablegt); Abweichungen vom
   Rhythmus an ~8 % der Personentage. Die Monate enden mit dem laufenden
   Monat 2026-11 (dort nur Plan bis heute).

   Gemessen je Zelle:
   - Größen: Bestand gesamt, Kern, je Feld, Scherben (Anzahl, Mittel, Max),
     PUT-Rumpf heute (ganzer Bestand) gegen RUMPF_MAX, Teil-PUT für typische
     Änderungen (eine Einteilung im laufenden Monat; eine Stammdatenänderung).
   - Rechenzeiten (Median aus 3): JSON.stringify/parse des Ganzen,
     zerlegen, Fingerabdrücke aller Scherben, Fingerabdruck einer Scherbe.
   - Ablage (Dateien, wie in Produktion): erstes Schreiben, strenges Lesen,
     bestandSchreiben mit einer geänderten Einteilung (heutiger Weg, ohne
     Rechteprüfung) und ein Prototyp-Teilschreiben (Journal + Kern-Metadaten
     + eine Scherbe + Vermerk + Zeiger) als Untergrenze.
   ========================================================================== */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createHash, randomBytes } from "node:crypto";

export const RUMPF_MAX = 6 * 1024 * 1024;   // wie server/funktionen/daten.mjs
export const BESTAND_VERSION = 9;           // wie VERSION in src/migration.js und server/lib/leerbetrieb.mjs
const HEUTE = "2026-11-03";
export const LAUFEND = HEUTE.slice(0, 7);
/** Vorgabe-Startwert des Zufallsgenerators von bestandErzeugen (unverändert seit W122). */
export const SEED_VORGABE = 0x9e3779b9;

/* ---------------------------------------------------------------- Kalender */
const monatPlus = (monat, n) => {
  const [j, m] = monat.split("-").map(Number);
  const z = j * 12 + (m - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
/** Die `anzahl` Monate bis einschließlich `bis`, älteste zuerst. */
export const monateBis = (bis, anzahl) => Array.from({ length: anzahl }, (_, i) => monatPlus(bis, i - anzahl + 1));
const tageDes = (monat) => {
  const [j, mo] = monat.split("-").map(Number);
  const n = new Date(Date.UTC(j, mo, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${monat}-${String(i + 1).padStart(2, "0")}`);
};
const tagIndex = (d) => Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);

/* ------------------------------------------------- Synthetischer Betrieb */
const ZYKLUS = ["F", "F", "S", "S", "N", "N", "-", "-", "-"];
const DIENSTE = {
  F: { start: "06:00", ende: "14:00" }, S: { start: "13:30", ende: "21:30" }, N: { start: "21:15", ende: "06:15" },
};

/** Eine Person in der Gestalt des Demobestands (ohne echte Personendaten). */
function person(i, einheitId) {
  return {
    id: `p${i + 1}`, vorname: `Vorname${i + 1}`, nachname: `Nachname${i + 1}`, funktion: i % 9 === 0 ? "Schichtleitung" : "Fachkraft",
    email: `person${i + 1}@beispiel.invalid`, zugehoerigkeit: [{ ab: "2024-01-01", einheitId }],
    eintritt: "2024-01-01", austritt: null, wochenstunden: 39, urlaubsanspruch: 30, urlaubsuebertrag: i % 5 === 0 ? 3 : 0,
    stundenuebertrag: -12.5, qualifikationen: ["q1", ...(i % 3 === 0 ? ["q3"] : [])],
    qualNachweise: [{ qualId: "q1", ablauf: "2027-05-01", datei: null }, ...(i % 3 === 0 ? [{ qualId: "q3", ablauf: null, datei: null }] : [])],
    einschraenkungen: { keineNacht: false, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
    teilzeit: null, springer: false, rolle: i === 0 ? "leitung" : i % 9 === 1 ? "subplaner" : "mitarbeiter",
    bereich: i === 0 ? "ALLE" : einheitId,
    verfuegbarkeit: i % 6 === 0 ? { aktiv: true, raster: Array.from({ length: 21 }, (_, k) => !(k % 3 === 2 && k < 9)) }
      : { aktiv: false, raster: Array(21).fill(true) },
    nachweise: [], kontrastmodus: false, einfuehrung: { erledigt: true, schritt: 0 }, notiz: "", einarbeitung: null,
    benachrichtigung: { push: false, briefing: true, briefingZeit: "06:30" }, rolleSeit: "2024-01-01", status: "aktiv",
    imSchichtdienst: i !== 0, qualifikationenGeprueft: true,
  };
}

/**
 * Synthetischer Bestand: ein Raum, ein Betrieb, n Personen, Monatsdaten für `monate`.
 * @param {number} n
 * @param {string[]} monate
 * @param {number} [seed]  Startwert des Zufallsgenerators (W217: fest, damit jeder Lauf denselben Bestand erzeugt)
 */
export function bestandErzeugen(n, monate, seed = SEED_VORGABE) {
  const einheiten = Array.from({ length: 8 }, (_, i) => ({ id: `e${i + 1}`, name: `Wohnbereich ${i + 1}`, kurz: `W${i + 1}` }));
  const mindest = { mo_do: 3, fr: 3, sa: 2, so: 2 };
  const dienstarten = Object.entries(DIENSTE).map(([id, z]) => ({ id, name: `Dienst ${id}`, kurz: id, ...z, pause: 30,
    farbe: "#3D7A5A", form: "regel", mindest, mindestQual: { q1: 1 } }));
  const personen = Array.from({ length: n }, (_, i) => person(i, einheiten[i % 8].id));
  const m = {
    id: "m-lindenhof", name: "Messbetrieb (Gestalt Demobestand)", branche: "pflege", einheitLabel: "Wohnbereich",
    bundesland: "NW", tarif: "pro", status: "aktiv", seit: "2024-04-15", stichtag: null, rabattGrund: 0,
    kontakt: "leitung@beispiel.invalid", anschrift: "Musterweg 1\n00000 Musterstadt",
    anker: "2024-01-01", zyklus: { wochen: 9, tage: ZYKLUS, vorlage: "v-mess" },
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, maxUrlaubJeEinheit: 3, sollWochenstunden: 39,
      ausgleichGrenze: 40, ausgleichFristMonate: 6, aufbewahrungMonate: 24, planFreigabePflicht: true },
    standorte: [{ id: "s1", name: "Haus", land: "NW", lat: 51.5, lon: 7.4, radius: 150 }],
    einheiten, qualifikationen: [{ id: "q1", name: "Pflegefachkraft", kurz: "PFK", fachkraft: true },
      { id: "q2", name: "Praxisanleitung", kurz: "PA" }, { id: "q3", name: "Erste Hilfe", kurz: "EH", gueltigMonate: 24 }],
    dienstarten, personen, abwesenheiten: [], dienstbuch: [], anfragen: [], nachrichten: [], aushang: [], notizen: {},
    uebergaben: [], ansichten: [], wuensche: [], einarbeitung: [], planstaende: {}, freigaben: {},
    abweichungen: {}, erfassung: {}, einstempeln: {},
  };
  /* Abwesenheiten (Kern, wächst nur mäßig): je Person zwei Urlaubsblöcke im Jahr. */
  for (const p of personen) for (const monat of monate.filter((_, k) => k % 6 === 2))
    m.abwesenheiten.push({ id: `a-${p.id}-${monat}`, personId: p.id, art: "urlaub", von: `${monat}-10`, bis: `${monat}-16`, notiz: "" });
  let z = seed >>> 0;
  const zufall = () => { z = (z * 1664525 + 1013904223) >>> 0; return z / 2 ** 32; };
  for (const monat of monate) for (const d of tageDes(monat)) {
    const vergangen = d < HEUTE;
    const tag = tagIndex(d);
    for (let i = 0; i < personen.length; i++) {
      const p = personen[i];
      const k = `${p.id}|${d}`;
      let dienst = ZYKLUS[((tag + (i % 8)) % ZYKLUS.length + ZYKLUS.length) % ZYKLUS.length];
      if (zufall() < 0.08) { dienst = ["F", "S", "N", "-"][Math.floor(zufall() * 4)]; m.abweichungen[k] = dienst; }
      if (dienst === "-" || !vergangen) continue;
      const da = DIENSTE[dienst];
      m.erfassung[k] = { start: da.start, ende: da.ende, bestaetigt: true, grund: "" };
      m.einstempeln[k] = { start: da.start, startAm: `${d}T05:00:00.000Z`, ortStart: "innerhalb", innerhalbStart: true,
        geprueftStart: true, abstandStart: 42, ende: da.ende, endeAm: `${d}T13:00:00.000Z`, ortEnde: "innerhalb",
        innerhalbEnde: true, geprueftEnde: true, abstandEnde: 37, markierungen: [] };
    }
  }
  return { mandanten: [m], betreiber: { name: "Mess-Betreiber" }, session: null, version: BESTAND_VERSION };
}

/* -------------------------------------------------------------- Messhilfen */
const mb = (bytes) => Math.round((bytes / 1048576) * 100) / 100;
const kb = (bytes) => Math.round(bytes / 1024);
const groesse = (x) => Buffer.byteLength(JSON.stringify(x));
function zeit(fn, wiederholungen = 3) {
  const t = [];
  let erg;
  for (let i = 0; i < wiederholungen; i++) { const a = performance.now(); erg = fn(); t.push(performance.now() - a); }
  t.sort((a, b) => a - b);
  return { ms: Math.round(t[Math.floor(t.length / 2)]), erg };
}
async function zeitAsync(fn) { const a = performance.now(); const erg = await fn(); return { ms: Math.round(performance.now() - a), erg }; }

/** Eine Zelle der Matrix messen. */
export async function zelleMessen(n, anzahlMonate, o = {}) {
  const { zerlegen, abdruck, abdruckText, zusammensetzen } = await import("../server/lib/scherben.mjs");
  const monate = monateBis(LAUFEND, anzahlMonate);
  const b = bestandErzeugen(n, monate);
  const m = b.mandanten[0];
  const aus = { personen: n, monate: anzahlMonate };

  /* Größen */
  const ganz = JSON.stringify(b);
  const ganzBytes = Buffer.byteLength(ganz);
  aus.bestandMB = mb(ganzBytes);
  aus.abweichungenMB = mb(groesse(m.abweichungen));
  aus.erfassungMB = mb(groesse(m.erfassung));
  const einstempelnBytes = groesse(m.einstempeln);
  aus.einstempelnMB = mb(einstempelnBytes);
  const z = zerlegen(b);
  aus.kernKB = kb(groesse(z.kern));
  const scherbenGroessen = [...z.scherben.values()].map(groesse);
  aus.scherben = scherbenGroessen.length;
  aus.scherbeMittelKB = kb(scherbenGroessen.reduce((a, x) => a + x, 0) / Math.max(1, scherbenGroessen.length));
  aus.scherbeMaxKB = kb(Math.max(0, ...scherbenGroessen));
  /* Standvermerk heute: je Scherbe der volle Abdruck-Text (vor WP-48.2: scherben.mjs abdruckText, „bewusst kein Hash") plus
     JSON des Kerns — so groß wie der Bestand ohne Stempel-Ersparnis. Entwurf: SHA-256, 32 Hex-Zeichen je Segment. */
  const h = (t) => createHash("sha256").update(t).digest("hex").slice(0, 32);
  let vermerkHeuteBytes = Buffer.byteLength('{"abdruecke":{}}');
  const vermerkHash = {};
  let vermerkErster = true;
  const vermerkZaehlen = (k, txt) => {
    vermerkHeuteBytes += (vermerkErster ? 0 : 1) + Buffer.byteLength(JSON.stringify(k)) + 1 + Buffer.byteLength(JSON.stringify(txt));
    vermerkErster = false;
    vermerkHash[k] = h(txt);
  };
  vermerkZaehlen("kern", JSON.stringify(z.kern));
  for (const [id, s] of z.scherben) vermerkZaehlen(id, abdruckText(s));
  aus.vermerkHeuteMB = mb(vermerkHeuteBytes);
  aus.vermerkHashKB = Math.round(groesse({ abdruecke: vermerkHash }) / 102.4) / 10;
  /* PUT heute: der ganze Bestand (ohne session) im Rumpf { bestand, etag, durch }. */
  const putHeute = b.session === null
    ? ganzBytes + Buffer.byteLength('{"bestand":,"etag":"7","durch":"Mess"}')
    : Buffer.byteLength(JSON.stringify({ bestand: { ...b, session: null }, etag: "7", durch: "Mess" }));
  aus.putHeuteMB = mb(putHeute);
  aus.putHeute413 = putHeute > RUMPF_MAX;
  /* PUT heute ohne Stempel (Stempel ändert das Speichern nie, WP-06) — Obergrenze dessen, was Weglassen allein bringt. */
  aus.putOhneStempelMB = mb(putHeute - einstempelnBytes);
  /* Teil-PUT A: eine Einteilung im laufenden Monat → Scherbe des Monats (ohne einstempeln, ohne Freeze) + Abdrücke. */
  const sLaufend = z.scherben.get(`${m.id}::${LAUFEND}`) || { felder: { abweichungen: {}, erfassung: {} } };
  const teilA = { format: "teile-1", basisStand: "7", durch: "Mess", segmente: {
    [`${m.id}::${LAUFEND}`]: { basis: createHash("sha256").update(abdruckText(sLaufend)).digest("hex").slice(0, 32),
      felder: { abweichungen: { ...sLaufend.felder.abweichungen, [`p2|${LAUFEND}-20`]: "S" }, erfassung: sLaufend.felder.erfassung } } } };
  aus.teilPutEinteilungKB = kb(Buffer.byteLength(JSON.stringify(teilA)));
  /* Teil-PUT A': dieselbe Einteilung im Vormonat (voller Monat Erfassung) — der typische Fall nach Monatsende. */
  const vormonat = monatPlus(LAUFEND, -1);
  const sVor = z.scherben.get(`${m.id}::${vormonat}`) || sLaufend;
  aus.teilPutVormonatKB = kb(Buffer.byteLength(JSON.stringify({ format: "teile-1", basisStand: "7", durch: "Mess", segmente: {
    [`${m.id}::${vormonat}`]: { basis: "x".repeat(32), felder: { abweichungen: { ...sVor.felder.abweichungen, [`p2|${vormonat}-20`]: "S" },
      erfassung: sVor.felder.erfassung } } } })));
  /* Teil-PUT B: Stammdaten (eine Person) → Kern ohne Monatsfelder. */
  const teilB = { format: "teile-1", basisStand: "7", durch: "Mess", kern: { basis: "x".repeat(32), mandant: z.kern.mandanten[0] } };
  aus.teilPutKernKB = kb(Buffer.byteLength(JSON.stringify(teilB)));
  /* Teil-PUT C (feiner, Variante d / Schlüssel-Delta): nur die eine geänderte Zelle. */
  aus.teilPutZelleB = Buffer.byteLength(JSON.stringify({ format: "teile-1", basisStand: "7",
    aenderungen: [{ seg: `${m.id}::${LAUFEND}`, basis: "x".repeat(32), feld: "abweichungen", k: `p2|${LAUFEND}-20`, v: "S" }] }));

  /* Rechenzeiten (Median aus 3) */
  aus.stringifyMs = zeit(() => JSON.stringify(b)).ms;
  aus.parseMs = zeit(() => JSON.parse(ganz)).ms;
  aus.zerlegenMs = zeit(() => zerlegen(b)).ms;
  aus.abdrueckeAlleMs = zeit(() => { for (const s of z.scherben.values()) abdruck(s); }).ms;
  aus.abdruckEinerMs = zeit(() => abdruck(sVor)).ms;
  aus.zusammensetzenMs = zeit(() => zusammensetzen(z.kern, [...z.scherben.values()])).ms;

  if (!o.ohneAblage) {
    const wurzel = await mkdtemp(path.join(tmpdir(), "wp48-messung-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    const logAlt = console.log; const warnAlt = console.warn;
    console.log = () => {}; console.warn = () => {};
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben, bestandLesenStreng } = await import("../server/lib/bestand.mjs");
      const { scherbenSchluessel, kernSchluessel } = await import("../server/lib/scherben.mjs");
      const store = getStore("wp48-messung");
      const raum = `mess-${n}-${anzahlMonate}`;
      aus.ablageErstesSchreibenMs = (await zeitAsync(() => bestandSchreiben(store, raum, b, { durch: "Mess" }))).ms;
      const gelesen = await zeitAsync(() => bestandLesenStreng(store, raum, { segmente: true }));
      aus.ablageLesenMs = gelesen.ms;
      /* Heutiger Weg (Speicheranteil): ganzer Bestand hinein, eine Einteilung im laufenden Monat geändert. */
      const neu = JSON.parse(JSON.stringify(gelesen.erg.bestand));
      neu.mandanten[0].abweichungen[`p2|${LAUFEND}-20`] = "S";
      const vollW = await zeitAsync(() => bestandSchreiben(store, raum, neu, { erwarteterStand: gelesen.erg.stand, gelesen: gelesen.erg, durch: "Mess" }));
      aus.ablageVollSchreibenMs = vollW.ms;
      aus.ablageVollGeschriebeneStuecke = vollW.erg.geschrieben;
      /* Was liegt auf der Platte? (Kern, Scherben, bis zu zehn Standvermerke) */
      const { readdir, stat } = await import("node:fs/promises");
      let platte = 0, vermerke = 0;
      const gehen = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await gehen(p);
        else { const g = (await stat(p)).size; platte += g; if (/stand/.test(decodeURIComponent(e.name))) vermerke += g; }
      } };
      await gehen(wurzel);
      aus.platteMB = mb(platte);
      aus.platteVermerkeMB = mb(vermerke);
      /* Heutiger Weg mit veraltetem Stand (Drei-Wege-Abgleich, anderer Monat). */
      const neu2 = JSON.parse(JSON.stringify(neu));
      neu2.mandanten[0].abweichungen[`p3|${monatPlus(LAUFEND, -1)}-11`] = "F";
      const dreiW = await zeitAsync(() => bestandSchreiben(store, raum, neu2, { erwarteterStand: gelesen.erg.stand, gelesen: gelesen.erg, durch: "Mess" }));
      aus.ablageDreiWegeMs = dreiW.ms;
      aus.ablageDreiWegeOk = dreiW.erg.ok;
      /* Prototyp Teilschreiben (Untergrenze): Journal → Kern (Metadaten) → eine Scherbe → Vermerk → Zeiger → Journal weg.
         Ohne Rechteprüfung, ohne Abgleich; unter eigenem Raum, damit der echte Stand unberührt bleibt. */
      const pRaum = `${raum}-prototyp`;
      await bestandSchreiben(store, pRaum, b, { durch: "Mess" });
      const zz = zerlegen(b);
      const sid = `${m.id}::${LAUFEND}`;
      const s = zz.scherben.get(sid);
      const teil = await zeitAsync(async () => {
        const sNeu = { ...s, felder: { ...s.felder, abweichungen: { ...s.felder.abweichungen, [`p2|${LAUFEND}-20`]: "S" } } };
        const schritte = [
          { art: "setzen", schluessel: kernSchluessel(pRaum), wert: zz.kern, metadata: { stand: 2 } },
          { art: "setzen", schluessel: scherbenSchluessel(pRaum, m.id, LAUFEND), wert: sNeu },
          { art: "setzen", schluessel: `stand:${pRaum}:2`, wert: { abdruecke: { [sid]: abdruck(sNeu) } } },
          { art: "setzen", schluessel: `stand:${pRaum}:aktuell`, wert: { nr: 2 } },
        ];
        await store.setJSON(`journal:${pRaum}`, { id: randomBytes(8).toString("hex"), schritte,
          pruefsumme: createHash("sha256").update(JSON.stringify(schritte)).digest("hex") });
        for (const x of schritte) await store.setJSON(x.schluessel, x.wert, x.metadata ? { metadata: x.metadata } : undefined);
        await store.delete(`journal:${pRaum}`);
      });
      aus.prototypTeilSchreibenMs = teil.ms;
      /* Prototyp Teilschreiben ohne Kern (Kern-Stand in eigener kleiner Datei statt im großen Kern). */
      const teil2 = await zeitAsync(async () => {
        const sNeu = { ...s, felder: { ...s.felder, abweichungen: { ...s.felder.abweichungen, [`p4|${LAUFEND}-21`]: "F" } } };
        await store.setJSON(`journal:${pRaum}`, { id: "x", schritte: [] });
        await store.setJSON(scherbenSchluessel(pRaum, m.id, LAUFEND), sNeu);
        await store.setJSON(`stand:${pRaum}:aktuell`, { nr: 3 });
        await store.delete(`journal:${pRaum}`);
      });
      aus.prototypTeilOhneKernMs = teil2.ms;
    } finally {
      console.log = logAlt; console.warn = warnAlt;
      await rm(wurzel, { recursive: true, force: true }).catch(() => {});
    }
  }
  return aus;
}

const SPALTEN = [
  ["personen", "Pers."], ["monate", "Mon."], ["bestandMB", "Bestand MB"], ["kernKB", "Kern KB"],
  ["abweichungenMB", "Plan MB"], ["erfassungMB", "Erfassung MB"], ["einstempelnMB", "Stempel MB"],
  ["scherben", "Scherben"], ["scherbeMittelKB", "Scherbe Ø KB"], ["scherbeMaxKB", "Scherbe max KB"],
  ["vermerkHeuteMB", "Vermerk heute MB"], ["vermerkHashKB", "Vermerk Hash KB"], ["platteMB", "Platte MB"], ["platteVermerkeMB", "davon Vermerke MB"],
  ["putHeuteMB", "PUT heute MB"], ["putHeute413", "413?"], ["putOhneStempelMB", "PUT o. Stempel MB"],
  ["teilPutEinteilungKB", "Teil-PUT lfd. Monat KB"], ["teilPutVormonatKB", "Teil-PUT Vormonat KB"], ["teilPutKernKB", "Teil-PUT Kern KB"], ["teilPutZelleB", "Zellen-Delta B"],
  ["stringifyMs", "stringify ms"], ["parseMs", "parse ms"], ["zerlegenMs", "zerlegen ms"], ["abdrueckeAlleMs", "Abdrücke alle ms"],
  ["abdruckEinerMs", "Abdruck 1 Monat ms"], ["ablageErstesSchreibenMs", "Ablage erst ms"], ["ablageLesenMs", "Lesen streng ms"],
  ["ablageVollSchreibenMs", "Schreiben heute ms"], ["ablageDreiWegeMs", "Drei-Wege ms"], ["prototypTeilSchreibenMs", "Teil (Kern+1) ms"],
  ["prototypTeilOhneKernMs", "Teil (1 Scherbe) ms"],
];
export function tabelle(zeilen) {
  const sp = SPALTEN.filter(([k]) => zeilen.some((z) => k in z));
  const kopf = `| ${sp.map(([, t]) => t).join(" | ")} |`;
  const linie = `|${sp.map(() => "---").join("|")}|`;
  const rumpf = zeilen.map((z) => `| ${sp.map(([k]) => (k in z ? (z[k] === true ? "ja" : z[k] === false ? "nein" : z[k]) : "–")).join(" | ")} |`);
  return [kopf, linie, ...rumpf].join("\n");
}

/* ------------------------------------------- Monatsabschluss (WP-48.7 b) */

/**
 * Monatsabschluss über den echten Handler (POST /api/monatsabschluss, Abschließen des Vormonats mit
 * trotzPrueffaellen) in drei gleichen Räumen: voller Weg, Stufe a (CENTRIC_ABSCHLUSS_SEGMENTWEISE), Stufe b
 * (dazu CENTRIC_ABSCHLUSS_OHNE_SPERRE). Gemessen je Weg:
 * - gesamtMs: die ganze Anfrage (mit Sitzungsprüfung, die den Bestand außerhalb der Sperre liest);
 * - sondeMaxMs: längste Wartezeit einer Sonde, die alle ~2 ms unterRaumsperre(raum, leer) aufruft — so lange
 *   wartete ein Stempel desselben Prozesses höchstens (Raumsperre UND blockierte Ereignisschleife);
 * - schleifeMaxMs: längste Blockade der Ereignisschleife (monitorEventLoopDelay, Auflösung 1 ms).
 * Die Sonde unterschätzt die Haltezeit, wenn unter der Sperre synchron gerechnet wird (in der Blockade startet
 * keine Sonde). Deshalb zusätzlich vollHaltMs, stufeAHaltMs, stufeBHaltMs: die Zeit INNERHALB von unterRaumsperre,
 * direkt gestoppt, mit denselben Aufrufen wie der Handler in eigenen Räumen; für Stufe b dazu Schnappschuss und
 * Rechnen (beide ohne Sperre).
 */
export async function abschlussMessen(n, anzahlMonate) {
  const { monitorEventLoopDelay } = await import("node:perf_hooks");
  const wurzel = await mkdtemp(path.join(tmpdir(), "wp48-abschluss-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = process.env.CENTRIC_PFEFFER || "pfeffer-nur-zum-pruefen-messung-0123456789";
  const logAlt = console.log; const warnAlt = console.warn;
  console.log = () => {}; console.warn = () => {};
  const aus = { personen: n, monate: anzahlMonate };
  try {
    const { bestandSchreiben, unterRaumsperre } = await import("../server/lib/bestand.mjs");
    const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const store = getStore({ name: "centric", consistency: "strong" });
    const vormonat = monatPlus(LAUFEND, -1);
    const b = personenAngleichen(bestandErzeugen(n, monateBis(LAUFEND, anzahlMonate)));
    const WEGE = [["voll", {}], ["stufeA", { CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true" }],
      ["stufeB", { CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true", CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true" }]];
    for (const [weg, schalter] of WEGE) {
      const raum = `mess-abschluss-${n}-${anzahlMonate}-${weg}`;
      await bestandSchreiben(store, raum, b, { durch: "Mess" });
      const token = (await sitzungAnlegen({ bestand: raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0,
        mandantId: b.mandanten[0].id, einheit: null }, 3600 * 1000)).token;
      for (const k of ["CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE"]) delete process.env[k];
      Object.assign(process.env, schalter);
      let sondeMax = 0, laeuft = true, sondeAktiv = false;
      const sonde = setInterval(() => {
        if (sondeAktiv || !laeuft) return;
        sondeAktiv = true;
        const t0 = performance.now();
        unterRaumsperre(raum, () => {}).then(() => { sondeMax = Math.max(sondeMax, performance.now() - t0); sondeAktiv = false; },
          () => { sondeAktiv = false; });
      }, 2);
      const schleife = monitorEventLoopDelay({ resolution: 1 });
      schleife.enable();
      const t0 = performance.now();
      const a = await daten(new Request("http://127.0.0.1:3000/api/monatsabschluss", { method: "POST",
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json",
          "x-forwarded-for": "10.99.0.1", authorization: `Bearer ${token}` },
        body: JSON.stringify({ aktion: "abschliessen", monat: vormonat, trotzPrueffaellen: true }) }), {});
      aus[`${weg}GesamtMs`] = Math.round(performance.now() - t0);
      laeuft = false;
      clearInterval(sonde);
      schleife.disable();
      while (sondeAktiv) await new Promise((r) => setTimeout(r, 5));
      aus[`${weg}Status`] = a.status;
      aus[`${weg}SondeMaxMs`] = Math.round(sondeMax);
      aus[`${weg}SchleifeMaxMs`] = Math.round(schleife.max / 1e6);
    }
    /* Haltezeit direkt: Die Sonde misst eine synchron blockierte Ereignisschleife nicht (in der Blockade wird keine
       Sonde gestartet) — sie unterschätzt die Haltezeit, wenn die Arbeit unter der Sperre synchron rechnet. Deshalb
       dieselben Aufrufe wie im Handler in eigenen Räumen, die Zeit INNERHALB von unterRaumsperre gestoppt. */
    const B = await import("../server/lib/bestand.mjs");
    const MA = await import("../server/lib/monatsabschluss.mjs");
    const SW = await import("../server/lib/abschluss-segmentweise.mjs");
    const { eigenerMandant } = await import("../server/lib/rechte.mjs");
    const { heuteBerlin } = await import("../server/lib/zeiterfassung.mjs");
    const sitzung = { betrieb: 0, mandantId: b.mandanten[0].id };
    const wer = { personId: "p1", name: "L", rolle: "leitung" };
    const rechnen = (m) => MA.abschliessen(m, { aktion: "abschliessen", monat: vormonat, trotzPrueffaellen: true }, wer, new Date(), "ma-000000000001", heuteBerlin());
    const halten = async (raum, arbeit) => {
      let ms = 0;
      await B.unterRaumsperre(raum, async () => { const t = performance.now(); try { await arbeit(); } finally { ms = performance.now() - t; } });
      return Math.round(ms);
    };
    const neu = async (name) => { const raum = `mess-halt-${n}-${anzahlMonate}-${name}`; await bestandSchreiben(store, raum, b, { durch: "Mess" }); return raum; };
    const rV = await neu("voll");
    aus.vollHaltMs = await halten(rV, async () => {
      const g = await B.bestandLesenStreng(store, rV);
      const m = eigenerMandant(g.bestand, sitzung);
      const r = rechnen(m);
      if ("status" in r) throw new Error(`Abschluss abgewiesen: ${r.grund}`);
      const e = await B.bestandSchreiben(store, rV, { ...g.bestand, mandanten: g.bestand.mandanten.map((x) => (x === m ? r.mandant : x)) },
        { erwarteterStand: g.stand, durch: "Mess" });
      if (!e.ok) throw new Error("voll nicht geschrieben");
    });
    const rA = await neu("a");
    aus.stufeAHaltMs = await halten(rA, async () => {
      const g = await B.bestandLesenAuswahlStreng(store, rA, SW.abschlussAuswahl(sitzung, vormonat));
      const m = eigenerMandant(g.bestand, sitzung);
      const r = rechnen(m);
      const e = await B.teileSchreiben(store, rA, SW.abschlussTeile(g.bestand, m, r.mandant, vormonat),
        { erwarteterStand: g.stand, erwarteteEpoche: g.epoche, durch: "Mess" });
      if (!e.ok) throw new Error("Stufe a nicht geschrieben");
    });
    const rB = await neu("b");
    let t = performance.now();
    const g = await B.bestandSchnappschussAuswahl(store, rB, SW.abschlussAuswahl(sitzung, vormonat));
    aus.stufeBSchnappschussMs = Math.round(performance.now() - t);
    t = performance.now();
    const m = eigenerMandant(g.bestand, sitzung);
    const r = rechnen(m);
    const teile = SW.abschlussTeile(g.bestand, m, r.mandant, vormonat);
    aus.stufeBRechnenMs = Math.round(performance.now() - t);
    aus.stufeBHaltMs = await halten(rB, async () => {
      const e = await B.teileSchreiben(store, rB, teile, { erwarteterStand: g.stand, erwarteteEpoche: g.epoche, durch: "Mess" });
      if (!e.ok) throw new Error("Stufe b nicht geschrieben");
    });
  } finally {
    for (const k of ["CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE"]) delete process.env[k];
    console.log = logAlt; console.warn = warnAlt;
    await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  }
  return aus;
}

/* --------------------------- Teil-PUT, Voll-PUT, GET mit zweitem Mandanten (2026-11-29) */

/**
 * V4.0-Betriebsumfang (Abschnitt 7.11): Speichervorgänge von Mandant A über den echten Handler, während Mandant B
 * (eigener Raum, 25 × 12) im selben Prozess ständig liest und über den Teilweg speichert — so wie zwei Betriebe auf
 * einem gemeinsamen Anfrageprozess. Je Vorgang von A: Dauer, Status, Rumpf-/Antwortgröße, längste Blockade der
 * Ereignisschleife (monitorEventLoopDelay) und die Antwortzeiten von B in dieser Zeit (max, Median, Anzahl).
 * Vorgänge: GET, Teil-PUT einer Planzelle (Leitung; CENTRIC_TEILSPEICHERUNG nur in diesem Messprozess an), Voll-PUT
 * derselben Art (über 6 MB: 413 wie in Produktion), Monatsabschluss des Vormonats (voller Weg, Schalter aus).
 * Zeitanteile je Phase: nur, wenn der Produktcode vorübergehend mit globalThis.__wp48Marke?.(name) versehen ist
 * (lokal, nie eingecheckt); dann je Vorgang die Abstände zwischen den Marken. Ohne Marken: nur die Gesamtzeiten.
 *
 * W217 (Optionen, alle nur im Werkzeug):
 *   bModus  "dauer" (Vorgabe: B fragt ununterbrochen, weit über einer Oberfläche) oder "oberflaeche" (B wartet bTaktMs,
 *           Vorgabe 1000 ms, zwischen zwei Anfragen: 30 Abrufe + 30 Speicherungen je Minute, unter allen Bremsen)
 *   bremsen "an" (Vorgabe), "ohne-lesen" (die Arten bestandlesen und lesen-raum werden für diesen Messlauf aus GRENZEN
 *           genommen; bremse() lässt dann jeden Aufruf frei), "ohne-schreiben" (teile, schreiben), "ohne-alle".
 *           GRENZEN wird am Ende des Laufs wiederhergestellt; Produktcode bleibt unberührt.
 *   Fehlerantworten von B werden nach Art, Status und Code gezählt (bFehlerStatus) und die ersten bProben samt
 *   Antwortkörper festgehalten (bFehlerProben).
 */
export async function teilputMessen(n, anzahlMonate, o = {}) {
  const { monitorEventLoopDelay } = await import("node:perf_hooks");
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const wurzel = await mkdtemp(path.join(tmpdir(), "wp48-teilput-"));
  const schalterAlt = process.env.CENTRIC_TEILSPEICHERUNG;
  const inkrAlt = process.env.CENTRIC_TEILPUT_INKREMENTELL;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = process.env.CENTRIC_PFEFFER || "pfeffer-nur-zum-pruefen-messung-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  if (o.inkrementell === true) process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
  else if (o.inkrementell === false) delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  const inkrementell = process.env.CENTRIC_TEILPUT_INKREMENTELL === "true";
  const marken = new AsyncLocalStorage();
  globalThis.__wp48Marke = (name) => { const st = marken.getStore(); if (st) st.push([name, performance.now()]); };
  const logAlt = console.log; const warnAlt = console.warn;
  console.log = () => {}; console.warn = () => {};
  const aus = { personen: n, monate: anzahlMonate, bModus: o.bModus || "dauer", bremsen: o.bremsen || "an", inkrementell };
  const wiederholungen = o.wiederholungen || 3;
  const bTaktMs = o.bModus === "oberflaeche" ? (o.bTaktMs || 1000) : 0;
  const grenzenAlt = new Map();
  let grenzen = null;
  const t00 = performance.now();
  try {
    grenzen = (await import("../server/lib/schutz.mjs")).GRENZEN;
    const ohne = { "ohne-lesen": ["bestandlesen", "lesen-raum-anteil", "lesen-raum"], "ohne-schreiben": ["teile", "schreiben"],
      "ohne-alle": ["bestandlesen", "lesen-raum-anteil", "lesen-raum", "teile", "schreiben"], an: [] }[aus.bremsen];
    if (!ohne) throw new Error(`bremsen: unbekannter Wert ${aus.bremsen}`);
    for (const art of ohne) { grenzenAlt.set(art, grenzen[art]); delete grenzen[art]; }
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const store = getStore({ name: "centric", consistency: "strong" });
    let ip = 0;
    const anfrage = async (pfad, methode, token, rumpf) => {
      const text = rumpf === undefined ? undefined : JSON.stringify(rumpf);
      /* Eigene Absenderadresse je Anfrage: gemessen wird die Arbeit, nicht die Bremse. */
      ip = (ip + 1) % 60000;
      const t0 = performance.now();
      const a = await daten(new Request(`http://127.0.0.1:3000/api/${pfad}`, { method: methode,
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json",
          "x-forwarded-for": `10.${(ip >> 8) & 255}.${ip & 255}.7`, authorization: `Bearer ${token}`,
          ...(text ? { "content-length": String(Buffer.byteLength(text)) } : {}) },
        ...(text ? { body: text } : {}) }), {});
      const roh = await a.text();
      const ms = performance.now() - t0;
      let d = {};
      try { d = JSON.parse(roh); } catch { /* leer */ }
      return { status: a.status, daten: d, ms, rumpfBytes: text ? Buffer.byteLength(text) : 0, antwortBytes: Buffer.byteLength(roh) };
    };
    const anlegen = async (raum, bestand) => {
      await bestandSchreiben(store, raum, bestand, { durch: "Mess" });
      return (await sitzungAnlegen({ bestand: raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0,
        mandantId: bestand.mandanten[0].id, einheit: null }, 3600 * 1000)).token;
    };
    /* Mindestbesetzung im Messbestand 0: Eine Einzeländerung geht ohne Bestätigungsfrage (409 Fachbefunde) durch; die
       Fachprüfung der geänderten Zelle läuft trotzdem. */
    const ohneMindest = (b) => { for (const d of b.mandanten[0].dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; } return b; };
    const rA = `mess-teil-${n}-${anzahlMonate}`, rB = "mess-teil-mandant-b";
    const bA = personenAngleichen(ohneMindest(bestandErzeugen(n, monateBis(LAUFEND, anzahlMonate))));
    const tokenA = await anlegen(rA, bA);
    const bB = personenAngleichen(ohneMindest(bestandErzeugen(25, monateBis(LAUFEND, 12))));
    const tokenB = await anlegen(rB, bB);
    /* Eine Zelle, die zwischen „frei" (kein Eintrag) und „F" wechseln kann, ohne eine sperrende Regel zu berühren:
       der zweite freie Tag des Rhythmus (vorher N N frei, danach frei), ohne Abweichung in den Nachbartagen. */
    const freieZelle = (b, i) => {
      const ab = b.mandanten[0].abweichungen;
      for (const d of tageDes(LAUFEND)) {
        const t = tagIndex(d);
        if (((t + (i % 8)) % ZYKLUS.length + ZYKLUS.length) % ZYKLUS.length !== 7) continue;
        const nachbarn = [-2, -1, 0, 1].map((x) => new Date((t + x) * 86400000).toISOString().slice(0, 10));
        if (nachbarn.every((x) => !(`p${i + 1}|${x}` in ab))) return `p${i + 1}|${d}`;
      }
      throw new Error(`keine freie Zelle für p${i + 1}`);
    };
    const umschalten = (w) => (w === "F" ? null : "F");
    aus.bestandMB = mb(Buffer.byteLength(JSON.stringify(bA)));

    /* Mandant B: abwechselnd GET und Teil-PUT einer eigenen Zelle (Wert hin und her), nacheinander, solange A läuft. */
    const gB = await anfrage("bestand", "GET", tokenB);
    const epocheB = gB.daten.teile && gB.daten.teile.epoche;
    const kB = freieZelle(bB, 2);
    let wertB = (gB.daten.bestand.mandanten[0].abweichungen || {})[kB] ?? null;
    const schrittB = async (i) => {
      if (i % 2 === 0) return anfrage("bestand", "GET", tokenB);
      const neu = umschalten(wertB);
      const r = await anfrage("bestand/teile", "POST", tokenB, { format: 1, epoche: epocheB,
        zellen: [{ feld: "abweichungen", k: kB, alt: wertB, neu }] });
      if (r.status === 200) wertB = neu;
      return r;
    };
    const bFehlerStatus = {}, bFehlerProben = [], bAnfragen = { GET: 0, "Teil-PUT": 0 };
    const lastB = (laeuft) => (async () => {
      const zeiten = []; let fehler = 0;
      for (let i = 0; laeuft(); i++) {
        const r = await schrittB(i); zeiten.push(r.ms);
        const art = i % 2 ? "Teil-PUT" : "GET";
        bAnfragen[art]++;
        if (r.status !== 200) {
          fehler++;
          const schl = `${art} ${r.status}${r.daten && r.daten.code ? ` ${r.daten.code}` : ""}`;
          bFehlerStatus[schl] = (bFehlerStatus[schl] || 0) + 1;
          if (bFehlerProben.length < 5) bFehlerProben.push({ art, status: r.status, antwort: JSON.stringify(r.daten).slice(0, 300) });
          if (o.zeigeFehler) process.stderr.write(`B ${art}: ${r.status} ${JSON.stringify(r.daten).slice(0, 200)}\n`);
        }
        if (bTaktMs) await new Promise((res) => setTimeout(res, bTaktMs));
      }
      return { zeiten, fehler };
    })();
    const stat = (z) => { const s = [...z].sort((a, b) => a - b); return s.length
      ? { max: Math.round(s[s.length - 1]), median: Math.round(s[Math.floor(s.length / 2)]), anzahl: s.length } : { max: 0, median: 0, anzahl: 0 }; };
    /* B allein (ohne A) als Vergleich. */
    { const z = []; for (let i = 0; i < 20; i++) z.push((await schrittB(i)).ms); const s = stat(z); aus.bAlleinMaxMs = s.max; aus.bAlleinMedianMs = s.median; }

    const vorgang = async (name, arbeit, vorbereiten = async () => null) => {
      const laeufe = [];
      /* W122: Nur der Teil-PUT läuft mit allen Wiederholungen (für p95). GET und Voll-PUT (mit einem GET davor) lesen den
         ganzen Bestand; bei 400 × 24 riss die Lesebremse des Produkts (429) bei 20 Wiederholungen. Sie gehören nicht zu
         Abschnitt 4.4, deshalb höchstens drei Läufe. */
      const anzahl = name === "abschluss" ? 1 : name === "teilPut" ? wiederholungen : Math.min(3, wiederholungen);
      for (let w = 0; w < anzahl; w++) {
        const vorab = await vorbereiten();
        let laeuft = true;
        const b = lastB(() => laeuft);
        const schleife = monitorEventLoopDelay({ resolution: 1 });
        schleife.enable();
        const liste = [];
        const t0 = performance.now();
        const r = await marken.run(liste, () => arbeit(vorab));
        const t1 = performance.now();
        if (r.status !== 200 && o.zeigeFehler) process.stderr.write(`A ${name}: ${r.status} ${JSON.stringify(r.daten).slice(0, 300)}\n`);
        laeuft = false;
        schleife.disable();
        const bErg = await b;
        const phasen = {};
        let vor = t0;
        for (const [m, t] of liste) { phasen[m] = (phasen[m] || 0) + (t - vor); vor = t; }
        if (liste.length) phasen.rest = t1 - vor;
        laeufe.push({ ms: t1 - t0, status: r.status, rumpfBytes: r.rumpfBytes, antwortBytes: r.antwortBytes,
          schleifeMaxMs: schleife.max / 1e6, b: stat(bErg.zeiten), bFehler: bErg.fehler, phasen });
      }
      laeufe.sort((x, y) => x.ms - y.ms);
      const mitte = laeufe[Math.floor(laeufe.length / 2)];
      aus[`${name}Ms`] = Math.round(mitte.ms);
      aus[`${name}MaxMs`] = Math.round(laeufe[laeufe.length - 1].ms);
      /* W122: p95 nach dem Rang (nächster Rang, aufgerundet); bei wenigen Läufen ist das das Maximum. */
      aus[`${name}P95Ms`] = Math.round(laeufe[Math.max(0, Math.ceil(0.95 * laeufe.length) - 1)].ms);
      aus[`${name}Laeufe`] = laeufe.length;
      aus[`${name}Status`] = mitte.status;
      aus[`${name}RumpfKB`] = kb(mitte.rumpfBytes);
      aus[`${name}AntwortKB`] = kb(mitte.antwortBytes);
      aus[`${name}SchleifeMaxMs`] = Math.round(Math.max(...laeufe.map((l) => l.schleifeMaxMs)));
      aus[`${name}BMaxMs`] = Math.max(...laeufe.map((l) => l.b.max));
      aus[`${name}BMedianMs`] = mitte.b.median;
      aus[`${name}BAnzahl`] = mitte.b.anzahl;
      aus[`${name}BFehler`] = laeufe.reduce((a, l) => a + l.bFehler, 0);
      if (Object.keys(mitte.phasen).length)
        aus[`${name}Phasen`] = Object.fromEntries(Object.entries(mitte.phasen).map(([k, v]) => [k, Math.round(v)]));
    };

    /* GET (Leitung) — liefert Epoche und Stand für die Schreibvorgänge. */
    let g = null;
    await vorgang("get", async () => (g = await anfrage("bestand", "GET", tokenA)));
    if (g.status !== 200) throw new Error(`GET Mandant A: ${g.status} ${JSON.stringify(g.daten).slice(0, 200)}`);
    const epocheA = g.daten.teile && g.daten.teile.epoche;
    aus.epoche = !!epocheA;
    /* Teil-PUT: eine Einteilung im laufenden Monat, je Wiederholung hin und her. */
    const kA = freieZelle(bA, 1);
    let wertA = (g.daten.bestand.mandanten[0].abweichungen || {})[kA] ?? null;
    await vorgang("teilPut", async () => {
      const neu = umschalten(wertA);
      const r = await anfrage("bestand/teile", "POST", tokenA, { format: 1, epoche: epocheA,
        zellen: [{ feld: "abweichungen", k: kA, alt: wertA, neu }] });
      if (r.status === 200) wertA = neu;
      return r;
    });
    /* Voll-PUT: der eben gelesene Bestand (wie speicher.js) mit einer anderen Einteilung, frischer Stand je Lauf. */
    const kV = freieZelle(bA, 3);
    await vorgang("vollPut", (frisch) => {
      if (frisch.status !== 200 || !frisch.daten || !frisch.daten.bestand || !Array.isArray(frisch.daten.bestand.mandanten) || !frisch.daten.bestand.mandanten[0]) return frisch;
      const best = frisch.daten.bestand;
      const ab = best.mandanten[0].abweichungen || (best.mandanten[0].abweichungen = {});
      if (ab[kV] === "F") delete ab[kV]; else ab[kV] = "F";
      return anfrage("bestand", "PUT", tokenA, { bestand: best, etag: frisch.daten.etag, durch: "Mess" });
    }, () => anfrage("bestand", "GET", tokenA));   // das GET davor zählt nicht
    if (!o.ohneAbschluss) {
      await vorgang("abschluss", () => anfrage("monatsabschluss", "POST", tokenA,
        { aktion: "abschliessen", monat: monatPlus(LAUFEND, -1), trotzPrueffaellen: true }));
    }
    aus.bFehlerStatus = bFehlerStatus;
    aus.bFehlerProben = bFehlerProben;
    aus.gesamtMs = Math.round(performance.now() - t00);
    aus.bAnfragen = bAnfragen;   // alle Anfragen von B in diesem Messlauf (Rate: durch die Laufzeit teilen)
  } finally {
    if (grenzen) for (const [art, g] of grenzenAlt) grenzen[art] = g;
    if (schalterAlt === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG; else process.env.CENTRIC_TEILSPEICHERUNG = schalterAlt;
    if (inkrAlt === undefined) delete process.env.CENTRIC_TEILPUT_INKREMENTELL; else process.env.CENTRIC_TEILPUT_INKREMENTELL = inkrAlt;
    delete globalThis.__wp48Marke;
    console.log = logAlt; console.warn = warnAlt;
    await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  }
  return aus;
}

/* --------------------------- Stempel unter Last (W133, WP-48 Abschnitt 4.4 Nr. 4, 5, 7) */

/** Rang-Perzentil (nächster Rang, aufgerundet) wie beim Teil-PUT; p = 1 ist das Maximum. */
export const perzentil = (werte, p) => {
  if (!werte.length) return null;
  const s = [...werte].sort((a, b) => a - b);
  return Math.round(s[Math.max(0, Math.ceil(p * s.length) - 1)]);
};

/** Plattengröße je Raum: alle Dateien der Ablage, deren Schlüssel den Raum als Glied trägt (kern:R, scherbe:R:…, stand:R:…). */
export async function platteJeRaum(wurzel, raum) {
  const { readdir, stat } = await import("node:fs/promises");
  const aus = { bytes: 0, dateien: 0, kernKB: 0, scherbenMaxKB: 0, vermerkMaxKB: 0 };
  const gehen = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { await gehen(p); continue; }
      if (!e.name.endsWith(".json")) continue;
      let k; try { k = decodeURIComponent(e.name.slice(0, -5)); } catch { continue; }
      if (!k.split(":").includes(raum)) continue;
      const g = (await stat(p)).size;
      aus.bytes += g; aus.dateien++;
      if (k.startsWith("scherbe")) aus.scherbenMaxKB = Math.max(aus.scherbenMaxKB, kb(g));
      else if (k.startsWith("stand:")) aus.vermerkMaxKB = Math.max(aus.vermerkMaxKB, Math.round(g / 102.4) / 10);
      else if (k.startsWith("kern")) aus.kernKB = Math.max(aus.kernKB, kb(g));
    }
  };
  await gehen(wurzel);
  return { ...aus, mb: mb(aus.bytes) };
}

/**
 * W133: `parallel` Beschäftigte stempeln gleichzeitig über den echten Handler (Runde 1 „start“, dazu ein Monatsabschluss
 * des Vormonats durch die Leitung; Runde 2 „ende“). Anders als beim Teil-PUT gilt hier die echte Stempelbremse des
 * Produkts (je Person, je Raum mit stempelDeckel); jede Anfrage kommt von einer eigenen Adresse wie von eigenen
 * Telefonen. Abweisungen (429 Lastbremse, 503 Sperrzeitgrenze, 409 …) werden nach Status und Code gezählt: ein
 * Ergebnis, kein Messfehler. Daneben liest bzw. speichert Mandant B (25 × 12) ständig, und /gesund wird alle 50 ms
 * gefragt (abwechselnd wie die Route, also mit Zwischenspeicher, und frisch).
 */
export async function stempelMessen(n, anzahlMonate, o = {}) {
  const { monitorEventLoopDelay } = await import("node:perf_hooks");
  const wurzel = await mkdtemp(path.join(tmpdir(), "wp48-stempel-"));
  const alt = { daten: process.env.CENTRIC_DATEN, ablage: process.env.CENTRIC_ABLAGE, teil: process.env.CENTRIC_TEILSPEICHERUNG };
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = process.env.CENTRIC_PFEFFER || "pfeffer-nur-zum-pruefen-messung-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const logAlt = console.log; const warnAlt = console.warn;
  console.log = () => {}; console.warn = () => {};
  const parallel = o.parallel || 50;
  const runden = o.runden || 2;
  const aus = { personen: n, monate: anzahlMonate, parallel, runden };
  try {
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { zustand, oeffentlich } = await import("../server/lib/gesund.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const store = getStore({ name: "centric", consistency: "strong" });
    let ip = 0;
    const anfrage = async (pfad, methode, token, rumpf) => {
      const text = rumpf === undefined ? undefined : JSON.stringify(rumpf);
      ip = (ip + 1) % 60000;
      const t0 = performance.now();
      const a = await daten(new Request(`http://127.0.0.1:3000/api/${pfad}`, { method: methode,
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json",
          "x-forwarded-for": `10.${(ip >> 8) & 255}.${ip & 255}.9`, authorization: `Bearer ${token}`,
          ...(text ? { "content-length": String(Buffer.byteLength(text)) } : {}) },
        ...(text ? { body: text } : {}) }), {});
      const roh = await a.text();
      const ende = performance.now();
      let d = {};
      try { d = JSON.parse(roh); } catch { /* leer */ }
      return { status: a.status, daten: d, ms: ende - t0, ende };
    };
    const sitzung = async (raum, b, rolle, personId, einheit) => (await sitzungAnlegen({ bestand: raum, name: `S ${personId}`,
      rolle, person: personId, betrieb: 0, mandantId: b.mandanten[0].id, einheit }, 3600 * 1000)).token;
    const ohneMindest = (b) => { for (const d of b.mandanten[0].dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; } return b; };
    const rA = `mess-stempel-${n}-${anzahlMonate}`, rB = "mess-stempel-mandant-b";
    const bA = personenAngleichen(ohneMindest(bestandErzeugen(n, monateBis(LAUFEND, anzahlMonate))));
    await bestandSchreiben(store, rA, bA, { durch: "Mess" });
    const bB = personenAngleichen(ohneMindest(bestandErzeugen(25, monateBis(LAUFEND, 12))));
    await bestandSchreiben(store, rB, bB, { durch: "Mess" });
    aus.bestandMB = mb(Buffer.byteLength(JSON.stringify(bA)));
    const tokenL = await sitzung(rA, bA, "leitung", "p1", null);
    const tokenB = await sitzung(rB, bB, "leitung", "p1", null);
    const ma = bA.mandanten[0].personen.filter((p) => p.rolle === "mitarbeiter").slice(0, parallel);
    if (ma.length < parallel) throw new Error(`nur ${ma.length} Beschäftigte für ${parallel} parallele Stempel`);
    const tokens = [];
    for (const p of ma) tokens.push(await sitzung(rA, bA, "mitarbeiter", p.id, p.bereich));
    const ort = bA.mandanten[0].standorte[0];

    /* Mandant B: abwechselnd GET und Teil-PUT einer Zelle nach dem erzeugten Zeitraum (keine Nachbardienste). */
    const gB = await anfrage("bestand", "GET", tokenB);
    const epocheB = gB.daten.teile && gB.daten.teile.epoche;
    const kB = `p3|${monatPlus(LAUFEND, 3)}-10`;
    let wertB = null;
    const bZeiten = [], bStatus = {}, gRoute = [], gFrisch = [], gStufen = {};
    const zaehlen = (z, k) => { z[k] = (z[k] || 0) + 1; };
    let laeuft = true;
    const lastB = (async () => {
      for (let i = 0; laeuft; i++) {
        let r;
        if (i % 2 === 0) r = await anfrage("bestand", "GET", tokenB);
        else {
          const neu = wertB === "F" ? null : "F";
          r = await anfrage("bestand/teile", "POST", tokenB, { format: 1, epoche: epocheB, zellen: [{ feld: "abweichungen", k: kB, alt: wertB, neu }] });
          if (r.status === 200) wertB = neu;
        }
        bZeiten.push(r.ms); zaehlen(bStatus, r.status);
      }
    })();
    const gesund = (async () => {
      for (let i = 0; laeuft; i++) {
        const t0 = performance.now();
        const e = await zustand(i % 2 ? { frisch: true } : {});
        (i % 2 ? gFrisch : gRoute).push(performance.now() - t0);
        zaehlen(gStufen, oeffentlich(e).inhalt.status);
        await new Promise((r) => setTimeout(r, 50));
      }
    })();
    const schleife = monitorEventLoopDelay({ resolution: 1 });
    schleife.enable();
    const stempelZeiten = [], stempelStatus = {}, abstaende = [];
    const t0 = performance.now();
    for (let runde = 0; runde < runden; runde++) {
      const art = runde % 2 === 0 ? "start" : "ende";
      const auftraege = tokens.map((t) => anfrage("stempeln", "POST", t, { art, lat: ort.lat, lon: ort.lon, accuracy: 20 }));
      const abschlussA = runde === 0 && !o.ohneAbschluss ? anfrage("monatsabschluss", "POST", tokenL,
        { aktion: "abschliessen", monat: monatPlus(LAUFEND, -1), trotzPrueffaellen: true }) : null;
      const erg = await Promise.all(auftraege);
      if (abschlussA) { const a = await abschlussA; aus.abschluss = { status: a.status, ms: Math.round(a.ms), code: a.daten.code || null }; }
      for (const r of erg) {
        stempelZeiten.push(r.ms);
        zaehlen(stempelStatus, `${r.status}${r.daten && r.daten.code ? ` ${r.daten.code}` : ""}`);
        if (o.zeigeFehler && r.status !== 200) process.stderr.write(`Stempel ${r.status}: ${JSON.stringify(r.daten).slice(0, 200)}\n`);
      }
      /* Abstand aufeinanderfolgender erfolgreicher Stempel: unter der Raumsperre laufen sie nacheinander; der Abstand
         ist eine obere Schranke der Haltezeit je Stempel. */
      const fertig = erg.filter((r) => r.status === 200).map((r) => r.ende).sort((a, b) => a - b);
      for (let i = 1; i < fertig.length; i++) abstaende.push(fertig[i] - fertig[i - 1]);
    }
    aus.dauerMs = Math.round(performance.now() - t0);
    schleife.disable();
    laeuft = false;
    await Promise.all([lastB, gesund]);
    Object.assign(aus, {
      stempelP50Ms: perzentil(stempelZeiten, 0.5), stempelP95Ms: perzentil(stempelZeiten, 0.95), stempelMaxMs: perzentil(stempelZeiten, 1),
      stempelStatus, abstandMedianMs: perzentil(abstaende, 0.5), abstandMaxMs: perzentil(abstaende, 1),
      schleifeMaxMs: Math.round(schleife.max / 1e6),
      bMedianMs: perzentil(bZeiten, 0.5), bMaxMs: perzentil(bZeiten, 1), bAnzahl: bZeiten.length, bStatus,
      gesundRouteMaxMs: perzentil(gRoute, 1), gesundFrischMaxMs: perzentil(gFrisch, 1), gesundAnzahl: gRoute.length + gFrisch.length, gesundStufen: gStufen,
    });
    aus.platteA = await platteJeRaum(wurzel, rA);
    aus.platteB = await platteJeRaum(wurzel, rB);
  } finally {
    for (const [k, v] of [["CENTRIC_DATEN", alt.daten], ["CENTRIC_ABLAGE", alt.ablage], ["CENTRIC_TEILSPEICHERUNG", alt.teil]])
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    console.log = logAlt; console.warn = warnAlt;
    await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  }
  return aus;
}

/* --------------------------- Abnahme 4.4 (W122, WP-48.9) */

/** Zielwerte aus docs/acc45/WP48-TEILSPEICHERUNG.md, Abschnitt 4.4. Unverändert übernommen; „<“ heißt: der Grenzwert
    selbst ist nicht erfüllt. */
export const ABNAHME_ZIELE = Object.freeze({
  teilPutRumpfBytes: 2048,      // Nr. 1: eine Einteilung ≤ 2 KB
  rumpfMax: RUMPF_MAX,          // Nr. 2: nie 413, RUMPF_MAX bleibt 6 MB
  teilPutP95Ms: 1000,           // Nr. 3: Stufe 2 p95 < 1 s bei 400 × 36
  abschlussHaltMs: 2000,        // Nr. 4: Raumsperre bei Abschluss < 2 s bei 400 × 36
  schleifeMs: 200,              // Nr. 5: Event-Loop-Blockade am Stück < 200 ms
});

/**
 * Bewertet eine Messzeile (Felder aus teilputMessen und abschlussMessen zusammen) gegen ABNAHME_ZIELE.
 * Nicht bewertet werden hier 4.4 Nr. 4 (Speichern, 50 parallele Stempel), Nr. 6 (Gleichwertigkeit, eigene Tests) und Nr. 7 (Platte).
 * @param {Record<string, any>} z
 * @returns {{kriterium: string, wert: any, ziel: string, erfuellt: boolean}[]}
 */
export function abnahmeBewerten(z) {
  const Z = ABNAHME_ZIELE;
  return [
    { kriterium: "1 Rumpf", wert: z.teilPutRumpfKB, ziel: `≤ ${Z.teilPutRumpfBytes} B`, erfuellt: z.teilPutRumpfKB * 1024 <= Z.teilPutRumpfBytes },
    { kriterium: "2 kein 413", wert: z.teilPutStatus, ziel: "200", erfuellt: z.teilPutStatus === 200 },
    { kriterium: "3 Teil-PUT p95", wert: z.teilPutP95Ms, ziel: `< ${Z.teilPutP95Ms} ms`, erfuellt: z.teilPutP95Ms < Z.teilPutP95Ms },
    { kriterium: "4 Halt Stufe a", wert: z.stufeAHaltMs, ziel: `< ${Z.abschlussHaltMs} ms`, erfuellt: z.stufeAHaltMs < Z.abschlussHaltMs },
    { kriterium: "4 Halt Stufe b", wert: z.stufeBHaltMs, ziel: `< ${Z.abschlussHaltMs} ms`, erfuellt: z.stufeBHaltMs < Z.abschlussHaltMs },
    { kriterium: "5 Schleife", wert: z.teilPutSchleifeMaxMs, ziel: `< ${Z.schleifeMs} ms`, erfuellt: z.teilPutSchleifeMaxMs < Z.schleifeMs },
  ];
}

/* --------------------------- Echter Server: heute / Teilweg / Lesefenster (13.12.2026) */

/**
 * `node server.mjs` als eigener Prozess (Wegwerfablage unter .messdaten, 4 Kerne per taskset, Heap 1024 MB wie ein
 * 2-GB-Container), Anfragen über HTTP auf Loopback. Je Stand ein frischer Server auf einer Kopie desselben Bestands:
 * heute (Schalter aus), teil (CENTRIC_TEILSPEICHERUNG), fenster (dazu CENTRIC_BESTAND_FENSTER). Spitzenspeicher =
 * VmHWM des Serverprozesses (je Schritt zurückgesetzt). „wartet" = längste Antwortzeit von /gesund während des Schritts.
 * Nur isoliert aufrufen: werkzeug/isoliert.sh -- node werkzeug/wp48-messung.mjs --server --personen P --monate M
 *
 * --m1m2 (VARIANTE-C-PLAN.md §7): Stände teil (C aus) und c (dazu CENTRIC_TEILPUT_INKREMENTELL), Zellen 60×12, 150×24,
 * 400×36 (davon 2 geplante Monate nach dem laufenden), Heap 259 MB, je Zelle --laeufe (Vorgabe 3); Teil-PUT 20×, 5 Teil-PUT und 50 Stempel zugleich. Anleitung:
 * docs/acc45/VARIANTE-C-MESSUNG.md.
 */
/* Heap des Serverprozesses (MB, Vorgabe 1024; 259 entspricht dem, was Node in einem 512-MiB-Container wählt) und
   Auswahl der Stände (Komma-Liste, Vorgabe alle). Gesetzt über --heap bzw. --staende. */
let MESS_HEAP_MB = 1024;
/** @type {string[]|null} */
let MESS_STAENDE = null;
let MESS_NEUSTART = false;
let MESS_M1M2 = false;
/* Geplante Monate nach dem laufenden Monat (--vorlauf; --m1m2: 2). Ohne Vorlauf läge hinter der geänderten Zelle keine
   Scherbe, und die Auswahl der Variante C fiele zu günstig aus. */
let MESS_VORLAUF = 0;
export const M1M2_ZELLEN = Object.freeze([[60, 12], [150, 24], [400, 36]]);

/* Haken im Serverprozess (nur Messung, kein Produktcode): zählt Lesezugriffe auf Monatsscherben und meldet auf Anfrage
   die Rückfallzähler der Variante C. */
const messHaken = () => `data:text/javascript,${encodeURIComponent(`
  import fs from "node:fs/promises"; import path from "node:path"; import { syncBuiltinESMExports } from "node:module";
  let n = 0; const lesen = fs.readFile;
  fs.readFile = function (p, ...r) { if (path.basename(String(p)).startsWith("scherbe%3A")) n++; return lesen.call(this, p, ...r); };
  syncBuiltinESMExports();
  process.on("message", async () => {
    const m = await import(${JSON.stringify(new URL("../server/lib/teilweg-auswahl.mjs", import.meta.url).href)}).catch(() => null);
    process.send({ scherbenGelesen: n, rueckfaelle: m?.rueckfaelle?.() ?? null });
  });
`)}`;

/* Sperrhaltezeit aus den Abschlusszeiten gleichzeitiger Anfragen: Unter der Raumsperre laufen sie nacheinander, der
   Abstand zweier erfolgreicher Antworten ist die Haltezeit je Anfrage (Median, obere Schranke im Rahmen der Streuung). */
const haltAbstand = (liste) => {
  const e = liste.filter((r) => r.status === 200).map((r) => r.ende).sort((a, b) => a - b);
  return e.length > 1 ? perzentil(e.slice(1).map((x, i) => x - e[i]), 0.5) : null;
};

export async function serverMessen(n, anzahlMonate) {
  const { spawn } = await import("node:child_process");
  const { cp, mkdir, readFile, writeFile } = await import("node:fs/promises");
  const http = await import("node:http");
  const wurzel = path.resolve(".messdaten", `${n}x${anzahlMonate}`);
  await rm(wurzel, { recursive: true, force: true });
  await mkdir(path.join(wurzel, "saat"), { recursive: true });
  const env0 = { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-messung-0123456789",
    CENTRIC_DATEN: path.join(wurzel, "saat", "data"), CENTRIC_ZUSTAND: path.join(wurzel, "saat", "zustand") };
  await mkdir(env0.CENTRIC_ZUSTAND, { recursive: true });
  Object.assign(process.env, env0);
  const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
  const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  const { vollUeberFenster, fensterVorgabe } = await import("../src/app/lesefenster.js");
  const b = personenAngleichen(bestandErzeugen(n, monateBis(monatPlus(LAUFEND, MESS_VORLAUF), anzahlMonate)));
  const m = b.mandanten[0];
  for (const d of m.dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; }
  const raum = "mess-server";
  await bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, b, { durch: "Mess" });
  const sitzung = async (p) => ({ person: p, token: (await sitzungAnlegen({ bestand: raum, name: `S ${p.id}`, rolle: p.rolle,
    person: p.id, betrieb: 0, mandantId: m.id, einheit: p.rolle === "leitung" ? null : p.bereich }, 3600 * 1000)).token });
  const leitung = await sitzung(m.personen[0]);
  const ma = [];
  for (const p of m.personen.filter((x) => x.rolle === "mitarbeiter").slice(0, MESS_M1M2 ? 50 : 30)) ma.push(await sitzung(p));
  const ort = m.standorte[0];
  const aus = { personen: n, monate: anzahlMonate, heapMB: MESS_HEAP_MB, node: process.versions.node, vorlauf: MESS_VORLAUF, bestandMB: mb(Buffer.byteLength(JSON.stringify(b))), staende: {} };
  const port = 3911;
  let ip = 0;
  const anfrage = (pfad, { methode = "GET", token, rumpf } = {}) => new Promise((fertig, fehler) => {
    const text = rumpf === undefined ? null : Buffer.from(JSON.stringify(rumpf));
    ip = (ip + 1) % 60000;
    const t0 = performance.now();
    const r = http.request({ host: "127.0.0.1", port, path: pfad, method: methode, headers: { origin: `http://127.0.0.1:${port}`,
      "x-forwarded-for": `10.${(ip >> 8) & 255}.${ip & 255}.5`, ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(text ? { "content-type": "application/json", "content-length": text.length } : {}) } }, (a) => {
      const teile = [];
      a.on("data", (d) => teile.push(d));
      a.on("end", () => { const ms = performance.now() - t0; const roh = Buffer.concat(teile);
        let daten = null; try { daten = JSON.parse(roh); } catch { /* kein JSON */ }
        fertig({ status: a.statusCode, ms, ende: t0 + ms, bytes: roh.length, daten }); });
      a.on("error", fehler);
    });
    r.on("error", (e) => fertig({ status: e.code || "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
    if (text) r.write(text);
    r.end();
  });
  const zaehlung = (liste) => liste.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
  const kurz = (liste) => { const z = liste.map((r) => r.ms); return { p50: perzentil(z, 0.5), p95: perzentil(z, 0.95), max: perzentil(z, 1),
    antwortMB: mb(Math.max(...liste.map((r) => r.bytes))), status: zaehlung(liste),
    ...(liste.some((r) => r.status !== 200) ? { absage: JSON.stringify(liste.find((r) => r.status !== 200).daten).slice(0, 200) } : {}) }; };
  for (const [stand, schalter] of /** @type {[string, Record<string, string>][]} */ ([["heute", {}], ["teil", { CENTRIC_TEILSPEICHERUNG: "true" }],
    ["fenster", { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_BESTAND_FENSTER: "true" }],
    ["fenster-c", { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_BESTAND_FENSTER: "true", CENTRIC_TEILPUT_INKREMENTELL: "true" }],
    ["c", { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true" }]]).filter(([st]) => (MESS_STAENDE ? MESS_STAENDE.includes(st) : st !== "c" && st !== "fenster-c"))) {
    const ort0 = path.join(wurzel, stand);
    await cp(path.join(wurzel, "saat"), ort0, { recursive: true });
    let srv, log = "";
    const starten = async () => {
      srv = spawn("taskset", ["-c", "0-3", process.execPath, `--max-heap-size=${MESS_HEAP_MB}`, "--import", messHaken(), "server.mjs"], { stdio: ["ignore", "ignore", "pipe", "ipc"],
      env: { PATH: process.env.PATH, ...env0, CENTRIC_DATEN: path.join(ort0, "data"), CENTRIC_ZUSTAND: path.join(ort0, "zustand"),
        CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1", CENTRIC_ADMIN: "mess-admin-0123456789012345678901",
        CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus", ...schalter } });
    srv.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
      let da = false;
      for (let i = 0; i < 300 && !da && srv.exitCode === null && srv.signalCode === null; i++) {
        da = (await anfrage("/gesund")).status === 200;
        if (!da) await new Promise((r) => setTimeout(r, 100));
      }
      if (!da) throw new Error(`Server startet nicht: ${log.slice(-500)}`);
    };
    const tot = () => srv.exitCode !== null || srv.signalCode !== null;
    const e = (aus.staende[stand] = {});
    const zaehler = () => new Promise((fertig) => {
      if (tot()) return fertig(null);
      const uhr = setTimeout(() => fertig(null), 60000);
      srv.once("message", (x) => { clearTimeout(uhr); fertig(x); });
      srv.send("zaehler", (x) => { if (x) fertig(null); });
    });
    const rss = async (feld) => { try { return Math.round(Number(new RegExp(`${feld}:\\s+(\\d+)`).exec(await readFile(`/proc/${srv.pid}/status`, "utf8"))[1]) / 1024); }
      catch { return null; } };
    const schritt = async (name, arbeit) => {
      process.stderr.write(`${n}x${anzahlMonate} ${stand} ${name}\n`);
      /* --neustart: vor jedem Gleichzeitigkeitsschritt ein frischer Server ohne Bremszähler (sonst zählen die Schritte davor mit). */
      if (MESS_NEUSTART && name.startsWith("gleichzeitig") && !tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); log = "";
        await rm(path.join(ort0, "data", "centric-takt"), { recursive: true, force: true }); }
      if (tot()) await starten();
      await writeFile(`/proc/${srv.pid}/clear_refs`, "5").catch(() => {});
      let laeuft = true; const puls = [];
      const pulsen = (async () => { while (laeuft) { puls.push((await anfrage("/gesund")).ms); await new Promise((r) => setTimeout(r, 25)); } })();
      try { e[name] = await arbeit(); } catch (x) { e[name] = { fehler: String(x.message).slice(0, 200) }; }
      laeuft = false; await pulsen;
      await new Promise((r) => setTimeout(r, 300));
      Object.assign(e[name], { spitzeMB: await rss("VmHWM"), wartetMs: perzentil(puls, 1),
        ...(tot() ? { absturz: /heap out of memory|OOMDetails/.test(log) ? "Heap erschöpft" : `beendet ${srv.exitCode ?? srv.signalCode}` } : {}) });
      if (tot()) log = "";
    };
    try {
      await starten();
      e.leerlaufMB = await rss("VmRSS");
      const get = (s, q = "") => anfrage(`/api/bestand${q}`, { token: s.token });
      let g = null;
      if (stand === "fenster" || stand === "fenster-c") {
        const v = fensterVorgabe(HEUTE);
        await schritt("lesenFenster", async () => { const l = []; for (let i = 0; i < 3; i++) l.push(await get(leitung, `?von=${v.von}&bis=${v.bis}`)); return kurz(l); });
        await schritt("lesenKomplett", async () => {
          const l = []; const t0 = performance.now(); let art = "";
          const holen = async (q) => { const r = await get(leitung, q ? `?${q}` : ""); l.push(r); return { status: r.status, daten: r.daten }; };
          const erg = await vollUeberFenster({ holen, heute: HEUTE, warten: async () => {} });
          art = erg.ueberFenster ? "zusammengesetzt" : `voll ${erg.status}`;
          return { ms: Math.round(performance.now() - t0), abrufe: l.length, summeMB: mb(l.reduce((a, r) => a + r.bytes, 0)),
            antwortMB: mb(Math.max(...l.map((r) => r.bytes))), status: zaehlung(l), art };
        });
        g = await get(leitung);
      } else {
        await schritt("lesen", async () => { const l = []; for (let i = 0; i < 3; i++) l.push(g = await get(leitung)); return kurz(l); });
      }
      await schritt("lesenMitarbeiter", async () => kurz([await get(ma[0]), await get(ma[1]), await get(ma[2])]));
      /* Schreiben (Leitung): eine Einteilung im laufenden Monat. */
      /* Zweiter freier Tag des Rhythmus ohne Abweichung in den Nachbartagen: „F" verletzt dort keine sperrende Regel. */
      const frei = (i) => { for (const d of tageDes(LAUFEND)) { const t = tagIndex(d);
        if (d <= HEUTE || (t + (i % 8)) % ZYKLUS.length !== 7) continue;
        if ([-2, -1, 0, 1].every((x) => !(`p${i + 1}|${new Date((t + x) * 86400000).toISOString().slice(0, 10)}` in m.abweichungen))) return `p${i + 1}|${d}`; }
        throw new Error(`keine freie Zelle für p${i + 1}`); };
      /* Erste Person ab p2, die eine solche Zelle hat (bei langer Historie nicht jede). */
      const i0 = Array.from({ length: n - 1 }, (_, i) => i + 1).find((i) => { try { return !!frei(i); } catch { return false; } });
      const werte = new Map();
      const teil = async (i) => { const k = frei(i), alt = werte.get(k) ?? null, neu = alt ? null : "F";
        const r = await anfrage("/api/bestand/teile", { methode: "POST", token: leitung.token,
          rumpf: { format: 1, epoche: g.daten.teile && g.daten.teile.epoche, zellen: [{ feld: "abweichungen", k, alt, neu }] } });
        if (r.status === 200) werte.set(k, neu); return r; };
      if (stand === "heute") await schritt("vollPut", async () => { const l = []; const k = frei(i0); let bytes = 0;
        for (let i = 0; i < 3; i++) { const f = await get(leitung); const best = f.daten.bestand;
          const ab = best.mandanten[0].abweichungen; if (ab[k]) delete ab[k]; else ab[k] = "F";
          const rumpf = { bestand: best, etag: f.daten.etag, durch: "Mess" }; bytes = Buffer.byteLength(JSON.stringify(rumpf));
          l.push(await anfrage("/api/bestand", { methode: "PUT", token: leitung.token, rumpf })); }
        return { ...kurz(l), rumpfMB: mb(bytes) }; });
      else {
        await schritt("teilPut", async () => { const l = []; const vor = await zaehler();
          for (let i = 0; i < (MESS_M1M2 ? 20 : 10); i++) l.push(await teil(i0));
          const nach = await zaehler();
          return { ...kurz(l), ...(vor && nach ? { scherbenJePut: (nach.scherbenGelesen - vor.scherbenGelesen) / l.length, rueckfaelle: nach.rueckfaelle } : {}) }; });
        /* Fünf Zellen, die einzeln durchgehen (Probe: setzen und zurücknehmen). */
        const gut = [];
        for (let i = i0 + 1; gut.length < 5 && i < n; i++) { try { if ((await teil(i)).status === 200) { await teil(i); gut.push(i); } } catch { /* Person ohne passende Zelle */ } }
        await schritt("teilPut5gleichzeitig", async () => { const l = await Promise.all(gut.map(teil)); return { ...kurz(l), haltMs: haltAbstand(l) }; });
      }
      /* Gleichzeitige Nutzer: erst 20 stempeln, dann 5/10/20/30 Beschäftigte und 3 bzw. 10 Leitungsansichten zugleich
         (nach einem Absturz startet der Server vor dem nächsten Schritt neu). */
      const stempeln = MESS_M1M2 ? 50 : 20;
      if (stand !== "fenster" && stand !== "fenster-c") await schritt(`stempel${stempeln}gleichzeitig`, async () => { const l = await Promise.all(ma.slice(0, stempeln).map((s) =>
        anfrage("/api/stempeln", { methode: "POST", token: s.token, rumpf: { art: "start", lat: ort.lat, lon: ort.lon, accuracy: 20 } })));
        return { ...kurz(l), haltMs: haltAbstand(l) }; });
      if (MESS_M1M2) continue;
      for (const k of [5, 10, 20, 30]) await schritt(`gleichzeitig${k}`, async () => kurz(await Promise.all(ma.slice(0, k).map((s) => get(s)))));
      for (const k of [3, 10]) await schritt(`gleichzeitig${k}Leitung`, async () => kurz(await Promise.all(Array.from({ length: k }, () => get(leitung)))));
    } finally {
      srv.kill();
      await new Promise((r) => (tot() ? r() : srv.once("exit", r)));
      await rm(ort0, { recursive: true, force: true });
    }
  }
  await rm(wurzel, { recursive: true, force: true });
  return aus;
}

/**
 * M1 (Stand teil: C aus) und M2 (Stand c: C an) in einem Lauf. Je Lauf, Zelle und Stand eine JSON-Zeile, am Ende die
 * Tabelle (Median über die Läufe). Lastmittel je Zelle steht in der Zeile („ruhiger Rechner“ nachprüfbar).
 */
async function m1m2Messen({ heap, laeufe, staende, zellen }) {
  const os = await import("node:os");
  MESS_HEAP_MB = heap;
  MESS_M1M2 = true;
  MESS_NEUSTART = true;
  const werte = new Map();
  for (let lauf = 1; lauf <= laeufe; lauf++) for (const [p, mo] of zellen) {
    /* Stände je Lauf abwechselnd zuerst, damit Seitencache und Fremdlast nicht immer denselben treffen. */
    for (const st of lauf % 2 ? staende : [...staende].reverse()) {
      MESS_STAENDE = [st];
      const lastVor = Math.round(os.loadavg()[0] * 10) / 10;
      const z = await serverMessen(p, mo);
      console.log(JSON.stringify({ lauf, lastVor, ...z }));
      const k = `${p} × ${mo} | ${st === "c" ? "an" : st === "teil" ? "aus" : st}`;
      werte.set(k, [...(werte.get(k) || []), z.staende[st]]);
    }
  }
  const med = (l, f) => { const z = l.map(f).filter((x) => typeof x === "number"); return z.length ? Math.round(perzentil(z, 0.5)) : "–"; };
  console.log(`\n| Zelle | C | Teil-PUT p50 | p95 | Scherben je PUT | Halt je PUT | Halt je Stempel | 50 Stempel längster | gespeichert | /gesund max | Spitze MB | Abstürze |`);
  console.log(`|${"---|".repeat(12)}`);
  for (const [k, l] of [...werte].sort(([a], [b]) => a.localeCompare(b, "de", { numeric: true }))) {
    const schritte = (e) => Object.values(e).filter((x) => x && typeof x === "object");
    console.log(`| ${k} | ${med(l, (e) => e.teilPut?.p50)} | ${med(l, (e) => e.teilPut?.p95)} | ${med(l, (e) => e.teilPut?.scherbenJePut)} | ${med(l, (e) => e.teilPut5gleichzeitig?.haltMs)} | ${med(l, (e) => e.stempel50gleichzeitig?.haltMs)} | ${med(l, (e) => e.stempel50gleichzeitig?.max)} | ${med(l, (e) => e.stempel50gleichzeitig?.status?.[200] ?? (e.stempel50gleichzeitig?.status ? 0 : null))} | ${med(l, (e) => e.teilPut?.wartetMs)} | ${med(l, (e) => Math.max(...schritte(e).map((x) => x.spitzeMB || 0)))} | ${l.reduce((a, e) => a + schritte(e).filter((x) => x.absturz).length, 0)} |`);
  }
}

async function main() {
  const arg = process.argv.slice(2);
  const wert = (n) => { const i = arg.indexOf(n); return i >= 0 ? Number(arg[i + 1]) : null; };
  const personen = wert("--personen") ? [wert("--personen")] : [60, 150, 400];
  const monate = wert("--monate") ? [wert("--monate")] : [12, 24, 36];
  const text = (n) => { const i = arg.indexOf(n); return i >= 0 ? arg[i + 1] : undefined; };
  /* W217: Nebenbetrieb B und Bremsen (nur --teilput und --abnahme). */
  const bOpt = { bModus: text("--b-modus"), bTaktMs: wert("--b-takt") || undefined, bremsen: text("--bremsen"),
    ...(arg.includes("--inkrementell") ? { inkrementell: true } : {}) };
  if (arg.includes("--server")) {
    if (wert("--heap")) MESS_HEAP_MB = Number(wert("--heap"));
    MESS_NEUSTART = arg.includes("--neustart");
    if (text("--staende")) MESS_STAENDE = String(text("--staende")).split(",");
    MESS_VORLAUF = arg.includes("--vorlauf") ? wert("--vorlauf") : arg.includes("--m1m2") ? 2 : 0;
    if (!arg.includes("--m1m2")) {
      for (const p of personen) for (const mo of monate) console.log(JSON.stringify(await serverMessen(p, mo)));
      return;
    }
    await m1m2Messen({ heap: wert("--heap") || 259, laeufe: wert("--laeufe") || 3, staende: MESS_STAENDE || ["teil", "c"],
      zellen: wert("--personen") && wert("--monate") ? [[wert("--personen"), wert("--monate")]] : M1M2_ZELLEN });
    return;
  }
  if (arg.includes("--abnahme")) {
    /* W122 (WP-48.9): je Zelle Teil-PUT (HTTP über den Handler) und Abschluss, dann die Bewertung nach 4.4; eine JSON-Zeile je Zelle. */
    for (const p of personen) for (const mo of monate) {
      const t = await teilputMessen(p, mo, { wiederholungen: wert("--wiederholungen") || 20, zeigeFehler: arg.includes("--fehler"), ...bOpt });
      const a = await abschlussMessen(p, mo);
      const z = { ...t, ...a };
      console.log(JSON.stringify({ ...z, abnahme: abnahmeBewerten(z) }));
      process.stderr.write(`gemessen Abnahme ${p} × ${mo}\n`);
    }
    return;
  }
  if (arg.includes("--stempel")) {
    for (const p of personen) for (const mo of monate) {
      console.log(JSON.stringify(await stempelMessen(p, mo, { parallel: wert("--parallel") || 50, runden: wert("--runden") || 2,
        zeigeFehler: arg.includes("--fehler"), ohneAbschluss: arg.includes("--ohne-abschluss") })));
      process.stderr.write(`gemessen Stempel ${p} × ${mo}\n`);
    }
    return;
  }
  if (arg.includes("--teilput")) {
    for (const p of personen) for (const mo of monate) {
      const z = await teilputMessen(p, mo, { ohneAbschluss: arg.includes("--ohne-abschluss"), zeigeFehler: arg.includes("--fehler"), wiederholungen: wert("--wiederholungen") || 3, ...bOpt });
      console.log(JSON.stringify(z));
      process.stderr.write(`gemessen Teil-PUT ${p} × ${mo}\n`);
    }
    return;
  }
  if (arg.includes("--abschluss")) {
    const zeilen = [];
    for (const p of personen) for (const mo of monate) {
      zeilen.push(await abschlussMessen(p, mo));
      process.stderr.write(`gemessen Abschluss ${p} × ${mo}\n`);
    }
    const sp = Object.keys(zeilen[0]);
    console.log([`| ${sp.join(" | ")} |`, `|${sp.map(() => "---").join("|")}|`, ...zeilen.map((z) => `| ${sp.map((k) => z[k]).join(" | ")} |`)].join("\n"));
    if (arg.includes("--json")) console.log(JSON.stringify(zeilen, null, 1));
    return;
  }
  const zeilen = [];
  for (const p of personen) for (const mo of monate) {
    const z = await zelleMessen(p, mo, { ohneAblage: arg.includes("--ohne-ablage") });
    zeilen.push(z);
    process.stderr.write(`gemessen ${p} × ${mo}\n`);
  }
  console.log(tabelle(zeilen));
  if (arg.includes("--json")) console.log(JSON.stringify(zeilen, null, 1));
}

if (process.argv[1] && path.basename(process.argv[1]) === "wp48-messung.mjs") {
  main().catch((e) => { console.error(e); process.exit(1); });
}
