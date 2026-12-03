/* ==========================================================================
   WP-19.4 E7 — Sperre „Entfernen aus dem Änderungsprotokoll“ wirkt am SERVER

   Betreiberentscheidung 2026-11-26: Das Entfernen ist nicht freigegeben (Ablauf E8/E10/E11 offen). Die Sperre stand bis hierher
   nur in der Oberfläche (bereichsplan-archiv.js); ein Client, der POST /api/bereichsprotokoll-archivieren direkt schickt, hätte
   trotzdem entfernt. Eine Quelle der Wahrheit: ARCHIV_ENTFERNEN_FREIGEGEBEN in server/lib/branchenmodule.mjs (modul-bereichsplan.mjs und die
   Oberfläche reichen sie weiter). Ohne Freigabe:
     S1  gültiger Export der Leitung, frisch, Modul wirkt → Abweisung mit Code `archiv-entfernen-nicht-freigegeben`, Platte byte-gleich
         (nichts entfernt, kein Vermerk).
     S2  Spur „abgewiesen“ ohne Personendaten.
     S3  Die reine Funktion weist ohne ausdrückliche Freigabe ebenso ab (zweite Wand).
     S4  Oberfläche und Server lesen dieselbe Konstante.
   Kein Mock der Freigabe hier: geprüft wird der ausgelieferte Stand. (Das Entfernen bei Freigabe prüft modul-bereichsplan-archiv.test.js
   mit ausdrücklich injizierter Freigabe.)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";
import { BEREICH_PROTOKOLL_ART } from "../server/lib/modul-bereichsplan.mjs";

const WIRT = "127.0.0.1:3000";
const kopie = (x) => JSON.parse(JSON.stringify(x));
const ALT = Object.freeze({ art: "eingeschaltet", modul: "bereichsplan", am: "2026-10-01T08:00:00.000Z", von: "l1" });
const zuordnung = (i) => ({ art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: `2026-10-${String(10 + i).padStart(2, "0")}T08:00:00.000Z`,
  von: "s1", einheit: "e1", anzahl: 1, zuordnungen: [{ person: "a1", tag: "2026-11-02", vorher: null, nachher: "b1" }] });

let wurzel, S, nr = 0;

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.81.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}

/** Der gespeicherte Bestand des Raums als Text (byte-gleich vorher/nachher). */
async function bestandsdateien(name) {
  return JSON.stringify((await S.B.bestandLesenStreng(S.laden(), name)).bestand);
}

/** Alle Dateien unter der Datenwurzel als Text (für die Spurprüfung). */
async function alleTexte(dir) {
  const aus = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) aus.push(...(await alleTexte(p)));
    else aus.push({ p, t: await readFile(p, "utf8").catch(() => "") });
  }
  return aus;
}

