/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: Sitzungsablage (server/lib/sitzungen.mjs)

   Jede Prüfung hier tötet mindestens einen Mutanten, den die bisherigen Prüfungen überleben ließen
   (Bericht stabil/mu2.md). Alles synthetisch, Ablage im Wegwerfverzeichnis.

     - Ein Sicherungsschlüssel mit Widerrufsvermerk (`skw:`) gilt nie — auch dann nicht, wenn der Vermerk nicht lesbar ist
       (fail-closed).
     - sitzungsRaum (Lasteinteilung) liefert für abgelaufene Sitzungen und Schlüssel keinen Raum.
     - sitzungenBeendenWenn zählt unlesbare Datensätze und eine nicht lesbare Liste als Fehler, nie als Erfolg.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { aktivePerson, geltendePerson } from "../server/lib/personengueltig.mjs";

let wurzel, S, A;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-mu2-sitzungen-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  S = await import("../server/lib/sitzungen.mjs");
  A = await import("../server/lib/ablage.mjs");
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
const anfrage = (token) => ({ headers: { get: (n) => (n === "authorization" && token ? `Bearer ${token}` : null) } });
const koepfe = (token) => ({ authorization: `Bearer ${token}` });
const speicher = () => A.getStore({ name: "centric-sitzungen", consistency: "strong" });
const dateiVon = (schluessel) => path.join(wurzel, "centric-sitzungen", A.dateiname(schluessel));
const JETZT = Date.UTC(2026, 8, 24, 8, 0, 0);
const STUNDE = 60 * 60 * 1000;

describe("MU2: Sicherungsschlüssel mit Widerrufsvermerk", () => {
  const sk = (bis) => ({ bestand: "raum-sk", rolle: "leitung", mandantId: "m1", betrieb: 0, bis });

  it("ein gültiger Schlüssel ohne Vermerk wird angenommen (Gegenprobe)", async () => {
    await speicher().setJSON(`sk:${hash("sk-gut")}`, sk(JETZT + STUNDE));
    const s = await S.sitzungLesen(anfrage("sk-gut"), { jetzt: () => JETZT });
    expect(s && s.nurSicherung).toBe(true);
  });

  it("ein Schlüssel mit Widerrufsvermerk gilt nie, auch wenn sein Datensatz noch da ist", async () => {
    await speicher().setJSON(`sk:${hash("sk-widerrufen")}`, sk(JETZT + STUNDE));
    await speicher().setJSON(`skw:${hash("sk-widerrufen")}`, { grund: "ersteller-fort", am: "2026-09-24" });
    expect(await S.sitzungLesen(anfrage("sk-widerrufen"), { jetzt: () => JETZT })).toBeNull();
  });

  it("ein nicht lesbarer Widerrufsvermerk ist keine Erlaubnis (fail-closed)", async () => {
    await speicher().setJSON(`sk:${hash("sk-vermerk-kaputt")}`, sk(JETZT + STUNDE));
    await speicher().setJSON(`skw:${hash("sk-vermerk-kaputt")}`, { x: 1 });
    await writeFile(dateiVon(`skw:${hash("sk-vermerk-kaputt")}`), "{ das ist kein JSON");
    expect(await S.sitzungLesen(anfrage("sk-vermerk-kaputt"), { jetzt: () => JETZT })).toBeNull();
  });
});

describe("MU2: sitzungsRaum (Lasteinteilung) kennt keine abgelaufenen Sitzungen", () => {
  it("gültige Sitzung: Raum und Betrieb; abgelaufene Sitzung und abgelaufener Schlüssel: null", async () => {
    await speicher().setJSON(`t:${hash("t-gut")}`, { bestand: "raum-a", mandantId: "m1", rolle: "leitung", seit: JETZT, zuletzt: JETZT, bis: JETZT + STUNDE });
    const gut = await S.sitzungsRaum(koepfe("t-gut"), JETZT);
    expect(gut && gut.raum).toBe("raum-a");
    expect(gut.betrieb).toBe("raum-a|m1");

    await speicher().setJSON(`t:${hash("t-alt")}`, { bestand: "raum-a", mandantId: "m1", rolle: "leitung", seit: JETZT - 20 * STUNDE, zuletzt: JETZT - 20 * STUNDE, bis: JETZT - 8 * STUNDE });
    expect(await S.sitzungsRaum(koepfe("t-alt"), JETZT)).toBeNull();

    await speicher().setJSON(`sk:${hash("sk-alt")}`, { bestand: "raum-a", mandantId: "m1", rolle: "leitung", bis: JETZT - 1 });
    expect(await S.sitzungsRaum(koepfe("sk-alt"), JETZT)).toBeNull();
    await speicher().setJSON(`sk:${hash("sk-neu")}`, { bestand: "raum-b", mandantId: "m2", rolle: "leitung", bis: JETZT + STUNDE });
    expect((await S.sitzungsRaum(koepfe("sk-neu"), JETZT)).raum).toBe("raum-b");
  });
});

describe("MU2: sitzungenBeendenWenn meldet Fehler, statt Erfolg vorzutäuschen", () => {
  it("ein nicht lesbarer Datensatz zählt als Fehler (außer ausdrücklich übergangen und dauerhaft unlesbar)", async () => {
    await speicher().setJSON(`t:${hash("t-kaputt")}`, { bestand: "raum-k", rolle: "leitung", bis: JETZT + STUNDE });
    await writeFile(dateiVon(`t:${hash("t-kaputt")}`), "{ kaputt");
    const r = await S.sitzungenBeendenWenn((satz) => satz.bestand === "raum-k");
    expect(r.fehler).toBeGreaterThanOrEqual(1);
  });

  it("die Liste lässt sich nicht lesen: ein Fehler, keine beendete und keine übersehene Sitzung", async () => {
    const eigen = await mkdtemp(path.join(tmpdir(), "centric-mu2-sitzungen-liste-"));
    const vorher = process.env.CENTRIC_DATEN;
    try {
      /* Das Verzeichnis der Sitzungsablage ist eine Datei: Auflisten scheitert. */
      await writeFile(path.join(eigen, "centric-sitzungen"), "keine Ablage");
      process.env.CENTRIC_DATEN = eigen;
      const r = await S.sitzungenBeendenWenn(() => true);
      expect(r).toEqual({ beendet: 0, fehler: 1 });
    } finally {
      process.env.CENTRIC_DATEN = vorher;
      await rm(eigen, { recursive: true, force: true });
    }
  });
});

/* P05: Eine Person mit ruhendem Zugang (Betriebsratspause, Ruhe nach Austritt) trägt keine Sitzung — auch wenn sie in der Personalliste noch gilt. */
describe("MU2: aktivePerson", () => {
  const m = (extra = {}) => ({ personen: [{ id: "a1", status: "aktiv", ...extra }, { id: "a2", status: "aktiv" }] });
  it("gilt: aktive Person; ruhender Zugang: nicht aktiv, aber weiter eine geltende Person", () => {
    expect(aktivePerson(m(), "a1", "2026-12-15")).not.toBeNull();
    expect(aktivePerson(m({ zugangRuht: true }), "a1", "2026-12-15")).toBeNull();
    expect(geltendePerson(m({ zugangRuht: true }), "a1", "2026-12-15")).not.toBeNull();
    expect(aktivePerson(m({ zugangRuht: true }), "a2", "2026-12-15")).not.toBeNull();
  });
});
