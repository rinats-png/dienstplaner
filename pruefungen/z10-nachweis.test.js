/* ==========================================================================
   Z10-NACHWEIS (W27, Betreiberentscheidung 03.12.2026 abends, WR-4/E-8)

   Z10 = Kontowiederherstellung über den Zugangscode (Verlustweg, Vier-Augen-Freigabe), Schalter
   CENTRIC_KONTOWIEDERHERSTELLUNG=1. Z10 darf vorbereitet werden, wenn belegt ist:
     (a) Betreiberkonten und der Betreiberbereich sind mit eingeschaltetem Z10 vollständig ausgeschlossen.
     (b) Z10 an, Ablösebuch (CENTRIC_ABLOESEBUCH=true, gebunden, prüfbar) nicht wirksam → Weg geschlossen (fail-closed).
     (c) Das Ablösebuch wird wirksam geführt: Eintrag beim Einlösen, gesiegelt (Veränderung → kein Zugang), überlebt
         einen Rücksprung der Ablage, keine Geheimnisse im Buch.
     (d) Mandantentrennung bleibt erhalten.

   Geprüft wird der echte Handler (funktionen/daten.mjs → betreiber-zweifaktor → kontowiederherstellung-zugang →
   kontowiederherstellung, zweifaktor, kontowiderrufbuch). Das Ablösebuch ist wie im Betrieb wirksam
   (hilfen/abloesebuch-wirksam.mjs). Alle Daten synthetisch; die Schalter gelten nur in diesem Prozess.

   Rot auf origin/acc45/steuerung-archiv @ 7265269e: (b) — mit Z10 an und ohne wirksames Ablösebuch öffnete der Weg.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, cp, readFile, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

const LIMIT = 120000;
const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 3, 10, 0, 15);
const RAUM = "z10-probe";
const RAUM2 = "z10-fremd";
const PFEFFER = "pfeffer-z10-nachweis-0123456789abcdef";
const AKTIONEN = ["verlust-melden", "verlust-zurueckziehen", "verlust-freigeben", "verlust-ablehnen", "verlust-einloesen"];

let wurzel, laden, daten, B, K, CODES, ZF, KB, KW, SCHUTZ, buch;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);

const anfrage = async (rumpf) => {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
      "x-forwarded-for": `10.81.${Math.floor(nr / 250) % 250}.${nr % 250}` },
    body: JSON.stringify(rumpf) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, rolle, einheitId) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId }] });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 },
    { id: "e3", name: "WB 3", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });

/** Zugänge: Code, Rolle, Person, Betrieb, Mandant, Raum. */
const Z = {};
const zugang = (name, rolle, personId, betrieb = 0, mandantId = "m1", raum = RAUM) => {
  Z[name] = { code: `Z10N-${name.padEnd(4, "X").slice(0, 4)}-${String(Object.keys(Z).length).padStart(4, "0")}`,
    rolle, person: personId, betrieb, mandantId, raum };
};
/** Faktoren: Geheimnis und Wiederherstellungscodes. */
const F = {};

