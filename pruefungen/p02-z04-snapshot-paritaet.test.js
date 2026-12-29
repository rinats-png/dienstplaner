/* ==========================================================================
   P02 — Z04-Parität des öffentlichen Preis-Snapshots (Funktions-IDs 07.03, 08.03, 59)

   Stellt sicher, dass GET /api/preisverwaltung/snapshot (statisch_2027, public
   und fallback) sowie oeffentlichenSnapshotErstellen() exakt die 10 aktiven
   buchbaren Pakete ausliefern (8 Z5-Branchenpakete + 2 kanonische Aliase,
   0 zurückgestellte Z04-Pakete) — paritätisch zu website/preise.json, ohne
   die interne Registry (websitePreise / PREISVERSION_BE02) zu verändern.
   Prüft außerdem protokoll (Shadow) und strikt bei geschlossenen Buchungs-Gates.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1211,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  preisversion,
  websitePreise,
} from "../server/lib/preise.mjs";
import {
  PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY,
  PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY,
  Z04_ZURUECKGESTELLT as Z04_SERVER,
  oeffentlichenSnapshotErstellen,
  oeffentlichenSnapshotLesen,
  z04Filtern as z04FilternServer,
} from "../server/lib/preisverwaltung.mjs";
import { preisverwaltungBehandeln, snapshotPaketeOhneBuchung } from "../server/funktionen/preisverwaltung.mjs";
import { tarifDurchsetzungModus } from "../server/lib/tarifzugriff.mjs";
import { BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import {
  Z04_ZURUECKGESTELLT as Z04_WEBSITE,
  websitePreisDatenAusSnapshot,
  z04Filtern as z04FilternWebsite,
} from "../werkzeug/website-preise.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEBSITE_PREISE = JSON.parse(readFileSync(path.join(WURZEL, "website", "preise.json"), "utf8"));

const Z04_ERWARTET = [
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "transport_verkehr",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
];

const AKTIV_ZEHN_IDS = [
  "ambulante_pflege",
  "industrie",
  "klinik",
  "komplexe_wechselschicht",
  "krankenhaus",
  "logistik",
  "pflege",
  "pflegeeinrichtungen",
  "sicherheit",
  "werk_objektschutz",
];

const memStore = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    async get(key, opts) {
      const val = map.get(key);
      if (val === undefined) return null;
      return opts && opts.type === "json" ? JSON.parse(JSON.stringify(val)) : val;
    },
    async setJSON(key, val) {
      map.set(key, JSON.parse(JSON.stringify(val)));
    },
  };
};

const reqGet = (pfad) => new Request(`https://app.example.invalid${pfad}`, { method: "GET" });

const ursprungsModus = process.env.CENTRIC_TARIFDURCHSETZUNG;
afterEach(() => {
  if (ursprungsModus === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  else process.env.CENTRIC_TARIFDURCHSETZUNG = ursprungsModus;
});

describe("P02: Z04-Parität in /api/preisverwaltung/snapshot (07.03, 08.03, 59)", () => {
  it("nutzt eine gemeinsame Z04-Quelle zwischen server/lib/preisverwaltung.mjs und werkzeug/website-preise.mjs", () => {
    expect(Z04_SERVER).toBe(Z04_WEBSITE);
    expect(z04FilternServer).toBe(z04FilternWebsite);
    expect([...Z04_SERVER].sort()).toEqual([...Z04_ERWARTET].sort());
    expect(Z04_SERVER.size).toBe(13);
  });

  it("liefert im statischen Fallback (statisch_2027) exakt die 10 buchbaren Pakete paritätisch zu website/preise.json", async () => {
    const res = await oeffentlichenSnapshotLesen(memStore());
    expect(res.ok).toBe(true);
    expect(res.quelle).toBe("statisch_2027");
    expect(res.snapshot.version).toBe(AKTUELLE_PREISVERSION);
    expect(res.snapshot.buchungAktiv).toBe(false);

    const liste = res.snapshot.pakete.liste;
    expect(liste).toHaveLength(10);
    expect(liste.filter((p) => p.stufe === "buchbar" && p.alsPreis === true)).toHaveLength(10);
    expect(liste.filter((p) => p.stufe === "geplant")).toHaveLength(0);
    expect(liste.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);

    const webListe = WEBSITE_PREISE.pakete.liste;
    expect(webListe).toHaveLength(10);
    expect(liste.map(({ id, preis, kategorie, stufe, alsPreis, aliasVon, aliasFuer }) => ({
      id, preis, kategorie, stufe, alsPreis, aliasVon, aliasFuer,
    }))).toEqual(webListe.map(({ id, preis, kategorie, stufe, alsPreis, aliasVon, aliasFuer }) => ({
      id, preis, kategorie, stufe, alsPreis, aliasVon, aliasFuer,
    })));

    for (const z04Id of Z04_ERWARTET) {
      expect(liste.find((p) => p.id === z04Id), `Z04 im Snapshot: ${z04Id}`).toBeUndefined();
    }
  });

  it("filtert alle 13 Z04-Pakete in oeffentlichenSnapshotErstellen (BE-02 & 2026-12-21) und lässt historische Versionen ohne Z04 intakt", () => {
    for (const versionId of [PREISVERSION_BE02, PREISVERSION_2027]) {
      const snap = oeffentlichenSnapshotErstellen(preisversion(versionId));
      expect(snap.buchungAktiv).toBe(false);
      expect(snap.pakete).toHaveLength(10);
      expect(snap.pakete.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);
      for (const z04Id of Z04_ERWARTET) {
        expect(snap.pakete.find((p) => p.id === z04Id), `${versionId} Z04: ${z04Id}`).toBeUndefined();
      }
      const webPreise = Object.fromEntries(WEBSITE_PREISE.pakete.liste.map((p) => [p.id, p.preis]));
      expect(Object.fromEntries(snap.pakete.map((p) => [p.id, p.preis]))).toEqual(webPreise);
    }

    const mitAliasUndFall = oeffentlichenSnapshotErstellen({
      ...preisversion(PREISVERSION_BE02),
      pakete: {
        ...preisversion(PREISVERSION_BE02).pakete,
        "  Gastronomie  ": 49,
        RETTUNGSDIENST: 199,
        alias_z04_test: 149,
        gastro_ziel: 49,
        kette_c: 199,
        kette_rev_z: 149,
      },
      paketAliase: {
        ...preisversion(PREISVERSION_BE02).paketAliase,
        alias_z04_test: "krankentransport",
        "  GASTRONOMIE ": " Gastro_Ziel ",
        kette_c: " Kette_B ",
        kette_b: "kette_a",
        KETTE_A: "  Rettungsdienst ",
        "  FEUERWEHR ": "kette_rev_x",
        kette_rev_x: "kette_rev_y",
        " KETTE_REV_Y ": "  Kette_Rev_Z ",
      },
    });
    expect(mitAliasUndFall.pakete.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);

    const v1211 = preisversion(PREISVERSION_1211);
    const hist = oeffentlichenSnapshotErstellen({
      id: v1211.id,
      gueltigAb: v1211.gueltigAb,
      tarife: v1211.tarife,
      pakete: v1211.pakete,
    });
    expect(hist.pakete.map((p) => p.id).sort()).toEqual(["industrie", "klinik", "pflege", "sicherheit"]);
  });

  it("bereinigt auch bereits gespeicherte Alt-Snapshots (public & fallback) mit 23 Paketen oder Z04-Aliasen", async () => {
    const roh = preisversion(PREISVERSION_BE02);
    const altPakete = [
      ...Object.entries(roh.pakete).map(([id, preis]) => ({ id, preis })),
      { id: "  FEUERWEHR ", preis: 149 },
      { id: "alias_von_z04", preis: 199, aliasVon: "rettungsdienst" },
      { id: "alias_fuer_z04", preis: 249, aliasFuer: "komplexe_bos" },
    ];
    const altSnap = {
      ...oeffentlichenSnapshotErstellen(roh),
      pakete: altPakete,
    };

    const pubStore = memStore({ [PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY]: altSnap });
    const pubRes = await oeffentlichenSnapshotLesen(pubStore);
    expect(pubRes.quelle).toBe("public");
    expect(pubRes.snapshot.buchungAktiv).toBe(false);
    expect(pubRes.snapshot.pakete).toHaveLength(10);
    expect(pubRes.snapshot.pakete.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);

    const fbStore = memStore({
      [PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY]: { tarife: [] },
      [PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY]: altSnap,
    });
    const fbRes = await oeffentlichenSnapshotLesen(fbStore);
    expect(fbRes.quelle).toBe("fallback");
    expect(fbRes.snapshot.buchungAktiv).toBe(false);
    expect(fbRes.snapshot.pakete).toHaveLength(10);
    expect(fbRes.snapshot.pakete.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);
  });

  it.each(["protokoll", "strikt"])("GET /api/preisverwaltung/snapshot liefert unter CENTRIC_TARIFDURCHSETZUNG=%s exakt 10 nicht-buchbare Pakete (R-6: alsPreis=false) ohne Shadow-Header und mit geschlossenen Gates", async (modus) => {
    process.env.CENTRIC_TARIFDURCHSETZUNG = modus;
    expect(tarifDurchsetzungModus()).toBe(modus);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);

    const res = await preisverwaltungBehandeln(reqGet("/api/preisverwaltung/snapshot"), {
      store: memStore(),
      bremseFn: async () => ({ frei: true, wartet: 0 }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/no-store/i);
    expect(res.headers.get("x-centric-tarif-pruefung")).toBeNull();

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.quelle).toBe("statisch_2027");
    expect(body.buchungAktiv).toBe(false);
    expect(body.snapshot.buchungAktiv).toBe(false);
    expect(body.snapshot.pakete.liste).toHaveLength(10);
    expect(body.snapshot.pakete.liste.filter((p) => p.stufe === "technisch verfügbar" && p.alsPreis === false && /nicht buchbar/i.test(p.hinweis || ""))).toHaveLength(10);
    expect(body.snapshot.pakete.liste.filter((p) => p.stufe === "buchbar" || p.alsPreis === true)).toHaveLength(0);
    expect(body.snapshot.pakete.liste.filter((p) => p.stufe === "geplant")).toHaveLength(0);
    const ids = new Set(body.snapshot.pakete.liste.map((p) => p.id));
    for (const z04Id of Z04_ERWARTET) {
      expect(ids.has(z04Id), `Z04 unter ${modus}: ${z04Id}`).toBe(false);
    }
  });

  it("R-6: snapshotPaketeOhneBuchung und public-Snapshot lassen bei buchungAktiv=false weder stufe='buchbar' noch alsPreis=true zu und erhöhen geplant nicht", async () => {
    const roh = preisversion(PREISVERSION_BE02);
    const basisSnap = oeffentlichenSnapshotErstellen(roh);
    const pubStore = memStore({
      [PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY]: {
        ...basisSnap,
        pakete: basisSnap.pakete.map((p, i) => ({
          ...p,
          stufe: i === 0 ? "geplant" : "buchbar",
          alsPreis: i !== 0,
        })),
      },
    });
    const res = await preisverwaltungBehandeln(reqGet("/api/preisverwaltung/snapshot"), {
      store: pubStore,
      bremseFn: async () => ({ frei: true, wartet: 0 }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.quelle).toBe("public");
    expect(body.buchungAktiv).toBe(false);
    expect(body.snapshot.pakete).toHaveLength(10);
    for (const p of body.snapshot.pakete) {
      expect(p.stufe).not.toBe("buchbar");
      expect(p.alsPreis).not.toBe(true);
    }

    const bereinigtArray = snapshotPaketeOhneBuchung({
      pakete: [
        { id: "a", preis: 49, stufe: "geplant", alsPreis: false },
        { id: "b", preis: 99, stufe: "buchbar", alsPreis: true },
        { id: "c", preis: 149, stufe: "freigegeben", alsPreis: true },
      ],
    });
    expect(bereinigtArray.pakete[0]).toEqual({ id: "a", preis: 49, stufe: "geplant", alsPreis: false });
    expect(bereinigtArray.pakete[1]).toMatchObject({ id: "b", preis: 99, stufe: "technisch verfügbar", alsPreis: false });
    expect(bereinigtArray.pakete[1].hinweis).toMatch(/nicht buchbar/i);
    expect(bereinigtArray.pakete[2]).toMatchObject({ id: "c", preis: 149, stufe: "technisch verfügbar", alsPreis: false });
    expect(bereinigtArray.pakete[2].hinweis).toMatch(/nicht buchbar/i);
  });

  it("schützt Z04_ZURUECKGESTELLT gegen direkte und Set.prototype-Mutationen", () => {
    expect(Object.isFrozen(Z04_SERVER)).toBe(true);
    expect(Z04_SERVER.size).toBe(13);
    expect("clear" in Z04_SERVER).toBe(false);
    expect("delete" in Z04_SERVER).toBe(false);
    expect("add" in Z04_SERVER).toBe(false);
    expect(() => Set.prototype.clear.call(Z04_SERVER)).toThrow(TypeError);
    expect(() => Set.prototype.delete.call(Z04_SERVER, "gastronomie")).toThrow(TypeError);
    expect(() => Set.prototype.add.call(Z04_SERVER, "test")).toThrow(TypeError);
    expect(Z04_SERVER.size).toBe(13);
    expect(Z04_SERVER.has("gastronomie")).toBe(true);
    expect([...Z04_SERVER.keys()].sort()).toEqual([...Z04_ERWARTET].sort());
    expect([...Z04_SERVER.values()].sort()).toEqual([...Z04_ERWARTET].sort());
    expect([...Z04_SERVER.entries()].map(([k, v]) => [k, v]).length).toBe(13);
    const gesehen = [];
    Z04_SERVER.forEach((v) => gesehen.push(v));
    expect(gesehen.sort()).toEqual([...Z04_ERWARTET].sort());

    const snap = oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_BE02));
    expect(snap.pakete.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);
  });

  it("filtert aliasVon/aliasFuer sowie { liste: [...] } in websitePreisDatenAusSnapshot & snapshotProjizieren und lehnt ungültige Map-Werte fail-closed ab", async () => {
    const roh = preisversion(PREISVERSION_BE02);
    const basisSnap = oeffentlichenSnapshotErstellen(roh);
    const mitZ04Array = {
      ...basisSnap,
      pakete: [
        ...basisSnap.pakete,
        { id: "alias_von_z04", preis: 199, aliasVon: "  RETTUNGSDIENST " },
        { id: "alias_fuer_z04", preis: 249, aliasFuer: "komplexe_bos" },
        { id: "gastronomie", preis: 49 },
      ],
    };
    const webAusArray = websitePreisDatenAusSnapshot(mitZ04Array);
    expect(webAusArray.buchungAktiv).toBe(false);
    expect(webAusArray.pakete.liste.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);

    const mitListeObj = {
      ...basisSnap,
      pakete: {
        liste: [
          ...basisSnap.pakete,
          { id: "  FEUERWEHR ", preis: 149 },
          { id: "alias_aus_liste", preis: 199, aliasVon: "rettungsdienst" },
          { id: "ungueltiger_preis", preis: "49" },
          { id: "negativer_preis", preis: -1 },
        ],
      },
    };
    const webAusListe = websitePreisDatenAusSnapshot(mitListeObj);
    expect(webAusListe.pakete.liste.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);

    const listeStore = memStore({ [PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY]: mitListeObj });
    const listeRes = await oeffentlichenSnapshotLesen(listeStore);
    expect(listeRes.quelle).toBe("public");
    expect(listeRes.snapshot.pakete.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);

    const mapUndAliasSnap = {
      ...basisSnap,
      pakete: {
        ...roh.pakete,
        gastro_ziel: 49,
      },
      paketAliase: {
        ...roh.paketAliase,
        gastronomie: "gastro_ziel",
      },
    };
    const mapAliasStore = memStore({ [PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY]: mapUndAliasSnap });
    const mapAliasRes = await oeffentlichenSnapshotLesen(mapAliasStore);
    expect(mapAliasRes.quelle).toBe("public");
    expect(mapAliasRes.snapshot.pakete.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);

    for (const badPakete of [
      { pflege: "49" },
      { pflege: -5 },
      { pflege: Number.NaN },
      { pflege: Number.POSITIVE_INFINITY },
      { liste: "kein-array" },
    ]) {
      const badSnap = { ...basisSnap, pakete: badPakete };
      expect(() => websitePreisDatenAusSnapshot(badSnap)).toThrow();
      const badStore = memStore({ [PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY]: badSnap });
      const fallbackRes = await oeffentlichenSnapshotLesen(badStore);
      expect(fallbackRes.quelle).toBe("statisch_2027");
      expect(fallbackRes.snapshot.pakete.liste.map((p) => p.id).sort()).toEqual(AKTIV_ZEHN_IDS);
    }
  });

  it("lässt die interne Preisregistry (websitePreise / PREISVERSION_BE02) für Bestandsprüfungen unverändert", () => {
    const intern = websitePreise(PREISVERSION_BE02);
    expect(intern.pakete.liste).toHaveLength(23);
    expect(intern.pakete.liste.filter((p) => p.stufe === "buchbar")).toHaveLength(10);
    expect(intern.pakete.liste.filter((p) => p.stufe === "geplant")).toHaveLength(13);
    expect(intern.pakete.liste.find((p) => p.id === "gastronomie")?.stufe).toBe("geplant");
  });

  it("preisverwaltungBehandeln weist ungültige Anfrageadressen fail-closed mit 400 UNGUELTIGE_URL ab", async () => {
    const res = await preisverwaltungBehandeln(/** @type {any} */ ({ url: "http://[::1", method: "GET", headers: new Headers() }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "UNGUELTIGE_URL" });
  });
});
