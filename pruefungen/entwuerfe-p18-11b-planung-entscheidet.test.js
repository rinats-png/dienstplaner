/* ==========================================================================
   P18 Entscheidung 4 — einsatz-zusagen: Warnung = „Planung muss entscheiden“ (Koordinator zu H-3, Punkt 4)

   Eine offene Einsatzanfrage der Planung an GENAU die Person der Sitzung für GENAU diese Zelle ist die Berechtigung (kein
   plan.edit). Die Zusage wirkt über den Kern der Sofortänderung: neue Version sofortaenderung, Mitteilung, Abbild,
   Raumsperre; im selben Schreiben Angebot genehmigt, Einspringer-Eintrag, übrige Angebote der Lücke verfallen.
   Fremde, beantwortete, unbekannte Angebote: dieselbe Antwort (kein Existenzorakel). Ohne Schalter 404 wie ein
   unbekannter Weg. Alles synthetisch.
   Review W10 H-3: Ein Angebot zählt nur mit der Herkunftsmarke des Servers (angebotVon/angebotAm), die nur eine Sitzung
   mit plan.edit beim Anlegen bekommt; Beschäftigte legen keine Einsatzanfragen an und ändern sie nicht. L-24: die Lücke
   muss noch bestehen; ändert die Planung die Zelle, verfallen die offenen Angebote dazu.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
/* Die Fachprüfung meldet eine Warnung (Attrappe): die Abbildung auf „Planung muss entscheiden“. */
vi.mock("../server/lib/plan-veroeffentlichen.mjs", async (o) => ({ ...(await o()),
  fachlich: async () => ({ absage: { status: 409, daten: { ok: false, code: "bestaetigung-noetig", fachbefunde: [{ personId: "b1", text: "GEHEIM" }] } } }) }));
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { zusagenAktion, PLANUNG_ENTSCHEIDET } from "../server/lib/einsatz-zusagen.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, daten, sitzungAnlegen, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const angebot = (id, personId, von, dienstId = "M", extra = {}) => ({ id, personId, typ: "einsatz", status: "offen", erstellt: "1.5.2099",
  antwort: "", von, bis: von, dienstId, text: "Einsatzanfrage der Planung", angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z", ...extra });
const MINDEST = { mo_do: 1, fr: 1, sa: 1, so: 1 };
/* Folge F F S frei ab 2099-05-01 (11. S, 12. frei, 13. F). Angebote „M“ (10–18 Uhr, Ruhezeit passt). Version 3. */
function betrieb({ extra = {}, version = 3 } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "M", name: "Mitte", start: "10:00", ende: "18:00", mindest: MINDEST }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("a2"), person("b1"), person("p1", "planer"), person("s1", "subplaner")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], einspruenge: [],
    anfragen: [angebot("r1", "a1", "2099-05-12"), angebot("r2", "a2", "2099-05-12"), angebot("r3", "b1", "2099-05-12", "F"),
      angebot("r4", "a1", "2099-05-08"), angebot("r5", "a1", "2099-05-12", "M", { status: "abgelehnt" }),
      angebot("r6", "a1", "2099-06-02"), { id: "r7", personId: "a1", typ: "urlaub", status: "offen", von: "2099-05-12", bis: "2099-05-12", dienstId: "M" }],
    freigaben: { [YM]: { stand: version, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } },
    entwurfAbweichungen: {}, entwuerfe: {},
    ...extra };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  return m;
}
const MA = (raum, person = "a1", extra = {}) => ({ rolle: "mitarbeiter", person, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
async function raum(mandanten) {
  const r = `p18-11b-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => B.bestandLesen(laden(), r);
const zusagen = (r, anfrage, sitz) => zusagenAktion({ store: laden(), sitzung: sitz || MA(r), rumpf: { anfrage }, jetzt: JETZT }, true);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-11b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Warnung bei der Selbstzusage", () => {
  it("bestaetigung-noetig wird planung-entscheidet: Hinweistext, keine Befunde, nichts geschrieben", async () => {
    const r = await raum([betrieb()]);
    const stand = (await lesen(r)).stand;
    const e = await zusagen(r, "r1");
    expect(e.status).toBe(409);
    expect(e.daten).toEqual({ ok: false, code: "planung-entscheidet", text: PLANUNG_ENTSCHEIDET });
    expect(JSON.stringify(e.daten)).not.toMatch(/GEHEIM|b1/);
    expect(PLANUNG_ENTSCHEIDET).toMatch(/Planung muss entscheiden/);
    expect((await lesen(r)).stand).toBe(stand);
  });
});
