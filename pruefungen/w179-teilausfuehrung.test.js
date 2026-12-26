/* ==========================================================================
   W179 (F23, Teil c): Teilausführung des Löschlaufs der Leitung — eine gesperrte Kategorie hält den übrigen
   zulässigen Löschlauf nicht auf; das Gesperrte wird mit Grund gemeldet (docs/acc45/F23-LOESCHWEG.md Abschnitt 4).

   Nur mit CENTRIC_LOESCHWEG_KONTROLLIERT=true. Ohne den Schalter bleibt alles wie W149/W151 (alles oder nichts,
   403, nichts gelöscht) — auch die Kennung der Vorschau ist bitgleich.
   Zuordenbar: Standort-Ergebnisse an Stempeln (Kategorie standort) und die Anonymisierung im abgeschlossenen Monat
   (Kategorie stamm). Nicht zuordenbar: bisherige Absage (fail-closed).
   Nur synthetische Daten; feste Uhr (nur Date gefälscht, damit Ablage und Handler normal laufen).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_LOESCHWEG_KONTROLLIERT";
const ORTWERT = "Probeort-Nord-W179";
let wurzel, laden, daten, B, G, L, A, S, sitzungAnlegen, tag, HEUTE;
let nr = 0;

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org` });
const ORT = { ortStart: ORTWERT, geprueftStart: true, innerhalbStart: true };

/** Ausgeschiedene Person mit eingefrorenem Ist in einem abgeschlossenen, exportierten Monat (wie W151). */
const freeze = (m) => {
  const mon = tag(-1000).slice(0, 7);
  m.personen.push({ ...person("a2", "mitarbeiter", "e1"), austritt: tag(-3000) });
  m.monatsabschluss = { [mon]: { abgeschlossen: true, am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", lohnexportiert: true,
    verlauf: [{ id: "v1", art: "abschluss", am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", grund: "" }] } };
  m.istEingefroren = { [`a2|${tag(-1000)}`]: { d: "F", std: 7.5, e: 1, nm: ["a2", "Na2", "V"] } };
};
/* W183, F23 (a): Mit dem Schalter hält die Teilausführung Standort-Ergebnisse nicht mehr zurück — sie löscht der eigene
   Schritt des Servers (Prüfvermerk am Stempel). `kategorien` sind die zurückgehaltenen, `ort` die mit Schalter gelöschten. */
const FAELLE = {
  standort: { tage: -120, extra: null, kategorien: [], ort: true },
  stamm: { tage: -20, extra: freeze, kategorien: ["stamm"], ort: false },
  beide: { tage: -120, extra: freeze, kategorien: ["stamm"], ort: true },
  frei: { tage: -1000, extra: null, kategorien: [], ort: false },
};

function bestand(fall) {
  const f = FAELLE[fall];
  const b = { version: 9, stand: 1, mandanten: [{ id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("a1", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: { [`a1|${tag(20)}`]: "F", [`a1|${tag(-1000)}`]: "F", [`a1|${tag(-900)}`]: "F" }, erfassung: {},
    einstempeln: { [`a1|${tag(f.tage)}`]: { start: "06:00", ende: "14:00", quelle: "app", ...ORT } },
    wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
    aufbewahrung: {}, aenderungen: [], freigaben: {}, bestaetigungen: [], protokoll: [] }] };
  if (f.extra) f.extra(b.mandanten[0]);
  return b;
}

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.179.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const loeschlauf = (token, rumpf) => anfrage("/api/loeschlauf", { methode: "POST", token, rumpf });

let raumNr = 0;
async function raumMit(fall) {
  const raum = `w179c-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand(fall))), { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
const lesen = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T09:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w179c-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w179c-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  L = await import("../server/lib/loeschlauf.mjs");
  A = await import("../server/lib/aufbewahrung.mjs");
  S = await import("../server/lib/loeschlauf-sperre.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
});
afterEach(() => { delete process.env[SCHALTER]; });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W179 (c) Teilausführung mit Schalter", () => {
  it.each(["standort", "stamm", "beide"])("%s: Vorschau meldet das Gesperrte, Bestätigung löscht das Übrige (Standort: Löschweg, W183)", async (fall) => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit(fall);
    const vorher = await lesen(raum);
    const v = await loeschlauf(token, { vorschau: true });
    expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(200);
    expect(v.faellig).toBe(true);
    expect(v.bericht).not.toMatch(/^Nicht ausführbar/);
    expect(v.bericht).toMatch(/Plan- und Zeiteinträge gelöscht/);
    expect((v.gesperrt || []).map((g) => g.kategorie)).toEqual(FAELLE[fall].kategorien);
    for (const g of v.gesperrt || []) {
      expect(g.anzahl).toBe(1);
      expect(g.grund.length).toBeGreaterThan(10);
      expect(g.code).toMatch(/^(STEMPEL_UNVERAENDERLICH|MONAT_ABGESCHLOSSEN)$/);
    }
    if (FAELLE[fall].kategorien.length) expect(v.warnung).toMatch(/^Teilweise ausführbar\./);
    else expect(String(v.warnung)).not.toMatch(/Teilweise ausführbar|Gesperrt/);
    expect(v.zahlen.zurueckgehalten ?? 0).toBe(FAELLE[fall].kategorien.length);
    if (FAELLE[fall].ort) expect(v.bericht).toMatch(/Standort-Ergebnis/);

    const a = await loeschlauf(token, { bestaetigt: v.kennung });
    expect(a.status, JSON.stringify(a).slice(0, 400)).toBe(200);
    expect(a.ausgefuehrt).toBe(true);
    expect(a.bericht).toBe(v.bericht);
    expect(a.gesperrt).toEqual(v.gesperrt);
    const nachher = await lesen(raum);
    /* Das Übrige ist gelöscht: alte Planeinträge weg, künftiger bleibt. */
    expect(nachher.abweichungen[`a1|${tag(-1000)}`]).toBeUndefined();
    expect(nachher.abweichungen[`a1|${tag(-900)}`]).toBeUndefined();
    expect(nachher.abweichungen[`a1|${tag(20)}`]).toBe("F");
    /* Das Gesperrte ist unverändert; Standort-Ergebnisse gehen über den Löschweg (W183), sonst bleibt alles am Stempel. */
    const k = `a1|${tag(FAELLE[fall].tage)}`;
    if (FAELLE[fall].ort) {
      expect(nachher.einstempeln[k]).toEqual({ ...A.ohneStandort(vorher.einstempeln[k]), standortGeloescht: HEUTE });
    } else expect(nachher.einstempeln).toEqual(vorher.einstempeln);
    if (FAELLE[fall].extra) {
      expect(nachher.istEingefroren).toEqual(vorher.istEingefroren);
      const a2 = nachher.personen.find((p) => p.id === "a2");
      expect(a2.anonym).not.toBe(true);
      expect(a2.nachname).toBe("Na2");
    }
  });

  it("Meldung und Bericht ohne Schlüssel „Person|Tag“ und ohne Ortswert", async () => {
    process.env[SCHALTER] = "true";
    const { token } = await raumMit("beide");
    const v = await loeschlauf(token, { vorschau: true });
    const text = JSON.stringify({ g: v.gesperrt, w: v.warnung, b: v.bericht });
    expect(text).not.toContain(ORTWERT);
    expect(text).not.toMatch(/\b(a1|a2|l1)\|\d{4}-\d{2}-\d{2}/);
  });

  it("ohne Sperre: Vorschau, Kennung und Bestätigung wie ohne Schalter (kein Feld gesperrt)", async () => {
    process.env[SCHALTER] = "true";
    const { token } = await raumMit("frei");
    const v = await loeschlauf(token, { vorschau: true });
    expect(v.status).toBe(200);
    expect(v).not.toHaveProperty("gesperrt");
    delete process.env[SCHALTER];
    const { token: t2 } = await raumMit("frei");
    const w = await loeschlauf(t2, { vorschau: true });
    expect(w.kennung).toBe(v.kennung);
    expect(w.bericht).toBe(v.bericht);
  });

  /* W183: Fall „stamm“ statt „standort“ — Standort ist mit (a) keine zurückgehaltene Kategorie mehr, die Sperrmenge
     (und damit die Kennung) entsteht hier nur noch aus „stamm“. */
  it("eine veraltete Bestätigung (Kennung ohne Sperrmenge) wird mit 409 abgewiesen, nichts gelöscht", async () => {
    const { raum, token } = await raumMit("stamm");
    const alt = await loeschlauf(token, { vorschau: true });               // ohne Schalter: Kennung ohne Sperrmenge
    process.env[SCHALTER] = "true";
    const vorher = JSON.stringify(await lesen(raum));
    const a = await loeschlauf(token, { bestaetigt: alt.kennung });
    expect(a.status).toBe(409);
    expect(a.code).toBe("LOESCHLAUF_VORSCHAU_VERALTET");
    expect(JSON.stringify(await lesen(raum))).toBe(vorher);
  });
});

describe("W179 (c) ohne Schalter: alles wie bisher (W149/W151)", () => {
  it.each(["standort", "stamm", "beide"])("%s: nicht ausführbar, 403, nichts gelöscht, kein Feld gesperrt", async (fall) => {
    const { raum, token } = await raumMit(fall);
    const v = await loeschlauf(token, { vorschau: true });
    expect(v.bericht).toMatch(/^Nicht ausführbar: /);
    expect(v).not.toHaveProperty("gesperrt");
    const vorher = JSON.stringify(await lesen(raum));
    const a = await loeschlauf(token, { bestaetigt: v.kennung });
    expect(a.status).toBe(403);
    expect(JSON.stringify(await lesen(raum))).toBe(vorher);
  });
});

describe("W179 (c) Zuordnung (rein)", () => {
  it("nicht zuordenbar: eine geänderte Ist-Zeit im abgeschlossenen Monat ist keine Kategorie", () => {
    const k = `a1|${tag(-1000)}`;
    expect(S.abschlussKategorie({ erfassung: { [k]: { start: "06:00" } } }, { erfassung: { [k]: { start: "07:00" } } }, k)).toBeNull();
    expect(S.abschlussKategorie({ istEingefroren: { [k]: { std: 7.5, nm: ["a1", "X", "Y"] } } },
      { istEingefroren: { [k]: { std: 7, nm: ["a1", "", ""] } } }, k)).toBeNull();
    expect(S.abschlussKategorie({ istEingefroren: { [k]: { std: 7.5, nm: ["a1", "X", "Y"] } } },
      { istEingefroren: { [k]: { std: 7.5, nm: ["a1", "", ""] } } }, k)).toBe("stamm");
    expect(S.abschlussKategorie({ einstempeln: { [k]: { start: "06:00", ortStart: ORTWERT } } },
      { einstempeln: { [k]: { start: "06:00" } } }, k)).toBe("standort");
    expect(S.abschlussKategorie({ einstempeln: { [k]: { start: "06:00", ortStart: ORTWERT } } },
      { einstempeln: { [k]: { start: "07:00" } } }, k)).toBeNull();
  });

  it("nicht zuordenbare Absage: Teilausführung fällt auf die bisherige Absage zurück", () => {
    const m = G.personenAngleichen(G.uebergabenAngleichen(bestand("frei"))).mandanten[0];
    const k = `l1|${tag(-5)}`;
    const roh = { ...m, erfassung: { [k]: { start: "06:00", ende: "14:00", bestaetigt: true, grund: "intern" } } };
    const sicht = { ...m, erfassung: { [k]: { start: "06:00", ende: "14:00", bestaetigt: true } } };
    const o = { roh, eigen: (pid) => pid === "l1", entscheidend: () => false, entscheidetAlt: true };
    expect(S.loeschlaufTeilplan(sicht, HEUTE, o)).toEqual({ nichtZuordenbar: true });
    const v = L.loeschlaufVorbereiten({ mandanten: [sicht] }, "m1", HEUTE, { vorschau: true }, o, { teilweise: true });
    expect(v.bericht).toMatch(/^Nicht ausführbar: /);
    expect(v).not.toHaveProperty("gesperrt");
  });

  it("Sperre „standort“ hält nur die Standort-Ergebnisse zurück; ohne Sperre bitgleich zu bisher", () => {
    const m = G.personenAngleichen(G.uebergabenAngleichen(bestand("standort"))).mandanten[0];
    const k = `a1|${tag(-120)}`;
    expect(A.raeumen(m, HEUTE).mandant.einstempeln[k]).not.toHaveProperty("ortStart");
    const mit = A.raeumen(m, HEUTE, { gesperrt: new Set(["standort"]) }).mandant;
    expect(mit.einstempeln[k]).toEqual(m.einstempeln[k]);
    expect(mit.abweichungen[`a1|${tag(-1000)}`]).toBeUndefined();
    expect(A.vorschau(m, HEUTE, { gesperrt: new Set(["standort"]) }).standort).toBe(0);
  });
});