describe("Sperre am Server — POST /api/bereichsprotokoll-archivieren ohne Freigabe", { timeout: 300000 }, () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-archivsperre-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    vi.resetModules();
    /* Nur das Modul wirken lassen (Registry-Kopie „vorlaeufig“, wie modul-bereichsplan-archiv.test.js) — die Freigabe bleibt echt. */
    vi.doMock("../server/lib/branchenmodule.mjs", async (echt) => {
      const e = /** @type {any} */ (await echt());
      return { ...e, BRANCHENMODULE: Object.freeze(e.BRANCHENMODULE.map((x) => (x.id === "bereichsplan" ? { ...x, status: "vorlaeufig" } : x))) };
    });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
      B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"),
      sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen, M: await import("../server/lib/modul-bereichsplan.mjs") };
  }, 120000);
  afterAll(async () => {
    vi.doUnmock("../server/lib/branchenmodule.mjs");
    vi.resetModules();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("S1/S2: Leitung, frisch, gültiger Export, Modul wirkt → abgewiesen (archiv-entfernen-nicht-freigegeben), Bestand byte-gleich, Spur ohne Personendaten", async () => {
    const name = "archivsperre-1";
    const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: { an: true } } });
    const m = g.mandanten[0];
    m.einheiten = [{ id: "e1", versatzTage: 0, bereiche: [{ id: "b1", name: "Wohnbereich Nord" }] }];
    m.bereichsPlan = {};
    m.einstellungen.modulprotokoll = kopie([ALT, zuordnung(0), zuordnung(1), zuordnung(2)]);
    g.version = 9;
    m.status = "aktiv";
    await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(g), { durch: "Pruefung" });
    const token = (await S.sitzungAnlegen({ bestand: name, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null },
      2 * 3600 * 1000)).token;

    /* Export aus der Sicht der Leitung, wie die Oberfläche ihn baut. */
    const sicht = await anfrage("/api/bestand", { token });
    expect(sicht.status).toBe(200);
    const ex = S.M.bereichsprotokollExport(sicht.bestand.mandanten.find((x) => x && x.id === "m1").einstellungen);
    expect(ex.anzahl).toBe(3);
    const rumpf = { anzahl: ex.anzahl, bytes: ex.bytes, pruefsumme: await S.M.bereichsprotokollPruefsumme(ex.text), exportGespeichert: true };

    const vorher = await bestandsdateien(name);
    const a = await anfrage("/api/bereichsprotokoll-archivieren", { methode: "POST", token, rumpf });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(423);
    expect(a.code).toBe("archiv-entfernen-nicht-freigegeben");
    expect(a.archiviert).toBeUndefined();
    expect(await bestandsdateien(name)).toBe(vorher);
    const nach = (await S.B.bestandLesenStreng(S.laden(), name)).bestand.mandanten[0].einstellungen.modulprotokoll;
    expect(nach.filter((x) => x.art === BEREICH_PROTOKOLL_ART)).toHaveLength(3);
    expect(nach.filter((x) => x.art === S.M.BEREICH_ARCHIV_ART)).toHaveLength(0);

    /* Spur: genau ein „abgewiesen“-Eintrag mit dem Grund; der Zusatz trägt keine Personendaten (wie alle Spurzeilen nur die
       Akteurskennung in `person`/`rolle` für die Auskunft nach Art. 15 — kein Name, kein Tag, kein Bereich, keine Einträge). */
    const zeilen = [];
    for (const d of await alleTexte(wurzel)) {
      let j; try { j = JSON.parse(d.t); } catch { continue; }
      const z = j && j.daten; /* Umschlag der Dateiablage: { fassung, etag, typ, metadata, daten } */
      if (z && typeof z.zusatz === "string" && /^Bereichsprotokoll archivieren/.test(z.zusatz)) zeilen.push(z);
    }
    expect(zeilen, JSON.stringify(zeilen)).toHaveLength(1);
    expect(zeilen[0]).toMatchObject({ art: "schreiben", ausgang: "abgewiesen", zusatz: "Bereichsprotokoll archivieren: Entfernen nicht freigegeben" });
    expect(zeilen[0].zusatz).not.toMatch(/V Nl1|l1|Wohnbereich|2026-|a1|b1/);
  }, 120000);

  it("S3: die reine Funktion entfernt ohne ausdrückliche Freigabe nichts (zweite Wand)", async () => {
    const e = { modulprotokoll: kopie([ALT, zuordnung(0)]) };
    const ex = S.M.bereichsprotokollExport(e);
    const b = { anzahl: ex.anzahl, bytes: ex.bytes, pruefsumme: await S.M.bereichsprotokollPruefsumme(ex.text), exportGespeichert: true };
    const vorher = JSON.stringify(e);
    for (const freigegeben of [undefined, false, "true", 1]) {
      const r = await S.M.bereichsprotokollArchivieren(e, b, { am: "2026-12-03T10:00:00.000Z", von: "l1", ...(freigegeben === undefined ? {} : { freigegeben }) });
      expect(r, String(freigegeben)).toMatchObject({ status: 423, code: "archiv-entfernen-nicht-freigegeben" });
      expect(r).not.toHaveProperty("einstellungen");
    }
    expect(JSON.stringify(e)).toBe(vorher);
  });

  it("S4: eine Quelle der Wahrheit — Oberfläche und Server lesen dieselbe Konstante, ausgeliefert gesperrt", async () => {
    const ui = await import("../src/module/bereichsplan-archiv.js");
    expect(S.M.ARCHIV_ENTFERNEN_FREIGEGEBEN).toBe(false);
    expect(ui.ARCHIV_ENTFERNEN_FREIGEGEBEN).toBe(S.M.ARCHIV_ENTFERNEN_FREIGEGEBEN);
    const quelle = await readFile(path.join(process.cwd(), "src/module/bereichsplan-archiv.js"), "utf8");
    expect(quelle).not.toMatch(/const\s+ARCHIV_ENTFERNEN_FREIGEGEBEN\s*=/);
  });
});
