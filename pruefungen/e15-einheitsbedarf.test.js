/* ==========================================================================
   E-15 SCHRITT 1 — Bedarf je Einheit: Datenmodell und Server (docs/acc45/E15-SCHNITT.md)

   `einheiten[].bedarf` = { Dienstart: { mo_do, fr, sa, so } }, ganze Zahlen 0..999. Geprüft wird:
   - Form (rein): neu oder geändert streng, gespeicherte Altstände und verwaiste Einträge unberührt, Pool ohne Bedarf;
   - Rechte: ändern nur org.edit oder pattern.edit (Leitung, Planung, Kundenrolle); Schichtverantwortung,
     Beschäftigte, Betriebsrat ändern nichts;
   - alle Speicherwege: PUT voll, PUT der Schichtverantwortung, Teilweg, Wiederherstellen, Anlegen, Import (Org);
   - Sicht: Planung/Leitung/Betriebsrat voll, Schichtverantwortung nur die eigene Einheit, Beschäftigte nichts;
   - ohne Bedarfswerte arbeitet ein Betrieb unverändert (Rundweg byte-gleich).

   Aufruf: npx vitest run pruefungen/e15-einheitsbedarf.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { bedarfSatzFehler, einheitenBedarfFehler, einheitenBedarfAngleichen, bedarfGeaendert, bedarfGleich,
  einheitenOhneBedarf, einheitenBedarfNurEigene } from "../server/lib/einheitsbedarf.mjs";
import { pruefeGestalt } from "../server/lib/gestalt.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";

const S1 = { mo_do: 2, fr: 2, sa: 1, so: 1 };
const S0 = { mo_do: 0, fr: 0, sa: 0, so: 0 };
const kopie = (x) => JSON.parse(JSON.stringify(x));
const mit = (einheiten, dienstarten = [{ id: "F" }, { id: "N" }]) => ({ version: 9, mandanten: [{ id: "m1", name: "A", einheiten, dienstarten }] });

describe("Form (rein)", () => {
  it("bedarfSatzFehler: nur vier ganze Zahlen 0..999, geschlossen", () => {
    expect(bedarfSatzFehler(S1)).toBeNull();
    expect(bedarfSatzFehler(S0)).toBeNull();
    expect(bedarfSatzFehler({ mo_do: 999, fr: 0, sa: 0, so: 0 })).toBeNull();
    for (const s of [null, 2, "2", [], { ...S1, fr: 1.5 }, { ...S1, sa: -1 }, { ...S1, so: "2" }, { ...S1, mo_do: 1000 },
      { mo_do: 1, fr: 1, sa: 1 }, { ...S1, feiertag: 1 }, { ...S1, mo_do: null }])
      expect(bedarfSatzFehler(s), JSON.stringify(s)).toEqual(expect.any(String));
  });
  it("neu: gültig, ungültig, unbekannte Dienstart, Pool — mit Feld", () => {
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: { F: S1 } }]))).toBeNull();
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: {} }]))).toBeNull();
    expect(einheitenBedarfFehler(mit([{ id: "e1" }]))).toBeNull();
    expect(einheitenBedarfFehler(mit([{ id: "e0" }, { id: "e1", name: "WB 1", bedarf: { F: { ...S1, fr: 2.5 } } }])))
      .toEqual({ grund: expect.stringMatching(/^Die Einheit WB 1 hat für Dienstart F einen ungültigen Bedarf/), feld: "mandanten[0].einheiten[1].bedarf" });
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: { X: S1 } }]))?.grund).toMatch(/unbekannte Dienstart X/);
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: [S1] }]))?.grund).toMatch(/kein Objekt/);
    expect(einheitenBedarfFehler(mit([{ id: "p", pool: true, bedarf: { F: S0 } }]))?.grund).toMatch(/Springerpool/);
    expect(einheitenBedarfFehler(mit([{ id: "p", pool: true, bedarf: {} }]))).toBeNull();
  });
  it("gespeichert: unverändert nie geprüft (auch verwaist oder alt); geändert nur je geänderter Dienstart streng", () => {
    const alt = mit([{ id: "e1", bedarf: { F: S1, WEG: { mo_do: "x" } } }]);
    expect(einheitenBedarfFehler(kopie(alt), alt)).toBeNull();
    /* Eine andere Dienstart ändern: der verwaiste Altwert sperrt nicht. */
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: { F: S1, N: S0, WEG: { mo_do: "x" } } }]), alt)).toBeNull();
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: { F: { ...S1, sa: -1 }, WEG: { mo_do: "x" } } }]), alt)?.feld)
      .toBe("mandanten[0].einheiten[0].bedarf");
    /* Eine zweite Kopie derselben Kennung ist neu. */
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: { F: S1 } }, { id: "e1", bedarf: { WEG: S1 } }]), alt)?.feld)
      .toBe("mandanten[0].einheiten[1].bedarf");
    /* Ein anderer Betrieb zählt nicht als gespeichert. */
    const fremd = { mandanten: [{ id: "m9", einheiten: [{ id: "e1", bedarf: { WEG: { mo_do: "x" } } }] }] };
    expect(einheitenBedarfFehler(mit([{ id: "e1", bedarf: { WEG: { mo_do: "x" } } }]), fremd)).not.toBeNull();
  });
  it("Angleichen: fehlt oder null → gespeicherter Stand; {} bleibt {}; an Ort und Stelle", () => {
    const alt = mit([{ id: "e1", bedarf: { F: S1 } }, { id: "e2" }]);
    const neu = mit([{ id: "e1", name: "x" }, { id: "e2", bedarf: null }, { id: "e3", bedarf: null }]);
    const e1 = neu.mandanten[0].einheiten[0];
    expect(einheitenBedarfAngleichen(neu, alt)).toBe(1);
    expect(neu.mandanten[0].einheiten[0]).toBe(e1);
    expect(e1.bedarf).toEqual({ F: S1 });
    expect(neu.mandanten[0].einheiten[1]).not.toHaveProperty("bedarf");
    expect(neu.mandanten[0].einheiten[2]).not.toHaveProperty("bedarf");
    const leer = mit([{ id: "e1", bedarf: {} }]);
    einheitenBedarfAngleichen(leer, alt);
    expect(leer.mandanten[0].einheiten[0].bedarf).toEqual({});
  });
  it("bedarfGeaendert (Rechte): Fehlen/null/gleiche Werte nein; geändert, gelöscht ({}), neue Einheit mit Bedarf ja", () => {
    const altM = { einheiten: [{ id: "e1", bedarf: { F: S1 } }, { id: "e2" }] };
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e1" }, { id: "e2" }] })).toBe(false);
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e1", bedarf: null }, { id: "e2", bedarf: {} }] })).toBe(false);
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e1", bedarf: { F: { so: 1, sa: 1, fr: 2, mo_do: 2 } } }] })).toBe(false);
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e1", bedarf: { F: { ...S1, so: 2 } } }] })).toBe(true);
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e1", bedarf: {} }] })).toBe(true);
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e2", bedarf: { F: S0 } }] })).toBe(true);
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e9", bedarf: { F: S0 } }] })).toBe(true);
    expect(bedarfGeaendert(altM, { einheiten: [{ id: "e9", bedarf: {} }] })).toBe(false);
    expect(bedarfGleich(undefined, null)).toBe(true);
  });
  it("pruefeGestalt deckt alle Wege ab: neu ungültig → nicht ok; gespeicherter Altstand ok", () => {
    expect(pruefeGestalt(mit([{ id: "e1", bedarf: { F: { ...S1, fr: -1 } } }])).ok).toBe(false);
    const alt = mit([{ id: "e1", bedarf: { WEG: { mo_do: "x" } } }]);
    expect(pruefeGestalt(kopie(alt), { vorher: alt }).ok).toBe(true);
    expect(pruefeGestalt(mit([{ id: "e1", bedarf: { F: S1 } }])).ok).toBe(true);
  });
  it("Sicht-Bausteine: ohne Bedarf; nur eigene Einheit", () => {
    const w = [{ id: "e1", name: "a", bedarf: { F: S1 } }, { id: "e2", name: "b", bedarf: { F: S0 } }, { id: "e3" }];
    expect(einheitenOhneBedarf(w)).toEqual([{ id: "e1", name: "a" }, { id: "e2", name: "b" }, { id: "e3" }]);
    expect(einheitenBedarfNurEigene(w, "e2")).toEqual([{ id: "e1", name: "a" }, w[1], { id: "e3" }]);
    expect(einheitenBedarfNurEigene(w, null).some((e) => "bedarf" in e)).toBe(false);
  });
});

