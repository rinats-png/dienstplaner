/* ==========================================================================
   P18-1b — BEFUNDE AUS DEM REVIEW VON P18-1 (W6b, a99f9cd3)

   M-1 (Medium): einstellungen.entwurfsmodell setzt künftig nur der Migrationsweg
       (P18-11). Bis hierher konnten Leitung und Planung den Schlüssel über
       PUT /api/bestand setzen oder löschen; mit dem Schalter an wäre jeder so
       markierte Betrieb ohne Migration aktiv gewesen. Jetzt: bei jedem Client-
       Schreiben aus dem gespeicherten Stand (rechte.mjs entwurfsmodellAusGespeichert);
       ein neu angelegter Betrieb und ein neuer Raum bringen ihn nicht mit, ebenso
       wenig die Serverfelder des Modells (entwurfsmodellVerwerfen).
   L-1 (Low): Entwurfszellen tragen nur Dienstarten des Betriebs oder "-" (frei),
       nie eine Abwesenheitsart; die Überlagerung übernimmt nichts anderes.
   I-2: Der zweite Parameter von entwurfsmodellAktiv ist nur für Prüfungen —
       kein Aufrufer im Server oder in der Oberfläche übergibt ihn.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pruefeEntwurfsmodell, entwurfUeberlagert, aufgeloesterMonat } from "../server/lib/entwurfsmodell.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const R = "p18-1b-raum";
let wurzel, laden, daten, sitzungAnlegen, B, rechte;

let nr = 0;
const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.181.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2027-01-01",
  personen: [person("a1"), person("s1", "subplaner"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
  einstellungen: {}, ...extra });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const zelle = (extra = {}) => ({ wert: "S", basis: "F", herkunft: "mensch", am: "2027-01-04T09:00:00Z", von: "p1", ...extra });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-1b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  rechte = await import("../server/lib/rechte.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

const sitzung = async (pid, rolle) => (await sitzungAnlegen({ bestand: R, name: pid, rolle, person: pid, betrieb: 0,
  mandantId: "m1", einheit: null }, 60 * 60 * 1000)).token;
const gespeichert = async () => (await B.bestandLesen(laden(), R)).bestand.mandanten[0];
const anlegen = (einstellungen) => B.bestandSchreiben(laden(), R, { version: 9, mandanten: [betrieb({ einstellungen })] }, { durch: "Pruefung" });

describe("M-1: einstellungen.entwurfsmodell nie vom Client", () => {
  const MARKE = { aktiv: true, am: "2027-01-01T08:00:00Z", von: "l1" };

  for (const [rolle, pid] of [["leitung", "l1"], ["planer", "p1"], ["kunde", "l1"]]) {
    it(`${rolle}: aktiv:true mitgeschickt → nicht gespeichert; andere Einstellungen wirken weiter`, async () => {
      await anlegen({ planFreigabePflicht: false });
      const t = await sitzung(pid, rolle);
      const g = await anfrage("/api/bestand", { token: t });
      const b = kopie(g.bestand);
      b.mandanten[0].einstellungen = { ...b.mandanten[0].einstellungen, entwurfsmodell: { aktiv: true, am: "2027-01-01T08:00:00Z", von: pid } };
      b.mandanten[0].abweichungen["a1|2027-01-05"] = "-";   // frei: keine Fachprüfung im Weg
      const p = await anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
      expect(p.status, JSON.stringify(p).slice(0, 300)).toBe(200);
      const m = await gespeichert();
      expect(m.einstellungen.entwurfsmodell).toBeUndefined();
      expect(m.abweichungen["a1|2027-01-05"]).toBe("-");
    });

    it(`${rolle}: gespeicherte Marke gelöscht oder verändert mitgeschickt → bleibt unverändert`, async () => {
      for (const aendern of [(e) => { delete e.entwurfsmodell; }, (e) => { e.entwurfsmodell = { aktiv: false }; }]) {
        await anlegen({ entwurfsmodell: MARKE });
        const t = await sitzung(pid, rolle);
        const g = await anfrage("/api/bestand", { token: t });
        const b = kopie(g.bestand);
        aendern(b.mandanten[0].einstellungen);
        const p = await anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
        expect(p.status, JSON.stringify(p).slice(0, 300)).toBe(200);
        expect((await gespeichert()).einstellungen.entwurfsmodell).toEqual(MARKE);
      }
    });
  }

  it("entwurfsmodellAusGespeichert: rein, nimmt nur den gespeicherten Schlüssel", () => {
    const alt = betrieb({ einstellungen: { a: 1, entwurfsmodell: MARKE } });
    expect(rechte.entwurfsmodellAusGespeichert(alt, betrieb({ einstellungen: { a: 2 } })).einstellungen).toEqual({ a: 2, entwurfsmodell: MARKE });
    expect(rechte.entwurfsmodellAusGespeichert(betrieb(), betrieb({ einstellungen: { a: 2, entwurfsmodell: MARKE } })).einstellungen).toEqual({ a: 2 });
    const neu = betrieb({ einstellungen: { a: 2 } }); const vorher = JSON.stringify(neu);
    rechte.entwurfsmodellAusGespeichert(alt, neu);
    expect(JSON.stringify(neu)).toBe(vorher);
  });

  it("entwurfsmodellVerwerfen: ein neuer Betrieb bringt weder Marke noch Versionen, Entwürfe oder Entwurfszellen mit", () => {
    const m = betrieb({ einstellungen: { a: 1, entwurfsmodell: MARKE }, veroeffentlichung: { x: 1 }, entwuerfe: { x: 1 }, entwurfAbweichungen: { x: 1 } });
    const v = rechte.entwurfsmodellVerwerfen(m);
    expect(v.einstellungen).toEqual({ a: 1 });
    for (const f of rechte.ENTWURFSMODELL_SERVERFELDER) expect(f in v, f).toBe(false);
    expect(rechte.ENTWURFSMODELL_SERVERFELDER).toEqual(["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]);
    expect(rechte.entwurfsmodellVerwerfen(null)).toBeNull();
  });

  it("Wiederherstellen: die Marke gilt weiter, wie sie heute ist (aus der Sicherung weder gesetzt noch gelöscht)", async () => {
    const { betriebWiederherstellen } = await import("../server/lib/sicherungen.mjs");
    const LT = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
    const spielen = (jetzt, damals) => {
      const w = betriebWiederherstellen({ version: 9, stand: 1, session: null, mandanten: [jetzt] },
        { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: damals }, LT, { marke: "2027-01-02-08-00-00", datenschutz: "aus" });
      expect(w.verweigert, w.verweigert).toBeFalsy();
      return w.bestand.mandanten[0].einstellungen || {};
    };
    expect(spielen(betrieb({ einstellungen: {} }), betrieb({ einstellungen: { entwurfsmodell: MARKE } })).entwurfsmodell).toBeUndefined();
    expect(spielen(betrieb({ einstellungen: { entwurfsmodell: MARKE } }), betrieb({ einstellungen: {} })).entwurfsmodell).toEqual(MARKE);
    expect(spielen(betrieb({ einstellungen: { entwurfsmodell: MARKE } }), betrieb({ einstellungen: { entwurfsmodell: { aktiv: false } } })).entwurfsmodell)
      .toEqual(MARKE);
  });

  it("neuer Betrieb (rechte.mjs) und neuer Raum (daten.mjs) verwerfen beides", () => {
    const r = readFileSync(path.join(WURZEL, "server/lib/rechte.mjs"), "utf8");
    /* Seit W14 M-2 (Preisentscheidung 03.12.2026) setzt preisfelderNeu außen die Preisversion des neuen Vertrags;
       das Verwerfen von Entwurfsmodell und KI-Steuerung steht unverändert innen. */
    /* W52 (S7): lohnfreigabeVerwerfen (Einzelrechte, Einführung des Lohn-Standards) legt sich um das unveränderte Innere. */
    expect(r).toMatch(/paketeGeprueft\(preisfelderNeu\(lohnfreigabeVerwerfen\(entwurfsmodellVerwerfen\(kiSteuerungVerwerfen\(neuerBetrieb\)\)\)\), null\)/);
    const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(d).toMatch(/mandanten\.map\(\(m\) => lohnfreigabeVerwerfen\(entwurfsmodellVerwerfen\(kiSteuerungVerwerfen\(m\)\)\)\)/);
  });
});

