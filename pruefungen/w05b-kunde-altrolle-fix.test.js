/* ==========================================================================
   W05B (08.01): Altrolle „kunde“ — kein stiller Rückfall in
   zweifaktor-bereitschaft.mjs und präziser Kommentar in rechte.mjs.

   Prüft fail-closed:
   - Zugangscodes ohne `rolle` (undefined, null, "") werden nicht mehr still
     als „kunde“ gezählt und nicht über `wirksameRolle` zur Rolle der
     gebundenen Person hochgestuft — sie erhöhen `unklar` und setzen
     `einschaltbar` auf false.
   - Zugangscodes mit unbekannter `rolle` (z. B. "gast", "Leitung") erhöhen
     ebenfalls `unklar` und setzen `einschaltbar` auf false, auch wenn sie
     an eine Leitungsperson mit aktivem Faktor gebunden sind.
   - Ein ausdrücklicher Altcode mit `rolle: "kunde"` wird bis zur Umstellung
     weiterhin unter `kunde` gezählt.
   - Ein Vertretungscode (`rolle: VERTRETUNG_ROLLE`, "freigabe", ohne Person)
     wird wie `betreiber` übersprungen und löst kein falsches `unklar` aus.
   - `sitzungsRolleBekannt` in rechte.mjs bleibt fail-closed.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sitzungsRolleBekannt, BEKANNTE_ROLLEN, VERTRETUNG_ROLLE } from "../server/lib/rechte.mjs";
import { rollenZweifaktorId } from "../server/lib/betreiber-zweifaktor.mjs";
import { zweifaktorBereitschaft } from "../server/lib/zweifaktor-bereitschaft.mjs";

const RAUM = "w05b-raum";
const MANDANT = "m-w05b";
const JETZT = Date.parse("2026-12-25T12:00:00.000Z");

let wurzel;
let getStore;
let bestandSchreiben;
let kontoSchreiben;
let vorherDaten;
let vorherAblage;
let raumNr = 0;

async function neuerStore(konten, { mitglieder = [] } = {}) {
  raumNr += 1;
  const raum = `${RAUM}-${raumNr}`;
  const store = getStore({ name: `centric-w05b-${raumNr}`, consistency: "strong" });
  await bestandSchreiben(store, raum, {
    version: 9,
    stand: 1,
    mandanten: [{
      id: MANDANT,
      name: "Testbetrieb W05B",
      einheiten: [{ id: "e1" }],
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [
        { id: "p-leitung", vorname: "L", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv" },
        { id: "p-planer", vorname: "P", nachname: "Planer", rolle: "planer", bereich: "ALLE", status: "aktiv" },
      ],
    }],
  }, { durch: "w05b-test" });

  for (const [schluessel, eintrag] of Object.entries(konten)) {
    const { _aktiv, ...daten } = eintrag;
    await kontoSchreiben(store, schluessel, { bestand: raum, mandantId: MANDANT, betrieb: 0, ...daten });
    if (_aktiv) {
      await store.setJSON(`zweifaktor:${rollenZweifaktorId(schluessel)}`, {
        stand: "aktiv",
        aktiviert: new Date(JETZT - 60_000).toISOString(),
        wiederherstellung: { fassung: 2, eintraege: [] },
      });
    }
  }
  for (const m of mitglieder) {
    await store.setJSON(`mitglied:${m.accountId}:${raum}`, {
      accountId: m.accountId,
      raum,
      mandantId: MANDANT,
      status: "aktiv",
      person: m.person,
      rolle: m.rolle,
    });
  }
  return store;
}

beforeAll(async () => {
  vorherDaten = process.env.CENTRIC_DATEN;
  vorherAblage = process.env.CENTRIC_ABLAGE;
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w05b-kunde-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ bestandSchreiben } = await import("../server/lib/bestand.mjs"));
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
});

afterAll(async () => {
  if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN;
  else process.env.CENTRIC_DATEN = vorherDaten;
  if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE;
  else process.env.CENTRIC_ABLAGE = vorherAblage;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W05B: zweifaktorBereitschaft ohne stillen Rückfall auf „kunde“", () => {
  it("Zugangscodes ohne rolle werden nicht als kunde gezählt, erhöhen unklar und sperren das Einschalten", async () => {
    const store = await neuerStore({
      "code-undef": { name: "Ohne Rolle undef", person: null },
      "code-null": { name: "Ohne Rolle null", rolle: null, person: null },
      "code-leer": { name: "Ohne Rolle leer", rolle: "", person: null },
    });
    const erg = await zweifaktorBereitschaft(store, { jetzt: JETZT });
    expect(erg.zugangscodes.ohneFaktor.kunde).toBe(0);
    expect(erg.zugangscodes.mitFaktor.kunde).toBe(0);
    expect(erg.unklar).toBe(3);
    expect(erg.einschaltbar).toBe(false);
  });

  it("Zugangscode ohne rolle mit gebundener Leitungsperson und aktivem Faktor gibt keinen falschen Einrichtungsweg", async () => {
    const store = await neuerStore(
      { "code-ohne-rolle-leitung": { name: "Altcode", person: "p-leitung", _aktiv: true } },
      { mitglieder: [{ accountId: "a_w05b_planer01", person: "p-planer", rolle: "planer" }] },
    );
    const erg = await zweifaktorBereitschaft(store, { jetzt: JETZT });
    expect(erg.zugangscodes.mitFaktor.leitung).toBe(0);
    expect(erg.zugangscodes.mitFaktor.kunde).toBe(0);
    expect(erg.konten.wegDurchLeitung).toBe(0);
    expect(erg.konten.ohneWeg.ohneLeitungMitFaktor).toBe(1);
    expect(erg.unklar).toBe(1);
    expect(erg.einschaltbar).toBe(false);
  });

  it("Zugangscodes mit unbekannter rolle erhöhen unklar und werden nicht über die Person hochgestuft", async () => {
    const store = await neuerStore({
      "code-gast": { name: "Unbekannt gast", rolle: "gast", person: null },
      "code-gross": { name: "Unbekannt Leitung", rolle: "Leitung", person: "p-leitung", _aktiv: true },
    });
    const erg = await zweifaktorBereitschaft(store, { jetzt: JETZT });
    expect(erg.zugangscodes.mitFaktor.leitung).toBe(0);
    expect(erg.zugangscodes.ohneFaktor.kunde).toBe(0);
    expect(erg.unklar).toBe(2);
    expect(erg.einschaltbar).toBe(false);
  });

  it("ausdrücklicher Altcode mit rolle „kunde“ wird weiter gezählt", async () => {
    const store = await neuerStore({
      "code-kunde-explizit": { name: "Explizit kunde", rolle: "kunde", person: null },
    });
    const erg = await zweifaktorBereitschaft(store, { jetzt: JETZT });
    expect(erg.zugangscodes.ohneFaktor.kunde).toBe(1);
    expect(erg.unklar).toBe(0);
    expect(erg.einschaltbar).toBe(true);
  });

  it("Vertretungscode (VERTRETUNG_ROLLE „freigabe“) wird ohne unklar übersprungen", async () => {
    const store = await neuerStore({
      "code-vertretung": { name: "Vertretung", rolle: VERTRETUNG_ROLLE, person: null },
    });
    const erg = await zweifaktorBereitschaft(store, { jetzt: JETZT });
    expect(erg.zugangscodes.ohneFaktor.kunde).toBe(0);
    expect(erg.unklar).toBe(0);
    expect(erg.einschaltbar).toBe(true);
  });
});

describe("W05B: sitzungsRolleBekannt bleibt fail-closed", () => {
  it("verweigert fehlende und unbekannte Rollen und akzeptiert genau BEKANNTE_ROLLEN", () => {
    for (const r of [undefined, null, "", "gast", "Leitung", VERTRETUNG_ROLLE]) {
      expect(sitzungsRolleBekannt(r), String(r)).toBe(false);
    }
    for (const r of BEKANNTE_ROLLEN) {
      expect(sitzungsRolleBekannt(r), r).toBe(true);
    }
    expect(sitzungsRolleBekannt("kunde")).toBe(true);
  });
});
