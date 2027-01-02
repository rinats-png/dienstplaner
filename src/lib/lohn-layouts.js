/* ==========================================================================
   Dateiformate der Lohnausgabe (Stunden je Lohnart, Übergabe an die Lohnvorbereitung)

   Die Lohnausgabe war eine einzige Datei (Standard: UTF-8 mit Marke, Semikolon, Dezimalkomma). Lohnprogramme und Importe
   wollen teils anderes: Windows-1252 statt UTF-8, Dezimalpunkt, eine Zeile je Person mit einer Spalte je Lohnart. Diese
   Datei baut die wählbaren Anordnungen aus denselben Zeilen (datevSaetze) und prüft die fertige Datei vor der Ausgabe.

   Keine Anordnung ist ein amtliches oder herstellerzertifiziertes Importformat: Es sind klar benannte Spaltenlisten.
   Welche ein Lohnbüro einliest, ist vorher mit ihm abzustimmen. Entgelte werden nie berechnet; die Zahlen und der
   Sichtumfang sind die der Standardausgabe (datevSaetze auf dem Bestand der Sicht). Reine Funktionen: kein Netz, keine Uhr.
   ========================================================================== */
import { datevSaetze, datevCSV, lohnausgabeDateiname, monatUnvollendet } from "./fachlogik.js";
import { datevReihenfolge } from "../../server/lib/monatsabschluss.mjs";
import { csvText, csvFeld } from "../csvfeld.js";

/** @typedef {{ id: string, name: string, kurz: string, zeichensatz: string, dezimal: "," | ".", form: "lang" | "breit", beschreibung: string }} LohnLayout */
/** @type {ReadonlyArray<LohnLayout>} */
export const LOHN_LAYOUTS = Object.freeze([
  { id: "standard", name: "Standard", kurz: "", zeichensatz: "UTF-8 mit Marke", dezimal: ",", form: "lang",
    beschreibung: "UTF-8 mit Bytefolge-Marke, Semikolon, Dezimalkomma. Eine Zeile je Person und Lohnart." },
  { id: "ansi", name: "Windows-1252 (ANSI)", kurz: "ansi", zeichensatz: "Windows-1252", dezimal: ",", form: "lang",
    beschreibung: "Zeichensatz Windows-1252 ohne Marke (ältere Lohnprogramme, ASCII-Importe), Semikolon, Dezimalkomma. Eine Zeile je Person und Lohnart." },
  { id: "punkt", name: "Dezimalpunkt", kurz: "dezimalpunkt", zeichensatz: "UTF-8 mit Marke", dezimal: ".", form: "lang",
    beschreibung: "UTF-8 mit Bytefolge-Marke, Semikolon, Dezimalpunkt (12.50). Eine Zeile je Person und Lohnart." },
  { id: "breit", name: "Eine Zeile je Person", kurz: "je-person", zeichensatz: "UTF-8 mit Marke", dezimal: ",", form: "breit",
    beschreibung: "UTF-8 mit Bytefolge-Marke, Semikolon, Dezimalkomma. Eine Zeile je Person, eine Stundenspalte je Lohnart." },
]);

/** Das Layout zur Kennung; eine unbekannte Kennung gilt als Standard (fail-closed gegen veraltete Auswahl). @param {unknown} id */
export const layoutVon = (id) => LOHN_LAYOUTS.find((l) => l.id === id) || LOHN_LAYOUTS[0];

/* Windows-1252: 0x80–0x9F weichen von Latin-1 ab; 0x00–0x7F und 0xA0–0xFF sind gleich dem Unicode-Wert. */
const CP1252_SONDER = new Map([[0x20AC, 0x80], [0x201A, 0x82], [0x0192, 0x83], [0x201E, 0x84], [0x2026, 0x85], [0x2020, 0x86],
  [0x2021, 0x87], [0x02C6, 0x88], [0x2030, 0x89], [0x0160, 0x8A], [0x2039, 0x8B], [0x0152, 0x8C], [0x017D, 0x8E],
  [0x2018, 0x91], [0x2019, 0x92], [0x201C, 0x93], [0x201D, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02DC, 0x98], [0x2122, 0x99], [0x0161, 0x9A], [0x203A, 0x9B], [0x0153, 0x9C], [0x017E, 0x9E], [0x0178, 0x9F]]);
const CP1252_RUECK = new Map([...CP1252_SONDER].map(([u, b]) => [b, u]));

/**
 * Text → Windows-1252-Bytes. Nicht darstellbare Zeichen werden zu „?“ (0x3F) und gemeldet.
 * @param {string} text
 * @returns {{ bytes: Uint8Array, ersetzt: string[], text: string }} `text` ist, was ein Programm beim Lesen sieht
 */
