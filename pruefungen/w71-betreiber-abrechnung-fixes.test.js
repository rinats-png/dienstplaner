import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ohneW71Nachtrag } from "./w71-nachtrag.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

const DATEIEN = [
  "src/ansichten/betreibermandanten.jsx",
  "src/ansichten/betreiberrechnungen.jsx",
  "src/ansichten/abrechnungsdaten.jsx",
  "src/ansichten/lohnausgabe.jsx",
  "src/ansichten/mandantenrechner.jsx",
  "src/ansichten/tarifwerk.jsx",
  "src/ansichten/mandantanlegen.jsx",
  "src/ansichten/mandantneuanlegen.jsx",
];

/* W25-UI-Guards in betreiberrechnungen.jsx vor W71-Rueckrechnung neutralisieren (identisch zu v4-3b-betreiber.test.js). */
const W25_RECHNUNGEN_ERSETZUNG = [
  ['  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];\n  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];\n  const offen = mandanten.filter((m) => stat(m?.status).zahlt);\n  const summe = rechnungen.reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0);\n  const betreiber = db?.betreiber || BETREIBER_LEER;',
   '  const offen = db.mandanten.filter((m) => stat(m.status).zahlt);\n  const summe = db.rechnungen.reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0);\n  const betreiber = db.betreiber || BETREIBER_LEER;'],
  ['        <Kpi label="Erzeugte Rechnungen" value={rechnungen.length} />', '        <Kpi label="Erzeugte Rechnungen" value={db.rechnungen.length} />'],
  ['        {rechnungen.length === 0', '        {db.rechnungen.length === 0'],
  ['              <tbody>{rechnungen.map((r) => (', '              <tbody>{db.rechnungen.map((r) => ('],
  ['          <Field label="Firma"><Inp value={(db?.betreiber || BETREIBER_LEER).firma}', '          <Field label="Firma"><Inp value={(db.betreiber || BETREIBER_LEER).firma}'],
  ['          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db?.betreiber || BETREIBER_LEER).ustId}', '          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db.betreiber || BETREIBER_LEER).ustId}'],
  ['          <Field label="IBAN"><Inp value={(db?.betreiber || BETREIBER_LEER).iban}', '          <Field label="IBAN"><Inp value={(db.betreiber || BETREIBER_LEER).iban}'],
  ['          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).steuersatz}', '          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).steuersatz}'],
  ['          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).zahlungsziel}', '          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db.betreiber || BETREIBER_LEER).zahlungsziel}'],
  ['          <Field label="Anschrift"><textarea className="inp" rows={3} value={(db?.betreiber || BETREIBER_LEER).anschrift}', '          <Field label="Anschrift"><textarea className="inp" rows={3} value={(db.betreiber || BETREIBER_LEER).anschrift}'],
  ['          rechnungsausgang={rechnungen}', '          rechnungsausgang={db.rechnungen || []}'],
];
/* W25Z-Tarif-Rollover in betreibermandanten.jsx vor W71-Rueckrechnung neutralisieren (identisch zu v4-3b-betreiber.test.js). */
const W25Z_MANDANTEN_ERSETZUNG = [
  ['import { AKTUELLE_PREISVERSION, tarifImMonat } from "../../server/lib/preise.mjs";',
   'import { AKTUELLE_PREISVERSION } from "../../server/lib/preise.mjs";'],
  ['  const aktuellTarif = tarifImMonat(s, laufend);\n  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== aktuellTarif);',
   '  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== s?.tarif);'],
  ['  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const stufen = stufenFuer(preisversionFuer(s));\n  const name = (stufen.find((t) => t.id === aktuellTarif) || { name: aktuellTarif || "—" }).name;\n  const zielName = vorgemerkt ? (stufen.find((t) => t.id === vorgemerkt.zu_tarif) || { name: vorgemerkt.zu_tarif || "—" }).name : null;',
   '  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);\n  const name = (stufenFuer(preisversionFuer(s)).find((t) => t.id === s.tarif) || { name: s.tarif || "—" }).name;'],
  ['    <Pill size="sm">{vorgemerkt ? `${zielName} ab ${vorgemerkt.ab}` : name}</Pill>',
   '    <Pill size="sm">{vorgemerkt ? `${name} ab ${vorgemerkt.ab}` : name}</Pill>'],
];
const ohneW25 = (d, t) => {
  if (d === "src/ansichten/betreiberrechnungen.jsx") {
    return W25_RECHNUNGEN_ERSETZUNG.reduce((acc, [neu, alt]) => acc.replace(neu, () => alt), t);
  }
  if (d === "src/ansichten/betreibermandanten.jsx") {
    return W25Z_MANDANTEN_ERSETZUNG.reduce((acc, [neu, alt], i) => {
      if (acc.split(neu).length !== 2) {
        throw new Error(`W25Z-Nachtrag in ${d} (Stelle ${i + 1}) nicht genau einmal`);
      }
      return acc.replace(neu, () => alt);
    }, t);
  }
  return t;
};

