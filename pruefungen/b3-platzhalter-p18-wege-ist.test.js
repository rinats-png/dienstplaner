// zeit-ok: Ist-Test gegen die echten Handler, die den Betriebstag aus der echten Uhr ableiten; heute/morgen sind nur relative Bezugspunkte dazu.
/* ==========================================================================
   B-3 — IST-ZUSTAND: lassen die P18-Wege Codes mit Platzhalterperson durch?
   (Koordinator 2026-12-03; diese Datei ändert nichts)
   Nachtrag W57: Entschieden (04.12. Nr. 6) — die Sitzung eines Platzhaltercodes trägt seither `platzhalter: true` und
   zählt in diesen Wegen als ohne Person (pruefungen/w57-b3-platzhalter.test.js). Die Sitzungen hier tragen das Merkmal
   nicht und belegen weiter: die Personenprüfung allein unterscheidet keinen Platzhalter.

   Seit W1-L1 bindet POST /starten jeden Code an eine eigens angelegte Person
   („Planung (bitte umbenennen)“ …). Die Personenprüfung der neuen Wege fragt
   nur „aktive Person dieses Betriebs?“ — ein Platzhalter besteht sie. Diese
   Datei hält das fest, damit eine spätere Änderung bewusst geschieht:
     Veröffentlichen   veroeffentlichungPruefen (plan-veroeffentlichen.mjs)
     Sofortweg         sofortAktion (plan-sofort.mjs)
     Entwurf           entwurfSchreibenAktion (plan-entwurf.mjs)
     Planer-Übernahme  entwurfVorbereiten (planer-entwurfsziel.mjs, planer-aktion.mjs)
                       und benutzerAus (planer-verbessern-aktion.mjs)
     Migration-Bestätigung: es gibt noch keinen Weg (migrationVermerken hat
                       keinen Aufrufer) — nichts zu prüfen.
   Die Gegenprobe (Code ohne Person → benutzerkennung-fehlt) zeigt, dass die
   Prüfung greift; der Platzhalter kommt an ihr vorbei bis zur Rumpfprüfung
   (anfrage-ungueltig). Der Rumpf ist absichtlich leer: nichts wird geschrieben.
   Der Schalter ENTWURFSMODELL_AN bleibt aus; die Prüfung übergibt `an = true`
   nur als Argument, wie die übrigen P18-Prüfungen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

let wurzel, getStore, starten, bestandLesen, alleKonten, betriebstag;
let veroeffentlichungPruefen, sofortAktion, entwurfSchreibenAktion, entwurfVorbereiten, benutzerAus, platzhalterZugang;
let st, m, vorher;
const alt = {};
const laden = () => getStore({ name: "centric", consistency: "strong" });

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_SELBSTSTART", "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN"]) alt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b3-ist-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-b3-ist-nur-zum-pruefen-01";
  process.env.CENTRIC_SELBSTSTART = "true";
  delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ bestandLesen } = await import("../server/lib/bestand.mjs"));
  ({ alleKonten } = await import("../server/lib/konten.mjs"));
  ({ betriebstag } = await import("../server/lib/betriebszeit.mjs"));
  ({ veroeffentlichungPruefen } = await import("../server/lib/plan-veroeffentlichen.mjs"));
  ({ sofortAktion } = await import("../server/lib/plan-sofort.mjs"));
  ({ entwurfSchreibenAktion } = await import("../server/lib/plan-entwurf.mjs"));
  ({ entwurfVorbereiten } = await import("../server/lib/planer-entwurfsziel.mjs"));
  ({ benutzerAus } = await import("../server/lib/planer-verbessern-aktion.mjs"));
  ({ platzhalterZugang } = await import("../server/lib/zugangsinventur.mjs"));
  starten = (await import("../server/funktionen/starten.mjs")).default;
  const a = await starten(new Request("http://127.0.0.1:3000/starten", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "10.68.0.1" },
    body: JSON.stringify(mitEinw({ name: "B3 Ist GmbH", branche: "pflege", rollen: ["subplaner"] })) }));
  st = await a.json();
  expect(a.status, JSON.stringify(st)).toBe(200);
  m = (await bestandLesen(laden(), st.raum)).bestand.mandanten[0];
  vorher = JSON.stringify((await bestandLesen(laden(), st.raum)).bestand);
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});

/** Die Sitzung, die ein Code ergäbe: Rolle und Person des Zugangs, Betrieb des Raums. */
const sitzungZu = (rolle, person) => ({ bestand: st.raum, rolle, person, betrieb: 0, mandantId: m.id, name: rolle });
const platzhalter = async (rolle) => {
  const k = Object.values(await alleKonten(laden())).find((x) => x && x.bestand === st.raum && x.rolle === rolle);
  expect(platzhalterZugang(k), `${rolle}: Merkmal am Zugang`).toBe(true);
  return k.person;
};

