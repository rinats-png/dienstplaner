/* W71 Opus-Review zur Raumbindung (78521d4b): der echte Anfrageweg (server.mjs als Kindprozess, HTTP).
   - GET /api/bestand meldet der Oberfläche den Wirkungsbeginn nur im freigegebenen Raum.
   - Der Kalender-Feed (ohne Sitzung) rechnet im Raum seines Eintrags: dieselben Dienste wie die Oberfläche, im
     freigegebenen Raum mit Schichtmodell, im nicht freigegebenen Raum (gleiche Betriebs-id, Wert gespeichert) wie AUS.
   Nur synthetische Daten, eigene Ablage, nur lokal. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufbauen } from "./hilfen/szenario.mjs";
import { serverStarten } from "./hilfen/port.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";

const naechsterMonatErster = () => {
  const [j, m] = heuteBerlin().slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(j, m, 1)).toISOString().slice(0, 10);
};
const monatsEnde = (erster) => {
  const [j, m] = erster.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(j, m, 0)).toISOString().slice(0, 10);
};
const NAECHSTER_MONAT_ERSTER = naechsterMonatErster();
const NAECHSTER_MONAT_ENDE = monatsEnde(NAECHSTER_MONAT_ERSTER);

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIMIT = 90_000;
const NAMEN = ["CENTRIC_SCHICHTMODELL_WIRKUNG", "CENTRIC_SCHICHTMODELL_WIRKUNG_AB", "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE"];
const DA = [{ id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30 },
  { id: "N", name: "Nachtdienst", start: "22:00", ende: "06:00" }];
const betrieb = () => ({ version: 5, mandanten: [{ id: "m1", name: "Haus W71", bundesland: "HE", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: DA, zyklus: { tage: ["F"], wochen: 1 }, anker: "2026-01-05", standorte: [], einstellungen: { ruhezeit: 11 },
  schichtmodelle: [{ id: "nacht", name: "Nacht", tage: ["N"] }], abweichungen: {}, abwesenheiten: [], qualifikationen: [],
  personen: [{ id: "p_1", vorname: "Rina", nachname: "Erfunden", rolle: "leitung", status: "aktiv", bereich: "ALLE", eintritt: "2020-01-01",
    wochenstunden: 40, urlaubsanspruch: 30, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    schichtmodellZuordnungen: [{ id: "z", modellId: "nacht", gueltigAb: "2026-11-01", gueltigBis: null, versatz: 0 }] },
  { id: "p_2", vorname: "Jan", nachname: "Erfunden", rolle: "mitarbeiter", status: "aktiv", bereich: "e1", eintritt: "2020-01-01",
    wochenstunden: 40, urlaubsanspruch: 30, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }] }] });

let Z, FP, server, statik, A, Bn;
const alt = {};

/** VEVENTs eines Feeds: Datum → Titel. */
const termine = (ics) => {
  const out = new Map();
  for (const ev of ics.split("BEGIN:VEVENT").slice(1)) {
    const d = /DTSTART(?:;[^:]*)?:(\d{8})/.exec(ev);
    const t = /SUMMARY:([^\r\n]*)/.exec(ev);
    if (d && t) out.set(`${d[1].slice(0, 4)}-${d[1].slice(4, 6)}-${d[1].slice(6, 8)}`, t[1]);
  }
  return out;
};