export function kodiereWindows1252(text) {
  const bytes = [];
  const ersetzt = [];
  let gelesen = "";
  for (const z of String(text).normalize("NFC")) {
    const u = /** @type {number} */ (z.codePointAt(0));
    let b;
    if (u < 0x80 || (u >= 0xA0 && u <= 0xFF)) b = u;
    else if (CP1252_SONDER.has(u)) b = /** @type {number} */ (CP1252_SONDER.get(u));
    else { b = 0x3F; ersetzt.push(z); }
    bytes.push(b);
    gelesen += b >= 0x80 && b <= 0x9F ? String.fromCodePoint(/** @type {number} */ (CP1252_RUECK.get(b) ?? b)) : String.fromCharCode(b);
  }
  return { bytes: Uint8Array.from(bytes), ersetzt, text: gelesen };
}

/** Stunden als Text mit dem Dezimaltrenner des Layouts, immer zwei Stellen, nie mit Tausendertrennzeichen (fail-closed: leer statt 0,00 bei ungültigem Wert). */
const stunden = (v, dezimal) => (typeof v === "number" && Number.isFinite(v) ? ((Math.round(v * 100) / 100) || 0).toFixed(2).replace(".", dezimal) : "");

/** Die Zeilen der Datei in fester Reihenfolge (Personalnummer, Lohnart) — dieselbe wie die Standarddatei. */
const geordnet = (m, ym, wahl) => datevSaetze(m, ym, wahl).slice().sort(datevReihenfolge);

/** Ein Zeilentext je Satz im Langformat (wie die Standarddatei, nur Zahlenform nach Layout). */
function langText(l, saetze, ym, marke) {
  const [jahr, monat] = ym.split("-");
  const zeilen = [["Personalnummer", "Nachname", "Vorname", "Lohnart", "Bezeichnung", "Stunden", "Monat", "Jahr"].join(";")];
  for (const x of saetze) zeilen.push([csvText(x.personalnummer), csvText(x.nachname), csvText(x.vorname), csvText(x.lohnart),
    csvText(marke + x.bezeichnung), csvFeld(stunden(x.stunden, l.dezimal)), csvFeld(monat), csvFeld(jahr)].join(";"));
  return zeilen.join("\r\n");
}

/** Eine Zeile je Person, eine Spalte je Lohnart (Nummer im Kopf); mehrere Sätze derselben Nummer werden je Person summiert. */
function breitText(l, saetze, ym, marke) {
  const [jahr, monat] = ym.split("-");
  const nummern = [...new Set(saetze.map((x) => String(x.lohnart)))].sort((a, b) => a.localeCompare(b, "de", { numeric: true }));
  const personen = new Map();
  for (const x of saetze) {
    const k = JSON.stringify([x.personalnummer, x.nachname, x.vorname]);
    const e = personen.get(k) || { x, summe: new Map() };
    const la = String(x.lohnart);
    const bisher = e.summe.get(la);
    if (bisher === null || typeof x.stunden !== "number" || !Number.isFinite(x.stunden)) e.summe.set(la, null);
    else e.summe.set(la, (bisher ?? 0) + x.stunden);
    personen.set(k, e);
  }
  const zeilen = [["Personalnummer", "Nachname", "Vorname", "Monat", "Jahr", ...nummern.map((n) => csvText(`Stunden Lohnart ${n}`)), "Hinweis"].join(";")];
  for (const { x, summe } of personen.values())
    zeilen.push([csvText(x.personalnummer), csvText(x.nachname), csvText(x.vorname), csvFeld(monat), csvFeld(jahr),
      ...nummern.map((n) => (summe.has(n) ? csvFeld(stunden(summe.get(n), l.dezimal)) : "")), csvText(marke.trim().replace(/:$/, ""))].join(";"));
  return zeilen.join("\r\n");
}

/**
 * Die Datei im gewählten Layout. Das Standardlayout ist byte-gleich zu datevCSV.
 * @param {any} m Bestand im Sichtumfang (betriebMitKonten) @param {string} ym @param {string} id Layout
 * @param {{ mitPlan?: boolean }} [wahl]
 * @returns {{ layout: LohnLayout, text: string, bytes: Uint8Array | null, typ: string, dateiname: string, zeilen: number, ersetzt: string[] }}
 *   `text` ist der Inhalt, wie ihn ein Programm liest (bei Windows-1252 nach der Umwandlung); `bytes` nur für Windows-1252
 */