async function einrichten(name) {
  const b = await anfrage({ zugangscode: Z[name].code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anfrage({ zugangscode: Z[name].code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = { geheimnis: b.geheimnis, wiederherstellung: f.wiederherstellung };
}
const anmelden = (n, zweifaktor) => { weiter(); return anfrage({ zugangscode: Z[n].code, zweifaktor }); };
const melden = (n) => anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-melden" });
const freigeben = (n, fall, pn, extra = {}) => { weiter(); return anfrage({ zugangscode: Z[n].code,
  zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(F[n].geheimnis), fall, verfahren: "persoenlich", personalnummer: pn, ...extra }); };
const einloesen = (n, freigabe) => anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-einloesen", freigabe });
/** Ein vollständiger Rumpf je Aktion (frischer Code, wohlgeformter Fall und Token) — der Weg darf an nichts Formalem scheitern. */
const rumpfFuer = (n, aktion, fall = "F-AAAAAAAAAAAAAAAA", freigabe = "A".repeat(43)) => ({ zugangscode: Z[n].code,
  zweifaktorAktion: aktion, zweifaktor: totp(F[n].geheimnis), fall, verfahren: "persoenlich", grund: "identitaet-zweifelhaft",
  personalnummer: "PN-t1", freigabe });

/** Laufender Fall eines Zugangs (Kern, frisch aus der Ablage). */
const fallVon = async (n) => KW.laufenderFall(laden(), (await import("../server/lib/betreiber-zweifaktor.mjs"))
  .rollenZweifaktorId(CODES.ablageSchluessel(Z[n].code)), jetzt);

async function spurText() {
  const texte = [];
  const gehe = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const q = path.join(d, e.name);
      if (e.isDirectory()) await gehe(q);
      else if (/centric-spur/i.test(q)) texte.push(await readFile(q, "utf8").catch(() => ""));
    }
  };
  await gehe(wurzel);
  return texte.join("\n");
}
const buchDatei = () => path.join(`${wurzel}-zustand`, KB.KONTOBUCH_DATEI);
const buchLesen = async () => JSON.parse(await readFile(buchDatei(), "utf8"));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-z10n-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  KW = await import("../server/lib/kontowiederherstellung.mjs");

  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    mandant("m1", [person("t1", "leitung", "e1"), person("t2", "leitung", "e1"), person("t3", "leitung", "e1"),
      person("t4", "leitung", "e1"), person("a1", "leitung", "e2"), person("a2", "leitung", "e3")]),
    mandant("m2", [person("x1", "leitung", "e2"), person("x2", "leitung", "e3")]) ] }, { durch: "Z10N" });
  await B.bestandSchreiben(laden(), RAUM2, { version: 9, mandanten: [mandant("n1", [person("y1", "leitung", "e2")])] },
    { durch: "Z10N" });

  for (const t of ["T1", "T2", "T3", "T4"]) zugang(t, "leitung", t.toLowerCase());
  zugang("A1", "leitung", "a1");
  zugang("A2", "leitung", "a2");
  zugang("X1", "leitung", "x1", 1, "m2");     // anderer Mandant im selben Raum
  zugang("X2", "leitung", "x2", 1, "m2");
  zugang("Y1", "leitung", "y1", 0, "n1", RAUM2); // anderer Raum
  zugang("BETR", "betreiber", null, 0, null, "betreiber-z10");
  /* Ein Betreiberkonto, das (fehlerhaft) an einen Mandantenraum und eine Leitungsperson gebunden wäre. */
  zugang("BETRM", "betreiber", "a1", 0, "m1", RAUM);
  for (const z of Object.values(Z)) {
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Probe", bestand: z.raum, rolle: z.rolle,
      person: z.person, betrieb: z.betrieb, mandantId: z.mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
  }
  for (const n of Object.keys(Z)) await einrichten(n);
  weiter(300);
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  buch = await abloesebuchWirksam({ laden, wurzel });
}, 300000);

afterAll(async () => {
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
  if (buch) await buch.aufraeumen();
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
  await rm(`${wurzel}-zustand`, { recursive: true, force: true });
});

