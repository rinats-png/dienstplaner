/* ==========================================================================
   WP-ZEIT, ZEIT-B Stufe 1, Schritt 5 — Rücksprung-Nachweis T-RB-1 / T-RB-3
   (docs/acc45/ZEIT-B-STUFE1-PLAN.md § 3.4, § 3.5, § 5 Schritt 5, § 10 N1)

   Was: Ein Bestand mit Modell-2-Stempeln (geschlossener Oktober mit bestätigtem Lohnexport, offener November mit einem
   Nachtdienst über Mitternacht) wird von ZWEI Ständen gelesen: dem aktuellen Code und einem ALTEN Bild, das aus dem
   Git-Verlauf per `git archive` in ein Wegwerfverzeichnis entpackt wird (Muster ABNAHME-V4-EM6-ROLLBACK-CODES.md § 5).
   Das alte Bild ist standardmäßig 517993ca (erstes Integrationsbild, Plan N1 (b): nur Lückenszenario, kein operatives
   Rücksprungziel); mit CENTRIC_RUECKSPRUNG_BILD=<Commit> lässt sich das als `vorherig` gelistete Bild (≥ Schritt 4, N1 (a))
   prüfen. Sind die Objekte im Klon nicht vorhanden (flacher CI-Checkout), wird NICHT geprüft und der Test ist
   übersprungen — ausdrücklich kein Beleg; der Nachweis ist dann lokal zu führen.

   Geprüft (T-RB-1):
   (1) istAbdruck(altes Bild, Daten) === istAbdruck(neues Bild, Daten) für jeden Monat mit Modell-2-Stempeln — in beide
       Richtungen: Oktober unter dem NEUEN Bild abgeschlossen und exportiert, unter dem ALTEN `korrektur-beginnen` (sonst
       409 ABDRUCK_ABWEICHEND); September unter dem ALTEN abgeschlossen und exportiert, unter dem NEUEN
       `korrektur-beginnen`.
   (2) lohnexportVergleich meldet in beiden Richtungen „gleich".
   (3) Unter dem alten Bild: lesen, Ende an den Modell-2-Beginn stempeln, PUT ohne Änderung → kein 403; Lohnzeilen
       (datevSaetze) und Abdrücke der Monate ohne Änderung gleich.
   T-RB-3: zurück auf den neuen Stand → der unter dem alten Bild abgeschlossene Datensatz ist gemischt (Ende ohne
       endeKalendertag), der Lesekern liefert ZEITMODELL_ENDE_ALT und die Modell-1-Regel für das Ende; Abdruck und Lohnzeilen
       bleiben gleich.

   zeit-ok: feste Uhren (vi.setSystemTime nur Date), feste ISO-Literale.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stempelLesen, zeitmodellVon, signaturVollstaendig, BEFUND } from "../server/lib/zeitmodell.mjs";

const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const BILD = process.env.CENTRIC_RUECKSPRUNG_BILD || "517993ca";
const vorhanden = (() => { try { execFileSync("git", ["cat-file", "-e", `${BILD}^{commit}`], { cwd: WURZEL, stdio: "ignore" }); return true; } catch { return false; } })();
const WIRT = "127.0.0.1:3000";
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const TZ_VORHER = process.env.TZ;
const ZEIT_VORHER = process.env.CENTRIC_ZEITMODELL;

let wurzel, altDir, laden, B, sitzungAnlegen, NEU = {}, ALT = {}, FL, FL_ALT;
const ROLLEN = { l1: "leitung", l2: "leitung", b1: "betriebsrat" };
const person = (id) => ({ id, vorname: "V", nachname: id, rolle: ROLLEN[id] || "mitarbeiter", bereich: "e1", personalnummer: `P-${id}`,
  eintritt: "2020-01-01", wochenstunden: 20, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/* Der Vergleich gilt der Rechnung des ganzen Monats; der Zwischenstand ohne Planzeit: lohnausgabe-unvollendet.test.js. */