function baueLayoutDatei(m, ym, l, mitPlan, saetze) {
  const marke = mitPlan ? "VORLÄUFIG mit Planzeit: " : "";
  const name = lohnausgabeDateiname(m, ym, "csv", { mitPlan });
  const dateiname = l.kurz ? name.replace(/\.csv$/, `_${l.kurz}.csv`) : name;
  if (l.id === "standard") return { layout: l, text: datevCSV(m, ym, { mitPlan }), bytes: null, typ: "text/csv;charset=utf-8", dateiname,
    zeilen: saetze.length, ersetzt: [] };
  /* W55: NFD-Eingaben (z. B. „u“ + U+0308) vor Vergleich/Export in NFC bringen. */
  const roh = (l.form === "breit" ? breitText(l, saetze, ym, marke) : langText(l, saetze, ym, marke)).normalize("NFC");
  if (l.id === "ansi") {
    const k = kodiereWindows1252(roh);
    return { layout: l, text: k.text, bytes: k.bytes, typ: "text/csv;charset=windows-1252", dateiname, zeilen: saetze.length, ersetzt: k.ersetzt };
  }
  return { layout: l, text: `\uFEFF${roh}`, bytes: null, typ: "text/csv;charset=utf-8", dateiname, zeilen: saetze.length, ersetzt: [] };
}

export function lohnLayoutDatei(m, ym, id, wahl) {
  const l = layoutVon(id);
  const mitPlan = !!(wahl && wahl.mitPlan) && monatUnvollendet(m, ym);
  const saetze = geordnet(m, ym, { mitPlan });
  return baueLayoutDatei(m, ym, l, mitPlan, saetze);
}

/**
 * Die ersten `n` Zeilen der Datei zum Ansehen (ohne Marke), dazu die Gesamtzahl der Zeilen ohne Kopf.
 * @param {{ text: string }} datei @param {number} [n]
 */
export function lohnVorschau(datei, n = 6) {
  const alle = datei.text.replace(/^\uFEFF/, "").split("\r\n");
  return { zeilen: alle.slice(0, n), weitere: Math.max(0, alle.length - n), datenzeilen: Math.max(0, alle.length - 1) };
}

/** @typedef {{ stufe: "fehler" | "hinweis", code: string, text: string }} LohnBefund */

const beispiele = (liste, n = 3) => { const u = [...new Set(liste)]; return u.slice(0, n).join(", ") + (u.length > n ? ` … und ${u.length - n} weitere` : ""); };
const mehrzahl = (n, e, mz) => `${n} ${n === 1 ? e : mz}`;

/**
 * Formatprüfung der Datei vor der Ausgabe. „fehler“: Das Lohnprogramm wird die Zeile voraussichtlich falsch oder gar nicht
 * zuordnen; „hinweis“: einlesbar, aber abstimmungsbedürftig. Gesperrt wird nichts — die Rückfrage vor dem Download nennt
 * die Fehler, die Entscheidung bleibt bei der Person.
 * @param {any} m Bestand im Sichtumfang @param {string} ym @param {string} id Layout @param {{ mitPlan?: boolean }} [wahl]
 * @returns {{ datei: ReturnType<typeof lohnLayoutDatei>, befunde: LohnBefund[], vorschau: ReturnType<typeof lohnVorschau> }}
 */