/* ---------- über den echten Handler (Harness wie pruefungen/wp48-teilweg.test.js) ---------- */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen;
let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.115.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const teile = (token, rumpf) => anfrage("/api/bestand/teile", { methode: "POST", token, rumpf });
const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" }, PL: { rolle: "planer", person: "p1" }, KU: { rolle: "kunde", person: null },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" }, MA: { rolle: "mitarbeiter", person: "m0" },
  BR: { rolle: "betriebsrat", person: "r1" },
};
const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const MD = { mo_do: 1, fr: 1, sa: 1, so: 1 };
function betrieb({ bedarf = true } = {}) {
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0, ...(bedarf ? { bedarf: { F: S1 } } : {}) },
      { id: "e2", name: "WB 2", versatzTage: 0, ...(bedarf ? { bedarf: { F: S0, N: MD } } : {}) },
      { id: "pool", name: "Springer", pool: true, versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: MD },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: MD }],
    zyklus: ["F", "F", "N", "N", "-", "-"], anker: "2026-01-05", einstellungen: { ruhezeit: 11, maxFolge: 6 },
    qualifikationen: [], personen: [person("m0", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"), person("r1", "betriebsrat", "ALLE"),
      person("s1", "subplaner", "e1"), person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE")],
    abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstempeln: {}, protokoll: [],
  }] };
}
let raumNr = 0;
async function neuerRaum(opt = {}) {
  const raum = `e15-bedarf-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(betrieb(opt))), { durch: "Pruefung" });
  const token = {};
  for (const [k, r] of Object.entries(ROLLEN))
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
      mandantId: "m1", einheit: r.einheit || null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
const roh = async (raum) => (await B.bestandLesen(laden(), raum)).bestand;
const einheitenRoh = async (raum) => JSON.stringify((await roh(raum)).mandanten[0].einheiten);
const putEinheiten = async (token, aendern) => {
  const g = await anfrage("/api/bestand", { token });
  if (g.status !== 200) return g;
  const b = kopie(g.bestand);
  aendern(b.mandanten[0].einheiten, b.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
};
const version = (x) => {
  const stabil = (v) => (v === undefined ? "null" : v === null || typeof v !== "object" ? JSON.stringify(v)
    : Array.isArray(v) ? `[${v.map((e) => (e === undefined ? "null" : stabil(e))).join(",")}]`
      : `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stabil(v[k])}`).join(",")}}`);
  return createHash("sha256").update(stabil(x)).digest("hex").slice(0, 32);
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e15-bedarf-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Sicht je Rolle (GET)", { timeout: 120000 }, () => {
  it("Planung, Leitung, Kundenrolle, Betriebsrat: voll; Schichtverantwortung: nur e1; Beschäftigte: kein Bedarf", async () => {
    const { raum, token } = await neuerRaum();
    const gespeichert = (await roh(raum)).mandanten[0].einheiten;
    for (const k of ["LT", "PL", "KU", "BR"]) {
      const g = await anfrage("/api/bestand", { token: token[k] });
      expect(g.status, k).toBe(200);
      expect(g.bestand.mandanten[0].einheiten.map((e) => e.bedarf), k).toEqual(gespeichert.map((e) => e.bedarf));
    }
    const sv = await anfrage("/api/bestand", { token: token.SV });
    expect(sv.bestand.mandanten[0].einheiten.map((e) => [e.id, e.bedarf])).toEqual([["e1", { F: S1 }], ["e2", undefined], ["pool", undefined]]);
    const ma = await anfrage("/api/bestand", { token: token.MA });
    expect(ma.bestand.mandanten[0].einheiten.some((e) => "bedarf" in e)).toBe(false);
    expect(ma.bestand.mandanten[0].einheiten.map((e) => e.name)).toEqual(["WB 1", "WB 2", "Springer"]);
  });
});