const GANZ = { mitPlan: true };
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
let nr = 0;
const anfrageMit = (handler) => async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.6.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const sitzung = async (raum, id) => (await sitzungAnlegen({ bestand: raum, name: id, rolle: ROLLEN[id] || "mitarbeiter",
  person: id, betrieb: 0, mandantId: "m1", einheit: null }, 24 * 60 * 60 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];

describe.skipIf(!vorhanden)(`ZEIT-B Schritt 5: Rücksprung-Nachweis gegen das Bild ${BILD} (T-RB-1, T-RB-3)`, () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-zeit-b-ruecksprung-"));
    altDir = await mkdtemp(path.join(tmpdir(), "centric-zeit-b-altbild-"));
    /* Altcode aus dem Verlauf: nur lesend entpackt, nie im Arbeitsverzeichnis; node_modules als Verweis. */
    execFileSync("sh", ["-c", `git archive ${BILD} server server.mjs src package.json | tar -x -C "${altDir}"`], { cwd: WURZEL });
    await symlink(path.join(WURZEL, "node_modules"), path.join(altDir, "node_modules"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    NEU.handler = (await import("../server/funktionen/daten.mjs")).default;
    NEU.ma = await import("../server/lib/monatsabschluss.mjs");
    FL = await import("../src/lib/fachlogik.js");
    const alt = (p) => import(/* @vite-ignore */ pathToFileURL(path.join(altDir, p)).href);
    ALT.handler = (await alt("server/funktionen/daten.mjs")).default;
    ALT.ma = await alt("server/lib/monatsabschluss.mjs");
    FL_ALT = await alt("src/lib/fachlogik.js");
    vi.useFakeTimers({ toFake: ["Date"] });
  }, 120000);
  afterAll(async () => {
    vi.useRealTimers();
    if (TZ_VORHER === undefined) delete process.env.TZ; else process.env.TZ = TZ_VORHER;
    if (ZEIT_VORHER === undefined) delete process.env.CENTRIC_ZEITMODELL; else process.env.CENTRIC_ZEITMODELL = ZEIT_VORHER;
    for (const d of [wurzel, altDir]) if (d) await rm(d, { recursive: true, force: true });
    if (wurzel) await rm(`${wurzel}-zustand`, { recursive: true, force: true });
  });

  it("T-RB-1 und T-RB-3 über alle Richtungen", async () => {
    process.env.TZ = "Europe/Berlin";
    const neu = anfrageMit(NEU.handler), alt = anfrageMit(ALT.handler);
    const raum = "rb1";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus", bundesland: "BY",
      einheiten: [{ id: "e1", name: "WB 1" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
      personen: ["g1", "g2", "g3", "l1", "l2"].map(person),
      abweichungen: { "g1|2026-10-30": "F", "g3|2026-09-29": "F", "g2|2026-11-01": "N" }, abwesenheiten: [], erfassung: {}, einstempeln: {} }] },
    { durch: "Pruefung" });
    const T = {}; for (const id of ["g1", "g2", "g3", "l1", "l2"]) T[id] = await sitzung(raum, id);

    /* --- Daten mit Modell 2 (Schalter AN, aktuelles Bild) --- */
    process.env.CENTRIC_ZEITMODELL = "2";
    zeitAuf("2026-09-29T05:00:00Z"); expect((await neu("/api/stempeln", { token: T.g3, rumpf: { art: "start" } })).status).toBe(200);
    zeitAuf("2026-09-29T13:00:00Z"); expect((await neu("/api/stempeln", { token: T.g3, rumpf: { art: "ende" } })).status).toBe(200);
    zeitAuf("2026-10-30T05:00:00Z"); expect((await neu("/api/stempeln", { token: T.g1, rumpf: { art: "start" } })).status).toBe(200);
    zeitAuf("2026-10-30T13:00:00Z"); expect((await neu("/api/stempeln", { token: T.g1, rumpf: { art: "ende" } })).status).toBe(200);
    zeitAuf("2026-11-01T21:00:00Z"); expect((await neu("/api/stempeln", { token: T.g2, rumpf: { art: "start" } })).status).toBe(200);   // offen über Mitternacht
    const m0 = await mandant(raum);
    for (const k of ["g3|2026-09-29", "g1|2026-10-30", "g2|2026-11-01"]) { expect(zeitmodellVon(m0.einstempeln[k])).toBe(2); expect(signaturVollstaendig(m0.einstempeln[k])).toBe(true); }

    /* Oktober: unter dem NEUEN Bild abschließen und exportieren */
    zeitAuf("2026-11-01T22:30:00Z");
    expect((await neu("/api/monatsabschluss", { token: T.l1, rumpf: { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true, grund: "Rücksprung-Nachweis" } })).status).toBe(200);
    const sichtNeu = (await neu("/api/bestand", { methode: "GET", token: T.l1 })).bestand.mandanten[0];
    const exOkt = await neu("/api/monatsabschluss", { token: T.l1, rumpf: { aktion: "lohnexport", ...FL.lohnexportStand(sichtNeu, "2026-10"), ...TROTZ } });
    expect(exOkt.status, exOkt.roh).toBe(200);

    /* September: unter dem ALTEN Bild abschließen und exportieren (Daten stammen aus dem neuen Schreiber, Modell 2) */
    zeitAuf("2026-11-01T22:40:00Z");
    expect((await alt("/api/monatsabschluss", { token: T.l1, rumpf: { aktion: "abschliessen", monat: "2026-09", trotzPrueffaellen: true, grund: "Rücksprung-Nachweis" } })).status).toBe(200);
    const sichtAlt = (await alt("/api/bestand", { methode: "GET", token: T.l1 })).bestand.mandanten[0];
    const exSep = await alt("/api/monatsabschluss", { token: T.l1, rumpf: { aktion: "lohnexport", ...FL_ALT.lohnexportStand(sichtAlt, "2026-09"), ...TROTZ } });
    expect(exSep.status, exSep.roh).toBe(200);

    /* (1) Abdruck je Monat gleich, (2) lohnexportVergleich gleich — beide Bilder rechnen auf denselben Daten */
    const m1 = await mandant(raum);
    for (const mon of ["2026-09", "2026-10", "2026-11"]) expect(ALT.ma.istAbdruck(m1, mon), mon).toBe(NEU.ma.istAbdruck(m1, mon));
    for (const mon of ["2026-09", "2026-10"]) {
      expect(NEU.ma.lohnexportVergleich(m1, mon)?.status, `neu ${mon}`).toBe("gleich");
      expect(ALT.ma.lohnexportVergleich(m1, mon)?.status, `alt ${mon}`).toBe("gleich");
      expect(FL_ALT.datevSaetze(m1, mon, GANZ)).toEqual(FL.datevSaetze(m1, mon, GANZ));                      // Lohnzeilen (Konten) gleich
    }

    /* beide Richtungen: Korrektur beginnen im jeweils ANDEREN Bild (sonst 409 ABDRUCK_ABWEICHEND) */
    zeitAuf("2026-11-01T23:00:00Z");
    const kA = await alt("/api/monatsabschluss", { token: T.l1, rumpf: { aktion: "korrektur-beginnen", monat: "2026-10", anlass: "fehler", grund: "Rücksprung-Nachweis: Oktober unter altem Bild" } });
    expect([kA.status, kA.code], kA.roh).toEqual([200, undefined]);
    const kN = await neu("/api/monatsabschluss", { token: T.l2, rumpf: { aktion: "korrektur-beginnen", monat: "2026-09", anlass: "fehler", grund: "Rücksprung-Nachweis: September unter neuem Bild" } });
    expect([kN.status, kN.code], kN.roh).toEqual([200, undefined]);

    /* (3) unter dem ALTEN Bild: Ende an den Modell-2-Beginn stempeln, PUT ohne Änderung */
    const vorher = (await mandant(raum)).einstempeln["g2|2026-11-01"];
    zeitAuf("2026-11-02T05:03:00Z");
    delete process.env.CENTRIC_ZEITMODELL;
    const ende = await alt("/api/stempeln", { token: T.g2, rumpf: { art: "ende" } });
    expect(ende.status, ende.roh).toBe(200);
    const nachher = (await mandant(raum)).einstempeln["g2|2026-11-01"];
    expect(nachher).toMatchObject({ start: vorher.start, startAm: vorher.startAm, ende: "06:03", endeDatum: "2026-11-02", zeitmodell: 2, startKalendertag: "2026-11-01" });
    /* N1 (b), Lückenszenario: ein Bild vor Schritt 4 schreibt das Ende ohne Zeitmodellfelder → gemischter Datensatz.
       N1 (a), operativ: ein Bild ab Schritt 4 folgt dem Beginn (R-S2) auch bei Schalter AUS → kein gemischter Datensatz. */
    const bildMitSchreiber = existsSync(path.join(altDir, "server/lib/zeitmodell.mjs"))
      && readFileSync(path.join(altDir, "server/lib/zeitmodell.mjs"), "utf8").includes("zeitmodellFelder");
    expect("endeKalendertag" in nachher).toBe(bildMitSchreiber);
    const g = await alt("/api/bestand", { methode: "GET", token: T.l1 });
    const put = await alt("/api/bestand", { methode: "PUT", token: T.l1, rumpf: { bestand: JSON.parse(JSON.stringify(g.bestand)), etag: g.etag, durch: "Rücksprung" } });
    expect(put.status, put.roh).toBe(200);                                                         // kein 403: gleiche Kopie

    /* T-RB-3: zurück auf den neuen Stand */
    const m2 = await mandant(raum);
    const l = stempelLesen(m2.einstempeln["g2|2026-11-01"], "2026-11-01");
    expect(l).toMatchObject({ lesbar: true, regel: 2, start: "2026-11-01", ende: "2026-11-02" });
    expect(l.befunde).toEqual(bildMitSchreiber ? [] : [BEFUND.ZEITMODELL_ENDE_ALT]);
    for (const mon of ["2026-09", "2026-10", "2026-11"]) expect(ALT.ma.istAbdruck(m2, mon), mon).toBe(NEU.ma.istAbdruck(m2, mon));
    expect(FL_ALT.datevSaetze(m2, "2026-11", GANZ)).toEqual(FL.datevSaetze(m2, "2026-11", GANZ));
    /* der neue Stand schreibt am gemischten Datensatz nichts nach (R-S1): Korrektur durch die Leitung bleibt möglich */
    expect(m2.erfassung["g2|2026-11-01"]).toBeTruthy();
  }, 240000);
});

describe.runIf(!vorhanden)("ZEIT-B Schritt 5: Rücksprung-Nachweis — Bild nicht im Klon", () => {
  it("ausdrücklich KEIN Beleg: das alte Bild ist nicht vorhanden (flacher Checkout); Nachweis lokal führen", () => {
    expect(vorhanden).toBe(false);
  });
});
