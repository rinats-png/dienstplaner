/* ==========================================================================
   WIDERRUFSTAND (Stabilisierung S1): Eine ältere Sicherung entscheidet nie über einen neueren Widerruf — auch nicht auf
   einem neuen Server. Die Ruhe und das Ende eines Zugangs stehen in den Büchern im Zustandsverzeichnis; fehlt ein
   verlässlicher Stand, wird kein alter Zugang aktiv. Echte Handler, echtes Werkzeug, nur synthetische Daten.
   ========================================================================== */
// zeit-ok: echte Serverprozesse und Sicherungsstempel laufen auf der echten Uhr; alle fachlichen Daten liegen fest in der Vergangenheit.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufbauen, adresse } from "./hilfen/szenario.mjs";
import { freierPort } from "./hilfen/port.mjs";
import { aktivePerson } from "../server/lib/personengueltig.mjs";

const LIMIT = 180000;
const FORT = "2024-03-31";
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const kopie = (x) => JSON.parse(JSON.stringify(x));

let Z, W, T, S, ablageSchluessel, kontoSchreiben, KB, BUCH, einladungen;
const L = {};                                   // Lage der Quelle: Raum, Codes, Konto, Sicherungsordner, Zustandsstände
let naechste = 0;
const neuerOrdner = async (was) => { const d = path.join(T, `${was}-${++naechste}`); await mkdir(d, { recursive: true }); return d; };