describe("PUT /api/bestand (Vollweg)", { timeout: 180000 }, () => {
  it("Leitung und Planung setzen, ändern und löschen ({}) den Bedarf; gespeichert wie gesendet", async () => {
    for (const k of ["LT", "PL", "KU"]) {
      const { raum, token } = await neuerRaum();
      const r = await putEinheiten(token[k], (e) => { e[0].bedarf = { F: { ...S1, so: 3 }, N: S0 }; e[1].bedarf = {}; });
      expect(r.status, `${k} ${JSON.stringify(r).slice(0, 200)}`).toBe(200);
      const s = (await roh(raum)).mandanten[0].einheiten;
      expect(s[0].bedarf, k).toEqual({ F: { ...S1, so: 3 }, N: S0 });
      expect(s[1].bedarf, k).toEqual({});
    }
  });
  it("ungültig → 422 mit Feld, nichts geändert (Bruch, negativ, Text, 1000, fremdes Feld, unbekannte Dienstart, Pool)", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await einheitenRoh(raum);
    for (const [name, fn, feld] of [
      ["Bruch", (e) => { e[0].bedarf = { F: { ...S1, fr: 1.5 } }; }, 0],
      ["negativ", (e) => { e[0].bedarf = { F: { ...S1, sa: -1 } }; }, 0],
      ["Text", (e) => { e[1].bedarf = { F: { ...S1, so: "2" } }; }, 1],
      ["1000", (e) => { e[1].bedarf = { N: { ...S1, mo_do: 1000 } }; }, 1],
      ["fremd", (e) => { e[0].bedarf = { F: { ...S1, feiertag: 2 } }; }, 0],
      ["unbekannt", (e) => { e[0].bedarf = { X: S1 }; }, 0],
      ["Liste", (e) => { e[0].bedarf = [S1]; }, 0],
      ["Pool", (e) => { e[2].bedarf = { F: S1 }; }, 2]]) {
      const r = await putEinheiten(token.LT, fn);
      expect(r.status, name).toBe(422);
      expect(r.feld, name).toBe(`mandanten[0].einheiten[${feld}].bedarf`);
      expect(r.text, name).toMatch(/Es wurde nichts geändert\.$/);
      expect(await einheitenRoh(raum), name).toBe(vorher);
    }
  });
  it("fehlt bedarf oder ist null, bleibt der gespeicherte Stand (eine Oberfläche ohne das Feld löscht nichts)", async () => {
    const { raum, token } = await neuerRaum();
    const r = await putEinheiten(token.PL, (e) => { delete e[0].bedarf; e[1].bedarf = null; e[0].name = "WB eins"; });
    expect(r.status).toBe(200);
    const s = (await roh(raum)).mandanten[0].einheiten;
    expect(s[0]).toMatchObject({ name: "WB eins", bedarf: { F: S1 } });
    expect(s[1].bedarf).toEqual({ F: S0, N: MD });
  });
  it("Schichtverantwortung: Änderung (auch an der eigenen Einheit) → 403, nichts geändert; ihre Kopie ohne fremde Bedarfe schadet nicht", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await einheitenRoh(raum);
    for (const fn of [(e) => { e[0].bedarf = { F: S0 }; }, (e) => { e[1].bedarf = { F: S1 }; }, (e) => { e[0].bedarf = {}; }]) {
      const r = await putEinheiten(token.SV, fn);
      expect(r.status, JSON.stringify(r).slice(0, 200)).toBe(403);
      expect(await einheitenRoh(raum)).toBe(vorher);
    }
    /* Unveränderter Rundweg der eigenen Sicht (e2 ohne Bedarf): kein 403, und e2 behält seinen Bedarf. */
    const ok = await putEinheiten(token.SV, () => {});
    expect(ok.status, JSON.stringify(ok).slice(0, 200)).toBe(200);
    expect(await einheitenRoh(raum)).toBe(vorher);
  });
  it("Beschäftigte und Betriebsrat: keine Wirkung auf den Bedarf", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await einheitenRoh(raum);
    for (const k of ["MA", "BR"]) {
      const r = await putEinheiten(token[k], (e) => { e[0].bedarf = { F: { ...S1, so: 9 } }; e[1].bedarf = {}; });
      expect(r.status, k).not.toBe(422);
      expect(await einheitenRoh(raum), k).toBe(vorher);
    }
  });
  it("ohne Bedarfswerte arbeitet ein Betrieb unverändert: Rundweg lässt die Einheiten byte-gleich", async () => {
    const { raum, token } = await neuerRaum({ bedarf: false });
    const vorher = await einheitenRoh(raum);
    for (const k of ["LT", "PL", "SV"]) {
      const r = await putEinheiten(token[k], () => {});
      expect(r.status, k).toBe(200);
      expect(await einheitenRoh(raum), k).toBe(vorher);
    }
    expect(vorher).not.toContain("bedarf");
  });
});