describe("(b) Z10 an, Ablösebuch nicht wirksam: der Weg ist geschlossen (fail-closed)", () => {
  it("Schalterlogik: offen nur mit CENTRIC_KONTOWIEDERHERSTELLUNG=1 UND CENTRIC_ABLOESEBUCH=true", async () => {
    const { verlustwegAn } = await import("../server/lib/kontowiederherstellung-zugang.mjs");
    expect(verlustwegAn({ CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_ABLOESEBUCH: "true" })).toBe(true);
    for (const w of [undefined, "", "false", "1", "TRUE", " true", "ja"])
      expect(verlustwegAn({ CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_ABLOESEBUCH: w }), String(w)).toBe(false);
    for (const w of [undefined, "", "0", "true", "ja"])
      expect(verlustwegAn({ CENTRIC_KONTOWIEDERHERSTELLUNG: w, CENTRIC_ABLOESEBUCH: "true" }), String(w)).toBe(false);
  });

  it("CENTRIC_ABLOESEBUCH fehlt oder ist nicht genau „true“: jede Verlust-Aktion 403, kein Fall, Anmeldung wie immer", async () => {
    for (const wert of [undefined, "", "false", "1", "TRUE"]) {
      if (wert === undefined) delete process.env.CENTRIC_ABLOESEBUCH; else process.env.CENTRIC_ABLOESEBUCH = wert;
      try {
        for (const aktion of AKTIONEN) {
          weiter();
          const r = await anfrage(rumpfFuer("T4", aktion));
          expect(r.status, `${wert} ${aktion}: ${r.roh}`).toBe(403);
          expect(r.zweifaktor).toBe("gesperrt");
          expect(r.fall).toBeUndefined();
          expect(r.freigabe).toBeUndefined();
          expect(r.geheimnis).toBeUndefined();
        }
      } finally { process.env.CENTRIC_ABLOESEBUCH = "true"; }
    }
    expect(await fallVon("T4")).toBeNull();
    const a = await anmelden("T4", totp(F.T4.geheimnis));
    expect(a.status, a.roh).toBe(200);
  }, LIMIT);

  it("CENTRIC_ABLOESEBUCH=true, aber das Buch ist nicht gebunden: 403, kein Fall", async () => {
    ZF.abloesebuchQuelle(null);
    try {
      for (const aktion of AKTIONEN) {
        weiter();
        const r = await anfrage(rumpfFuer("T4", aktion));
        expect(r.status, `${aktion}: ${r.roh}`).toBe(403);
        expect(r.zweifaktor).toBe("gesperrt");
      }
    } finally { ZF.abloesebuchQuelle(ZF.ABLOESEBUCH_VORGABE); }
    expect(await fallVon("T4")).toBeNull();
  }, LIMIT);

  it("CENTRIC_ABLOESEBUCH=true, Buch nicht prüfbar (Sicherungsstatus fehlt): 503, kein Fall, keine Sitzung beendet", async () => {
    const vorher = await anmelden("T4", totp(F.T4.geheimnis));
    expect(vorher.status, vorher.roh).toBe(200);
    const status = process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
    delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
    try {
      for (const aktion of AKTIONEN) {
        weiter();
        const r = await anfrage(rumpfFuer("T4", aktion));
        expect(r.status, `${aktion}: ${r.roh}`).toBe(503);
        expect(r.fall).toBeUndefined();
        expect(r.freigabe).toBeUndefined();
        expect(r.geheimnis).toBeUndefined();
      }
    } finally { process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = status; KB.zustandRuecksprungSetzen(0, { ms: 0 }); }
    expect(await fallVon("T4")).toBeNull();
    const a = await anmelden("T4", totp(F.T4.geheimnis));
    expect(a.status, a.roh).toBe(200);
  }, LIMIT);

  /* W51 (Betreiberentscheidung 04.12. nach 09:00, Nr. 3): Z10 erst nach wirksamer, GEPRÜFTER Widerrufbuch-Sicherung —
     fehlt ein Sicherungsnachweis oder widerspricht er sich: fail-closed (503), kein Fall, Anmeldung wie immer. */
  it.each([
    ["Probe-Status fehlt", "widerrufbuch-probe-status.json", null],
    ["Sicherungsstatus fehlt", "widerrufbuch-status.json", null],
    ["Sicherungsstatus widersprüchlich (ok, aber fehlend 1)", "widerrufbuch-status.json", { fehlend: 1 }],
    ["Probe gescheitert", "widerrufbuch-probe-status.json", { ergebnis: "fehler", code: 1 }],
  ])("Sicherungsnachweis: %s → 503, kein Fall", async (_, datei, aenderung) => {
    const pfad = path.join(path.dirname(String(process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS)), datei);
    const alt = await readFile(pfad, "utf8");
    try {
      if (aenderung) await writeFile(pfad, JSON.stringify({ ...JSON.parse(alt), ...aenderung }));
      else await rm(pfad);
      for (const aktion of AKTIONEN) {
        weiter();
        const r = await anfrage(rumpfFuer("T4", aktion));
        expect(r.status, `${aktion}: ${r.roh}`).toBe(503);
        expect(r.fall).toBeUndefined();
        expect(r.freigabe).toBeUndefined();
      }
    } finally { await writeFile(pfad, alt); }
    expect(await fallVon("T4")).toBeNull();
    const a = await anmelden("T4", totp(F.T4.geheimnis));
    expect(a.status, a.roh).toBe(200);
  }, LIMIT);
});