describe("L-1: Entwurfszellen nur mit Dienstarten des Betriebs oder frei", () => {
  it.each(["krank", "urlaub", "abwesend", "X"])("wert „%s“ wird abgewiesen", (w) => {
    expect(pruefeEntwurfsmodell(betrieb({ entwurfAbweichungen: { "a1|2027-01-12": zelle({ wert: w }) } }))).toMatch(/Dienstart/);
    expect(pruefeEntwurfsmodell(betrieb({ entwurfAbweichungen: { "a1|2027-01-12": zelle({ basis: w }) } }))).toMatch(/Dienstart/);
  });

  it("bekannte Dienstart, frei und null sind in Ordnung", () => {
    for (const w of ["F", "S", "-", null])
      expect(pruefeEntwurfsmodell(betrieb({ entwurfAbweichungen: { "a1|2027-01-12": zelle({ wert: w }) } }))).toBeNull();
  });

  it("die Überlagerung übernimmt keine unbekannte Art, der veröffentlichte Inhalt trägt keine Abwesenheit", () => {
    const m = betrieb({ entwurfAbweichungen: { "a1|2027-01-01": zelle({ wert: "krank" }) } });
    const e = entwurfUeberlagert(m, "2027-01");
    expect("a1|2027-01-01" in e.abweichungen).toBe(false);
    expect(aufgeloesterMonat(e, "2027-01")["a1|2027-01-01"]).toBe("F");
  });
});

describe("I-2: der Schalterparameter ist nur für Prüfungen", () => {
  const dateien = (dir) => readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? (n === "node_modules" ? [] : dateien(p)) : /\.(m?js|jsx)$/.test(n) ? [p] : [];
  });
  it("kein Aufruf mit zweitem Argument in server/, src/ oder server.mjs", () => {
    const funde = [...dateien(path.join(WURZEL, "server")), ...dateien(path.join(WURZEL, "src")), path.join(WURZEL, "server.mjs")]
      .filter((p) => !p.endsWith(path.join("server", "lib", "entwurfsmodell.mjs")))
      .filter((p) => /entwurfsmodellAktiv\s*\([^()]*,/.test(readFileSync(p, "utf8")));
    expect(funde.map((p) => path.relative(WURZEL, p))).toEqual([]);
  });
});