describe("W71: Betreiber- und Abrechnungs-Härtungen", () => {
  it("ohneW71Nachtrag rechnet alle 8 Dateien strikt genau einmal zurück", () => {
    for (const d of DATEIEN) {
      const aktuell = ohneW25(d, lies(d));
      const zurueck = ohneW71Nachtrag(d, aktuell);
      expect(zurueck, d).not.toBe(aktuell);
      expect(() => ohneW71Nachtrag(d, zurueck), `${d}: zweites Zurückrechnen muss werfen`).toThrow(/nicht genau einmal/);
    }
  });

  it("betreibermandanten.jsx: synchrone useRef-Sperre in TarifwechselFormular.senden", () => {
    const q = lies("src/ansichten/betreibermandanten.jsx");
    expect(q).toContain("const sperreRef = useRef(false);");
    expect(q).toMatch(/const senden = async \(\) => \{\s*if \(sperreRef\.current\) return;\s*sperreRef\.current = true;/);
    expect(q).toMatch(/finally \{ sperreRef\.current = false; setCode\(""\); setLaeuft\(false\); \}/);
  });

  it("betreiberrechnungen.jsx: scope=col, aria-label, 320px-Grid und Number.isFinite-Guards", () => {
    const q = lies("src/ansichten/betreiberrechnungen.jsx");
    expect(q).toContain('<th key={i} scope="col"');
    expect(q).toContain('aria-label="Rechnungsmonat"');
    expect(q).toContain("minmax(min(100%, 230px), 1fr)");
    expect(q).toContain("Number.isFinite(Number(r?.brutto))");
    expect(q).toContain("Number.isFinite(Number(betreiber.steuersatz))");
    expect(q).toContain("Number.isFinite(Number(betreiber.zahlungsziel))");
    expect(q).toContain('akt.setzeBetreiber("steuersatz", v)');
    expect(q).toContain('akt.setzeBetreiber("zahlungsziel", v)');
  });

  it("abrechnungsdaten.jsx: Leer-auf-null, Number.isFinite-Guard und scope=col", () => {
    const q = lies("src/ansichten/abrechnungsdaten.jsx");
    expect(q).toContain('scope="col"');
    expect(q).toContain('if (roh === "") akt.setzeZuschlag(z.id, "prozent", null);');
    expect(q).toContain('else if (Number.isFinite(Number(roh)) && Number(roh) >= 0) akt.setzeZuschlag(z.id, "prozent", Number(roh));');
  });

  it("lohnausgabe.jsx: synchrone useRef-Sperre in Klaerungsbericht.laden und scope=col", () => {
    const q = lies("src/ansichten/lohnausgabe.jsx");
    expect(q).toContain("const sperreRef = useRef(false);");
    expect(q).toMatch(/const laden = async \(\) => \{\s*if \(sperreRef\.current\) return;\s*sperreRef\.current = true;/);
    expect(q).toMatch(/finally \{ sperreRef\.current = false; setLaeuft\(false\); \}/);
    expect(q.match(/scope="col"/g)).toHaveLength(2);
  });

  it("mandantenrechner.jsx: 320px-Grid und Number.isFinite-Guards", () => {
    const q = lies("src/ansichten/mandantenrechner.jsx");
    expect(q).toContain("minmax(min(100%, 250px), 1fr)");
    expect(q).toContain("Number.isFinite(wert)");
    expect(q).toContain("if (Number.isFinite(v)) aendereStandort(i, v);");
  });

  it("tarifwerk.jsx: synchrone Doppel-Submit-Sperre beim Anwenden", () => {
    const q = lies("src/ansichten/tarifwerk.jsx");
    expect(q).toContain("const sperreRef = useRef(false);");
    expect(q).toContain("akt.tarifwerkAnwenden(t.id)");
    expect(q).toMatch(/const anwenden = \(\) => \{\s*if \(sperreRef\.current \|\| !t\) return;\s*sperreRef\.current = true;/);
  });

  it("mandantanlegen.jsx: 320px-Grids in Schritt 1, Number.isFinite und aria-label in Quali-Zeilen", () => {
    const q = lies("src/ansichten/mandantanlegen.jsx");
    expect(q).not.toContain('gridTemplateColumns: "1fr 1fr"');
    expect(q).not.toContain('gridTemplateColumns: "2fr 1fr"');
    expect(q).toContain("minmax(min(100%, 220px), 1fr)");
    expect(q).toContain("minmax(min(100%, 200px), 1fr)");
    expect(q).toContain("Bezeichnung der Qualifikation");
    expect(q).toContain("Kürzel der Qualifikation");
    expect(q).toContain("Gültigkeit der Qualifikation");
    expect(q).toContain("Rechtsgrundlage der Qualifikation");
    expect(q).toContain("Ebene der Qualifikation");
    expect(q).toContain("Bezug der Qualifikation");
    expect(q).toContain("if (Number.isFinite(v)) setz(\"standorte\"");
    expect(q).toContain("if (Number.isFinite(v)) setz(k, v)");
    expect(q).toContain("if (Number.isFinite(v)) setz(\"zuschlaege\"");
    expect(q).toContain("if (Number.isFinite(v)) setz(\"testTage\", v)");
  });

  it("mandantneuanlegen.jsx: synchrone useRef-Sperre in anlegen", () => {
    const q = lies("src/ansichten/mandantneuanlegen.jsx");
    expect(q).toContain("const anlegenRef = useRef(false);");
    expect(q).toMatch(/const anlegen = async \(\) => \{\s*if \(!name\.trim\(\) \|\| laeuft \|\| anlegenRef\.current\) return;\s*anlegenRef\.current = true;/);
    expect(q).toMatch(/finally \{ anlegenRef\.current = false; setLaeuft\(false\); \}/);
  });
});