describe("(a) Z10 wirksam an: Betreiberkonten und Betreiberbereich vollständig ausgeschlossen", () => {
  it("jede Verlust-Aktion mit Betreibercode: 403 „gesperrt“, gleiche Antwort mit und ohne Z10, Faktor unverändert", async () => {
    const antworten = {};
    for (const z10 of ["1", undefined]) {
      if (z10) process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = z10; else delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
      try {
        for (const n of ["BETR", "BETRM"]) for (const aktion of AKTIONEN) {
          weiter();
          const r = await anfrage(rumpfFuer(n, aktion));
          expect(r.status, `${z10} ${n} ${aktion}: ${r.roh}`).toBe(403);
          expect(r.zweifaktor).toBe("gesperrt");
          expect(r.token).toBeUndefined();
          expect(r.geheimnis).toBeUndefined();
          const sch = `${n}|${aktion}`;
          if (antworten[sch] === undefined) antworten[sch] = r.roh; else expect(r.roh, sch).toBe(antworten[sch]);
        }
      } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1"; }
    }
    expect(new Set(Object.values(antworten)).size).toBe(1);
    expect(await spurText()).toMatch(/Verlust · Betreiber gesperrt/);
    /* Kein Fall unter der Betreiberkennung; der Betreiberfaktor gilt unverändert. */
    const { betreiberZweifaktorId } = await import("../server/lib/betreiber-zweifaktor.mjs");
    for (const n of ["BETR", "BETRM"]) {
      expect(await KW.laufenderFall(laden(), betreiberZweifaktorId(CODES.ablageSchluessel(Z[n].code)), jetzt)).toBeNull();
      const a = await anmelden(n, totp(F[n].geheimnis));
      expect(a.status, a.roh).toBe(200);
      expect(a.token).toBeTruthy();
    }
  }, LIMIT);

  it("Z10 ändert die übrigen Betreiberwege nicht: beginnen, Abschalten, neue Codes antworten wie ohne Z10", async () => {
    const sicht = async () => {
      const r = [];
      r.push(await anfrage({ zugangscode: Z.BETR.code, zweifaktorAktion: "beginnen" }));
      r.push(await anfrage({ zugangscode: Z.BETR.code, zweifaktorAktion: "stand" }));
      weiter(); r.push(await anfrage({ zugangscode: Z.BETR.code, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: "AAAA-BBBB" }));
      return r.map((x) => `${x.status} ${x.roh}`);
    };
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
    let ohne;
    try { ohne = await sicht(); } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1"; }
    expect(await sicht()).toEqual(ohne);
    expect(ohne[0]).toMatch(/^409 /);                 // kein Neueinrichten über den aktiven Faktor
  }, LIMIT);

  it("Betreiber kann einen Fall weder freigeben noch ein Token einlösen; der Fall bleibt bei den Leitungen", async () => {
    const m = await melden("T1");
    expect(m.status, m.roh).toBe(200);
    weiter();
    const bf = await anfrage(rumpfFuer("BETR", "verlust-freigeben", m.fall));
    expect(bf.status, bf.roh).toBe(403);
    weiter();
    const bfm = await anfrage({ ...rumpfFuer("BETRM", "verlust-freigeben", m.fall), personalnummer: "PN-t1" });
    expect(bfm.status, bfm.roh).toBe(403);
    /* Die Betreiberversuche zählen nicht als Freigabe: nach A1 ist der Fall erst teilfreigegeben. */
    const a = await freigeben("A1", m.fall, "PN-t1");
    expect(a.stand, a.roh).toBe("teilfreigegeben");
    const b = await freigeben("A2", m.fall, "PN-t1");
    expect(b.stand, b.roh).toBe("freigegeben");
    /* Ein gültiges Token in Betreiberhand: kein Einlösen, Token bleibt für den Träger. */
    for (const n of ["BETR", "BETRM"]) {
      weiter();
      const e = await anfrage(rumpfFuer(n, "verlust-einloesen", m.fall, b.freigabe));
      expect(e.status, e.roh).toBe(403);
      expect(e.geheimnis).toBeUndefined();
    }
    const e = await einloesen("T1", b.freigabe);
    expect(e.status, e.roh).toBe(200);
    expect(e.geheimnis).toMatch(/^[A-Z2-7]+$/);
    weiter();
    expect((await anfrage({ zugangscode: Z.T1.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(e.geheimnis) })).status).toBe(200);
    F.T1 = { geheimnis: e.geheimnis };
  }, LIMIT);

  it("Quelltext: nur der Verlustweg liest den Z10-Schalter; er ist nur über die Rollen-Anmeldung erreichbar", async () => {
    const { execFileSync } = await import("node:child_process");
    /* W46 (E7-W zusammengeführt): genau der Z10-Schalter — nicht der eigene E7-W-Schalter
       CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG, dessen Name mit demselben Wort beginnt. */
    const leser = execFileSync("git", ["grep", "-lE", "CENTRIC_KONTOWIEDERHERSTELLUNG([^_A-Z]|$)", "--", "server", "server.mjs"],
      { encoding: "utf8" }).trim().split("\n").filter((d) => !d.includes("graphify-out")).sort();
    /* W71: schalter.mjs NENNT den Namen nur als Schlüssel der Liste NICHT_BOOLESCHE_SCHALTER (Dokumentation der Werteform),
       es liest ihn nicht. Zugelassen nur, wenn JEDE Fundstelle dort genau dieser Listeneintrag ist. */
    if (leser.includes("server/lib/schalter.mjs")) {
      const { readFileSync } = await import("node:fs");
      const quelle = readFileSync("server/lib/schalter.mjs", "utf8");
      const zeilen = quelle.split("\n").filter((z) => /CENTRIC_KONTOWIEDERHERSTELLUNG([^_A-Z]|$)/.test(z));
      expect(zeilen.length).toBe(1);
      expect(zeilen[0]).toMatch(/^ {2}CENTRIC_KONTOWIEDERHERSTELLUNG: "[^"]*",?$/);
      /* Die Zeile steht im Block NICHT_BOOLESCHE_SCHALTER (Object.freeze({ … })), nicht anderswo. */
      const anfang = quelle.indexOf("export const NICHT_BOOLESCHE_SCHALTER = Object.freeze({");
      const ende = quelle.indexOf("});", anfang);
      const stelle = quelle.indexOf(zeilen[0]);
      expect(anfang).toBeGreaterThan(-1);
      expect(stelle > anfang && stelle < ende).toBe(true);
      /* Niemand liest die Umgebung über die Liste: kein process.env[…] in schalter.mjs, und die Liste wird im
         Server-Code nirgends verwendet außer an ihrer Deklaration. */
      expect(quelle).not.toMatch(/process\.env\[/);
      expect(quelle).not.toMatch(/\benv\[/);
      const nutzer = execFileSync("git", ["grep", "-n", "NICHT_BOOLESCHE_SCHALTER", "--", "server", "server.mjs"], { encoding: "utf8" })
        .trim().split("\n").filter((z) => !z.includes("graphify-out") && !/^\S+:\d+:\s*(\/\*|\*)/.test(z) && !/AUSNAHMEN|gehört hierher/.test(z));
      expect(nutzer).toHaveLength(1);
      expect(nutzer[0]).toMatch(/^server\/lib\/schalter\.mjs:\d+:export const NICHT_BOOLESCHE_SCHALTER = Object\.freeze\(\{$/);
      leser.splice(leser.indexOf("server/lib/schalter.mjs"), 1);
    }
    /* einrichten.mjs meldet nur den Stand (Verwalterschlüssel), öffnet nichts. kontowiederherstellung.mjs (Kern) liest
       ihn nur für L4 (E7-W): Die Sonderregeln eines Vertretungsfalls gelten nur, solange der Verlustweg an ist — das
       kann nur einengen, nie etwas öffnen. */
    expect(leser).toEqual(["server/funktionen/einrichten.mjs", "server/lib/kontowiederherstellung-zugang.mjs",
      "server/lib/kontowiederherstellung.mjs"]);
    const nutzer = execFileSync("git", ["grep", "-lE", "from \"[./]+(lib/)?kontowiederherstellung-zugang\\.mjs\"|import\\([^)]*kontowiederherstellung-zugang",
      "--", "server", "server.mjs"],
      { encoding: "utf8" }).trim().split("\n").filter((d) => !d.includes("graphify-out")).sort();
    /* E7-W-Wege (funktionen/vertretung.mjs und der Anmeldeweg der Vertretung in daten.mjs, eigener Schalter, Vorgabe aus) holen sich dort NUR vertretungswegAn. Sie
       öffnen dem Betreiber keinen Teil des Verlustwegs: kein Fall, keine Freigabe, kein Token, keine Einlösung — der
       Betreiber hinterlegt dort nur Rückrufwege und vermerkt Rückrufe (Betreiberentscheidung 04.12.2026 Nr. 1). */
    expect(nutzer).toEqual(["server/funktionen/daten.mjs", "server/funktionen/vertretung.mjs",
      "server/lib/betreiber-zweifaktor.mjs"]);
    /* daten.mjs (Anmeldung): nur, ob der Code einer Vertretung bekannt ist — sie bekommt nie eine Sitzung. */
    const dt = await readFile(path.resolve("server/funktionen/daten.mjs"), "utf8");
    expect(dt.match(/import \{[^}]*\} from "\.\.\/lib\/kontowiederherstellung-zugang\.mjs";/g))
      .toEqual(['import { vertretungswegAn } from "../lib/kontowiederherstellung-zugang.mjs";']);
    const vt = await readFile(path.resolve("server/funktionen/vertretung.mjs"), "utf8");
    /* Review W46 (d): genau dieser eine Import, wie bei daten.mjs. */
    expect(vt.match(/import \{[^}]*\} from "\.\.\/lib\/kontowiederherstellung-zugang\.mjs";/g))
      .toEqual(['import { vertretungswegAn } from "../lib/kontowiederherstellung-zugang.mjs";']);
    expect(vt.match(/kontowiederherstellung-zugang/g)).toHaveLength(1);
    for (const verboten of ["verlustAktion", "fallFreigeben", "fallAblehnen", "fallEinloesen", "fallEroeffnen", "tokenNeu",
      "zweifaktorNachVerlustNeu"])
      expect(vt).not.toContain(verboten);
    const bz = await readFile(path.resolve("server/lib/betreiber-zweifaktor.mjs"), "utf8");
    expect(bz).toMatch(/verlustAktion\(\{[^}]*vermerk: art\.vermerk === true/);
    expect(bz).toMatch(/betreiber: \{[^}]*\}/);
    expect(bz.match(/betreiber: \{[^}]*\}/)[0]).not.toMatch(/vermerk/);
    const zu = await readFile(path.resolve("server/lib/kontowiederherstellung-zugang.mjs"), "utf8");
    /* Erste Prüfung der Aktion: Betreiber (kein Vermerk) — vor dem Schalter. */
    expect(zu.indexOf("if (!vermerk || !kontext)")).toBeGreaterThan(0);
    expect(zu.indexOf("if (!vermerk || !kontext)")).toBeLessThan(zu.indexOf("if (!verlustwegAn())"));
    /* Freigebende werden frisch aus der Ablage geprüft; ein Betreiberkonto gilt nie. */
    expect(zu).toMatch(/if \(!e \|\| e\.gesperrt \|\| e\.rolle === "betreiber"[^\n]*\) return false;/);
  });
});

describe("(c) Ablösebuch wirksam geführt", () => {
  it("Einlösen trägt den ersetzten Faktor ein; gesiegelt; keine Geheimnisse; überlebt den Rücksprung der Ablage", async () => {
    const ALT = F.T2;
    expect((await anmelden("T2", totp(ALT.geheimnis))).status).toBe(200);
    const vorher = await buchLesen();
    const zahlVorher = Object.keys(vorher[KB.ABGELOEST] || {}).length;
    const sicherung = `${wurzel}-sicherung-z10`;
    await cp(wurzel, sicherung, { recursive: true });
    try {
      const m = await melden("T2");
      expect(m.status, m.roh).toBe(200);
      const a = await freigeben("A1", m.fall, "PN-t2");
      expect(a.status, a.roh).toBe(200);
      const b = await freigeben("A2", m.fall, "PN-t2", { verfahren: "rueckruf" });
      expect(b.stand, b.roh).toBe("freigegeben");
      const e = await einloesen("T2", b.freigabe);
      expect(e.status, e.roh).toBe(200);
      weiter();
      const best = await anfrage({ zugangscode: Z.T2.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(e.geheimnis) });
      expect(best.status, best.roh).toBe(200);

      /* Eintrag: das Buch ist gewachsen, Kennungen sind HMAC-Werte, das Siegel ist gesetzt. */
      const nachher = await buchLesen();
      const eintraege = Object.keys(nachher[KB.ABGELOEST] || {});
      expect(eintraege.length).toBeGreaterThan(zahlVorher);
      for (const k of eintraege) expect(k).toMatch(/^[0-9a-f]{64}$/);
      expect(nachher.siegel).toMatch(/^[0-9a-f]{64}$/);
      /* Keine Geheimnisse und keine Personendaten im Buch (auch nicht in der Kopie neben dem Sicherungsstatus). */
      const texte = [await readFile(buchDatei(), "utf8")];
      for (const t of texte) {
        for (const geheim of [ALT.geheimnis, e.geheimnis, b.freigabe, ...ALT.wiederherstellung, ...best.wiederherstellung,
          ...Object.values(Z).map((z) => z.code), PFEFFER, "PN-t2", "Nt2", m.fall])
          expect(t.includes(geheim), `Buch enthält ${geheim.slice(0, 4)}…`).toBe(false);
      }

      /* Rücksprung der Ablage auf den Stand vor dem Fall: der ersetzte Faktor bleibt abgelehnt. */
      weiter();
      expect((await anmelden("T2", totp(ALT.geheimnis))).status).toBe(401);
      await rm(wurzel, { recursive: true, force: true });
      await cp(sicherung, wurzel, { recursive: true });
      const alt = await anmelden("T2", totp(ALT.geheimnis));
      expect(alt.status, alt.roh).toBe(401);
      expect(alt.token).toBeUndefined();
      expect(await spurText()).toMatch(/abgeloest/);
    } finally { await rm(sicherung, { recursive: true, force: true }); }
  }, LIMIT);

  it("Unveränderlich: ein Eintrag lässt sich nicht still entfernen (Siegel) — dann gilt kein Faktor und kein Verlustweg (503)", async () => {
    const roh = await readFile(buchDatei(), "utf8");
    const b = JSON.parse(roh);
    const [erster] = Object.keys(b[KB.ABGELOEST]);
    delete b[KB.ABGELOEST][erster];
    await writeFile(buchDatei(), JSON.stringify(b));
    try {
      const r = await anmelden("T3", totp(F.T3.geheimnis));
      expect(r.status, r.roh).toBe(503);
      expect(r.token).toBeUndefined();
      weiter();
      const v = await melden("T3");
      expect(v.status, v.roh).toBe(503);
      expect(v.fall).toBeUndefined();
    } finally { await writeFile(buchDatei(), roh); }
    expect(await fallVon("T3")).toBeNull();
    expect((await anmelden("T3", totp(F.T3.geheimnis))).status).toBe(200);
  }, LIMIT);
});

describe("(d) Mandantentrennung mit wirksamem Z10", () => {
  it("Leitungen anderer Mandanten und Räume: dieselbe Absage wie ein unbekannter Fall; der Fall bleibt unberührt", async () => {
    const m = await melden("T3");
    expect(m.status, m.roh).toBe(200);
    const unbekannt = await freigeben("A1", "F-AAAAAAAAAAAAAAAA", "PN-t3");
    expect(unbekannt.status).toBe(403);
    for (const n of ["X1", "X2", "Y1"]) {
      const r = await freigeben(n, m.fall, "PN-t3");
      expect(r.status, `${n}: ${r.roh}`).toBe(403);
      expect(r.roh, n).toBe(unbekannt.roh);
      expect(r.traeger).toBeUndefined();
      weiter();
      const ab = await anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-ablehnen", zweifaktor: totp(F[n].geheimnis),
        fall: m.fall, grund: "identitaet-zweifelhaft", personalnummer: "PN-t3" });
      expect(ab.status, `${n}: ${ab.roh}`).toBe(403);
      expect(ab.roh, n).toBe(unbekannt.roh);
    }
    /* Zwei fremde Freigaben ergeben kein Token; mit den eigenen Leitungen geht es wie immer. */
    const a = await freigeben("A1", m.fall, "PN-t3");
    expect(a.stand, a.roh).toBe("teilfreigegeben");
    const b = await freigeben("A2", m.fall, "PN-t3");
    expect(b.stand, b.roh).toBe("freigegeben");
    /* Das Token gilt nur für den Träger: fremde Leitungen lösen nicht ein (wie ein falsches Token). */
    for (const n of ["X1", "Y1", "A1"]) {
      const e = await einloesen(n, b.freigabe);
      expect(e.status, `${n}: ${e.roh}`).toBe(401);
      expect(e.geheimnis).toBeUndefined();
    }
    const e = await einloesen("T3", b.freigabe);
    expect(e.status, e.roh).toBe(200);
  }, LIMIT);
});

