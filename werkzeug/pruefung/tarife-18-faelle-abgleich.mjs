#!/usr/bin/env node
/* ==========================================================================
   TARIFE-18-FAELLE-ABGLEICH — Unabhängiger 18-Fälle-Abgleich (Audit 20.12.2026)

   Prüft ALLE 18 Abnahmefälle (inkl. 5-einrichtung) gegen reale Projektmodule
   mit eigenständig in Ganzzahl-Cent berechneten Sollwerten (niemals aus
   Produktionsfunktionen abgeleitet):
     - server/lib/preise.mjs (inkl. Historie 2026-11-24 / 12-03 / 12-11 / 12-19)
     - server/funktionen/tarifwechsel.mjs
     - server/funktionen/grosskunden.mjs
     - server/funktionen/rabatte.mjs
     - server/funktionen/einrichtungszugriff.mjs
     - server/lib/rechnungsausgang.mjs
     - src/lib/fachlogik.js (preis, baueRechnung, rechnungPDF, rechnungHTML, datevCSV)

   Aufruf:
     node werkzeug/pruefung/tarife-18-faelle-abgleich.mjs [--bericht] [--json] [--out <pfad>]

   Exit-Code:
     0 mit --bericht (Bestandsaufnahme) oder wenn 0 Abweichungen vorliegen
     1 ohne --bericht, sobald mindestens ein Fall ROT ist
   ========================================================================== */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import {
  PREISVERSIONEN,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  AKTUELLE_PREISVERSION,
  preisRechnen,
  passenderTarif,
  jahresVorauszahlungBerechnen,
  jahresUpgradeDifferenzBerechnen,
} from "../../server/lib/preise.mjs";
import { tarifwechselBehandeln } from "../../server/funktionen/tarifwechsel.mjs";
import {
  angebotRechnen,
  mandantGrenzpruefung,
} from "../../server/funktionen/grosskunden.mjs";
import {
  rabatteAufPostenAnwenden,
} from "../../server/funktionen/rabatte.mjs";
import { preisAuswirkungBerechnen } from "../../server/funktionen/einrichtungszugriff.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../../server/lib/rechnungsausgang.mjs";
import {
  BETREIBER_LEER,
  preis as flPreis,
  baueRechnung,
  rechnungPDF,
  rechnungHTML,
  datevCSV,
} from "../../src/lib/fachlogik.js";

const STICHTAG = "2026-12-15";
const MONAT = "2026-12";
const STICHTAG_MS = Date.parse("2026-12-15T10:00:00.000Z");
const ZUST_DATUM = "2026-11-15";
const PAKET_PREISE = Object.freeze({ sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 });
const ALLE_4 = ["sicherheit", "pflege", "klinik", "industrie"];

const HIST_SHA256 = Object.freeze({
  [ALTE_PREISVERSION]: "5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e",
  [PREISVERSION_1203]: "293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45",
  [PREISVERSION_1211]: "ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5",
});

const euroZuCent = (eur) => (typeof eur === "number" && Number.isFinite(eur) ? Math.round(eur * 100) : null);

const sha256 = (wert) => createHash("sha256").update(JSON.stringify(wert)).digest("hex");