describe("Teilweg (POST /api/bestand/teile) wie Vollweg", { timeout: 180000 }, () => {
  const deltaEinheiten = (g, fn) => {
    const m = g.bestand.mandanten[0];
    return { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { einheiten: { basis: g.teile.versionen["kern:einheiten"] ?? version(m.einheiten), wert: fn(kopie(m.einheiten)) } } };
  };
  it("gültig 200 und gespeichert; ungültig 422 mit demselben Feld wie der Vollweg; Schichtverantwortung 403", async () => {
    const { raum, token } = await neuerRaum();
    const g = await anfrage("/api/bestand", { token: token.PL });
    const kaputt = (e) => { e[1].bedarf = { N: { ...S1, fr: -2 } }; return e; };
    const t = await teile(token.PL, deltaEinheiten(g, kaputt));
    expect(t.status, JSON.stringify(t).slice(0, 200)).toBe(422);
    expect(t.feld).toBe("mandanten[0].einheiten[1].bedarf");
    const v = await anfrage("/api/bestand", { methode: "PUT", token: token.PL, rumpf: (() => {
      const b = kopie(g.bestand); kaputt(b.mandanten[0].einheiten); return { bestand: b, etag: g.etag, durch: "Pruefung" }; })() });
    expect(v.status).toBe(422);
    expect(v.text).toBe(t.text);
    const ok = await teile(token.PL, deltaEinheiten(g, (e) => { e[0].bedarf = { F: S0 }; return e; }));
    expect(ok.status, JSON.stringify(ok).slice(0, 200)).toBe(200);
    expect((await roh(raum)).mandanten[0].einheiten[0].bedarf).toEqual({ F: S0 });
    const gs = await anfrage("/api/bestand", { token: token.SV });
    const vorher = await einheitenRoh(raum);
    const sv = await teile(token.SV, deltaEinheiten(gs, (e) => { e[0].bedarf = { F: S1 }; return e; }));
    expect([200, 422]).not.toContain(sv.status);
    expect(await einheitenRoh(raum)).toBe(vorher);
  });
});