export function lohnDateiPruefung(m, ym, id, wahl) {
  const l = layoutVon(id);
  const mitPlan = !!(wahl && wahl.mitPlan) && monatUnvollendet(m, ym);
  const saetze = geordnet(m, ym, { mitPlan });
  const datei = baueLayoutDatei(m, ym, l, mitPlan, saetze);
  /** @type {LohnBefund[]} */
  const b = [];
  if (!saetze.length) b.push({ stufe: "hinweis", code: "leer",
    text: "Die Datei enthält keine Zeilen: Für diesen Monat fällt nichts auf eine eigene Lohnart (oder der Monat ist nicht geplant)." });

  const personen = Array.isArray(m && m.personen) ? m.personen : [];
  const satzNummern = new Set(saetze.map((z) => String(z.personalnummer)));
  const ohneNr = personen.filter((p) => p && !p.personalnummer && satzNummern.has(String(p.id)));
  if (ohneNr.length) b.push({ stufe: "fehler", code: "ohne-personalnummer",
    text: `${mehrzahl(ohneNr.length, "Person", "Personen")} ohne Personalnummer (${beispiele(ohneNr.map((p) => `${p.nachname}, ${p.vorname}`))}): `
      + "Die Datei trägt die interne Kennung, ein Lohnprogramm kann die Zeilen nicht zuordnen." });
  const intern = new Set(ohneNr.map((p) => String(p.id)));

  const nummern = [...satzNummern].filter((n) => !intern.has(n));
  const sonder = nummern.filter((n) => n !== n.trim() || /[";\r\n]/.test(n));
  const sonderSet = new Set(sonder);
  if (sonder.length) b.push({ stufe: "fehler", code: "personalnummer-zeichen",
    text: `Personalnummer mit Leerzeichen am Rand, Semikolon, Anführungszeichen oder Zeilenumbruch (${beispiele(sonder)}): Der Import kann sie falsch lesen.` });
  const nichtZiffern = nummern.filter((n) => !sonderSet.has(n) && !/^\d+$/.test(n));
  if (nichtZiffern.length) b.push({ stufe: "hinweis", code: "personalnummer-ziffern",
    text: `Personalnummer nicht nur aus Ziffern (${beispiele(nichtZiffern)}): Manche Lohnprogramme erwarten Ziffern; mit dem Lohnbüro abstimmen.` });

  const namen = new Map();
  for (const z of saetze) { const s = namen.get(String(z.personalnummer)) || new Set(); s.add(`${z.nachname}|${z.vorname}`); namen.set(String(z.personalnummer), s); }
  const doppelt = [...namen].filter(([, s]) => s.size > 1).map(([n]) => n);
  if (doppelt.length) b.push({ stufe: "fehler", code: "personalnummer-doppelt",
    text: `Dieselbe Personalnummer bei verschiedenen Personen (${beispiele(doppelt)}): Die Zeilen lassen sich nicht eindeutig zuordnen.` });

  const ohneLohnart = saetze.filter((z) => String(z.lohnart) === "9999");
  if (ohneLohnart.length) b.push({ stufe: "fehler", code: "lohnart-nicht-zugeordnet",
    text: `${mehrzahl(ohneLohnart.length, "Zeile", "Zeilen")} mit der Sammelnummer 9999: Für diese Art ist keine Lohnart zugeordnet. Zuordnung klären, bevor die Datei übergeben wird.` });
  const keineZiffern = [...new Set(saetze.map((z) => String(z.lohnart)))].filter((n) => n !== "9999" && !/^\d+$/.test(n));
  if (keineZiffern.length) b.push({ stufe: "hinweis", code: "lohnart-ziffern",
    text: `Lohnartnummer nicht nur aus Ziffern (${beispiele(keineZiffern)}): Manche Lohnprogramme führen nur numerische Lohnarten.` });

  const schluessel = saetze.map((z) => JSON.stringify([z.personalnummer, z.nachname, z.vorname, z.lohnart]));
  if (new Set(schluessel).size < schluessel.length) b.push({ stufe: "hinweis", code: "zeile-doppelt",
    text: datei.layout.form === "breit"
      ? "Mehrere Arten teilen sich dieselbe Lohnartnummer: Die Stunden sind je Person in einer Spalte summiert."
      : "Mehrere Arten teilen sich dieselbe Lohnartnummer: Eine Person hat mehrere Zeilen mit derselben Nummer. Manche Importe lehnen das ab." });

  const ungueltig = saetze.filter((z) => typeof z.stunden !== "number" || !Number.isFinite(z.stunden));
  if (ungueltig.length) b.push({ stufe: "fehler", code: "stunden-ungueltig",
    text: `${mehrzahl(ungueltig.length, "Zeile", "Zeilen")} mit fehlender oder ungültiger Stundenzahl: Die Zelle bleibt leer (nie 0,00).` });
  const negativ = saetze.filter((z) => typeof z.stunden === "number" && Number.isFinite(z.stunden) && z.stunden < 0);
  if (negativ.length) b.push({ stufe: "fehler", code: "stunden-negativ",
    text: `${mehrzahl(negativ.length, "Zeile", "Zeilen")} mit negativen Stunden: Die Lohnprogramme erwarten positive Mengen.` });
  if (datei.layout.id === "standard" && saetze.some((z) => z.stunden >= 1000)) b.push({ stufe: "hinweis", code: "tausendertrenner",
    text: "Stunden ab 1000 stehen im Standardlayout mit Tausenderpunkt (1.000,00). Ein Import ohne Tausendertrennzeichen liest das falsch; dann das Layout „Dezimalpunkt“ oder „Windows-1252“ wählen." });

  if (datei.ersetzt.length) b.push({ stufe: "fehler", code: "zeichen-ersetzt",
    text: `${mehrzahl(datei.ersetzt.length, "Zeichen", "Zeichen")} nicht in Windows-1252 darstellbar (${beispiele(datei.ersetzt)}): `
      + "In der Datei steht dafür „?“. Für dieses Layout den Namen ändern oder das Standardlayout (UTF-8) wählen." });

  if (datei.dateiname.length > 120) b.push({ stufe: "hinweis", code: "dateiname-lang",
    text: `Der Dateiname hat ${datei.dateiname.length} Zeichen: Manche Systeme und Postfächer kürzen oder verweigern ihn.` });

  return { datei, befunde: b, vorschau: lohnVorschau(datei) };
}

/** Die Fehler (nicht die Hinweise) als Zeilen für die Rückfrage vor dem Download; leer, wenn keine. @param {LohnBefund[]} befunde */
export const fehlerZeilen = (befunde) => befunde.filter((x) => x.stufe === "fehler").map((x) => `– ${x.text}`);