/** Die Bibliothek für die Dauer von `arbeit` auf andere Ordner richten. */
async function auf(daten, zustand, arbeit) {
  const vorher = { d: process.env.CENTRIC_DATEN, z: process.env.CENTRIC_ZUSTAND };
  process.env.CENTRIC_DATEN = daten;
  if (zustand) process.env.CENTRIC_ZUSTAND = zustand;
  try { return await arbeit(); }
  finally {
    process.env.CENTRIC_DATEN = vorher.d;
    if (vorher.z === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = vorher.z;
  }
}

/** Was in einer Ablage je Person gilt. */
const personenStand = (daten, zustand) => auf(daten, zustand, async () => {
  const g = await Z.B.bestandKernLesenStreng(Z.laden(), L.raum);
  const m = g.bestand.mandanten[0];
  return Object.fromEntries(["p_1", "p_2", "p_3"].map((id) => {
    const p = m.personen.find((x) => x.id === id);
    return [id, { ruht: !!p.zugangRuht, offen: !!aktivePerson(m, id, "2026-12-01") }];
  }));
});
const codeGesperrt = (daten, code) => auf(daten, null, async () => !!(await Z.K.kontoLesen(Z.laden(), ablageSchluessel(code))).gesperrt);

async function speichern(l, aendern) {
  const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
  expect(g.status, JSON.stringify(g.daten)).toBe(200);
  const b = kopie(g.daten.bestand);
  aendern(b.mandanten[0]);
  const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
  expect(w.status, JSON.stringify(w.daten)).toBe(200);
}
const person = (m, id) => m.personen.find((p) => p.id === id);

/** Zurückspielen mit dem echten Werkzeug auf ein neues, leeres Ziel. */
async function ruecksichern(zustand, optionen = {}) {
  const daten = await neuerOrdner("neuer-server");
  const meldungen = [];
  await W.wiederherstellen({ sicherung: L.sicherung, ziel: daten, zustand, serverPruefen: false,
    meldung: (s) => meldungen.push(s), ...optionen });
  return { daten, meldungen: meldungen.join("\n") };
}
/** Eine Kopie eines Zustandsstands (wie er auf den neuen Server gebracht wird). */
async function zustandKopie(von) { const z = await neuerOrdner("zustand"); await cp(von, z, { recursive: true }); return z; }
const marke = async (zustand) => (await W.widerrufstand({ zustand })).marke;

beforeAll(async () => {
  Z = await aufbauen("widerrufstand");
  T = await mkdtemp(path.join(tmpdir(), "centric-widerrufstand-pruefung-"));
  W = await import("../werkzeug/ablage-sicherung.mjs");
  S = await import("../server/lib/widerrufbuch.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  einladungen = await import("../server/lib/einladungen.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  BUCH = `${Z.wurzel}-zustand`;

  const l = await Z.arbeitsbereich("stand", { rolle: "leitung" });
  L.raum = l.raum;
  await speichern(l, (m) => m.personen.push({ ...kopie(person(m, "p_2")), id: "p_3", vorname: "Kim", nachname: "Vogt" }));
  for (const [n, p] of [["L2", "p_2"], ["L3", "p_3"]]) {
    L[n] = `widerrufstand-${n}-code-1846`;
    await kontoSchreiben(Z.laden(), ablageSchluessel(L[n]), { name: p, bestand: l.raum, rolle: "mitarbeiter", person: p, betrieb: 0, mandantId: "m1" });
  }
  L.ohnePerson = "widerrufstand-ohne-person-1846";
  await kontoSchreiben(Z.laden(), ablageSchluessel(L.ohnePerson), { name: "Alt", bestand: l.raum, rolle: "leitung", betrieb: 0, mandantId: "m1" });
  const k = await Z.kontoAnlegen(adresse("stand-ma"));
  await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_2");
  L.konto = k.id;
  await S.widerrufbuchStart(Z.laden());
  await KB.kontobuchStart(Z.laden());

  /* Die Sicherung entsteht VOR Sperre und Austritt. */
  L.sicherung = (await W.sichern({ quelle: Z.wurzel, ziel: await neuerOrdner("sicherungen"), ruhe: 0 })).pfad;
  L.zustandAlt = await zustandKopie(BUCH);

  /* Danach: p_2 wird gesperrt (ruht), p_3 scheidet aus. */
  await speichern(l, (m) => { person(m, "p_2").status = "inaktiv"; person(m, "p_3").austritt = FORT; });
  L.marke = await marke(BUCH);
}, LIMIT);
afterAll(async () => {
  await Z.abbauen();
  await rm(T, { recursive: true, force: true });
});

describe("S1: Sperre und Austritt stehen im Widerrufstand", () => {
  it("der Stand ändert sich mit Sperre und Austritt; ein Schreiben ohne Zugangsänderung ändert ihn nicht", async () => {
    expect(L.marke).toMatch(/^[0-9a-f]{24}$/);
    expect(await marke(L.zustandAlt)).not.toBe(L.marke);
    expect(await marke(BUCH)).toBe(L.marke);
  }, LIMIT);
});

describe("S1: Wiederherstellung auf einem neuen Server", () => {
  it("ohne bestätigten Widerrufstand: Abbruch, nichts am Ziel", async () => {
    const zustand = await zustandKopie(BUCH);
    const daten = await neuerOrdner("ziel");
    await expect(W.wiederherstellen({ sicherung: L.sicherung, ziel: daten, zustand, serverPruefen: false }))
      .rejects.toThrow(/--widerrufstand .*--ohne-widerrufstand/s);
    await expect(readFile(path.join(daten, ".wiederhergestellt.json"))).rejects.toThrow();
  }, LIMIT);

  it("veraltete Bücher werden mit der festgehaltenen Marke erkannt", async () => {
    await expect(ruecksichern(await zustandKopie(L.zustandAlt), { widerrufstand: L.marke }))
      .rejects.toThrow(/Widerrufstand stimmt nicht/);
  }, LIMIT);

  it("aktuelle Bücher und Marke: Sperre ruht, der Austritt nach der Sicherung endet, anderes gilt", async () => {
    const zustand = await zustandKopie(BUCH);
    const { daten } = await ruecksichern(zustand, { widerrufstand: L.marke });
    const st = await personenStand(daten, zustand);
    expect(st.p_1).toEqual({ ruht: false, offen: true });
    expect(st.p_2).toEqual({ ruht: true, offen: false });
    expect(st.p_3.offen).toBe(false);
    expect(await codeGesperrt(daten, L.L3), "Code der ausgeschiedenen Person").toBe(true);
    expect(await codeGesperrt(daten, L.L2), "Sperre ist vorübergehend: Code bleibt").toBe(false);
  }, LIMIT);

  it("--ohne-widerrufstand: Daten zurück, kein alter Zugang gilt, der Weg ist protokolliert", async () => {
    const zustand = await neuerOrdner("zustand-leer");
    await expect(ruecksichern(zustand, { ohneWiderrufstand: "x" })).rejects.toThrow(/Aktenzeichen/);
    const { daten, meldungen } = await ruecksichern(zustand, { ohneWiderrufstand: "PRUEF-2026-7" });
    const st = await personenStand(daten, zustand);
    for (const id of ["p_1", "p_2", "p_3"]) expect(st[id], id).toEqual({ ruht: true, offen: false });
    expect(await codeGesperrt(daten, L.ohnePerson), "Code ohne Person lässt sich nicht ruhen: gesperrt").toBe(true);
    expect(meldungen).toMatch(/Ohne verlässlichen Widerrufstand \(PRUEF-2026-7\)/);
    const protokoll = await readFile(path.join(zustand, "widerrufstand-protokoll.jsonl"), "utf8");
    expect(protokoll).toMatch(/"weg":"ohne".*"aktenzeichen":"PRUEF-2026-7"/);
    for (const code of [L.L2, L.L3, L.ohnePerson]) expect(protokoll).not.toContain(code);
    /* Die Bücher des neuen Servers gehören zur Ablage: Der Start findet sie, die Sperren halten. */
    await auf(daten, zustand, async () => {
      KB.kontowiderrufbuchVergessen(); S.widerrufbuchVergessen();
      await S.widerrufbuchStart(Z.laden());
      await KB.kontobuchStart(Z.laden());
    });
    KB.kontowiderrufbuchVergessen(); S.widerrufbuchVergessen();
    expect(await marke(zustand)).toMatch(/^[0-9a-f]{24}$/);
  }, LIMIT);

  it("Bücher verloren: `widerrufbuch-neu` verlangt eine ausdrückliche Entscheidung", async () => {
    const zustand = await neuerOrdner("zustand-neu");
    const daten = await neuerOrdner("daten-ohne-buch");
    await W.wiederherstellen({ sicherung: L.sicherung, ziel: daten, serverPruefen: false });
    for (const neu of [W.widerrufbuchNeu, W.kontowiderrufbuchNeu]) {
      await expect(neu({ zustand, daten, serverPruefen: false })).rejects.toThrow(/--ohne-widerrufstand .*--alte-zugaenge-freigeben/s);
    }
    await W.kontowiderrufbuchNeu({ zustand, daten, serverPruefen: false, ohneWiderrufstand: "PRUEF-2026-8" });
    const st = await personenStand(daten, zustand);
    for (const id of ["p_1", "p_2", "p_3"]) expect(st[id].offen, id).toBe(false);
  }, LIMIT);
});

describe("S1: der Serverstart wendet den Widerrufstand auf ältere Daten an", () => {
  it("ältere Ablage ohne Werkzeug zurückgelegt, aktuelle Bücher: gesperrte und ausgeschiedene Person kommen nicht hinein", async () => {
    const daten = await neuerOrdner("alt-von-hand");
    await W.wiederherstellen({ sicherung: L.sicherung, ziel: daten, serverPruefen: false });
    const zustand = await zustandKopie(BUCH);
    const port = await freierPort();
    const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand,
        NODE_ENV: "production", CENTRIC_ADMIN: "widerrufstand-geheim", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus",
        CENTRIC_ZUSTELL_TAKT: "aus" } });
    let log = "";
    p.stdout.on("data", (d) => { log += d; });
    p.stderr.on("data", (d) => { log += d; });
    try {
      const basis = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 300 && p.exitCode === null; i++) {
        if (await fetch(`${basis}/gesund`).then(() => true, () => false)) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const anmelden = (zugangscode) => fetch(`${basis}/api/anmelden`, { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ zugangscode }) }).then((r) => r.status);
      expect(await anmelden(L.L2), `gesperrte Person\n${log}`).toBe(403);
      expect(await anmelden(L.L3), `ausgeschiedene Person\n${log}`).toBe(403);
      expect(log).toMatch(/Widerrufstand: 2 Zugänge ruhend gesetzt, 1 Personen mit Austritt beendet/);
    } finally {
      const aus = new Promise((ok) => (p.exitCode !== null ? ok(undefined) : p.once("exit", ok)));
      p.kill("SIGTERM");
      await aus;
    }
  }, LIMIT);
});