describe("Wiederherstellen und Anlegen", { timeout: 120000 }, () => {
  it("Wiederherstellen bringt den Bedarf der Sicherung zurück (Leitung)", async () => {
    const { raum, token } = await neuerRaum();
    const { markeNeu } = await import("../server/lib/sicherungen.mjs");
    // zeit-ok: Marke und metadata.zeit sind nur der Zeitstempel der synthetischen Sicherung (Datenwert); kein Datumsfenster hängt daran
    const marke = markeNeu(new Date());
    await laden().setJSON(`sicherung:${raum}:${marke}`, await roh(raum), { metadata: { zeit: new Date().toISOString(), durch: "Leitung" } });
    expect((await putEinheiten(token.LT, (e) => { e[0].bedarf = { F: S0 }; })).status).toBe(200);
    const g = await anfrage("/api/bestand", { token: token.LT });
    const w = await anfrage("/api/wiederherstellen", { methode: "POST", token: token.LT, rumpf: { marke, etag: g.etag } });
    expect(w.status, JSON.stringify(w).slice(0, 300)).toBe(200);
    expect((await roh(raum)).mandanten[0].einheiten[0].bedarf).toEqual({ F: S1 });
  });
  it("Wiederherstellen (rein): eine Sicherung mit ungültigem Bedarf scheitert an der Gestaltprüfung", () => {
    const jetzt = betrieb();
    const sicherung = kopie(jetzt);
    sicherung.mandanten[0].einheiten[0].bedarf = { F: { ...S1, fr: -1 } };
    const w = betriebWiederherstellen(jetzt, sicherung, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, { marke: "x" });
    expect(w.verweigert).toBeUndefined();
    expect(pruefeGestalt(w.bestand, { vorher: jetzt }).ok).toBe(false);
  });
  it("Anlegen (Betreiber, eigenes Inhalt): ungültiger Bedarf → 422, gültiger wird gespeichert", async () => {
    const tb = (await sitzungAnlegen({ bestand: "e15-betreiber", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0 },
      2 * 3600 * 1000)).token;
    const kaputt = betrieb();
    kaputt.mandanten[0].einheiten[0].bedarf = { F: { ...S1, sa: 2.5 } };
    const f = await anfrage("/api/bestand-anlegen", { methode: "POST", token: tb, rumpf: { bestand: "e15-neu-a", inhalt: kaputt } });
    expect(f.status, JSON.stringify(f).slice(0, 200)).toBe(422);
    const ok = await anfrage("/api/bestand-anlegen", { methode: "POST", token: tb, rumpf: { bestand: "e15-neu-b", inhalt: betrieb() } });
    expect(ok.status, JSON.stringify(ok).slice(0, 200)).toBe(200);
    expect((await roh("e15-neu-b")).mandanten[0].einheiten[0].bedarf).toEqual({ F: S1 });
  });
});