describe("Ist: Platzhalterperson besteht die Personenprüfung der P18-Wege", () => {
  it("Veröffentlichen (Planung): Platzhalter → weiter bis zur Rumpfprüfung; ohne Person → benutzerkennung-fehlt", async () => {
    const heute = betriebstag(new Date());
    const p = await platzhalter("planer");
    expect(veroeffentlichungPruefen(m, {}, { sitzung: sitzungZu("planer", p), heute }, true).daten.code).toBe("anfrage-ungueltig");
    expect(veroeffentlichungPruefen(m, {}, { sitzung: sitzungZu("planer", null), heute }, true).daten.code).toBe("benutzerkennung-fehlt");
  });

  it("Sofortweg (Planung, Schichtverantwortung): Platzhalter → anfrage-ungueltig; ohne Person → benutzerkennung-fehlt", async () => {
    for (const rolle of ["planer", "subplaner"]) {
      const p = await platzhalter(rolle);
      const r = await sofortAktion({ store: laden(), sitzung: sitzungZu(rolle, p), rumpf: {}, jetzt: new Date() }, true);
      expect(r.daten.code, rolle).toBe("anfrage-ungueltig");
      const o = await sofortAktion({ store: laden(), sitzung: sitzungZu(rolle, null), rumpf: {}, jetzt: new Date() }, true);
      expect(o.daten.code, rolle).toBe("benutzerkennung-fehlt");
    }
  });

  it("Entwurf (Planung, Schichtverantwortung): Platzhalter → anfrage-ungueltig; ohne Person → benutzerkennung-fehlt", async () => {
    for (const rolle of ["planer", "subplaner"]) {
      const p = await platzhalter(rolle);
      const r = await entwurfSchreibenAktion({ store: laden(), sitzung: sitzungZu(rolle, p), rumpf: {}, jetzt: new Date() }, true);
      expect(r.daten.code, rolle).toBe("anfrage-ungueltig");
      const o = await entwurfSchreibenAktion({ store: laden(), sitzung: sitzungZu(rolle, null), rumpf: {}, jetzt: new Date() }, true);
      expect(o.daten.code, rolle).toBe("benutzerkennung-fehlt");
    }
  });

  it("Planer-Übernahme: Platzhalter ist Urheber im Entwurf und stabile Benutzerkennung; ohne Person nicht", async () => {
    const p = await platzhalter("planer");
    const morgen = new Date(Date.now() + 2 * 86400000);
    const tag = betriebstag(morgen);
    const heute = betriebstag(new Date());
    const ev = entwurfVorbereiten(m, tag.slice(0, 7), [tag], heute, p);
    expect(ev.grund).toBeUndefined();
    expect(ev.von).toBe(p);
    expect(entwurfVorbereiten(m, tag.slice(0, 7), [tag], heute, null).grund).toBe("benutzerkennung-fehlt");
    expect(benutzerAus(sitzungZu("planer", p))).toBe(p);
    expect(benutzerAus(sitzungZu("planer", null))).toBeNull();
  });

  it("Merkmal: die Platzhalterperson selbst trägt keins — nur der Zugang (selbstAngelegt, Rolle nicht leitung)", async () => {
    const p = await platzhalter("planer");
    const person = m.personen.find((x) => x.id === p);
    for (const feld of ["platzhalter", "selbstAngelegt", "selbststart"]) expect(person[feld], feld).toBeUndefined();
  });

  it("die Prüfungen schreiben nichts", async () => {
    expect(JSON.stringify((await bestandLesen(laden(), st.raum)).bestand)).toBe(vorher);
  });
});