const betreiber = {
  ...BETREIBER_LEER,
  firma: "CENTRIC Pruefbetreiber GmbH",
  anschrift: "Testweg 1\n10115 Teststadt",
  ustId: "DE123456789",
  iban: "DE89370400440532013000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const dbMit = (m) => ({ version: 9, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });

function baueBetrieb({
  id = "m-abg",
  tarif = "basis",
  version = PREISVERSION_1219,
  standorteAnzahl = 1,
  betriebsleiter = 1,
  planer = 0,
  subMitRecht = 0,
  mitarbeiter = 0,
  pakete = [],
  inklusivPakete = undefined,
  preisgestaltung = {},
  mitDienst = false,
} = {}) {
  const standorte = Array.from({ length: standorteAnzahl }, (_, i) => ({ id: `s${i + 1}`, name: `Standort ${i + 1}` }));
  const einheiten = standorte.map((s, i) => ({ id: `e${i + 1}`, name: `Einheit ${i + 1}`, standortId: s.id }));
  const personen = [];
  let seq = 0;
  const dazu = (rolle, zusatz = {}) => {
    seq++;
    const eid = einheiten[(seq - 1) % einheiten.length].id;
    personen.push({
      id: `p_${rolle}_${seq}`,
      personalnummer: String(1000 + seq),
      vorname: `Vor${seq}`,
      nachname: `Nach${seq}`,
      email: `p${seq}@example.invalid`,
      rolle,
      status: "aktiv",
      eintritt: "2025-01-01",
      einheitId: eid,
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId: eid }],
      ...zusatz,
    });
  };
  for (let i = 0; i < betriebsleiter; i++) dazu("leitung");
  for (let i = 0; i < planer; i++) dazu("planer");
  for (let i = 0; i < subMitRecht; i++) dazu("subplaner");
  for (let i = 0; i < mitarbeiter; i++) dazu("mitarbeiter");

  const dienstarten = mitDienst
    ? [{ id: "d-f", name: "Fruehdienst", kuerzel: "F", beginn: "06:00", ende: "14:30", pause: 30, einheitId: einheiten[0].id }]
    : [];
  const plan = mitDienst && personen.length ? { [`${personen[0].id}|2026-12-01`]: "d-f" } : {};

  return {
    id,
    name: "Synthetik GmbH",
    branche: "sicherheit",
    status: "aktiv",
    seit: "2026-01-01",
    kontakt: "kunde@example.invalid",
    anschrift: "Musterweg 1\n12345 Teststadt",
    tarif,
    preisversion: version,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete,
    ...(inklusivPakete !== undefined ? { inklusivPakete } : {}),
    paketZustimmungen: [...new Set(pakete)].map((paket) => ({
      paket,
      datum: ZUST_DATUM,
      preis: PAKET_PREISE[paket],
      intervall: "monatlich",
      von: "Leitung",
    })),
    paketGrundlage: [],
    preisgestaltung,
    standorte,
    einheiten,
    dienstarten,
    personen,
    plan,
    schichtmodelle: [],
  };
}

