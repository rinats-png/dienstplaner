/* ==========================================================================
   W32-S7 — 20 UNTERNEHMENSGRÖSSEN (7.390 MA) × 100 PROFILE: RBAC,
   MANDANTENTRENNUNG & EXPORT-SKALIERUNG (PDF, DATEV, CSV, XLSX, ZIP, CWE-1236)

   Exakte § 8 Größenverteilung (20 Räume, je 1 Betrieb, Summe = 7.390 MA):
     12, 18, 24, 32, 40, 50, 51, 68, 85, 110,
     150, 151, 200, 250, 350, 499, 650, 900, 1250, 2500

   100 Nutzerprofile = 20 Räume × 5 Rollen
     (leitung, planer, subplaner, mitarbeiter, betriebsrat).

   Ausschließlich synthetische Testdaten (0 echte Konten, 0 VPS-Zugriff).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { inflateRawSync } from "node:zlib";

import { csvText, csvFeld } from "../src/csvfeld.js";
import {
  datevSaetze,
  datevCSV,
  vollExport,
  tabelleCSV,
  pdfText as fachPdfText,
} from "../src/lib/fachlogik.js";
import { lohnLayoutDatei, lohnDateiPruefung } from "../src/lib/lohn-layouts.js";
import { zeitkontenZeilen, zeitkontenCSV } from "../src/lib/zeitkonten.js";
import { angebotPDF, pdfText as angebotPdfText } from "../server/lib/angebot-pdf.mjs";
import {
  exportErzeugen,
  csvFormelNeutralisieren,
  zipArchivErstellen,
  DATEV_HINWEIS,
} from "../server/lib/abrechnung/betreiber-kpi-export.mjs";
import { objektberichtDaten, objektberichtCsv, OBJEKTBERICHT_GRENZEN } from "../server/lib/modul-objektbericht.mjs";
import { csvZelleSicher as kiCsvZelleSicher } from "../server/funktionen/ki-kosten.mjs";
import {
  csvZelleSicher as googleCsvZelleSicher,
  googleImportAlsCsvExport,
} from "../server/lib/intelligence/monitoring/google-abgleich.mjs";
import { erzeugeKiLoeschkontrolle, LOESCH_PRAEFIX_LOG } from "../server/lib/ki-loeschkontrolle.mjs";
import { EXPORT_GEHEIMNISSE } from "../server/lib/sicherungen.mjs";
import { DOWNLOAD_MAX_BYTES } from "../server/funktionen/abrechnung.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const WIRT = "127.0.0.1:3000";
const GROESSEN = Object.freeze([
  12, 18, 24, 32, 40, 50, 51, 68, 85, 110,
  150, 151, 200, 250, 350, 499, 650, 900, 1250, 2500,
]);
const SOLL_GESAMT_MA = 7390;
const ROLLEN = Object.freeze(["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]);
const TAG_PLAN = "2026-12-20";
const TAG_ERF = "2026-12-15";

const marke = (cid, feld) => `S7M-${cid}-${feld}`;

function baueRaumBetrieb(idx, groesse) {
  const raum = `w32s7-r${String(idx).padStart(2, "0")}`;
  const cid = `s7c-${String(idx).padStart(2, "0")}`;
  const einheiten = [
    { id: "e0", name: marke(cid, "E0"), standortId: "s0" },
    { id: "e1", name: marke(cid, "E1"), standortId: "s1" },
    { id: "pool0", name: marke(cid, "POOL"), standortId: "s0", pool: true },
  ];
  const standorte = [
    { id: "s0", name: marke(cid, "S0"), bundesland: "BE" },
    { id: "s1", name: marke(cid, "S1"), bundesland: "BY" },
  ];
  const profile = ROLLEN.map((rolle, rIdx) => {
    const id = `u-${cid}-${rolle}`;
    return {
      id,
      personalnummer: String(10000 + idx * 100 + rIdx),
      vorname: `V${idx}_${rIdx}`,
      nachname: marke(cid, `N_${rolle}`),
      rolle,
      bereich: "e0",
      status: "aktiv",
      eintritt: "2024-01-01",
      wochenstunden: 40,
      email: `${id}@beispiel.invalid`,
      telefon: `030-${100000 + idx * 10 + rIdx}`,
      iban: `DE02${String(100000000000000000n + BigInt(idx * 100 + rIdx))}`,
      steuerId: `12345678${String(idx).padStart(2, "0")}${rIdx}`,
      sozialversicherung: marke(cid, `SV_${rolle}`),
      geburtsdatum: "1990-05-01",
      notiz: marke(cid, `NOTIZ_${rolle}`),
      kalenderGeheim: `SECRET-KAL-${cid}-${rolle}`,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e0" }],
    };
  });
  const restAnzahl = groesse - ROLLEN.length;
  const beschaeftigte = Array.from({ length: restAnzahl }, (_, wIdx) => {
    const id = `w-${cid}-${String(wIdx).padStart(4, "0")}`;
    const istPool = wIdx === restAnzahl - 1;
    const istE1 = !istPool && wIdx >= Math.floor(restAnzahl / 2);
    const einheitId = istPool ? "pool0" : istE1 ? "e1" : "e0";
    return {
      id,
      personalnummer: String(20000 + idx * 10000 + wIdx),
      vorname: `W${wIdx}`,
      nachname: wIdx === 0 ? marke(cid, "WN_0") : `N_${wIdx}`,
      rolle: "mitarbeiter",
      bereich: einheitId,
      springer: istPool,
      status: "aktiv",
      eintritt: "2024-01-01",
      wochenstunden: 38.5,
      ...(wIdx < 3 ? {
        email: `${id}@beispiel.invalid`,
        iban: `DE89${String(200000000000000000n + BigInt(idx * 100 + wIdx))}`,
        sozialversicherung: marke(cid, `WSV_${wIdx}`),
        notiz: marke(cid, `WNOTIZ_${wIdx}`),
        kalenderGeheim: `SECRET-KAL-${cid}-w${wIdx}`,
      } : {}),
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId }],
    };
  });
  const firstE1 = beschaeftigte.find((p) => p.bereich === "e1");
  const firstPool = beschaeftigte.find((p) => p.bereich === "pool0");
  const firstE0 = beschaeftigte.find((p) => p.bereich === "e0");
  const mandant = {
    id: cid,
    raum,
    name: marke(cid, "BETRIEB"),
    status: "aktiv",
    tarif: "pro",
    branche: "sicherheit",
    bundesland: "BE",
    einheiten,
    standorte,
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
    ],
    objekte: [
      {
        id: `obj-${cid}`,
        name: marke(cid, "OBJ"),
        posten: [{ id: `po-${cid}`, name: "Pforte", soll: { F: 3 }, qualifikationen: [] }],
      },
    ],
    personen: [...profile, ...beschaeftigte],
    abweichungen: {
      [`${firstE0.id}|${TAG_PLAN}`]: "F",
      [`${firstE1.id}|${TAG_PLAN}`]: "F",
    },
    erfassung: {
      [`u-${cid}-mitarbeiter|${TAG_ERF}`]: { start: "06:00", ende: "14:00", notiz: marke(cid, "ERF_MA") },
      [`${firstE1.id}|${TAG_ERF}`]: { start: "06:00", ende: "14:00", notiz: marke(cid, "ERF_E1") },
    },
    einstempeln: {},
    anfragen: [
      { id: `anq-${cid}`, typ: "urlaub", status: "offen", personId: firstE1.id, von: "2026-12-22", bis: "2026-12-24", text: marke(cid, "ANQ") },
    ],
    wuensche: [{ id: `wu-${cid}`, personId: firstE1.id, datum: "2026-12-27", art: "frei", text: marke(cid, "WUNSCH") }],
    abwesenheiten: [{ id: `ab-${cid}`, personId: firstE1.id, art: "krank", von: "2026-12-18", bis: "2026-12-19", notiz: marke(cid, "KRANK") }],
    krankmeldungen: [{ id: `km-${cid}`, personId: firstE1.id, von: "2026-12-18", bis: "2026-12-19", notiz: marke(cid, "KM_NOTIZ"), status: "offen" }],
    urlaubskonten: { [firstE1.id]: { rest: 20, vermerk: marke(cid, "UK") } },
    dienstbuch: [
      { id: `db0-${cid}`, datum: TAG_ERF, einheitId: "e0", text: marke(cid, "DB_E0") },
      { id: `db1-${cid}`, datum: TAG_ERF, einheitId: "e1", text: marke(cid, "DB_E1") },
    ],
    uebergaben: [
      { id: `ue0-${cid}`, datum: TAG_ERF, einheitId: "e0", text: marke(cid, "UE_E0") },
      { id: `ue1-${cid}`, datum: TAG_ERF, einheitId: "e1", text: marke(cid, "UE_E1") },
    ],
    wachbuch: {
      [`wb0-${cid}`]: { id: `wb0-${cid}`, einheitId: "e0", vonId: `u-${cid}-mitarbeiter`, text: marke(cid, "WB_E0") },
      [`wb1-${cid}`]: { id: `wb1-${cid}`, einheitId: "e1", vonId: firstE1.id, text: marke(cid, "WB_E1") },
    },
    notizen: {
      [`tag|${TAG_ERF}`]: [
        { id: `nt0-${cid}`, einheitId: "e0", text: marke(cid, "NOTIZ_E0") },
        { id: `nt1-${cid}`, einheitId: "e1", text: marke(cid, "NOTIZ_E1") },
      ],
    },
    protokoll: [{ zeit: "2026-12-15T10:00:00.000Z", art: "test", text: marke(cid, "PROT") }],
  };
  return { idx, raum, cid, groesse, mandant, firstE0Id: firstE0.id, firstE1Id: firstE1.id, firstPoolId: firstPool.id };
}

function parseCsvZellen(csv, trenner = ";") {
  const s = String(csv).replace(/^\uFEFF/, "");
  const zellen = [];
  let akt = "";
  let inAnf = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inAnf) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          akt += '"';
          i++;
        } else {
          inAnf = false;
        }
      } else {
        akt += c;
      }
    } else if (c === '"' && akt === "") {
      inAnf = true;
    } else if (c === trenner) {
      zellen.push(akt);
      akt = "";
    } else if (c === "\r" && s[i + 1] === "\n") {
      zellen.push(akt);
      akt = "";
      i++;
    } else if (c === "\n") {
      zellen.push(akt);
      akt = "";
    } else {
      akt += c;
    }
  }
  if (akt !== "") zellen.push(akt);
  return zellen;
}

function zipEintraegeLesen(buf) {
  const b = Buffer.from(buf);
  let eocdOff = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  expect(eocdOff).toBeGreaterThanOrEqual(0);
  const anzahl = b.readUInt16LE(eocdOff + 10);
  let cdOff = b.readUInt32LE(eocdOff + 16);
  const eintraege = new Map();
  for (let i = 0; i < anzahl; i++) {
    expect(b.readUInt32LE(cdOff)).toBe(0x02014b50);
    const methode = b.readUInt16LE(cdOff + 10);
    const compLen = b.readUInt32LE(cdOff + 20);
    const nameLen = b.readUInt16LE(cdOff + 28);
    const extraLen = b.readUInt16LE(cdOff + 30);
    const commentLen = b.readUInt16LE(cdOff + 32);
    const lfhOff = b.readUInt32LE(cdOff + 42);
    const name = b.subarray(cdOff + 46, cdOff + 46 + nameLen).toString("utf8");
    expect(b.readUInt32LE(lfhOff)).toBe(0x04034b50);
    const lfhNameLen = b.readUInt16LE(lfhOff + 26);
    const lfhExtraLen = b.readUInt16LE(lfhOff + 28);
    const dataOff = lfhOff + 30 + lfhNameLen + lfhExtraLen;
    const raw = b.subarray(dataOff, dataOff + compLen);
    eintraege.set(name, methode === 8 ? inflateRawSync(raw) : raw);
    cdOff += 46 + nameLen + extraLen + commentLen;
  }
  return eintraege;
}

let wurzel, zustand, store, B, K, sitzungAnlegen, datenHandler;
let nr = 0;
const raeume = [];
const sitzungen = new Map();

async function call(handler, pfad, { methode = "GET", rumpf, token, headers = {} } = {}) {
  nr += 1;
  const h = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.177.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...headers,
  };
  if (methode !== "GET" && rumpf !== undefined) h["content-type"] = "application/json";
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: h,
    ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, text, json, headers: res.headers };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32s7-daten-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w32s7-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w32-s7-exports-rbac-0123456789abcdef";
  delete process.env.CENTRIC_QA_MODUS;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;

  for (let i = 0; i < GROESSEN.length; i++) {
    const eintrag = baueRaumBetrieb(i, GROESSEN[i]);
    raeume.push(eintrag);
    await B.bestandSchreiben(
      store,
      eintrag.raum,
      { version: 9, stand: 1, session: null, mandanten: [eintrag.mandant] },
      { durch: "W32-S7-Setup" },
    );
    for (const rolle of ROLLEN) {
      const personId = `u-${eintrag.cid}-${rolle}`;
      const ks = `s7-${eintrag.cid}-${rolle}`;
      await K.kontoSchreiben(store, ks, {
        bestand: eintrag.raum,
        name: `Synth ${eintrag.cid} ${rolle}`,
        rolle,
        person: personId,
        betrieb: 0,
        mandantId: eintrag.cid,
        angelegt: "2026-12-01T00:00:00.000Z",
      });
      const s = await sitzungAnlegen({
        bestand: eintrag.raum,
        name: `Synth ${eintrag.cid} ${rolle}`,
        rolle,
        person: personId,
        betrieb: 0,
        mandantId: eintrag.cid,
        einheit: rolle === "subplaner" ? "e0" : null,
        konto: ks,
        zweifaktor: true,
      }, 12 * 3600 * 1000);
      sitzungen.set(`${eintrag.cid}:${rolle}`, { ...s, ...eintrag, rolle, personId });
    }
  }
}, 120000);

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("1. 20 Räume / exakt 7.390 MA / 100 Profile — Tenant-Isolation & RBAC-Grenzen", () => {
  it("erzeugt exakt die 20 § 8 Unternehmensgrößen (Summe = 7.390 MA) und 100 aktive Profile", async () => {
    expect(GROESSEN).toHaveLength(20);
    expect(GROESSEN.reduce((a, b) => a + b, 0)).toBe(SOLL_GESAMT_MA);
    expect(raeume).toHaveLength(20);
    expect(sitzungen.size).toBe(100);

    let summeMa = 0;
    let summeProfile = 0;
    for (let i = 0; i < raeume.length; i++) {
      const r = raeume[i];
      const g = await B.bestandLesenStreng(store, r.raum);
      expect(g.bestand.mandanten).toHaveLength(1);
      expect(g.bestand.mandanten[0].personen).toHaveLength(GROESSEN[i]);
      summeMa += g.bestand.mandanten[0].personen.length;
      summeProfile += g.bestand.mandanten[0].personen.filter((p) => p.id.startsWith("u-")).length;
    }
    expect(summeMa).toBe(SOLL_GESAMT_MA);
    expect(summeProfile).toBe(100);
  }, 60000);

  it("100 Profile × Cross-Tenant-READ: jedes Profil erhält ausschließlich den eigenen Raum & Betrieb", async () => {
    for (const r of raeume) {
      const fremd = raeume[(r.idx + 7) % raeume.length];
      for (const rolle of ROLLEN) {
        const s = sitzungen.get(`${r.cid}:${rolle}`);
        const res = await call(
          datenHandler,
          `/api/bestand?mandantId=${fremd.cid}&betrieb=0&bestand=${fremd.raum}`,
          { token: s.token },
        );
        expect(res.status, `r${r.idx}:${rolle}`).toBe(200);
        expect(res.json.bestand.mandanten, `r${r.idx}:${rolle}`).toHaveLength(1);
        expect(res.json.bestand.mandanten[0].id, `r${r.idx}:${rolle}`).toBe(r.cid);
        expect(res.json.bestand.mandanten[0].personen, `r${r.idx}:${rolle}`).toHaveLength(r.groesse);
        expect(res.text, `r${r.idx}:${rolle}`).not.toContain(`S7M-${fremd.cid}-`);
      }
    }
  }, 120000);

  it("20 Räume × Cross-Tenant-WRITE & unauthentifizierte/gefälschte Anfragen werden abgewiesen", async () => {
    const anon = await call(datenHandler, "/api/bestand");
    expect(anon.status).toBe(401);
    const badTok = await call(datenHandler, "/api/bestand", { token: "ungueltiges-token-w32s7" });
    expect(badTok.status).toBe(401);

    for (const r of raeume) {
      const fremd = raeume[(r.idx + 1) % raeume.length];
      const lt = sitzungen.get(`${r.cid}:leitung`);
      const vorFremd = (await B.bestandLesenStreng(store, fremd.raum)).bestand.mandanten[0].name;
      const getOwn = await call(datenHandler, "/api/bestand", { token: lt.token });
      expect(getOwn.status).toBe(200);

      const put = await call(datenHandler, "/api/bestand", {
        methode: "PUT",
        token: lt.token,
        rumpf: {
          etag: getOwn.json.etag,
          bestand: { version: 9, stand: 1, mandanten: [{ id: fremd.cid, name: "GEKAPERT" }] },
        },
      });
      expect(put.status, `r${r.idx}`).toBe(403);
      const nachFremd = (await B.bestandLesenStreng(store, fremd.raum)).bestand.mandanten[0].name;
      expect(nachFremd, `r${r.idx}`).toBe(vorFremd);
    }
  }, 120000);

  it("RBAC über alle 20 Räume (100 Profile): 0 Privilegieneskalation, 0 PII-Leckage bei betriebsrat/subplaner/mitarbeiter/planer", async () => {
    for (const r of raeume) {
      const fremd = raeume[(r.idx + 3) % raeume.length];

      // betriebsrat: read-only, keine Einzeldaten/PII, keine Vollausgabe, kein Objektbericht
      const br = sitzungen.get(`${r.cid}:betriebsrat`);
      const brGet = await call(datenHandler, "/api/bestand", { token: br.token });
      expect(brGet.status).toBe(200);
      const brM = brGet.json.bestand.mandanten[0];
      expect(Object.keys(brM.erfassung || {})).toHaveLength(0);
      expect(Object.keys(brM.urlaubskonten || {})).toHaveLength(0);
      expect(brM.krankmeldungen || []).toHaveLength(0);
      expect(brM.dienstbuch || []).toHaveLength(0);
      expect(brM.uebergaben || []).toHaveLength(0);
      expect(Object.keys(brM.wachbuch || {})).toHaveLength(0);
      expect(brGet.text).not.toContain("DE89");
      expect(brGet.text).not.toContain("WSV_");
      expect(brGet.text).not.toContain("KM_NOTIZ");
      expect(brGet.text).not.toContain("ERF_E1");
      expect((await call(datenHandler, "/api/bestand", {
        methode: "PUT",
        token: br.token,
        rumpf: { etag: brGet.json.etag, bestand: { ...brGet.json.bestand, mandanten: [{ ...brM, name: "BR-WRITE" }] } },
      })).status).toBe(403);
      expect((await call(datenHandler, "/api/vollausgabe", { token: br.token })).status).toBe(403);
      expect((await call(datenHandler, `/api/objektbericht?objekt=obj-${r.cid}&von=${TAG_ERF}&bis=${TAG_ERF}&format=csv`, { token: br.token })).status).toBe(403);

      // subplaner: strikt auf e0 begrenzt
      const sv = sitzungen.get(`${r.cid}:subplaner`);
      const svGet = await call(datenHandler, "/api/bestand", { token: sv.token });
      expect(svGet.status).toBe(200);
      const svM = svGet.json.bestand.mandanten[0];
      const pE1 = svM.personen.find((p) => p.id === r.firstE1Id);
      const pPool = svM.personen.find((p) => p.id === r.firstPoolId);
      expect(pE1.sichtbereich).toBe("fremd");
      expect(pE1.email).toBeUndefined();
      expect(pE1.iban).toBeUndefined();
      expect(pPool.sichtbereich).toBe("pool");
      expect(svGet.text).not.toContain("DB_E1");
      expect(svGet.text).not.toContain("UE_E1");
      expect(svGet.text).not.toContain("WB_E1");
      expect(svGet.text).not.toContain("NOTIZ_E1");
      expect(svGet.text).not.toContain("ERF_E1");
      expect((await call(datenHandler, "/api/bestand", {
        methode: "PUT",
        token: sv.token,
        rumpf: {
          etag: svGet.json.etag,
          bestand: {
            ...svGet.json.bestand,
            mandanten: [{ ...svM, abweichungen: { ...svM.abweichungen, [`${r.firstE1Id}|2026-12-21`]: "F" } }],
          },
        },
      })).status).toBe(403);

      // mitarbeiter: keine Fremdauskunft, keine Vollausgabe, kein Objektbericht, keine Selbstbeförderung
      const ma = sitzungen.get(`${r.cid}:mitarbeiter`);
      expect((await call(datenHandler, `/api/auskunft?person=${r.firstE1Id}`, { token: ma.token })).status).toBe(403);
      expect((await call(datenHandler, "/api/vollausgabe", { token: ma.token })).status).toBe(403);
      expect((await call(datenHandler, `/api/objektbericht?objekt=obj-${r.cid}&von=${TAG_ERF}&bis=${TAG_ERF}&format=csv`, { token: ma.token })).status).toBe(403);
      const maGet = await call(datenHandler, "/api/bestand", { token: ma.token });
      const maM = maGet.json.bestand.mandanten[0];
      const maPut = await call(datenHandler, "/api/bestand", {
        methode: "PUT",
        token: ma.token,
        rumpf: {
          etag: maGet.json.etag,
          bestand: {
            ...maGet.json.bestand,
            mandanten: [{
              ...maM,
              personen: maM.personen.map((p) => (p.id === ma.personId ? { ...p, rolle: "leitung" } : p)),
            }],
          },
        },
      });
      expect([200, 403], `r${r.idx}:ma`).toContain(maPut.status);
      const maNach = (await B.bestandLesenStreng(store, r.raum)).bestand.mandanten[0].personen.find((p) => p.id === ma.personId);
      expect(maNach.rolle, `r${r.idx}:ma-rolle`).toBe("mitarbeiter");

      // planer: keine Vollausgabe, keine Fremdauskunft, keine Selbstbeförderung
      const pl = sitzungen.get(`${r.cid}:planer`);
      expect((await call(datenHandler, "/api/vollausgabe", { token: pl.token })).status).toBe(403);
      expect((await call(datenHandler, `/api/auskunft?person=${r.firstE1Id}`, { token: pl.token })).status).toBe(403);
      const plGet = await call(datenHandler, "/api/bestand", { token: pl.token });
      const plM = plGet.json.bestand.mandanten[0];
      expect((await call(datenHandler, "/api/bestand", {
        methode: "PUT",
        token: pl.token,
        rumpf: {
          etag: plGet.json.etag,
          bestand: {
            ...plGet.json.bestand,
            mandanten: [{
              ...plM,
              personen: plM.personen.map((p) => (p.id === pl.personId ? { ...p, rolle: "leitung" } : p)),
            }],
          },
        },
      })).status).toBe(403);
      const plNach = (await B.bestandLesenStreng(store, r.raum)).bestand.mandanten[0].personen.find((p) => p.id === pl.personId);
      expect(plNach.rolle, `r${r.idx}:pl-rolle`).toBe("planer");

      // leitung: keine Fremdraum-Auskunft, keine Betreiber-Zugänge, Vollausgabe ohne Geheimnisse & ohne Fremdmandant
      const lt = sitzungen.get(`${r.cid}:leitung`);
      expect((await call(datenHandler, `/api/auskunft?person=u-${fremd.cid}-leitung`, { token: lt.token })).status).toBe(404);
      expect((await call(datenHandler, "/api/zugaenge", {
        methode: "POST",
        token: lt.token,
        rumpf: { bestand: r.raum, eintraege: [{ rolle: "mitarbeiter", personId: r.firstE0Id }] },
      })).status).toBe(403);
      const { qs: vaQs } = await vollausgabeFreigabeEinrichten(store, { raum: r.raum, mandantId: r.cid });
      const va = await call(datenHandler, `/api/vollausgabe?${vaQs}`, { token: lt.token });
      expect(va.status).toBe(200);
      expect(va.json.mandantId).toBe(r.cid);
      expect(va.json.bestand.mandanten).toHaveLength(1);
      expect(va.json.bestand.mandanten[0].personen).toHaveLength(r.groesse);
      expect(va.text).not.toContain("SECRET-KAL-");
      expect(va.text).not.toContain(`S7M-${fremd.cid}-`);
      for (const p of va.json.bestand.mandanten[0].personen) {
        for (const g of EXPORT_GEHEIMNISSE) expect(p[g]).toBeUndefined();
      }
    }
  }, 120000);
});

describe("2. Exporte bei 2.500 MA — Skalierung, Limits, Vollständigkeit & CWE-1236", () => {
  function baueBetrieb2500({ mitPersonalnummer = true, mitErfassungTage = 10 } = {}) {
    const personen = Array.from({ length: 2500 }, (_, i) => ({
      id: `p-${String(i).padStart(4, "0")}`,
      personalnummer: mitPersonalnummer ? String(10000 + i) : "",
      vorname: i === 0 ? "Jo\u0308rg" : `V${i}`,
      nachname: i === 0 ? "=CMD|' /C calc'!A0" : (i === 1 ? "Mu\u0308ller" : `N${i}`),
      rolle: i === 0 ? "leitung" : "mitarbeiter",
      status: "aktiv",
      bereich: `e-${i % 10}`,
      eintritt: "2024-01-01",
      wochenstunden: 40,
      stundenuebertrag: 5,
      urlaubsanspruch: 30,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: `e-${i % 10}` }],
      qualifikationen: ["q1"],
    }));
    const abweichungen = {};
    const erfassung = {};
    for (let i = 0; i < 2500; i++) {
      const id = `p-${String(i).padStart(4, "0")}`;
      abweichungen[`${id}|2026-12-25`] = "N";
      for (let d = 1; d <= mitErfassungTage; d++) {
        erfassung[`${id}|2026-12-${String(d).padStart(2, "0")}`] = {
          start: "22:00",
          ende: "06:00",
          pause: 0,
          stunden: 8,
          bestaetigt: true,
        };
      }
    }
    return {
      id: "m-2500",
      name: "Großbetrieb 2500",
      bundesland: "BE",
      kontobeginn: "2026-12-01",
      standorte: [{ id: "s0", name: "HQ", bundesland: "BE" }],
      einheiten: Array.from({ length: 10 }, (_, k) => ({ id: `e-${k}`, name: `Einheit ${k}`, standortId: "s0" })),
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
        { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 0 },
      ],
      qualifikationen: [{ id: "q1", name: "Basis" }],
      zyklus: { wochen: 1, tage: ["F", "-", "-", "-", "-", "-", "-"] },
      anker: "2026-01-05",
      personen,
      abweichungen,
      abwesenheiten: Array.from({ length: 2500 }, (_, i) => ({
        id: `ab-${i}`, personId: `p-${String(i).padStart(4, "0")}`, art: "urlaub", von: "2026-12-01", bis: "2026-12-02",
      })),
      erfassung,
      einstempeln: {},
      anfragen: Array.from({ length: 2500 }, (_, i) => ({
        id: `an-${i}`, personId: `p-${String(i).padStart(4, "0")}`, typ: "urlaub", status: "offen", von: "2026-12-01", bis: "2026-12-02", erstellt: "2026-11-01",
      })),
      protokoll: [],
      lohnarten: {
        nacht: { nr: "1400", text: "Nacht" },
        sonntag: { nr: "1410", text: "Sonntag" },
        feiertag: { nr: "1420", text: "Feiertag" },
        samstag: { nr: "1430", text: "Samstag" },
        mehrarbeit: { nr: "1200", text: "Mehrarbeit" },
        bereitschaft: { nr: "1500", text: "Bereitschaft" },
        ruf: { nr: "1510", text: "Ruf" },
      },
    };
  }

  it("DATEV/Lohn-Layouts (standard/ansi/punkt/breit), lohnDateiPruefung (ohne O(N*S)), Zeitkonten & vollExport bei 2.500 MA", () => {
    const m = baueBetrieb2500({ mitPersonalnummer: true, mitErfassungTage: 10 });
    const saetze = datevSaetze(m, "2026-12");
    // 3 Lohnarten × 2.500 MA: 1400 Nacht (14 h), 1410 Sonntag (2 h am 06.12.), 1420 Feiertag (8 h am 25.12.)
    expect(saetze).toHaveLength(7500);

    for (const id of ["standard", "ansi", "punkt", "breit"]) {
      const d = lohnLayoutDatei(m, "2026-12", id);
      expect(d.zeilen, id).toBe(7500);
      const bytes = d.bytes ? d.bytes.byteLength : Buffer.byteLength(d.text, "utf8");
      expect(bytes, id).toBeLessThan(DOWNLOAD_MAX_BYTES);
      expect(d.text, id).not.toMatch(/NaN|Infinity|undefined/);
      expect(d.text, id).toContain("Müller");
      expect(d.text, id).toContain("Jörg");
      expect(d.text, id).not.toContain("u\u0308");
      expect(d.text, id).toContain("'=CMD|' /C calc'!A0");
      if (id === "ansi") {
        expect(d.bytes[0]).not.toBe(0xef);
        expect(d.ersetzt).toEqual([]);
      } else {
        expect(d.text.startsWith("\uFEFF"), id).toBe(true);
      }
    }

    const mNoPn = baueBetrieb2500({ mitPersonalnummer: false, mitErfassungTage: 1 });
    const tPr = performance.now();
    const pr = lohnDateiPruefung(mNoPn, "2026-12", "standard");
    const prMs = performance.now() - tPr;
    expect(pr.befunde.some((b) => b.code === "ohne-personalnummer" && b.text.includes("2500 Personen"))).toBe(true);
    expect(prMs).toBeLessThan(5000);

    const sitzL = { rolle: "leitung", person: { id: "p-0000", rolle: "leitung", bereich: "ALLE" }, mandant: m };
    const zk = zeitkontenZeilen(sitzL, m, "2026-12");
    expect(zk).toHaveLength(2500);
    const zkCsv = zeitkontenCSV(zk, "2026-12", 40);
    expect(zkCsv.startsWith("\uFEFF")).toBe(true);
    expect(Buffer.byteLength(zkCsv, "utf8")).toBeLessThan(DOWNLOAD_MAX_BYTES);
    expect(zkCsv).toContain("'=CMD|' /C calc'!A0");

    // vollExport bei 2.500 MA + 25.000 Erfassungen + doppelter ID (erstes Objekt gewinnt, wie .find())
    const mDup = {
      ...m,
      personen: [
        { ...m.personen[0], nachname: "ERSTE-PERSON" },
        ...m.personen.slice(1),
        { ...m.personen[0], nachname: "ZWEITE-PERSON" },
      ],
    };
    const tVe = performance.now();
    const ve = vollExport(mDup);
    const veMs = performance.now() - tVe;
    expect(ve.personen).toHaveLength(2501);
    expect(ve.erfassung).toHaveLength(25000);
    expect(ve.abwesenheiten).toHaveLength(2500);
    expect(ve.anfragen).toHaveLength(2500);
    expect(ve.abwesenheiten[0].nachname).toBe("ERSTE-PERSON");
    expect(ve.erfassung[0].nachname).toBe("ERSTE-PERSON");
    expect(veMs).toBeLessThan(10000);

    const dpCsv = tabelleCSV(ve.personen);
    expect(dpCsv.startsWith("\uFEFF")).toBe(true);
    expect(dpCsv).not.toMatch(/\bNaN\b|\bInfinity\b|\bundefined\b/);
    expect(datevCSV(m, "2026-12").startsWith("\uFEFF")).toBe(true);
  }, 60000);

  it("Betreiber-KPI-Exporte (CSV, DATEV EXTF, XLSX, ZIP) bei 2.500 und 30.000 Zeilen ohne Trunkierung + ZIP-Sicherheit", () => {
    const baueZustand = (n, extraHinweis = "") => {
      const rechnungen = Array.from({ length: n }, (_, i) => ({
        id: `re-${i}`,
        rechnungsNummer: `RE-2026-${String(i).padStart(6, "0")}`,
        mandantId: i === 0 ? "=CMD|' /C calc'!A0" : `m-${String(i % 2500).padStart(4, "0")}`,
        ausgestelltAm: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
        faelligAm: "2027-01-15",
        nettoCent: 19900,
        bruttoCent: 23681,
        waehrung: "EUR",
      }));
      const korrekturBelege = extraHinweis ? [
        {
          id: "kb-1",
          ursprungsRechnungId: "re-0",
          art: "gutschrift",
          korrekturNummer: "GS-1",
          ursprungsNummer: "RE-2026-000000",
          mandantId: "m-0000",
          datum: "2026-12-20",
          betragNettoCent: -1000,
          betragBruttoCent: -1190,
          waehrung: "EUR",
          grund: extraHinweis,
        },
        {
          id: "kb-2",
          ursprungsRechnungId: "re-0",
          art: "gutschrift",
          korrekturNummer: "GS-2",
          ursprungsNummer: "RE-2026-000000",
          mandantId: "m-0000",
          datum: "2026-12-21",
          betragNettoCent: -500,
          betragBruttoCent: -595,
          waehrung: "EUR",
          grund: "\u3000\tfoo",
        },
      ] : [];
      return { rechnungen, korrekturBelege, buchungen: [], mahnverlauf: [], ereignisIds: [], audit: [] };
    };

    const z2500 = baueZustand(2500, "DE89370400440532013000 test@beispiel.invalid");
    for (const fmt of ["csv", "datev_extf", "xlsx", "zip"]) {
      const res = exportErzeugen({
        art: "rechnungsjournal",
        format: fmt,
        zustand: z2500,
        zeitraumVon: "2026-01-01",
        zeitraumBis: "2026-12-31",
        stichtag: "2026-12-31",
      });
      expect(res.zeilenAnzahl, fmt).toBe(2502);
      const bytes = typeof res.daten === "string" ? Buffer.byteLength(res.daten, "utf8") : res.daten.byteLength;
      expect(bytes, fmt).toBeLessThan(DOWNLOAD_MAX_BYTES);
      if (fmt === "csv") {
        expect(res.daten.startsWith("\uFEFF")).toBe(true);
        expect(res.daten).toContain("'=CMD|' /C calc'!A0");
        expect(res.daten).not.toContain("DE89370400440532013000");
        expect(res.daten).not.toContain("test@beispiel.invalid");
        expect(res.daten).toMatch(/DE\*\*\.\.\.3000|\[IBAN_ENTFERNT\]/);
        expect(res.daten).toContain("[EMAIL_ENTFERNT]");
        expect(res.daten).not.toContain("\u3000\tfoo");
        expect(res.daten).toContain("gutschrift;GS-2;RE-2026-000000;m-0000;2026-12-21;-500;-595;EUR;foo");
      } else if (fmt === "datev_extf") {
        expect(res.hinweis).toBe(DATEV_HINWEIS);
        expect(res.daten).toContain('"EXTF";700;21;"Buchungsstapel"');
        // Buchungstext beginnt mit „Rechnung “ (nie direkt mit „=“), daher keine CSV-Formelzelle
        const extfZellen = parseCsvZellen(res.daten, ";");
        expect(extfZellen.some((z) => z === "Rechnung =CMD|' /C calc'!A0")).toBe(true);
        expect(extfZellen.filter((z) => /^[=+\-@]/.test(z))).toEqual([]);
      } else if (fmt === "xlsx") {
        const entries = zipEintraegeLesen(res.daten);
        const xml = entries.get("xl/worksheets/sheet1.xml").toString("utf8");
        expect(xml).toContain("&apos;=CMD|&apos; /C calc&apos;!A0");
        expect(xml).not.toContain("\u3000\tfoo");
        expect(xml).not.toContain("DE89370400440532013000");
        expect(xml).not.toContain("test@beispiel.invalid");
      } else if (fmt === "zip") {
        const entries = zipEintraegeLesen(res.daten);
        expect(entries.size).toBe(4);
        expect(entries.has("meta.json")).toBe(true);
      }
    }

    // 30.000 Zeilen (2.500 Kunden × 12 Monate): keine stille Trunkierung
    const z30 = baueZustand(30000);
    for (const fmt of ["csv", "datev_extf", "xlsx", "zip"]) {
      const res = exportErzeugen({
        art: "rechnungsjournal",
        format: fmt,
        zustand: z30,
        zeitraumVon: "2026-01-01",
        zeitraumBis: "2026-12-31",
        stichtag: "2026-12-31",
      });
      expect(res.zeilenAnzahl, `30k-${fmt}`).toBe(30000);
    }

    // ZIP-Sicherheit: Pfad-Traversal, leeres Archiv & Groß-/Kleinschreibungs-Duplikate
    expect(() => zipArchivErstellen([])).toThrow();
    expect(() => zipArchivErstellen([{ name: "../evil.csv", daten: "x" }])).toThrow();
    expect(() => zipArchivErstellen([{ name: "Export.csv", daten: "1" }, { name: "export.csv", daten: "2" }])).toThrow();
    const z2500Files = zipArchivErstellen(Array.from({ length: 2500 }, (_, i) => ({
      name: `beleg-${i}.csv`,
      daten: `\uFEFFid;wert\r\n${i};123,45\r\n`,
    })));
    expect(zipEintraegeLesen(z2500Files).size).toBe(2500);
  }, 60000);

  it("angebotPDF & fachlogik.pdfText bei 2.500 Positionen: gültiges PDF, NFD→NFC-Umlaute, keine interneNotiz", () => {
    expect(angebotPdfText("Mu\u0308ller Jo\u0308rg € (A) \\ B")).toBe("M\u00fcller J\u00f6rg \x80 \\(A\\) \\\\ B");
    expect(fachPdfText("Mu\u0308ller Jo\u0308rg € (A) \\ B")).toBe("M\u00fcller J\u00f6rg \x80 \\(A\\) \\\\ B");

    const pdfBytes = angebotPDF({
      nummer: "ANG-2500",
      titel: "Großangebot 2500 MA",
      mandantName: "Mu\u0308ller Klinik GmbH",
      status: "entwurf",
      version: 1,
      erstelltAm: "2026-12-01",
      gueltigBis: "2027-01-31",
      interneNotiz: "GEHEIM-INTERN-DARF-NICHT-ERSCHEINEN",
      konfiguration: { preisversion: "1219", zahlweise: "monat" },
      berechnung: {
        standardPosten: Array.from({ length: 2500 }, (_, i) => ({
          art: "pos", text: `Standort ${i + 1} Sicherheitsdienst`, menge: 1, einzel: 100, betrag: 100,
        })),
        sonderPosten: [],
        zwischensumme: 250000,
        steuerBetrag: 47500,
        gesamtNetto: 250000,
        gesamtBrutto: 297500,
      },
    });
    expect(pdfBytes.byteLength).toBeLessThan(DOWNLOAD_MAX_BYTES);
    const pdfStr = Buffer.from(pdfBytes).toString("latin1");
    expect(pdfStr.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfStr.endsWith("%%EOF")).toBe(true);
    expect(pdfStr).not.toContain("GEHEIM-INTERN-DARF-NICHT-ERSCHEINEN");
    expect(pdfStr).toContain("Standort 2500 Sicherheitsdienst");
    expect(pdfStr).toContain("M\u00fcller Klinik GmbH");
    expect(pdfStr).not.toContain("Mu?ller");
    // xref-Prüfung: startxref verweist exakt auf „xref\n“
    const mStart = /startxref\n(\d+)\n%%EOF$/.exec(pdfStr);
    expect(mStart).not.toBeNull();
    expect(pdfStr.slice(Number(mStart[1]), Number(mStart[1]) + 5)).toBe("xref\n");
  }, 60000);

  it("CWE-1236 Parität & Nicht-Finite-Zahlen über alle CSV-/XLSX-Exportpfade", async () => {
    const payloads = [
      "=1+1",
      "+CMD|' /C calc'!A0",
      "-2+3",
      "@SUM(A1)",
      "\t=1+1",
      "\r=1+1",
      "\n=1+1",
      "\u200B=1+1",
      "\uFEFF=1+1",
      "\uFF1D1+1",
      "\uFF0B1+1",
      "\uFF0D1+1",
      "\uFF20SUM(1)",
      '"=1+1',
      "\u3000\tfoo",
      "\u2000\rbar",
      "\u00A0\tbaz",
    ];
    for (const p of payloads) {
      expect(csvFormelNeutralisieren(p).startsWith("'"), `kpi:${JSON.stringify(p)}`).toBe(true);
      expect(parseCsvZellen(csvText(p), ";")[0].startsWith("'"), `csvText:${JSON.stringify(p)}`).toBe(true);
      expect(parseCsvZellen(kiCsvZelleSicher(p), ",")[0].startsWith("'"), `ki:${JSON.stringify(p)}`).toBe(true);
      expect(parseCsvZellen(googleCsvZelleSicher(p), ";")[0].startsWith("'"), `google:${JSON.stringify(p)}`).toBe(true);
      const ob = objektberichtCsv({ objekt: p, von: "2026-12-01", bis: "2026-12-01", tage: [], ereignisse: [] });
      expect(parseCsvZellen(ob, ";")[1].startsWith("'"), `objekt:${JSON.stringify(p)}`).toBe(true);
    }

    // Typisierte negative Zahlen bleiben Zahlen; NaN / Infinity / -Infinity werden leer (nie "-Infinity")
    expect(csvText(-12.5)).toBe("-12.5");
    expect(kiCsvZelleSicher(-12.5)).toBe("-12.5");
    expect(googleCsvZelleSicher(-12.5)).toBe("-12.5");
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(csvText(bad)).toBe("");
      expect(csvFeld(bad)).toBe("");
      expect(kiCsvZelleSicher(bad)).toBe("");
      expect(googleCsvZelleSicher(bad)).toBe("");
    }
    const gCsv = googleImportAlsCsvExport([{ kostenMikro: 1000000, gutschriftenMikro: -500000, projektId: "\u3000\tfoo" }]);
    expect(parseCsvZellen(gCsv, ";").some((z) => z.startsWith("'"))).toBe(true);

    // betreiber-kpi-export CSV & XLSX mit NaN / Infinity / -Infinity -> leere Zelle
    const zBadNum = {
      rechnungen: [{
        id: "re-nan",
        rechnungsNummer: "RE-NAN",
        mandantId: "m-0000",
        ausgestelltAm: "2026-12-10",
        faelligAm: "2027-01-10",
        nettoCent: NaN,
        bruttoCent: -Infinity,
        waehrung: "EUR",
      }],
      korrekturBelege: [],
      buchungen: [],
      mahnverlauf: [],
      ereignisIds: [],
      audit: [],
    };
    const csvBad = exportErzeugen({
      art: "rechnungsjournal",
      format: "csv",
      zustand: zBadNum,
      zeitraumVon: "2026-12-01",
      zeitraumBis: "2026-12-31",
      stichtag: "2026-12-31",
    });
    expect(csvBad.daten).not.toContain("NaN"); // kollision-ok: technischer Zahlenfehler-Marker im CSV-Export
    expect(csvBad.daten).not.toContain("Infinity");
    const xlsxBad = exportErzeugen({
      art: "rechnungsjournal",
      format: "xlsx",
      zustand: zBadNum,
      zeitraumVon: "2026-12-01",
      zeitraumBis: "2026-12-31",
      stichtag: "2026-12-31",
    });
    const xmlBad = zipEintraegeLesen(xlsxBad.daten).get("xl/worksheets/sheet1.xml").toString("utf8");
    expect(xmlBad).not.toContain("NaN"); // kollision-ok: technischer Zahlenfehler-Marker im XLSX-XML-Export
    expect(xmlBad).not.toContain("Infinity");
    expect(xmlBad).toContain('<c r="F2"/>');
    expect(xmlBad).toContain('<c r="G2"/>');

    // ki-loeschkontrolle CSV mit \u3000\tfoo
    const mem = new Map();
    const id = "1700000000000-1-w32s7";
    mem.set(`${LOESCH_PRAEFIX_LOG}${id}`, {
      version: 1,
      id,
      zeit: "2026-12-01T10:00:00Z",
      ereignis: "\u3000\tfoo",
      scopeHash: "a".repeat(64),
      anbieter: "gemini",
    });
    const lk = erzeugeKiLoeschkontrolle({
      store: {
        list: async ({ prefix }) => ({ blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
        get: async (key) => mem.get(key) ?? null,
        setJSON: async (key, val) => { mem.set(key, val); },
      },
      hashKette: false,
    });
    const lkExp = await lk.exportiereProtokoll({ format: "csv" });
    expect(parseCsvZellen(lkExp.daten, ",").some((z) => z === "'\u3000\tfoo")).toBe(true);
  });

  it("Objektbericht-Grenze (fail-closed, keine stille Trunkierung): 5.000 Ereignisse ok, 5.001 abgewiesen", () => {
    const baueWb = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [
      `w-${i}`,
      { id: `w-${i}`, objektId: "obj-1", datum: "2026-12-01", uhrzeit: "08:00", art: "vorkommnis", text: "synth" },
    ]));
    const basis = {
      objekte: [{ id: "obj-1", name: "Objekt 1", posten: [{ id: "po-1", name: "Posten 1", soll: { F: 2500 } }] }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      postenPlan: {},
    };
    const ids = Array.from({ length: 2500 }, (_, i) => `p-${i}`);
    const ok5000 = objektberichtDaten(
      { ...basis, wachbuch: baueWb(OBJEKTBERICHT_GRENZEN.ereignisse) },
      { objektId: "obj-1", von: "2026-12-01", bis: "2026-12-01", zugriff: "voll", dienstzeit: () => ids },
    );
    expect(ok5000.ereignisse).toHaveLength(OBJEKTBERICHT_GRENZEN.ereignisse);
    const zuViel = objektberichtDaten(
      { ...basis, wachbuch: baueWb(OBJEKTBERICHT_GRENZEN.ereignisse + 1) },
      { objektId: "obj-1", von: "2026-12-01", bis: "2026-12-01", zugriff: "voll", dienstzeit: () => ids },
    );
    expect(zuViel.code).toBe("ereignisse");
  });
});
