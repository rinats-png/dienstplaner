/* ==========================================================================
   P30-W12 — Planfreigabe, Entwurfsmodell & Import-Consumer Härtung
   IDs: 13.02 / PB-37 / 12.04 / 12.05

   Prüft:
   1. Stichtagswechsel 2026 -> 2027 (Freigabefilter, Nachtschicht-Vortag,
      Veröffentlichung, Sofortweg, Alt-Mitteilung, Migration).
   2. ETag-/Stand-Konflikte (Veröffentlichung inkl. Abbild-Aufräumen,
      Entwurf, Sofortweg, vorläufige Bestätigung, Schichtübernahme).
   3. Rollen-Bypass (subplaner, mitarbeiter, betriebsrat, kunde, demo,
      nurSicherung, intelligence, platzhalter) inkl. Import-Endpunkt und
      entwurfsmodellVerwerfen.
   4. Fehlende/korrupte Zeitstempel (fail-closed in planfreigabe,
      entwurfsmodell, Aktivierung, Migration, Veröffentlichung, Entwurf,
      Sofortweg, vorläufige Aufgaben, Mitteilungen, planhistorieTage,
      Import-Wiederholschutz).
   5. Doppel-Veröffentlichung & Doppel-Übernahme (inkl. Aufräumschutz
      für korrupte Wiederholschutz-Vermerke).

   Alle Daten synthetisch. Feste Zeitpunkte (keine freie Uhr).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfstagPruefer, istEntwurfstag, freigegebeneMonate, tagVersetzt } from "../server/lib/planfreigabe.mjs";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";
import { entwurfSchreibenAktion, direkteAenderungGesperrt } from "../server/lib/plan-entwurf.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";
import { aufgabeEntscheiden } from "../server/lib/plan-vorlaeufig.mjs";
import { aufgabeEntscheidenAktion } from "../server/lib/plan-vorlaeufig-aktion.mjs";
import { nachweisAktion, aktivierungAktion, RUECKWEG_TAGE } from "../server/lib/entwurfsmodell-aktivierung.mjs";
import { migrationAktion, migrationRueckwegAktion, rueckwegFehler, monatPlus, MIGRATION_RUECKWEG_TAGE } from "../server/lib/entwurfsmodell-migration.mjs";
import { betrifftEntwurf } from "../server/lib/entwurfsmitteilung.mjs";
import { veroeffentlichungsMitteilungen } from "../server/lib/plan-mitteilungen.mjs";
import { planhistorieTage } from "../server/lib/import/planmuster.mjs";
import { uebernehmen, erledigteAufraeumen, erledigtSchluessel } from "../server/lib/import/uebernahme.mjs";
import { schichtUebernehmen } from "../server/lib/import/schichtuebernahme.mjs";
import { entwurfsmodellVerwerfen, darfPlanFreigeben } from "../server/lib/rechte.mjs";
import { entwurfMarke } from "../server/lib/entwurfsmarke.mjs";
import importHandler from "../server/funktionen/import.mjs";

const PFEFFER = ["pfeffer", "nur", "zum", "pruefen", "p30", "w12", "012345"].join("-");
const JAHRESENDE = new Date("2026-12-31T22:30:00.000Z"); // Berlin: 2026-12-31 23:30
const NEUJAHR_NACHT = new Date("2027-01-01T02:00:00.000Z"); // Berlin: 2027-01-01 03:00
const NEUJAHR_TAG = new Date("2027-01-01T12:00:00.000Z"); // Berlin: 2027-01-01 13:00
const FEST_MS = Date.parse("2027-01-02T10:00:00.000Z");

let wurzel;
let laden;
let B;
let raumNr = 0;

const person = (id, rolle = "mitarbeiter", einheitId = "e1", extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: einheitId,
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  ...extra,
});

const zelle = (wert, basis, von = "p1", am = "2026-12-20T08:00:00.000Z") => ({
  wert,
  basis,
  herkunft: "mensch",
  am,
  von,
});

function basisBetrieb({ ym = "2027-01", zellen = {}, extra = {}, mitVersion = true, mitEntwurf = false } = {}) {
  const m = {
    id: "m1",
    name: "Haus P30",
    einheiten: [{ id: "e1", name: "Station Eins" }, { id: "e2", name: "Station Zwei" }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" },
      { id: "S", name: "Spät", kurz: "S", start: "10:00", ende: "18:00" },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00" },
    ],
    zyklus: { tage: ["F", "F", "-", "-"] },
    anker: "2026-12-01",
    personen: [
      person("a1", "mitarbeiter", "e1"),
      person("b1", "mitarbeiter", "e2"),
      person("s1", "subplaner", "e1"),
      person("p1", "planer", "e1"),
      person("l1", "leitung", "e1"),
      person("br1", "betriebsrat", "e1"),
    ],
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    aenderungen: [],
    nachrichten: [],
    freigaben: mitVersion ? { [ym]: { stand: 1, zeit: "2026-12-20T08:00:00.000Z", durch: null } } : {},
    einstellungen: {
      planFreigabePflicht: true,
      entwurfsmodell: {
        aktiv: true,
        am: "2026-12-20T08:00:00.000Z",
        von: "l1",
        nachweisStand: 1,
        rechtsgrundlage: "Direktionsrecht und Testvereinbarung",
        verlauf: [{ aktion: "aktiviert", am: "2026-12-20T08:00:00.000Z", von: "l1", nachweisStand: 1, rechtsgrundlage: "Direktionsrecht und Testvereinbarung" }],
      },
    },
    entwurfAbweichungen: zellen,
    ...extra,
  };
  if (mitVersion) {
    const inhalt = planInhaltHash(aufgeloesterMonat(m, ym));
    m.veroeffentlichung = {
      [ym]: {
        version: 1,
        inhalt,
        am: "2026-12-20T08:00:00.000Z",
        von: "l1",
        rolle: "leitung",
        art: "veroeffentlichung",
        dienstzeiten: { F: { start: "06:00", ende: "14:00" }, S: { start: "10:00", ende: "18:00" }, N: { start: "22:00", ende: "06:00" } },
        verlauf: [{ version: 1, art: "veroeffentlichung", am: "2026-12-20T08:00:00.000Z", von: "l1", inhalt, geaendert: 0 }],
      },
    };
  }
  if (mitEntwurf) {
    m.entwuerfe = {
      [ym]: {
        status: "offen",
        basisVersion: mitVersion ? 1 : 0,
        entwurf: entwurfZellenHash(m, ym),
        geaendertAm: "2026-12-21T08:00:00.000Z",
        zurPruefung: null,
      },
    };
  }
  return m;
}

const sitz = (raum, rolle = "planer", personId = "p1", extra = {}) => ({
  rolle,
  person: personId,
  bestand: raum,
  betrieb: 0,
  mandantId: "m1",
  zweifaktor: true,
  ...extra,
});

async function neuerRaum(mandanten) {
  const raum = `p30-w12-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten }, { durch: "Pruefung" });
  return raum;
}

function konfliktProxy(store, raum, mutiereBetrieb) {
  let ausgeloest = false;
  return new Proxy(store, {
    get(target, prop) {
      if (prop === "setJSON") {
        return async (...args) => {
          const res = await target.setJSON(...args);
          if (!ausgeloest && String(args[0]).startsWith("veroeffentlicht:")) {
            ausgeloest = true;
            await B.bestandSchreiben(target, raum, { version: 9, mandanten: [mutiereBetrieb()] }, { durch: "Parallel" });
          }
          return res;
        };
      }
      if (prop === "getWithMetadata") {
        return async (...args) => {
          const res = await target.getWithMetadata(...args);
          if (!ausgeloest && String(args[0]).includes("p30-w12-raum-") && mutiereBetrieb && !String(args[0]).startsWith("veroeffentlicht:")) {
            // Für Schreibpfade ohne Abbild wird konflikt direkt beim Schreiben ausgelöst.
          }
          return res;
        };
      }
      return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop];
    },
  });
}

function etagFehlerStore(store, raum, mutiereBetrieb) {
  let nachErstemLesen = 0;
  return new Proxy(store, {
    get(target, prop) {
      if (prop === "getWithMetadata") {
        return async (...args) => {
          const res = await target.getWithMetadata(...args);
          if (nachErstemLesen === 0 && res && res.metadata && String(args[0]).includes(raum) && !String(args[0]).includes(":scherbe:")) {
            nachErstemLesen = 1;
            await B.bestandSchreiben(target, raum, { version: 9, mandanten: [mutiereBetrieb()] }, { durch: "Parallel" });
          }
          return res;
        };
      }
      return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop];
    },
  });
}

const BR_NACHWEIS = {
  vertretung: "betriebsrat",
  vereinbarungen: [{
    art: "betriebsvereinbarung",
    bezeichnung: "BV Dienstplan 2027",
    abgeschlossenAm: "2026-12-10",
    gegenstand: "Planfreigabe und Entwurfsverfahren",
    fundstelle: "Ordner BV 2026/12",
  }],
  hinweisGelesen: true,
};

beforeAll(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(FEST_MS);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p30-w12-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("1. Stichtagswechsel 2026 -> 2027", () => {
  it("planfreigabe: Jahreswechsel 2026-12-31 -> 2027-01-01 trennt freigegeben und Entwurf korrekt", () => {
    const m = { einstellungen: { planFreigabePflicht: true }, freigaben: { "2026-12": { stand: 1 } } };
    expect(tagVersetzt("2026-12-31", 1)).toBe("2027-01-01");
    expect(tagVersetzt("2027-01-01", -1)).toBe("2026-12-31");
    expect(istEntwurfstag(m, "2026-12-31", "2026-12-31")).toBe(false);
    expect(istEntwurfstag(m, "2027-01-01", "2026-12-31")).toBe(true);
    expect(istEntwurfstag(m, "2027-01-01", "2027-01-01")).toBe(false);
    expect(istEntwurfstag(m, "2027-01-02", "2027-01-01")).toBe(true);
  });

  it("direkteAenderungGesperrt: laufende Silvester-Nachtschicht sperrt PUT am Neujahrsmorgen, nach Schichtende frei", () => {
    const m = basisBetrieb({ ym: "2026-12", extra: { abweichungen: { "a1|2026-12-31": "N" } } });
    const neu = { ...m, abweichungen: { "a1|2026-12-31": "F" } };
    expect(direkteAenderungGesperrt(m, neu, true, "2027-01-01", NEUJAHR_NACHT)).toEqual({ code: "entwurf-noetig" });
    expect(direkteAenderungGesperrt(m, neu, true, "2027-01-01", NEUJAHR_TAG)).toBeNull();
  });

  it("veroeffentlichenAktion: 2026-12 an Silvester ist vergangen, 2027-01 wird veröffentlicht", async () => {
    const dez = basisBetrieb({ ym: "2026-12", mitVersion: true, mitEntwurf: true });
    const rDez = await neuerRaum([dez]);
    const eDez = await veroeffentlichenAktion({
      store: laden(),
      sitzung: sitz(rDez),
      rumpf: { ym: "2026-12", basisVersion: 1, entwurf: dez.entwuerfe["2026-12"].entwurf, bestaetigt: true },
      jetzt: JAHRESENDE,
    }, true);
    expect(eDez).toMatchObject({ status: 409, daten: { ok: false, code: "vergangen" } });

    const jan = basisBetrieb({
      ym: "2027-01",
      mitVersion: true,
      mitEntwurf: true,
      zellen: {
        "a1|2027-01-05": zelle("S", aufgeloesterMonat(basisBetrieb(), "2027-01")["a1|2027-01-05"]),
        "a1|2027-02-02": zelle("S", "F"),
      },
    });
    const rJan = await neuerRaum([jan]);
    const eJan = await veroeffentlichenAktion({
      store: laden(),
      sitzung: sitz(rJan),
      rumpf: { ym: "2027-01", basisVersion: 1, entwurf: jan.entwuerfe["2027-01"].entwurf, bestaetigt: true },
      jetzt: JAHRESENDE,
    }, true);
    expect(eJan.status).toBe(200);
    expect(eJan.daten).toMatchObject({ ok: true, ym: "2027-01", version: 2 });
    const nach = (await B.bestandLesenStreng(laden(), rJan)).bestand.mandanten[0];
    expect(Object.keys(nach.entwurfAbweichungen)).toEqual(["a1|2027-02-02"]);
  });

  it("sofortAktion: Silvester-Nachtschicht lässt sich nachts um 03:00 am 01.01.2027 ändern, nach Ende vergangen", async () => {
    const m = basisBetrieb({ ym: "2026-12", extra: { abweichungen: { "a1|2026-12-31": "N" } } });
    const r = await neuerRaum([m]);
    const spaet = await sofortAktion({
      store: laden(),
      sitzung: sitz(r),
      rumpf: { ym: "2026-12", basisVersion: 1, zellen: [{ person: "a1", tag: "2026-12-31", wert: "-" }] },
      jetzt: NEUJAHR_TAG,
    }, true);
    expect(spaet).toMatchObject({ status: 409, daten: { ok: false, code: "vergangen" } });

    const nacht = await sofortAktion({
      store: laden(),
      sitzung: sitz(r),
      rumpf: { ym: "2026-12", basisVersion: 1, zellen: [{ person: "a1", tag: "2026-12-31", wert: "-" }] },
      jetzt: NEUJAHR_NACHT,
    }, true);
    expect(nacht.status).toBe(200);
    expect(nacht.daten).toMatchObject({ ok: true, ym: "2026-12", version: 2 });
  });

  it("betrifftEntwurf und monatPlus handhaben Jahreswechsel 2026 -> 2027 sauber", () => {
    const m = { einstellungen: { planFreigabePflicht: true }, freigaben: { "2026-12": { stand: 1 } } };
    const n = { art: "planGeaendert", titel: "Tausch am 02.01. bestätigt", erstellt: "2026-12-25T10:00:00.000Z" };
    expect(betrifftEntwurf(m, n, { rolle: "mitarbeiter" }, "2026-12-25", true)).toBe(true);
    expect(betrifftEntwurf({ ...m, freigaben: { "2026-12": { stand: 1 }, "2027-01": { stand: 1 } } }, n, { rolle: "mitarbeiter" }, "2026-12-25", true)).toBe(false);
    expect(monatPlus("2026-12", 1)).toBe("2027-01");
    expect(monatPlus("2027-01", -1)).toBe("2026-12");
  });
});

describe("2. ETag- / Stand-Konflikte", () => {
  it("veroeffentlichenAktion: Konflikt beim Schreiben liefert 409 konflikt und löscht das neue Abbild", async () => {
    const m = basisBetrieb({
      ym: "2027-01",
      mitEntwurf: true,
      zellen: { "a1|2027-01-05": zelle("S", aufgeloesterMonat(basisBetrieb(), "2027-01")["a1|2027-01-05"]) },
    });
    const r = await neuerRaum([m]);
    const proxy = konfliktProxy(laden(), r, () => ({ ...m, name: "Konkurrenz" }));
    const e = await veroeffentlichenAktion({
      store: proxy,
      sitzung: sitz(r),
      rumpf: { ym: "2027-01", basisVersion: 1, entwurf: m.entwuerfe["2027-01"].entwurf, bestaetigt: true },
      jetzt: JAHRESENDE,
    }, true);
    expect(e).toMatchObject({ status: 409, daten: { ok: false, code: "konflikt" } });
    const { blobs } = await laden().list({ prefix: `veroeffentlicht:${r}:` });
    expect(blobs).toEqual([]);
  });

  it("sofortAktion: Konflikt beim Schreiben liefert 409 konflikt und löscht das neue Abbild", async () => {
    const m = basisBetrieb({ ym: "2027-01" });
    const r = await neuerRaum([m]);
    const proxy = konfliktProxy(laden(), r, () => ({ ...m, name: "Konkurrenz" }));
    const e = await sofortAktion({
      store: proxy,
      sitzung: sitz(r),
      rumpf: { ym: "2027-01", basisVersion: 1, zellen: [{ person: "a1", tag: "2027-01-05", wert: "S" }] },
      jetzt: JAHRESENDE,
    }, true);
    expect(e).toMatchObject({ status: 409, daten: { ok: false, code: "konflikt" } });
    const { blobs } = await laden().list({ prefix: `veroeffentlicht:${r}:` });
    expect(blobs).toEqual([]);
  });

  it("entwurfSchreibenAktion & aufgabeEntscheidenAktion: ETag-Konflikt liefert 409 konflikt", async () => {
    const m = basisBetrieb({
      ym: "2027-01",
      extra: {
        nachrichten: [{
          id: "n-vorl-1-l1",
          personId: "l1",
          art: "planBestaetigen",
          titel: "Vorläufig",
          text: "Test",
          quelle: { art: "vorlaeufig", nachricht: "orig-1", personId: "a1", von: "s1", entwurf: false, tag: "2027-01-05" },
        }],
      },
    });
    const r = await neuerRaum([m]);
    const eEnt = await entwurfSchreibenAktion({
      store: etagFehlerStore(laden(), r, () => ({ ...m, name: "Konkurrenz-1" })),
      sitzung: sitz(r),
      rumpf: { ym: "2027-01", basisVersion: 1, marke: null, zellen: [{ person: "a1", tag: "2027-01-05", wert: "S" }] },
      jetzt: JAHRESENDE,
    }, true);
    expect(eEnt).toMatchObject({ status: 409, daten: { ok: false, code: "konflikt" } });

    const eAuf = await aufgabeEntscheidenAktion({
      store: etagFehlerStore(laden(), r, () => ({ ...m, name: "Konkurrenz-2" })),
      sitzung: sitz(r, "leitung", "l1"),
      rumpf: { id: "n-vorl-1-l1", entscheidung: "verwerfen" },
      jetzt: JAHRESENDE,
      darfFreigeben: darfPlanFreigeben,
    });
    expect(eAuf).toMatchObject({ status: 409, daten: { ok: false, code: "konflikt" } });
  });
});

describe("3. Rollen-Bypass (subplaner, mitarbeiter, demo, platzhalter, Sonderzugänge)", () => {
  it("Planfreigabe-/Entwurfs-/Sofort-/Aktivierungs-/Migrationswege weisen unzulässige Rollen und Demo ab", async () => {
    const m = basisBetrieb({ ym: "2027-01", mitEntwurf: true });
    const r = await neuerRaum([m]);
    const verbotenPub = [
      sitz(r, "subplaner", "s1"),
      sitz(r, "mitarbeiter", "a1"),
      sitz(r, "betriebsrat", "br1"),
      sitz(r, "kunde", "l1"),
      sitz(r, "leitung", "l1", { demo: true }),
      sitz(r, "planer", "p1", { nurSicherung: true }),
      sitz(r, "leitung", "l1", { intelligence: true }),
    ];
    for (const s of verbotenPub) {
      const e = await veroeffentlichenAktion({
        store: laden(),
        sitzung: s,
        rumpf: { ym: "2027-01", basisVersion: 1, entwurf: m.entwuerfe["2027-01"].entwurf, bestaetigt: true },
        jetzt: JAHRESENDE,
      }, true);
      expect(e.status).toBe(403);
      expect(e.daten.code).toBe("keine-berechtigung");
    }
    const ePlatz = await veroeffentlichenAktion({
      store: laden(),
      sitzung: sitz(r, "leitung", "l1", { platzhalter: true }),
      rumpf: { ym: "2027-01", basisVersion: 1, entwurf: m.entwuerfe["2027-01"].entwurf, bestaetigt: true },
      jetzt: JAHRESENDE,
    }, true);
    expect(ePlatz).toMatchObject({ status: 409, daten: { code: "benutzerkennung-fehlt" } });

    const verbotenEnt = [
      sitz(r, "mitarbeiter", "a1"),
      sitz(r, "betriebsrat", "br1"),
      sitz(r, "planer", "p1", { demo: true }),
      sitz(r, "leitung", "l1", { nurSicherung: true }),
      sitz(r, "leitung", "l1", { intelligence: true }),
    ];
    for (const s of verbotenEnt) {
      const eE = await entwurfSchreibenAktion({
        store: laden(),
        sitzung: s,
        rumpf: { ym: "2027-01", basisVersion: 1, marke: null, zellen: [{ person: "a1", tag: "2027-01-05", wert: "S" }] },
        jetzt: JAHRESENDE,
      }, true);
      expect(eE.status).toBe(403);
      const eS = await sofortAktion({
        store: laden(),
        sitzung: s,
        rumpf: { ym: "2027-01", basisVersion: 1, zellen: [{ person: "a1", tag: "2027-01-05", wert: "S" }] },
        jetzt: JAHRESENDE,
      }, true);
      expect(eS.status).toBe(403);
    }

    // subplaner darf nicht für fremde Einheit e2 schreiben
    const eSubE = await entwurfSchreibenAktion({
      store: laden(),
      sitzung: sitz(r, "subplaner", "s1"),
      rumpf: { ym: "2027-01", basisVersion: 1, marke: entwurfMarke(m, "2027-01", PFEFFER), zellen: [{ person: "b1", tag: "2027-01-05", wert: "S" }] },
      jetzt: JAHRESENDE,
    }, true);
    expect(eSubE).toMatchObject({ status: 403, daten: { code: "keine-berechtigung" } });

    const eSubS = await sofortAktion({
      store: laden(),
      sitzung: sitz(r, "subplaner", "s1"),
      rumpf: { ym: "2027-01", basisVersion: 1, zellen: [{ person: "b1", tag: "2027-01-05", wert: "S" }] },
      jetzt: JAHRESENDE,
    }, true);
    expect(eSubS).toMatchObject({ status: 403, daten: { code: "keine-berechtigung" } });

    // Aktivierung, Nachweis und Migration weisen subplaner/mitarbeiter/demo/platzhalter ab
    for (const s of [sitz(r, "subplaner", "s1"), sitz(r, "mitarbeiter", "a1"), sitz(r, "leitung", "l1", { demo: true }), sitz(r, "leitung", "l1", { platzhalter: true })]) {
      expect((await nachweisAktion({ store: laden(), sitzung: s, rumpf: BR_NACHWEIS, jetzt: JAHRESENDE }, true)).status).toBe(403);
      expect((await aktivierungAktion({ store: laden(), sitzung: s, rumpf: { aktion: "zuruecknehmen" }, jetzt: JAHRESENDE }, true)).status).toBe(403);
      expect((await migrationAktion({ store: laden(), sitzung: s, rumpf: {}, jetzt: JAHRESENDE }, true)).status).toBe(403);
    }
  });

  it("entwurfsmodellVerwerfen entfernt auch mitbestimmungsnachweis", () => {
    const verworfen = entwurfsmodellVerwerfen({
      id: "m-neu",
      einstellungen: { entwurfsmodell: { aktiv: true }, mitbestimmungsnachweis: { stand: 1 }, ruhezeit: 11 },
      veroeffentlichung: { "2027-01": {} },
      entwuerfe: { "2027-01": {} },
      entwurfAbweichungen: { "a1|2027-01-05": {} },
    });
    expect(verworfen.einstellungen).toEqual({ ruhezeit: 11 });
    expect(verworfen.veroeffentlichung).toBeUndefined();
    expect(verworfen.entwuerfe).toBeUndefined();
    expect(verworfen.entwurfAbweichungen).toBeUndefined();
  });

  it("import-Endpunkt weist demo/nurSicherung/intelligence/platzhalter mit 403 ab", async () => {
    const altImport = process.env.CENTRIC_IMPORT_AKTIV;
    process.env.CENTRIC_IMPORT_AKTIV = "true";
    try {
      const m = basisBetrieb();
      const r = await neuerRaum([m]);
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      for (const [extra, erwarteterStatus] of [
        [{ demo: true }, 403],
        [{ nurSicherung: true }, 401], // bereits von arbeitssitzungLesen ohne Sicherungsschlüssel abgewiesen
        [{ intelligence: true }, 403],
        [{ platzhalter: true }, 403],
      ]) {
        const s = await sitzungAnlegen({ rolle: "leitung", person: "l1", bestand: r, betrieb: 0, mandantId: "m1", zweifaktor: true, ...extra });
        const req = new Request("https://app.centric-dienstplanung.de/api/import/analyse", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://app.centric-dienstplanung.de",
            authorization: `Bearer ${s.token}`,
          },
          body: JSON.stringify({ vorgang: "v-unbekannt" }),
        });
        const res = await importHandler(req);
        expect(res.status, JSON.stringify(extra)).toBe(erwarteterStatus);
        const daten = await res.json();
        if (erwarteterStatus === 403) expect(daten.code).toBe("KEINE_BERECHTIGUNG");
      }
    } finally {
      if (altImport === undefined) delete process.env.CENTRIC_IMPORT_AKTIV;
      else process.env.CENTRIC_IMPORT_AKTIV = altImport;
    }
  });
});

describe("4. Fehlende / korrupte Zeitstempel (fail-closed)", () => {
  it("planfreigabe: korruptes heute oder ungültiger Kalendertag schließt fail-closed", () => {
    const m = { einstellungen: { planFreigabePflicht: true }, freigaben: { "2026-12": { stand: 1 }, "2027-00": { stand: 1 }, "2027-13": { stand: 1 } } };
    expect([...freigegebeneMonate(m)]).toEqual(["2026-12"]);
    for (const badHeute of ["invalid", "9999-99-99", "2026-02-30", "", null, undefined]) {
      expect(entwurfstagPruefer(m, badHeute).istEntwurf("2027-01-05"), String(badHeute)).toBe(true);
    }
    expect(entwurfstagPruefer(m, "2026-12-31").istEntwurf("2026-02-30")).toBe(true);
    expect(entwurfstagPruefer(m, "2026-12-31").istEntwurf("2027-13-01")).toBe(true);
  });

  it("pruefeEntwurfsmodell weist nicht existierende Kalenderdaten in ISO-Zeitstempeln ab", () => {
    const m = basisBetrieb({ ym: "2027-01", mitVersion: true });
    const bad1 = structuredClone(m);
    bad1.veroeffentlichung["2027-01"].am = "2026-02-30T10:00:00.000Z";
    expect(pruefeEntwurfsmodell(bad1)).toMatch(/Zeitpunkt ungültig/);
    const bad2 = structuredClone(m);
    bad2.veroeffentlichung["2027-01"].verlauf[0].am = "2026-12-31T25:00:00.000Z";
    expect(pruefeEntwurfsmodell(bad2)).toMatch(/ungültigem Zeitpunkt|Zeitpunkt ungültig/);
  });

  it("Aktivierung & Migration: ungültiges jetzt, zukünftiges Aktivierung-/Migrationsdatum und korrupte Version/Liste sperren Rückweg", async () => {
    const m = basisBetrieb({ ym: "2027-01", mitVersion: true });
    const r = await neuerRaum([m]);
    const badDate = new Date("invalid");
    expect((await nachweisAktion({ store: laden(), sitzung: sitz(r, "leitung", "l1"), rumpf: BR_NACHWEIS, jetzt: badDate }, true)).status).toBe(400);
    expect((await aktivierungAktion({ store: laden(), sitzung: sitz(r, "leitung", "l1"), rumpf: { aktion: "zuruecknehmen" }, jetzt: badDate }, true)).status).toBe(400);
    expect((await migrationAktion({ store: laden(), sitzung: sitz(r, "leitung", "l1"), rumpf: {}, jetzt: badDate }, true)).status).toBe(400);
    expect((await migrationRueckwegAktion({ store: laden(), sitzung: sitz(r, "leitung", "l1"), rumpf: { bestaetigt: true }, jetzt: badDate }, true)).status).toBe(400);

    // Zukünftiges e.am darf 14-Tage-Rückweg nicht offenhalten
    const zukunftAktiv = basisBetrieb({ ym: "2027-01", mitVersion: true });
    zukunftAktiv.einstellungen.entwurfsmodell.am = "2099-01-01T00:00:00.000Z";
    const rZ = await neuerRaum([zukunftAktiv]);
    expect((await aktivierungAktion({ store: laden(), sitzung: sitz(rZ, "leitung", "l1"), rumpf: { aktion: "zuruecknehmen" }, jetzt: JAHRESENDE }, true)).daten.code).toBe("rueckweg-zu");

    // Korrupte nicht-ganzzahlige Version sperrt Rückweg
    const korruptVer = basisBetrieb({ ym: "2027-01", mitVersion: true });
    korruptVer.veroeffentlichung["2027-01"].version = 1.5;
    const rV = await neuerRaum([korruptVer]);
    expect((await aktivierungAktion({ store: laden(), sitzung: sitz(rV, "leitung", "l1"), rumpf: { aktion: "zuruecknehmen" }, jetzt: JAHRESENDE }, true)).daten.code).toBe("rueckweg-zu");

    // Migration rueckwegFehler: ungültiges jetzt, zukünftiges mig.am, nicht-array angelegt
    const mig = { am: "2026-12-20T08:00:00.000Z", art: "ohne-planfreigabe", angelegt: [], freigabenAngelegt: [], versionen: {} };
    expect(rueckwegFehler(m, mig, badDate)).toBe("rueckweg-zu");
    expect(rueckwegFehler(m, { ...mig, am: "2027-06-01T00:00:00.000Z" }, JAHRESENDE)).toBe("rueckweg-zu");
    expect(rueckwegFehler(m, { ...mig, angelegt: "kaputt" }, JAHRESENDE)).toBe("rueckweg-zu");
    expect(rueckwegFehler(m, mig, new Date(Date.parse(mig.am) + (RUECKWEG_TAGE + 1) * 86400000))).toBe("rueckweg-zu");
    expect(rueckwegFehler(m, mig, new Date(Date.parse(mig.am) + (MIGRATION_RUECKWEG_TAGE + 1) * 86400000))).toBe("rueckweg-zu");
  });

  it("Aktionen weisen ungültiges jetzt mit 400 ab; direkteAenderungGesperrt sperrt bei korruptem heute", async () => {
    const m = basisBetrieb({ ym: "2027-01", mitEntwurf: true });
    const r = await neuerRaum([m]);
    const bad = new Date("invalid");
    expect((await veroeffentlichenAktion({ store: laden(), sitzung: sitz(r), rumpf: { ym: "2027-01", basisVersion: 1, entwurf: m.entwuerfe["2027-01"].entwurf, bestaetigt: true }, jetzt: bad }, true)).status).toBe(400);
    expect((await entwurfSchreibenAktion({ store: laden(), sitzung: sitz(r), rumpf: { ym: "2027-01", basisVersion: 1, marke: null, zellen: [{ person: "a1", tag: "2027-01-05", wert: "S" }] }, jetzt: bad }, true)).status).toBe(400);
    expect((await sofortAktion({ store: laden(), sitzung: sitz(r), rumpf: { ym: "2027-01", basisVersion: 1, zellen: [{ person: "a1", tag: "2027-01-05", wert: "S" }] }, jetzt: bad }, true)).status).toBe(400);
    expect((await aufgabeEntscheidenAktion({ store: laden(), sitzung: sitz(r, "leitung", "l1"), rumpf: { id: "n1", entscheidung: "verwerfen" }, jetzt: bad, darfFreigeben: darfPlanFreigeben })).status).toBe(400);
    expect(direkteAenderungGesperrt(m, { ...m, abweichungen: { "a1|2027-01-05": "S" } }, true, "kaputt")).toEqual({ code: "entwurf-noetig" });

    // Korrupte Veröffentlichungsversion -> entwurf-unstimmig (409)
    const korrupt = basisBetrieb({ ym: "2027-01", mitEntwurf: true });
    korrupt.veroeffentlichung["2027-01"].version = -1;
    const rK = await neuerRaum([korrupt]);
    const eK = await veroeffentlichenAktion({
      store: laden(),
      sitzung: sitz(rK),
      rumpf: { ym: "2027-01", basisVersion: 0, entwurf: korrupt.entwuerfe["2027-01"].entwurf, bestaetigt: true },
      jetzt: JAHRESENDE,
    }, true);
    expect(eK).toMatchObject({ status: 409, daten: { code: "entwurf-unstimmig" } });
  });

  it("plan-vorlaeufig: korruptes nicht-string q.tag sperrt Bestätigung fail-closed", () => {
    const m = basisBetrieb({
      ym: "2027-01",
      mitVersion: false,
      extra: {
        freigaben: {},
        nachrichten: [{
          id: "n-vorl-x-l1",
          personId: "l1",
          art: "planBestaetigen",
          quelle: { art: "vorlaeufig", nachricht: "x", personId: "a1", von: "s1", entwurf: true, tag: 12345 },
        }],
      },
    });
    const erg = aufgabeEntscheiden(m, { id: "n-vorl-x-l1", entscheidung: "bestaetigen", ich: "l1", rolle: "leitung", darfFreigeben: darfPlanFreigeben, heute: "2026-12-31" });
    expect(erg.absage).toMatchObject({ status: 409, daten: { code: "monat-nicht-freigegeben" } });
  });

  it("plan-mitteilungen: ungültiges am ergibt niemals 'Invalid Date'; numerischer Zeitstempel funktioniert", () => {
    const m = basisBetrieb({ ym: "2027-01" });
    const diff = [{ person: "a1", tag: "2027-01-05", vorher: "F", nachher: "S" }];
    const bad = veroeffentlichungsMitteilungen(m, { ym: "2027-01", version: 2, diff, heute: "2026-12-31", am: "kaputt", von: "l1", erste: false });
    expect(bad).toHaveLength(1);
    expect(bad[0].text).not.toContain("Invalid Date");
    expect(bad[0].text).toContain("Zeitpunkt nicht verfügbar");
    const num = veroeffentlichungsMitteilungen(m, { ym: "2027-01", version: 2, diff, heute: "2026-12-31", am: FEST_MS, von: "l1", erste: false });
    expect(num).toHaveLength(1);
    expect(num[0].text).not.toContain("Invalid Date");
    expect(num[0].text).toContain("02.01.2027");
  });

  it("planhistorieTage weist fehlendes oder ungültiges heute/von/bis ab", () => {
    const m = basisBetrieb();
    const zeilen = [["Personalnummer", "Datum", "Dienst"], ["PN1", "2027-01-10", "F"]];
    expect(planhistorieTage({ zeilen, mandant: m, heute: undefined, von: "2026-01-01", bis: "2027-12-31" })).toMatchObject({ ok: false, code: "HEUTE_UNGUELTIG" });
    expect(planhistorieTage({ zeilen, mandant: m, heute: "2026-02-30", von: "2026-01-01", bis: "2026-12-31" })).toMatchObject({ ok: false, code: "HEUTE_UNGUELTIG" });
    expect(planhistorieTage({ zeilen, mandant: m, heute: "2026-12-31", von: "2026-12-01", bis: "2026-11-01" })).toMatchObject({ ok: false, code: "ZEITRAUM_UNGUELTIG" });
    expect(planhistorieTage({ zeilen, mandant: m, heute: "2026-12-31", von: undefined, bis: "2026-12-30" })).toMatchObject({ ok: false, code: "ZEITRAUM_UNGUELTIG" });
  });
});

describe("5. Doppel-Veröffentlichung & Doppel-Übernahme", () => {
  it("veroeffentlichenAktion: zweite identische Veröffentlichung liefert 409 bereits-veroeffentlicht ohne zweites Schreiben", async () => {
    const m = basisBetrieb({
      ym: "2027-01",
      mitEntwurf: true,
      zellen: { "a1|2027-01-05": zelle("S", aufgeloesterMonat(basisBetrieb(), "2027-01")["a1|2027-01-05"]) },
    });
    const r = await neuerRaum([m]);
    const e1 = await veroeffentlichenAktion({
      store: laden(),
      sitzung: sitz(r),
      rumpf: { ym: "2027-01", basisVersion: 1, entwurf: m.entwuerfe["2027-01"].entwurf, bestaetigt: true },
      jetzt: JAHRESENDE,
    }, true);
    expect(e1.status).toBe(200);
    const stand1 = (await B.bestandLesenStreng(laden(), r)).stand;
    const e2 = await veroeffentlichenAktion({
      store: laden(),
      sitzung: sitz(r),
      rumpf: { ym: "2027-01", basisVersion: 1, entwurf: m.entwuerfe["2027-01"].entwurf, bestaetigt: true },
      jetzt: JAHRESENDE,
    }, true);
    expect(e2).toMatchObject({ status: 409, daten: { ok: false, code: "bereits-veroeffentlicht", version: 2 } });
    expect((await B.bestandLesenStreng(laden(), r)).stand).toBe(stand1);
  });

  it("Import-Wiederholschutz: korrupte oder fehlende zeit sperrt Doppel-Übernahme fail-closed und wird beim Aufräumen nicht gelöscht", async () => {
    const m = basisBetrieb();
    const r = await neuerRaum([m]);
    const store = laden();
    const dateiHash = "abc123dateihash";
    const sPers = erledigtSchluessel(r, "m1", dateiHash);
    const sSchicht = erledigtSchluessel(r, "m1", `schichtzyklus:${dateiHash}`);
    await store.setJSON(sPers, { zeit: "kaputt", zaehler: { neu: 1 } });
    await store.setJSON(sSchicht, { zaehler: { modelleNeu: 1 } });

    const ergP = await uebernehmen({
      store,
      sitzung: sitz(r, "leitung", "l1"),
      vorgang: { besitz: { raum: r, mandantId: "m1" } },
      bestaetigung: "hash-test",
      momentaufnahme: { dateiHash, zeilen: [], zuordnung: {}, entscheidungen: {}, bestaetigungen: {}, einheitenAnlegen: false },
      heute: "2026-12-31",
      orgEdit: true,
      protokolliere: async () => {},
    });
    expect(ergP).toMatchObject({ ok: false, status: 409, code: "DATEI_BEREITS_UEBERNOMMEN" });

    const ergS = await schichtUebernehmen({
      store,
      sitzung: sitz(r, "leitung", "l1"),
      vorgang: { besitz: { raum: r, mandantId: "m1" } },
      bestaetigung: "hash-test",
      momentaufnahme: { dateiHash, hash: "hash-test", mandantHash: "mh", plan: { neueModelle: [], personen: [] }, zaehler: {} },
      protokolliere: async () => {},
    });
    expect(ergS).toMatchObject({ ok: false, status: 409, code: "DATEI_BEREITS_UEBERNOMMEN" });

    // Aufräumen behält korrupte Sperreinträge statt den Wiederholschutz zu löschen
    await erledigteAufraeumen(store, r, FEST_MS + 40 * 86400000);
    expect(await store.get(sPers, { type: "json" })).toEqual({ zeit: "kaputt", zaehler: { neu: 1 } });
  });
});