describe("Low-1 (Opus-Review zu c36e2c92): /einrichten zeigt Z10 nur als bereit, wenn der Weg wirklich offen ist", () => {
  const ADMIN = "z10-verwalter-nur-pruefung-0815";
  const umgebung = async () => {
    nr += 1;
    const einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
    const a = await einrichten(new Request(`http://${WIRT}/einrichten/umgebung`, { method: "GET",
      headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${ADMIN}`,
        "x-forwarded-for": `10.82.${Math.floor(nr / 250) % 250}.${nr % 250}` } }), {});
    expect(a.status).toBe(200);
    return a.json();
  };
  it("dieselbe Prüfung wie der Weg (abloesebuchWirksam): nicht gebunden und nicht prüfbar je mit eigener Warnung", async () => {
    const vorher = { admin: process.env.CENTRIC_ADMIN, key: process.env.RESEND_API_KEY, ab: process.env.CENTRIC_ABSENDER };
    process.env.CENTRIC_ADMIN = ADMIN;
    process.env.RESEND_API_KEY = "nur-pruefung";                      // Mailweg „bereit“ (kein echter Schlüssel)
    process.env.CENTRIC_ABSENDER = "probe@example.org";
    SCHUTZ.WEITERE.einrichten = { gesamt: { versuche: 100000, fenster: 600 } };
    const z10 = (u) => u.betriebsbereit.kontowiederherstellung;
    const warnZ10 = (u) => u.warnungen.filter((w) => /Kontowiederherstellung/.test(w)).join(" | ");
    try {
      const gut = await umgebung();
      expect(gut.betriebsbereit.mailweg).toBe(true);
      expect(z10(gut)).toEqual({ schalterAn: true, betriebsbereit: true });
      expect(warnZ10(gut)).toBe("");

      ZF.abloesebuchQuelle(null);
      try {
        const u = await umgebung();
        expect(z10(u).betriebsbereit).toBe(false);
        expect(warnZ10(u)).toMatch(/nicht gebunden/);
      } finally { ZF.abloesebuchQuelle(ZF.ABLOESEBUCH_VORGABE); }

      const status = process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
      delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
      try {
        const u = await umgebung();
        expect(z10(u).betriebsbereit).toBe(false);
        expect(warnZ10(u)).toMatch(/nicht prüfbar/);
      } finally { process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = status; KB.zustandRuecksprungSetzen(0, { ms: 0 }); }

      delete process.env.CENTRIC_ABLOESEBUCH;
      try {
        const u = await umgebung();
        expect(z10(u).betriebsbereit).toBe(false);
        expect(warnZ10(u)).toMatch(/CENTRIC_ABLOESEBUCH=true fehlt/);
      } finally { process.env.CENTRIC_ABLOESEBUCH = "true"; }

      /* W51: ohne geprüfte Widerrufbuch-Sicherung (Probe fehlt) nicht bereit, mit eigener Warnung. */
      const probe = path.join(path.dirname(String(process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS)), "widerrufbuch-probe-status.json");
      const alt = await readFile(probe, "utf8");
      await rm(probe);
      try {
        const u = await umgebung();
        expect(z10(u).betriebsbereit).toBe(false);
        expect(warnZ10(u)).toMatch(/Widerrufbuch-Sicherung nicht nachgewiesen \(probe-fehlt\)/);
      } finally { await writeFile(probe, alt); }

      expect(z10(await umgebung()).betriebsbereit).toBe(true);
    } finally {
      for (const [k, v] of [["CENTRIC_ADMIN", vorher.admin], ["RESEND_API_KEY", vorher.key], ["CENTRIC_ABSENDER", vorher.ab]])
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }, LIMIT);
});