function twUmgebung(initialTarif = "basis", version = PREISVERSION_1219) {
  const map = new Map();
  const store = {
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, val) { map.set(key, JSON.stringify(val)); },
  };
  const sitzung = { rolle: "betreiber", name: "Pruefer", zweifaktor: true };
  const bestaende = {
    "raum-p": { bestand: { mandanten: [{ id: "mP", tarif: initialTarif, preisversion: version, personen: [] }] } },
  };
  const call = async (method, pfad, body = undefined) => {
    const headers = new Headers({
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "x-forwarded-for": "10.99.0.1",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    });
    const res = await tarifwechselBehandeln(
      new Request(`http://127.0.0.1:3000${pfad}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      {
        store,
        protokollFn: async () => {},
        sitzungLesenFn: async () => ({ sitzung }),
        bestandLesenFn: async (_s, name) => bestaende[name] || { bestand: null },
      },
    );
    return { status: res.status, daten: await res.json() };
  };
  return call;
}

function tarifPreisCent(versionId, tarifId) {
  const t = PREISVERSIONEN[versionId].tarife.find((x) => x.id === tarifId);
  return t ? t.grund * 100 : null;
}

function parseArgs(argv) {
  let bericht = false;
  let json = false;
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--bericht") bericht = true;
    else if (a === "--json") json = true;
    else if (a === "--out" && i + 1 < argv.length) out = argv[++i];
    else if (a.startsWith("--out=")) out = a.slice("--out=".length);
  }
  return { bericht, json, out };
}

function mdTabelle(zeilen) {
  const kopf = [
    "| fall | sollCent | istCent | version | ersteAbweichung | status |",
    "|---|---:|---:|---|---|---|",
  ];
  const body = zeilen.map((z) => {
    const ist = z.istCent === null ? "n/a" : String(z.istCent);
    const abw = (z.ersteAbweichung || "—").replace(/\|/g, "/");
    return `| ${z.fall} | ${z.sollCent} | ${ist} | ${z.version} | ${abw} | ${z.status} |`;
  });
  return [...kopf, ...body].join("\n");
}

async function lauf() {
  const ergebnisse = [];
  const eintrag = (fall, sollCent, istCent, version, ersteAbweichung, ok) => {
    ergebnisse.push({
      fall,
      sollCent,
      istCent,
      version,
      ersteAbweichung: ok ? "—" : ersteAbweichung,
      status: ok ? "GRUEN" : "ROT",
    });
  };

  /* 01: Basis 100 MA, 1 SO, 1 BL + 2 PL -> 7900 ct */
  {
    const m = baueBetrieb({ tarif: "basis", standorteAnzahl: 1, betriebsleiter: 1, planer: 2, mitarbeiter: 97 });
    const pt = passenderTarif(PREISVERSION_1219, { planer: 2, betriebsleiter: 1, standortPersonen: [100] });
    const pr = preisRechnen(PREISVERSION_1219, { tarif: pt.tarif, planer: 2, betriebsleiter: 1, standortPersonen: [100] });
    const fl = flPreis(dbMit(m), m, MONAT);
    const istCent = euroZuCent(fl.gesamt);
    const ok = pt.tarif === "basis" && euroZuCent(pr.gesamt) === 7900 && istCent === 7900;
    const abw = ok ? "" : `passenderTarif=${pt.tarif}, preise=${euroZuCent(pr.gesamt)}ct, fachlogik=${istCent}ct`;
    eintrag("01-basis-100ma-1so-2pl", 7900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 02: Basis BL/Planer/SUB-Zählung (2 BL + 2 PL = 10400 ct; 1+2=7900; 1+3=10400; 1+2+1SUB=10400) */
  {
    const m2 = baueBetrieb({ tarif: "basis", standorteAnzahl: 1, betriebsleiter: 2, planer: 2, mitarbeiter: 96 });
    const m3 = baueBetrieb({ tarif: "basis", standorteAnzahl: 1, betriebsleiter: 1, planer: 3, mitarbeiter: 96 });
    const mS = baueBetrieb({ tarif: "basis", standorteAnzahl: 1, betriebsleiter: 1, planer: 2, subMitRecht: 1, mitarbeiter: 96 });
    const p2 = euroZuCent(flPreis(dbMit(m2), m2, MONAT).gesamt);
    const p3 = euroZuCent(flPreis(dbMit(m3), m3, MONAT).gesamt);
    const pS = euroZuCent(flPreis(dbMit(mS), mS, MONAT).gesamt);
    const ok = p2 === 10400 && p3 === 10400 && pS === 10400;
    const abw = ok ? "" : `2BL+2PL=${p2}ct, 1BL+3PL=${p3}ct, 1BL+2PL+1SUB=${pS}ct`;
    eintrag("02-basis-planer-bl-sub", 10400, p2, PREISVERSION_1219, abw, ok);
  }

  /* 03: Basis 101 MA -> Vormerkung Hochstufung Business (19900 ct) */
  {
    const tw = twUmgebung("basis");
    const r = await tw("POST", "/api/tarifwechsel/vormerken", {
      mandantId: "mP",
      bestand: "raum-p",
      stichtag: "2026-12-10",
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
    });
    const vm = r.daten && r.daten.vorgemerkt;
    const istCent = vm && vm.zielTarif ? tarifPreisCent(PREISVERSION_1219, vm.zielTarif) : null;
    const ok = r.status === 200 && vm && vm.zielTarif === "pro" && vm.wirksamAb === "2027-01-01" && istCent === 19900;
    const abw = ok ? "" : `status=${r.status}, ziel=${vm ? vm.zielTarif : "null"}, wirksam=${vm ? vm.wirksamAb : "null"}`;
    eintrag("03-basis-101ma-vormerkung", 19900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 04: EXT-P0-01 — Rückgang 101->100 vor Stichtag muss Vormerkung verwerfen (tarif bleibt basis = 7900 ct) */
  {
    const tw = twUmgebung("basis");
    await tw("POST", "/api/tarifwechsel/vormerken", {
      mandantId: "mP",
      bestand: "raum-p",
      stichtag: "2026-12-10",
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
    });
    await tw("POST", "/api/tarifwechsel/vormerken", {
      mandantId: "mP",
      bestand: "raum-p",
      stichtag: "2026-12-20",
      kennzahlen: { aktiveMitarbeiter: 100, standorte: 1 },
    });
    await tw("POST", "/api/tarifwechsel/stichtag-pruefen", {
      mandantId: "mP",
      bestand: "raum-p",
      stichtag: "2027-01-01",
    });
    const st = await tw("GET", "/api/tarifwechsel/status?mandantId=mP&bestand=raum-p");
    const entry = st.daten && st.daten.eintraege && st.daten.eintraege[0];
    const istTarif = entry ? entry.tarif : null;
    const istCent = istTarif ? tarifPreisCent(PREISVERSION_1219, istTarif) : null;
    const ok = istTarif === "basis" && !entry.vorgemerkt && istCent === 7900;
    const abw = ok ? "" : `tarif=${istTarif} (vorgemerkt=${entry && entry.vorgemerkt ? entry.vorgemerkt.zielTarif : "null"}) statt basis (EXT-P0-01)`;
    eintrag("04-rueckgang-101-zu-100", 7900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 05: Business 200 MA / 1 SO sowie 100+100 MA / 2 SO -> 19900 ct */
  {
    const pt1 = passenderTarif(PREISVERSION_1219, { planer: 3, betriebsleiter: 1, standortPersonen: [200] });
    const pt2 = passenderTarif(PREISVERSION_1219, { planer: 3, betriebsleiter: 1, standortPersonen: [100, 100] });
    const pr = preisRechnen(PREISVERSION_1219, { tarif: pt2.tarif, planer: 3, betriebsleiter: 1, standortPersonen: [100, 100] });
    const istCent = euroZuCent(pr.gesamt);
    const ok = pt1.tarif === "pro" && pt2.tarif === "pro" && istCent === 19900;
    const abw = ok ? "" : `200/1=${pt1.tarif}, 100+100=${pt2.tarif}, preis=${istCent}ct`;
    eintrag("05-business-200-und-100+100", 19900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 5-einrichtung: EXT-P0-02b — Einrichtung 200 -> 201 MA in Business muss Enterprise empfehlen (37900 ct) */
  {
    const m = baueBetrieb({ tarif: "pro", standorteAnzahl: 1, betriebsleiter: 1, planer: 1, mitarbeiter: 198 });
    const vorgang = {
      personal: [{
        key: "row1",
        vorname: "Neu",
        nachname: "Kraft",
        rolle: "mitarbeiter",
        standort: "Standort 1",
        ausgeschlossen: false,
        eintritt: "2026-12-01",
      }],
      rollenEntwurf: {},
    };
    const ausw = preisAuswirkungBerechnen(vorgang, m, STICHTAG_MS);
    const istCent = ausw.tarifEmpfehlung ? tarifPreisCent(PREISVERSION_1219, ausw.tarifEmpfehlung) : null;
    const ok = ausw.mitarbeiter.vorher === 200 && ausw.mitarbeiter.nachher === 201 && ausw.tarifEmpfehlung === "enterprise" && istCent === 37900;
    const abw = ok ? "" : `ma=${ausw.mitarbeiter.vorher}->${ausw.mitarbeiter.nachher}, tarifEmpfehlung=${ausw.tarifEmpfehlung} statt enterprise (EXT-P0-02b)`;
    eintrag("5-einrichtung", 37900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 06: EXT-P0-02a — tarifwechsel.mjs muss standortPersonen [101, 50] auswerten (-> enterprise 37900 ct) */
  {
    const tw = twUmgebung("pro");
    const r = await tw("POST", "/api/tarifwechsel/vorschau", {
      mandantId: "mP",
      bestand: "raum-p",
      tarif: "pro",
      stichtag: STICHTAG,
      kennzahlen: { aktiveMitarbeiter: 151, standorte: 2, standortPersonen: [101, 50] },
    });
    const vorschau = r.daten && r.daten.vorschau;
    const istCent = vorschau && vorschau.zielTarif ? tarifPreisCent(PREISVERSION_1219, vorschau.zielTarif) : null;
    const ok = r.status === 200 && vorschau && vorschau.zielTarif === "enterprise" && istCent === 37900;
    const abw = ok ? "" : `zielTarif=${vorschau ? vorschau.zielTarif : "null"} statt enterprise (standortPersonen verworfen, EXT-P0-02a)`;
    eintrag("06-standortpersonen-101+50", 37900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 07: Regression 1 Planer, 3 Standorte à 45 MA -> Enterprise 37900 ct (alt 2026-12-11: 16700 ct) */
  {
    const pt = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [45, 45, 45] });
    const pr = preisRechnen(PREISVERSION_1219, { tarif: pt.tarif, planer: 1, standortPersonen: [45, 45, 45] });
    const istCent = euroZuCent(pr.gesamt);
    const ok = pt.tarif === "enterprise" && istCent === 37900 && pr.posten.every((p) => p.art !== "standort");
    const abw = ok ? "" : `tarif=${pt.tarif}, preis=${istCent}ct`;
    eintrag("07-enterprise-3x45-regression", 37900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 08: Enterprise 4 Pakete — Auto 43800 ct, Wahl Sicherheit+Industrie 50800 ct, Klinik+Industrie 45800 ct */
  {
    const auto = euroZuCent(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 1, pakete: ALLE_4 }).gesamt);
    const si = euroZuCent(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 1, pakete: ALLE_4, inklusivPakete: ["sicherheit", "industrie"] }).gesamt);
    const ki = euroZuCent(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 1, pakete: ALLE_4, inklusivPakete: ["klinik", "industrie"] }).gesamt);
    const ang = angebotRechnen({ tarif: "enterprise", preisversion: PREISVERSION_1219, planer: 1, standortPersonen: [45], pakete: ALLE_4, inklusivPakete: ["sicherheit", "industrie"] });
    const angCent = ang.ok ? euroZuCent(ang.berechnung.gesamtNetto) : null;
    const ok = auto === 43800 && si === 50800 && ki === 45800 && angCent === 50800;
    const abw = ok ? "" : `auto=${auto}ct, S+I=${si}ct, K+I=${ki}ct, angebot=${angCent}ct`;
    eintrag("08-enterprise-2-inklusivpakete", 50800, si, PREISVERSION_1219, abw, ok);
  }

  /* 09: Großkundengrenzen 501 MA / 5 SO / 16 Planer vs. 15 Planer + 1. BL frei = Standard (60400 ct) */
  {
    const m15 = baueBetrieb({ tarif: "enterprise", standorteAnzahl: 4, betriebsleiter: 1, planer: 15, mitarbeiter: 100 });
    const m16 = baueBetrieb({ tarif: "enterprise", standorteAnzahl: 4, betriebsleiter: 1, planer: 16, mitarbeiter: 100 });
    const g15 = mandantGrenzpruefung(m15, STICHTAG);
    const g16 = mandantGrenzpruefung(m16, STICHTAG);
    const pt501 = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [501] });
    const pt5so = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [10, 10, 10, 10, 10] });
    const pr15 = euroZuCent(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", betriebsleiter: 1, planer: 15, standortPersonen: [100] }).gesamt);
    const ok = !g15.schwellenUeberschritten && g16.planerUeberschritten && pt501.individuellesAngebot && pt5so.individuellesAngebot && pr15 === 60400;
    const abw = ok ? "" : `g15=${g15.schwellenUeberschritten}, g16=${g16.planerUeberschritten}, 501=${pt501.individuellesAngebot}, 5SO=${pt5so.individuellesAngebot}, pr15=${pr15}ct`;
    eintrag("09-grosskunde-501-5so-15vs16pl", 60400, pr15, PREISVERSION_1219, abw, ok);
  }

  /* 10: Jahresvorauszahlung 10 % (Basis = 85320 ct) & Upgrade 6 Restmonate auf Business (= 64800 ct) */
  {
    const jahr = jahresVorauszahlungBerechnen(79, 10);
    const upg = jahresUpgradeDifferenzBerechnen(79, 199, 6, 10);
    const jahrCent = euroZuCent(jahr.jahresNetto);
    const ok = jahrCent === 85320 && upg.differenzCent === 64800;
    const abw = ok ? "" : `jahr=${jahrCent}ct, upgrade6=${upg.differenzCent}ct`;
    eintrag("10-jahresrabatt-10pct-upgrade", 64800, upg.differenzCent, PREISVERSION_1219, abw, ok);
  }

  /* 11: Pilot 20 % vs. Jahr 10 % (nicht kumuliert, höherer gilt) + Intelligence nicht rabattfähig */
  {
    const pr = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 1,
      standortPersonen: [100],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2026-11-01" },
      intelligence: "intelligence",
      stichtag: STICHTAG,
    });
    const istCent = euroZuCent(pr.gesamt);
    // 379 * 0.8 = 303.20 + 19.00 Intelligence (nicht rabattfähig) = 322.20 €
    const ok = pr.rabatt && pr.rabatt.prozent === 20 && istCent === 32220;
    const abw = ok ? "" : `rabatt=${pr.rabatt ? pr.rabatt.prozent : 0}%, gesamt=${istCent}ct`;
    eintrag("11-pilot-20pct-nicht-kumuliert", 32220, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 12: EXT-P0-05 — Einzelvereinbarung kombinationsModus: "zusaetzlich" (7200 ct) vs "ersetzen" (9000 ct) */
  {
    const posten = [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }];
    const kZus = [
      { id: "std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-01-01", gueltigBis: null },
      { id: "ind", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "grundtarif", gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", individuell: true, kombinationsModus: "zusaetzlich" },
    ];
    const kErs = [
      { id: "std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-01-01", gueltigBis: null },
      { id: "ind", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "grundtarif", gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", individuell: true, kombinationsModus: "ersetzen" },
    ];
    const kOhneEnde = [
      { id: "std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-01-01", gueltigBis: null },
      { id: "ind", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "grundtarif", gueltigAb: "2026-01-01", gueltigBis: null, individuell: true, kombinationsModus: "zusaetzlich" },
    ];
    const rZus = euroZuCent(rabatteAufPostenAnwenden(posten, kZus, MONAT).endsummeEuro);
    const rErs = euroZuCent(rabatteAufPostenAnwenden(posten, kErs, MONAT).endsummeEuro);
    const resOhneEnde = rabatteAufPostenAnwenden(posten, kOhneEnde, MONAT);
    const failClosedOk = euroZuCent(resOhneEnde.endsummeEuro) === 8000 && Array.isArray(resOhneEnde.ungueltigeKonditionen) && resOhneEnde.ungueltigeKonditionen.length === 1;
    const ok = rZus === 7200 && rErs === 9000 && failClosedOk;
    const abw = ok ? "" : `zusaetzlich=${rZus}ct (soll 7200), ersetzen=${rErs}ct (soll 9000), failClosedOk=${failClosedOk}`;
    eintrag("12-rabatte-kombinationsmodus", 7200, rZus, PREISVERSION_1219, abw, ok);
  }

  /* 13: Aktionspaket verdrängt niemals Enterprise-Inklusivplatz */
  {
    const posten = [
      { text: "Enterprise", art: "grundtarif", betragEuro: 379 },
      { text: "Sicherheit (inkl.)", art: "paket", paketId: "sicherheit", inklusiv: true, betragEuro: 0 },
      { text: "Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
    ];
    const r = rabatteAufPostenAnwenden(posten, [
      { id: "ak1", art: "aktionspaket", status: "aktiv", paketId: "sicherheit", gueltigAb: "2026-12-01", gueltigBis: "2026-12-31" },
      { id: "ak2", art: "aktionspaket", status: "aktiv", paketId: "pflege", gueltigAb: "2026-12-01", gueltigBis: "2026-12-31" },
    ], MONAT);
    const istCent = euroZuCent(r.endsummeEuro);
    const sichPosten = r.posten.find((p) => p.paketId === "sicherheit");
    const ok = istCent === 37900 && r.aktionspaketeAktiv.every((a) => a["verdrängtInklusivplatz"] === false) && sichPosten && sichPosten.rabattEuro === 0;
    const abw = ok ? "" : `endsumme=${istCent}ct, sichRabatt=${sichPosten ? sichPosten.rabattEuro : "n/a"}`;
    eintrag("13-aktionspaket-kein-verdraengen", 37900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 14: Abgeschlossener Monat ist gegen rückwirkende Rabatte gesperrt */
  {
    const r = rabatteAufPostenAnwenden(
      [{ text: "Enterprise", art: "grundtarif", betragEuro: 379 }],
      [{ id: "r1", art: "prozentnachlass", status: "aktiv", prozent: 50, anwendungsbereich: "gesamt", gueltigAb: "2026-01-01", gueltigBis: null }],
      MONAT,
      { rechnungAbgeschlossen: true },
    );
    const istCent = euroZuCent(r.endsummeEuro);
    const ok = r.rueckwirkendGesperrt === true && istCent === 37900;
    const abw = ok ? "" : `gesperrt=${r.rueckwirkendGesperrt}, endsumme=${istCent}ct`;
    eintrag("14-rabatte-monat-gesperrt", 37900, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 15: Rechnungsausgang (Schema, P-4 keine Doppelberechnung Klinik+Pflege, Unveränderlichkeit) */
  {
    const m = baueBetrieb({ tarif: "enterprise", standorteAnzahl: 4, betriebsleiter: 1, planer: 1, pakete: ALLE_4, inklusivPakete: ["sicherheit", "industrie"] });
    const gueltig = {
      nummer: "202612-VALID01",
      monat: MONAT,
      mandantId: m.id,
      positionen: [
        { text: "Grundgebühr Enterprise", betrag: "379,00 €" },
        { text: "Branchenpaket Sicherheit", paketId: "sicherheit", frei: true },
        { text: "Branchenpaket Industrie", paketId: "industrie", frei: true },
        { text: "Branchenpaket Klinik", paketId: "klinik", einzel: "129,00 €", betrag: "129,00 €" },
      ],
      netto: 508,
      steuersatz: 19,
      steuer: 96.52,
      brutto: 604.52,
    };
    const doppelt = {
      ...gueltig,
      nummer: "202612-DOPPEL01",
      positionen: [...gueltig.positionen, { text: "Branchenpaket Pflege", paketId: "pflege", einzel: "39,00 €", betrag: "39,00 €" }],
      netto: 547,
      steuer: 103.93,
      brutto: 650.93,
    };
    const opts = { heute: STICHTAG, jetzt: "2026-12-15T10:00:00.000Z", mandanten: [m], betreiber };
    const rOk = rechnungenPruefen([gueltig], [], opts);
    const rDop = rechnungenPruefen([doppelt], [], opts);
    const rMut = rechnungenPruefen([{ ...gueltig, netto: 1, steuer: 0.19, brutto: 1.19 }], rOk.rechnungen || [], opts);
    const okGueltig = !rOk.fehler && Array.isArray(rOk.rechnungen) && rOk.rechnungen.length === 1;
    const istCent = okGueltig ? euroZuCent(rOk.rechnungen[0].netto) : null;
    const ok = okGueltig && rDop.fehler && rDop.fehler.code === RECHNUNG_CODE.PAKET && rMut.fehler && rMut.fehler.code === RECHNUNG_CODE.UNVERAENDERLICH;
    const abw = ok ? "" : `ok=${okGueltig} (${rOk.fehler && rOk.fehler.code}), doppelt=${rDop.fehler && rDop.fehler.code}, mut=${rMut.fehler && rMut.fehler.code}`;
    eintrag("15-rechnungsausgang-p4-unveraend", 50800, istCent, PREISVERSION_1219, abw, ok);
  }

  /* 16: Historie 2026-11-24 unverändert (Basis 89 € + 1 SO à 20 MA = 29 € -> 11800 ct) */
  {
    const hashIst = sha256(PREISVERSIONEN[ALTE_PREISVERSION]);
    const pr = preisRechnen(ALTE_PREISVERSION, { tarif: "basis", planer: 1, standortPersonen: [30, 20] });
    const istCent = euroZuCent(pr.gesamt);
    const ok = hashIst === HIST_SHA256[ALTE_PREISVERSION] && istCent === 11800;
    const abw = ok ? "" : `hashMatch=${hashIst === HIST_SHA256[ALTE_PREISVERSION]}, preis=${istCent}ct`;
    eintrag("16-historie-2026-11-24", 11800, istCent, ALTE_PREISVERSION, abw, ok);
  }

  /* 17: Historie 2026-12-03 & 2026-12-11 unverändert (2026-12-11: 69+49+49 = 16700 ct, 15 % Jahr) */
  {
    const h03 = sha256(PREISVERSIONEN[PREISVERSION_1203]) === HIST_SHA256[PREISVERSION_1203];
    const h11 = sha256(PREISVERSIONEN[PREISVERSION_1211]) === HIST_SHA256[PREISVERSION_1211];
    const pr11 = preisRechnen(PREISVERSION_1211, { tarif: "basis", planer: 1, standortPersonen: [45, 45, 45] });
    const istCent = euroZuCent(pr11.gesamt);
    const j11 = PREISVERSIONEN[PREISVERSION_1211].rabatte.jahresvorauszahlungProzent;
    const j03 = PREISVERSIONEN[PREISVERSION_1203].rabatte.jahresvorauszahlungProzent;
    const ok = h03 && h11 && istCent === 16700 && j11 === 15 && j03 === 10;
    const abw = ok ? "" : `h03=${h03}, h11=${h11}, pr11=${istCent}ct, j03=${j03}%, j11=${j11}%`;
    eintrag("17-historie-12-03-und-12-11", 16700, istCent, `${PREISVERSION_1203}/${PREISVERSION_1211}`, abw, ok);
  }

  /* 18: End-to-End fachlogik (preis + baueRechnung + rechnungPDF + rechnungHTML + datevCSV) */
  {
    const m = baueBetrieb({
      tarif: "enterprise",
      standorteAnzahl: 4,
      betriebsleiter: 1,
      planer: 1,
      pakete: ALLE_4,
      inklusivPakete: ["sicherheit", "industrie"],
      mitDienst: true,
    });
    const rg = baueRechnung(dbMit(m), m, MONAT);
    const pdfBuf = rechnungPDF(rg);
    const pdfText = Buffer.from(pdfBuf).toString("latin1");
    const html = rechnungHTML(rg);
    const csv = datevCSV(m, MONAT, { mitPlan: true });
    const istCent = euroZuCent(rg.netto);
    const pdfOk = pdfText.startsWith("%PDF-") && pdfText.includes("508,00");
    const htmlOk = html.includes("508,00");
    const csvOk = csv.startsWith("\uFEFFPersonalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
    const ok = istCent === 50800 && pdfOk && htmlOk && csvOk;
    const abw = ok ? "" : `netto=${istCent}ct, pdf=${pdfOk}, html=${htmlOk}, datev=${csvOk}`;
    eintrag("18-pdf-html-datev-paritaet", 50800, istCent, AKTUELLE_PREISVERSION, abw, ok);
  }

  const gruen = ergebnisse.filter((x) => x.status === "GRUEN").length;
  const rot = ergebnisse.filter((x) => x.status === "ROT").length;
  return { ergebnisse, gruen, rot };
}

const args = parseArgs(process.argv.slice(2));
const { ergebnisse, gruen, rot } = await lauf();
const ausgabe = args.json
  ? JSON.stringify({ basis: AKTUELLE_PREISVERSION, gesamt: ergebnisse.length, gruen, rot, faelle: ergebnisse }, null, 2)
  : `${mdTabelle(ergebnisse)}\n\nZusammenfassung: ${gruen}/${ergebnisse.length} GRUEN, ${rot} ROT (Basis ${AKTUELLE_PREISVERSION}).`;

if (args.out) writeFileSync(args.out, `${ausgabe}\n`, "utf8");
console.log(ausgabe);
process.exit(args.bericht || rot === 0 ? 0 : 1);