beforeAll(async () => {
  for (const k of NAMEN) alt[k] = process.env[k];
  Z = await aufbauen("w71-wirkungsraum");
  FP = await import("../server/lib/fachpruefung.mjs");
  const SW = await import("../server/lib/schichtmodell-wirkung.mjs");
  /* Beide Räume mit derselben Betriebs-id; festgeschrieben, solange BEIDE freigegeben sind. */
  A = await Z.arbeitsbereich("w71ra");
  Bn = await Z.arbeitsbereich("w71rb");
  process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true";
  process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = NAECHSTER_MONAT_ERSTER;
  process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = `${A.raum}/m1=${NAECHSTER_MONAT_ERSTER},${Bn.raum}/m1=${NAECHSTER_MONAT_ERSTER}`;
  SW.schichtmodellWirkungVerbinden();
  for (const r of [A, Bn]) {
    const e = await Z.B.bestandSchreiben(Z.laden(), r.raum, betrieb(), { durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
    const m = (await Z.B.bestandLesenStreng(Z.laden(), r.raum)).bestand.mandanten[0];
    expect(m.schichtmodellWirkungAb, r.raum).toMatch(/^\d{4}-\d{2}-01$/);
    const f = await Z.bearer(Z.kalender, "/kalender/einrichten", r.token, { methode: "POST", rumpf: {} });
    expect(f.status, JSON.stringify(f.daten)).toBe(200);
    r.geheim = f.daten.geheim;
  }
  for (const k of NAMEN) if (alt[k] === undefined) delete process.env[k]; else process.env[k] = alt[k];
  SW.schichtmodellWirkungVerbinden();
  statik = await mkdtemp(path.join(tmpdir(), "centric-w71-statik-"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>W71</title>");
  /* Server: Freigabe nur noch für Raum A (Eintrag für B entfernt; B behält seinen gespeicherten Wert). */
  server = await serverStarten({ cwd: WURZEL, wartenMs: 30_000, env: {
    CENTRIC_STATIK: statik, CENTRIC_DATEN: Z.wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    NODE_ENV: "test", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    CENTRIC_ZUSTAND: path.join(Z.wurzel, "..", path.basename(Z.wurzel) + "-zustand"),
    CENTRIC_SCHICHTMODELL_WIRKUNG: "true", CENTRIC_SCHICHTMODELL_WIRKUNG_AB: NAECHSTER_MONAT_ERSTER,
    CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: `${A.raum}/m1=${NAECHSTER_MONAT_ERSTER}`,
    CENTRIC_VERTRAUTE_PROXYS: undefined, RESEND_API_KEY: undefined, CENTRIC_ALARM_WEBHOOK: undefined } });
}, LIMIT);

afterAll(async () => {
  if (server && server.kind.exitCode === null) { server.kind.kill("SIGKILL"); await new Promise((r) => server.kind.once("exit", r)); }
  if (FP) { FP.schichtmodellStichtagSetzen(null); FP.schichtmodellWirkungSetzen(false); }
  if (statik) await rm(statik, { recursive: true, force: true });
  if (Z) await Z.abbauen();
});

/** Was die Oberfläche aus GET /api/bestand rechnet (src/speicher.js) — gegen den Feed derselben Person. */
async function vergleich(r) {
  const h = { origin: server.basis, authorization: `Bearer ${r.token}` };
  const g = await fetch(`${server.basis}/api/bestand`, { headers: h });
  expect(g.status).toBe(200);
  const d = await g.json();
  const ab = FP.stichtagGueltig(d.schichtmodellWirkungAb) ? d.schichtmodellWirkungAb : null;
  FP.schichtmodellStichtagSetzen(ab);
  FP.schichtmodellWirkungSetzen(d.schichtmodellWirkung === true && ab !== null);
  const f = await fetch(`${server.basis}/kalender/feed/${r.geheim}.ics`);
  expect(f.status).toBe(200);
  const feed = termine(await f.text());
  const m = d.bestand.mandanten[0];
  const p = m.personen.find((x) => x.id === "p_1");
  const name = new Map(DA.map((x) => [x.id, x.name]));
  const tage = [...feed.keys()].filter((t) => t >= NAECHSTER_MONAT_ERSTER && t <= NAECHSTER_MONAT_ENDE).sort();
  expect(tage.length).toBeGreaterThan(20);
  for (const t of tage) expect(feed.get(t), t).toBe(name.get(FP.planDienst(m, p, t)));
  return { ab, titel: new Set(tage.map((t) => feed.get(t))) };
}

describe("W71: Raum der Anfrage über den echten Server", () => {
  it("freigegebener Raum: Oberfläche und Feed rechnen mit dem Schichtmodell (Nachtdienst)", async () => {
    const { ab, titel } = await vergleich(A);
    expect(ab).toMatch(/^\d{4}-\d{2}-01$/);
    expect([...titel]).toEqual(["Nachtdienst"]);
  }, LIMIT);

  it("gleiche Betriebs-id in Raum B, Wert gespeichert, Eintrag entfernt: Oberfläche und Feed wie AUS (Frühdienst)", async () => {
    const m = (await Z.B.bestandLesenStreng(Z.laden(), Bn.raum)).bestand.mandanten[0];
    expect(m.schichtmodellWirkungAb).toMatch(/^\d{4}-\d{2}-01$/);
    const { ab, titel } = await vergleich(Bn);
    expect(ab).toBeNull();
    expect([...titel]).toEqual(["Frühdienst"]);
  }, LIMIT);
});
