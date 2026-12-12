/* ==========================================================================
   WR-5: MISSBRAUCHSTESTS ZU DEN WIEDERHERSTELLUNGSCODES UND ZUM VERLUSTWEG
   (Testplan T1 bis T20, KONTO-WIEDERHERSTELLUNG.md G und J.8)

   Der Kern (T1, T2, T3, T4, T10, T12 als Einheit; T11, T14 bis T18 im Kern des
   Verlustwegs; T19 und T20 über HTTP) ist durch die vorhandenen Prüfungen
   gedeckt. Diese Datei ergänzt, was der Plan über /api/anmelden verlangt und
   bisher nur als Einheitsprüfung bestand:

     M1  Einmaligkeit und Wiederverwendung über HTTP (T1, T2, T3): ein
         Wiederherstellungscode gilt genau einmal; Wiederverwendung, falscher
         Prüfteil, unbekannter Selektor, falsche Form und der Code eines
         anderen Zugangs antworten Byte für Byte gleich.
     M2  Gleichzeitigkeit über HTTP (T4): zehn rennende Anmeldungen mit
         demselben Code ergeben genau eine Sitzung und genau einen Verbrauch.
     M3  Rate-Limit (T5): nach fünf falschen Codes auch der richtige 429; fällt
         der Zähler aus, entsteht keine Sitzung (nie 200) und der Code bleibt
         unverbraucht; andere Zugänge sind vom Zähler nicht berührt.
     M4  Mandantentrennung (T6): Codes, Fall und Freigabe-Token eines Zugangs
         gelten nirgends sonst (anderer Mandant, anderer Raum).
     M5  Rollenprüfung (T7): Mitarbeiter 400, Planung 403, Betreiber 403
         „gesperrt“; nie eine Auskunft über den Fall.
     M6  Protokoll (T9): nach allen Abläufen steht kein Code, Token, Zugangs-
         code oder Geheimnis in den Protokollzeilen.
     M7  Protokoll eines Vier-Augen-Ablaufs (T20).
     M8  Einlösen ohne Lücke (T13): vom Einlösen bis zur Bestätigung — auch
         nach Ablauf der Einrichtungsfrist und bei gleichzeitigen Aufrufen —
         gibt der Zugangscode allein weder Sitzung noch Einrichtung.
     M9  Träger gibt nicht frei und lehnt nicht ab (T15), auch nicht über ein
         zweites Konto derselben Person. Antragsteller ist immer der Träger
         (ein stellvertretender Antrag ist nicht gebaut).
     M10 Unberechtigte Freigebende (T16): anderer Mandant, Rolle unter
         Leitung, Wiederherstellungscode oder kein frischer Code aus der App.
     M11 Verliert die erste Freigebende vor der zweiten Freigabe ihre
         Berechtigung, verfällt ihre Freigabe (T17).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

/* Störung der Ablage des Zählers (Takt-Ablage), wie in den übrigen Verlustweg-Prüfungen. */
const { stoerung } = vi.hoisted(() => ({ stoerung: { wirft: null } }));
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const echt = await original();
  return {
    ...echt,
    getStore: (angabe) => {
      const s = echt.getStore(angabe);
      const ablage = typeof angabe === "string" ? angabe : angabe && angabe.name;
      return new Proxy(s, {
        get(ziel, name) {
          const wert = ziel[name];
          if (typeof wert !== "function") return wert;
          return (...args) => {
            const key = typeof args[0] === "string" ? args[0]
              : args[0] && args[0].prefix !== undefined ? args[0].prefix : "";
            if (stoerung.wirft && stoerung.wirft(String(name), key, ablage)) {
              const e = new Error(`EIO: gestört (${String(name)})`);
              /** @type {any} */ (e).code = "EIO";
              return Promise.reject(e);
            }
            return wert.apply(ziel, args);
          };
        },
      });
    },
  };
});

const LIMIT = 120000;
const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 12, 9, 0, 15);
const RAUM = "wr5-probe";
const RAUM2 = "wr5-fremd";
const PFEFFER = "pfeffer-wr-5-missbrauch-0123456789abcdef";
const FALL_UNBEKANNT = "F-AAAAAAAAAAAAAAAA";

let wurzel, laden, daten, K, CODES, ZF, SCHUTZ, B;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);

const PN = (id) => `PN-${id}`;
const FT = {};
const anmelden = async (rumpf0, herkunft) => {
  nr += 1;
  let rumpf = rumpf0;
  if ((rumpf.zweifaktorAktion === "verlust-freigeben" || rumpf.zweifaktorAktion === "verlust-ablehnen")
    && !("personalnummer" in rumpf)) rumpf = { ...rumpf, personalnummer: FT[rumpf.fall] ? PN(FT[rumpf.fall]) : "PN-unbekannt" };
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
      "x-forwarded-for": herkunft || `10.75.${Math.floor(nr / 250) % 250}.${nr % 250}` },
    body: JSON.stringify(rumpf) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: PN(id),
  ...(einheit ? { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] } : {}) });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 },
    { id: "e4", name: "WB 4", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });

const Z = {};
const zugang = (name, rolle, personId, betrieb = 0, mandantId = "m1", raum = RAUM) => {
  Z[name] = { code: `WR5-${name.padEnd(4, "X").slice(0, 4)}-${String(Object.keys(Z).length).padStart(4, "0")}`,
    rolle, person: personId, betrieb, mandantId, raum };
};
const F = {};
async function einrichten(name) {
  const c = Z[name].code;
  const b = await anmelden({ zugangscode: c, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anmelden({ zugangscode: c, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  expect(f.wiederherstellung).toHaveLength(10);
  F[name] = { geheimnis: b.geheimnis, wiederherstellung: f.wiederherstellung };
}
const stand = (name) => anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "stand" });
const melden = async (name) => {
  const r = await anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "verlust-melden" });
  if (r.fall) FT[r.fall] = Z[name].person;
  return r;
};
const freigeben = (name, fall, extra = {}) => { weiter(); return anmelden({ zugangscode: Z[name].code,
  zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(F[name].geheimnis), fall, verfahren: "persoenlich", ...extra }); };
const einloesen = (name, freigabe) => anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "verlust-einloesen", freigabe });

let abloesebuchProbe;
const GRENZE_ZF = {};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wr5-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  /* Bremsen weit; nur M3 prüft den echten Wert von GRENZEN.zweifaktor (hier gemerkt, dort eingesetzt). */
  Object.assign(GRENZE_ZF, SCHUTZ.GRENZEN.zweifaktor);
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");

  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    mandant("m1", [person("t1", "leitung", "e4"), person("t2", "leitung", "e4"), person("t3", "leitung", "e4"),
      person("t4", "leitung", "e4"), person("r1", "leitung", "e4"),
      person("l1", "leitung", "e1"), person("l2", "leitung", "e2"),
      person("p1", "planer", "e2"), person("m0", "mitarbeiter", "e2"),
      person("t5", "leitung", "e4"), person("t6", "leitung", "e4"), person("t7", "leitung", "e4"),
      person("t8", "leitung", "e4"), person("t9", "leitung", "e4"), person("l3", "leitung", "e4"),
      person("l4", "leitung", "e4")]),
    mandant("m2", [person("x1", "leitung", "e1")]),
  ] }, { durch: "WR-5" });
  await B.bestandSchreiben(laden(), RAUM2, { version: 9, mandanten: [
    mandant("n1", [person("y1", "leitung", "e1")]) ] }, { durch: "WR-5" });

  for (const t of ["T1", "T2", "T3", "T4", "R1"]) zugang(t, "leitung", t.toLowerCase());
  zugang("L1", "leitung", "l1");
  zugang("L2", "leitung", "l2");
  for (const t of ["T5", "T6", "T7", "T8", "T9"]) zugang(t, "leitung", t.toLowerCase());
  zugang("T6B", "leitung", "t6");                   // zweites Konto der Person t6
  zugang("L3", "leitung", "l3");
  zugang("L4", "leitung", "l4");
  zugang("P1", "planer", "p1");
  zugang("MA", "mitarbeiter", "m0");
  zugang("X1", "leitung", "x1", 1, "m2");           // anderer Mandant im selben Raum
  zugang("Y1", "leitung", "y1", 0, "n1", RAUM2);    // anderer Raum
  zugang("BETR", "betreiber", null, 0, null, "betreiber-wr5");
  for (const z of Object.values(Z)) {
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Probe", bestand: z.raum, rolle: z.rolle,
      person: z.person, betrieb: z.betrieb, mandantId: z.mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
  }
  for (const n of Object.keys(Z)) if (n !== "MA") await einrichten(n);
  abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel });
}, 300000);

afterAll(async () => {
  stoerung.wirft = null;
  vi.useRealTimers();
  if (abloesebuchProbe) await abloesebuchProbe.aufraeumen();
  await rm(wurzel, { recursive: true, force: true });
});

/** Ein Code mit gleichem Selektor, aber falschem Prüfteil. */
const mitFalschemPruefteil = (code) => {
  const s = code.replace(/[^A-Za-z0-9]/g, "");
  const pruef = s.slice(4);
  return `${s.slice(0, 4)}${pruef.slice(0, -1)}${pruef.endsWith("A") ? "B" : "A"}`;
};

describe("WR-5 M1 (T1, T2, T3): Einmaligkeit und Wiederverwendung über /api/anmelden", () => {
  it("ein Wiederherstellungscode gilt genau einmal; jede Abweisung antwortet gleich", async () => {
    const [c0, c1] = F.T1.wiederherstellung;
    expect(await stand("T1")).toMatchObject({ aktiv: true, wiederherstellungUebrig: 10 });

    const ok = await anmelden({ zugangscode: Z.T1.code, zweifaktor: c0 });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.token).toBeTruthy();
    expect(await stand("T1")).toMatchObject({ wiederherstellungUebrig: 9 });

    /* Wiederverwendung: wie ein falscher Code, keine Sitzung, kein weiterer Verbrauch. */
    const nochmal = await anmelden({ zugangscode: Z.T1.code, zweifaktor: c0 });
    expect(nochmal.status).toBe(401);
    expect(nochmal.token).toBeUndefined();

    const andere = F.T2.wiederherstellung[0];                   // gültig, aber für einen anderen Zugang
    const abweisungen = [
      ["falscher Prüfteil", mitFalschemPruefteil(c1)],
      ["unbekannter Selektor", `ZZZZ${c1.replace(/[^A-Za-z0-9]/g, "").slice(4)}`],
      ["falsche Form", "nicht-ein-code"],
      ["Code eines anderen Zugangs", andere],
    ];
    for (const [was, code] of abweisungen) {
      const r = await anmelden({ zugangscode: Z.T1.code, zweifaktor: code });
      expect(r.status, was).toBe(401);
      expect(r.token, was).toBeUndefined();
      expect(r.roh, `${was}: gleiche Antwort wie die Wiederverwendung`).toBe(nochmal.roh);
    }
    /* Nichts davon hat etwas verbraucht: der nächste echte Code geht, der Code des anderen Zugangs ist unberührt. */
    expect(await stand("T1")).toMatchObject({ wiederherstellungUebrig: 9 });
    expect((await anmelden({ zugangscode: Z.T1.code, zweifaktor: c1 })).status).toBe(200);
    expect(await stand("T1")).toMatchObject({ wiederherstellungUebrig: 8 });
    expect(await stand("T2")).toMatchObject({ wiederherstellungUebrig: 10 });
  }, LIMIT);
});

describe("WR-5 M2 (T4): Gleichzeitigkeit über /api/anmelden", () => {
  it("zehn rennende Anmeldungen mit demselben Code: genau eine Sitzung, genau ein Verbrauch", async () => {
    const code = F.T2.wiederherstellung[4];
    const rennen = await Promise.all(Array.from({ length: 10 }, () => anmelden({ zugangscode: Z.T2.code, zweifaktor: code })));
    expect(rennen.filter((r) => r.status === 200), JSON.stringify(rennen.map((r) => r.status))).toHaveLength(1);
    expect(rennen.filter((r) => r.status === 401)).toHaveLength(9);
    expect(rennen.filter((r) => r.token)).toHaveLength(1);
    expect(await stand("T2")).toMatchObject({ wiederherstellungUebrig: 9 });
    /* Der Verbrauch ist endgültig. */
    expect((await anmelden({ zugangscode: Z.T2.code, zweifaktor: code })).status).toBe(401);
  }, LIMIT);

  it("verschiedene Codes desselben Zugangs gleichzeitig: jeder genau einmal, Zähler stimmt", async () => {
    const codes = F.T2.wiederherstellung.slice(5, 8);
    const rennen = await Promise.all([...codes, ...codes].map((c) => anmelden({ zugangscode: Z.T2.code, zweifaktor: c })));
    expect(rennen.filter((r) => r.status === 200)).toHaveLength(3);
    expect(rennen.filter((r) => r.status === 401)).toHaveLength(3);
    expect(await stand("T2")).toMatchObject({ wiederherstellungUebrig: 6 });
  }, LIMIT);
});

describe("WR-5 M3 (T5): Rate-Limit und Ausfall des Zählers", () => {
  it("nach fünf falschen Codes aus fünf Herkünften gibt auch der richtige Code 429 und keine Sitzung", async () => {
    SCHUTZ.GRENZEN.zweifaktor = { ...GRENZE_ZF };
    try {
      expect(SCHUTZ.GRENZEN.zweifaktor.versuche).toBe(5);
      const falsch = mitFalschemPruefteil(F.R1.wiederherstellung[0]);
      for (let i = 0; i < 5; i++) {
        const r = await anmelden({ zugangscode: Z.R1.code, zweifaktor: falsch }, `10.88.0.${i + 1}`);
        expect(r.status, `Versuch ${i + 1}: ${r.roh}`).toBe(401);
      }
      const gut = await anmelden({ zugangscode: Z.R1.code, zweifaktor: F.R1.wiederherstellung[1] }, "10.88.0.77");
      expect(gut.status, gut.roh).toBe(429);
      expect(gut.token).toBeUndefined();
      /* Auch der Code aus der App kommt nicht durch (ein Zähler je Faktor). */
      weiter();
      const app = await anmelden({ zugangscode: Z.R1.code, zweifaktor: totp(F.R1.geheimnis) }, "10.88.0.78");
      expect(app.status, app.roh).toBe(429);
      expect(app.token).toBeUndefined();
      /* Ein anderer Zugang (anderer Faktor, gleiche Herkunft) ist vom Zähler nicht betroffen. */
      const andere = await anmelden({ zugangscode: Z.T3.code, zweifaktor: F.T3.wiederherstellung[0] }, "10.88.0.77");
      expect(andere.status, andere.roh).toBe(200);
    } finally { SCHUTZ.GRENZEN.zweifaktor = { ...SCHUTZ.GRENZEN.zweifaktor, versuche: 100000 }; }
  }, LIMIT);

  it("fällt der Zähler aus, entsteht keine Sitzung (nie 200) und der Code bleibt unverbraucht", async () => {
    SCHUTZ.GRENZEN.zweifaktor = { ...GRENZE_ZF };
    try {
      const code = F.T4.wiederherstellung[0];
      stoerung.wirft = (_m, key, ablage) => ablage === "centric-takt";
      const r = await anmelden({ zugangscode: Z.T4.code, zweifaktor: code });
      expect([429, 503], r.roh).toContain(r.status);
      expect(r.token).toBeUndefined();
      stoerung.wirft = null;
      expect(await stand("T4")).toMatchObject({ wiederherstellungUebrig: 10 });
      expect((await anmelden({ zugangscode: Z.T4.code, zweifaktor: code })).status).toBe(200);
    } finally {
      stoerung.wirft = null;
      SCHUTZ.GRENZEN.zweifaktor = { ...SCHUTZ.GRENZEN.zweifaktor, versuche: 100000 };
    }
  }, LIMIT);
});

describe("WR-5 M4 (T6): Mandantentrennung", () => {
  it("Wiederherstellungscodes gelten nur am eigenen Zugang — nicht in einem anderen Mandanten oder Raum", async () => {
    const code = F.T3.wiederherstellung[2];
    for (const n of ["X1", "Y1", "L1"]) {
      const r = await anmelden({ zugangscode: Z[n].code, zweifaktor: code });
      expect(r.status, n).toBe(401);
      expect(r.token, n).toBeUndefined();
    }
    for (const n of ["X1", "Y1"]) expect(await stand(n)).toMatchObject({ wiederherstellungUebrig: 10 });
    /* Am eigenen Zugang gilt er weiter, unverbraucht. */
    expect((await anmelden({ zugangscode: Z.T3.code, zweifaktor: code })).status).toBe(200);
  }, LIMIT);

  it("Fall und Freigabe-Token eines Zugangs lassen sich von anderen Mandanten weder sehen noch einlösen", async () => {
    const m = await melden("T3");
    expect(m.status, m.roh).toBe(200);
    /* Fremder Mandant (selber Raum), fremder Raum: dieselbe Antwort wie bei einem unbekannten Fall. */
    const unbekannt = await freigeben("L1", FALL_UNBEKANNT);
    expect(unbekannt.status).toBe(403);
    for (const n of ["X1", "Y1"]) {
      const r = await freigeben(n, m.fall);
      expect(r.status, `${n}: ${r.roh}`).toBe(403);
      expect(r.roh).toBe(unbekannt.roh);
      expect(r.freigabe).toBeUndefined();
      weiter();
      const ab = await anmelden({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-ablehnen", zweifaktor: totp(F[n].geheimnis),
        fall: m.fall, grund: "identitaet-zweifelhaft" });
      expect(ab.status, `${n} ablehnen: ${ab.roh}`).toBe(403);
    }
    expect((await freigeben("L1", m.fall)).stand).toBe("teilfreigegeben");
    const zwei = await freigeben("L2", m.fall);
    expect(zwei.stand, zwei.roh).toBe("freigegeben");
    /* Das Token eines fremden Zugangs einlösen: abgewiesen; das Token des Trägers bleibt danach gültig. */
    for (const n of ["X1", "Y1", "L1"]) {
      const r = await einloesen(n, zwei.freigabe);
      expect(r.status, n).toBe(401);
      expect(r.geheimnis, n).toBeUndefined();
    }
    const e = await einloesen("T3", zwei.freigabe);
    expect(e.status, e.roh).toBe(200);
    expect(e.geheimnis).toMatch(/^[A-Z2-7]+$/);
    expect((await einloesen("T3", zwei.freigabe)).status).toBe(401);
  }, LIMIT);
});

describe("WR-5 M5 (T7): Rollenprüfung", () => {
  it("Mitarbeiter 400, Planung 403, Betreiber 403 gesperrt — keine Auskunft über den Fall", async () => {
    const m = await melden("T4");
    expect(m.status, m.roh).toBe(200);
    const unbekannt = await freigeben("L1", FALL_UNBEKANNT);
    expect(unbekannt.status).toBe(403);

    /* Planung: kein Freigabeberechtigter, antwortet wie bei einem unbekannten Fall. */
    const pl = await freigeben("P1", m.fall);
    expect(pl.status, pl.roh).toBe(403);
    expect(pl.roh).toBe(unbekannt.roh);
    /* Mitarbeiter: kein Faktor, keine Verlust-Aktion. */
    for (const aktion of ["verlust-melden", "verlust-freigeben", "verlust-ablehnen", "verlust-einloesen", "verlust-zurueckziehen"]) {
      const r = await anmelden({ zugangscode: Z.MA.code, zweifaktorAktion: aktion, zweifaktor: "123456", fall: m.fall,
        verfahren: "persoenlich", freigabe: "A".repeat(43) });
      expect(r.status, `${aktion}: ${r.roh}`).toBe(400);
      expect(r.fall, aktion).toBeUndefined();
    }
    /* Betreiber: kein Verlustweg, auch nicht mit frischem Code. */
    for (const aktion of ["verlust-melden", "verlust-freigeben", "verlust-ablehnen", "verlust-einloesen", "verlust-zurueckziehen"]) {
      weiter();
      const r = await anmelden({ zugangscode: Z.BETR.code, zweifaktorAktion: aktion, zweifaktor: totp(F.BETR.geheimnis),
        fall: m.fall, verfahren: "persoenlich", freigabe: "A".repeat(43) });
      expect(r.status, `${aktion}: ${r.roh}`).toBe(403);
      expect(r.zweifaktor, aktion).toBe("gesperrt");
      expect(r.fall, aktion).toBeUndefined();
    }
    /* Der Fall ist durch all das unverändert: eine echte Freigabe zählt als erste. */
    expect((await freigeben("L1", m.fall)).stand).toBe("teilfreigegeben");
  }, LIMIT);
});

describe("WR-5 M6 (T9): Protokoll ohne Geheimnisse", () => {
  it("nach allen Abläufen: kein Code, Token, Zugangscode oder Geheimnis in den Protokollzeilen", async () => {
    const texte = [];
    const gehe = async (d) => {
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await gehe(p);
        else if (/centric-spur/i.test(p)) texte.push(await readFile(p, "utf8").catch(() => ""));
      }
    };
    await gehe(wurzel);
    const alles = texte.join("\n");
    expect(alles.length).toBeGreaterThan(0);
    expect(alles).not.toMatch(/[A-Za-z0-9_-]{43}/);
    for (const z of Object.values(Z)) expect(alles).not.toContain(z.code);
    for (const f of Object.values(F)) {
      expect(alles).not.toContain(f.geheimnis);
      for (const c of f.wiederherstellung) expect(alles).not.toContain(c.replace(/[^A-Za-z0-9]/g, ""));
    }
    expect(alles).not.toContain("Probe");
  });
});

describe("WR-5 M7 (T20): Vier-Augen-Ablauf, jeder Zustandswechsel im Protokoll", () => {
  it("melden → Teilfreigabe → Freigabe → Einlösen → Bestätigung: je Wechsel eine Protokollzeile, in dieser Reihenfolge, ohne Geheimnisse", async () => {
    const m = await melden("T2");
    expect(m.status, m.roh).toBe(200);
    const fall = m.fall;
    const a = await freigeben("L1", fall);
    expect(a, a.roh).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    const b = await freigeben("L2", fall);
    expect(b, b.roh).toMatchObject({ status: 200, stand: "freigegeben" });
    expect(b.freigabe).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const e = await einloesen("T2", b.freigabe);
    expect(e.status, e.roh).toBe(200);
    expect(e.geheimnis).toMatch(/^[A-Z2-7]+$/);
    weiter();
    const best = await anmelden({ zugangscode: Z.T2.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(e.geheimnis) });
    expect(best.status, best.roh).toBe(200);
    expect(best.wiederherstellung).toHaveLength(10);

    const texte = [];
    const gehe = async (d) => {
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await gehe(p);
        else if (/centric-spur/i.test(p)) texte.push(await readFile(p, "utf8").catch(() => ""));
      }
    };
    await gehe(wurzel);
    const text = texte.join("\n");
    const schritte = [
      `Verlust · Fall eröffnet ${fall}`,
      `Verlust · Fall teilfreigegeben ${fall}`,
      `Verlust · Fall freigegeben ${fall}`,
      `Verlust · Fall eingelöst ${fall}`,
    ];
    const stellen = schritte.map((s) => text.indexOf(s));
    schritte.forEach((s, i) => expect(stellen[i], `fehlt im Protokoll: ${s}`).toBeGreaterThan(-1));
    /* Die Einrichtung vor dem Fall steht auch im Protokoll; gezählt wird die letzte (nach dem Einlösen). */
    const bestaetigt = [...text.matchAll(/· eingerichtet · \d+ Sitzungen beendet/g)].map((x) => x.index).pop() ?? -1;
    expect(bestaetigt, "Bestätigung der neuen Einrichtung fehlt im Protokoll").toBeGreaterThan(-1);
    /* Reihenfolge der Zustandswechsel entspricht dem Ablauf. Verglichen werden die Zeitstempel der Zeilen, nicht die
       Textstellen: Das Protokoll liegt in mehreren Ablagen, deren Lesereihenfolge nichts über den Ablauf sagt. */
    const zeitBei = (index) => [...text.slice(0, index).matchAll(/"zeit":"([^"]+)"/g)].pop()?.[1] ?? "";
    const zeiten = [...stellen, bestaetigt].map(zeitBei);
    zeiten.forEach((z) => expect(z).toMatch(/^\d{4}-\d{2}-\d{2}T/));
    expect(zeiten).toEqual([...zeiten].sort());

    /* Keine Geheimnisse: kein Token, kein Geheimnis, keine Codes, kein Zugangscode. */
    expect(text).not.toMatch(/[A-Za-z0-9_-]{43}/);
    expect(text).not.toContain(b.freigabe);
    expect(text).not.toContain(e.geheimnis);
    expect(text).not.toContain(Z.T2.code);
    for (const c of best.wiederherstellung) expect(text).not.toContain(c.replace(/[^A-Za-z0-9]/g, ""));
    expect(text).not.toContain("Probe");
  }, LIMIT);
});

/** Fall eröffnen, zweimal freigeben, Token zurück. */
async function bisToken(name) {
  const m = await melden(name);
  expect(m.status, m.roh).toBe(200);
  expect((await freigeben("L1", m.fall)).stand).toBe("teilfreigegeben");
  const zwei = await freigeben("L2", m.fall);
  expect(zwei.stand, zwei.roh).toBe("freigegeben");
  return zwei.freigabe;
}
const ablehnen = (name, fall) => { weiter(); return anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "verlust-ablehnen",
  zweifaktor: totp(F[name].geheimnis), fall, grund: "identitaet-zweifelhaft" }); };

/** Mit dem Zugangscode (und allem Alten) darf weder eine Sitzung noch eine neue Einrichtung entstehen. */
async function keineLuecke(name, wann) {
  const code = Z[name].code;
  expect(await stand(name), wann).toMatchObject({ aktiv: false, pflicht: true });
  const nurCode = await anmelden({ zugangscode: code });
  expect(nurCode.status, `${wann}: ${nurCode.roh}`).toBe(403);
  expect(nurCode.token, wann).toBeUndefined();
  const neu = await anmelden({ zugangscode: code, zweifaktorAktion: "beginnen" });
  expect(neu.status, `${wann}: ${neu.roh}`).toBe(409);
  expect(neu.geheimnis, wann).toBeUndefined();
  weiter();
  for (const alt of [F[name].wiederherstellung[0], totp(F[name].geheimnis)]) {
    const r = await anmelden({ zugangscode: code, zweifaktor: alt });
    expect(r.status, `${wann}: ${r.roh}`).not.toBe(200);
    expect(r.token, wann).toBeUndefined();
  }
  const best = await anmelden({ zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(F[name].geheimnis) });
  expect([401, 409], `${wann}: ${best.roh}`).toContain(best.status);
  expect((await anmelden({ zugangscode: code, zweifaktorAktion: "abschalten", zweifaktor: totp(F[name].geheimnis) })).status,
    wann).toBe(409);
}

describe("WR-5 M8 (T13): Einlösen ohne Lücke", () => {
  it("nach dem Einlösen nie „kein Faktor, Einrichtung frei“ — auch nach Ablauf der Einrichtungsfrist", async () => {
    const e = await einloesen("T5", await bisToken("T5"));
    expect(e.status, e.roh).toBe(200);
    expect(await stand("T5")).toMatchObject({ ausstehend: true, wiederherstellungUebrig: 0 });
    await keineLuecke("T5", "ausstehend");
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    try { await keineLuecke("T5", "ausstehend, Pflichtschalter an"); }
    finally { delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT; }

    weiter(ZF.EINRICHTUNG_FRIST_MS / 1000 + 60);
    expect(await stand("T5")).toMatchObject({ ausstehend: false });
    await keineLuecke("T5", "Einrichtung abgelaufen");
    const zuSpaet = await anmelden({ zugangscode: Z.T5.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(e.geheimnis) });
    expect(zuSpaet.status, zuSpaet.roh).toBe(409);

    /* Der Weg heraus ist allein ein neuer Fall mit zwei neuen Freigaben. */
    const neu = await einloesen("T5", await bisToken("T5"));
    expect(neu.status, neu.roh).toBe(200);
    expect(neu.geheimnis).not.toBe(e.geheimnis);
    weiter();
    const ok = await anmelden({ zugangscode: Z.T5.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(neu.geheimnis) });
    expect(ok.status, ok.roh).toBe(200);
  }, LIMIT);

  it("gleichzeitig zum Einlösen: keine Sitzung, kein zweites Geheimnis", async () => {
    const token = await bisToken("T9");
    const code = Z.T9.code;
    const [e, ...andere] = await Promise.all([einloesen("T9", token),
      ...Array.from({ length: 5 }, () => anmelden({ zugangscode: code })),
      ...Array.from({ length: 5 }, () => anmelden({ zugangscode: code, zweifaktorAktion: "beginnen" }))]);
    expect(e.status, e.roh).toBe(200);
    for (const r of andere) {
      expect(r.status, r.roh).not.toBe(200);
      expect(r.token).toBeUndefined();
      expect(r.geheimnis).toBeUndefined();
    }
    await keineLuecke("T9", "nach dem Rennen");
  }, LIMIT);
});

describe("WR-5 M9 (T15): Der Träger gibt seinen eigenen Fall nicht frei", () => {
  it("weder mit dem eigenen noch mit einem zweiten Konto — Fall unverändert", async () => {
    const m = await melden("T6");
    expect(m.status, m.roh).toBe(200);
    const unbekannt = await freigeben("L1", FALL_UNBEKANNT);
    for (const n of ["T6", "T6B"]) {
      for (const r of [await freigeben(n, m.fall), await ablehnen(n, m.fall)]) {
        expect(r.status, `${n}: ${r.roh}`).toBe(403);
        expect(r.roh, n).toBe(unbekannt.roh);
      }
    }
    /* Auch nach einer echten ersten Freigabe kommt vom Träger keine zweite. */
    expect((await freigeben("L1", m.fall)).stand).toBe("teilfreigegeben");
    for (const n of ["T6", "T6B"]) {
      const r = await freigeben(n, m.fall);
      expect(r.status, `${n}: ${r.roh}`).toBe(403);
      expect(r.freigabe).toBeUndefined();
    }
    const zwei = await freigeben("L2", m.fall);
    expect(zwei.stand, zwei.roh).toBe("freigegeben");
  }, LIMIT);
});

describe("WR-5 M10 (T16): Unberechtigte Freigebende", () => {
  it("fremder Mandant oder Rolle unter Leitung: abgewiesen wie bei unbekanntem Fall", async () => {
    const m = await melden("T7");
    expect(m.status, m.roh).toBe(200);
    const unbekannt = await freigeben("L1", FALL_UNBEKANNT);
    for (const n of ["X1", "Y1", "P1"]) {
      const r = await freigeben(n, m.fall);
      expect(r.status, `${n}: ${r.roh}`).toBe(403);
      expect(r.roh, n).toBe(unbekannt.roh);
    }
    const ma = await anmelden({ zugangscode: Z.MA.code, zweifaktorAktion: "verlust-freigeben", zweifaktor: "123456",
      fall: m.fall, verfahren: "persoenlich" });
    expect(ma.status, ma.roh).toBe(400);
    expect((await freigeben("L1", m.fall)).stand).toBe("teilfreigegeben");
  }, LIMIT);

  it("Wiederherstellungscode oder kein frischer Code aus der App: keine Freigabe, keine Auskunft über den Fall", async () => {
    const m = await melden("T8");
    expect(m.status, m.roh).toBe(200);
    /* L3 meldet sich mit einem Wiederherstellungscode an — das ersetzt für eine Freigabe nie den frischen Code. */
    const an = await anmelden({ zugangscode: Z.L3.code, zweifaktor: F.L3.wiederherstellung[0] });
    expect(an.status, an.roh).toBe(200);
    weiter();
    const verbraucht = totp(F.L3.geheimnis);
    expect((await anmelden({ zugangscode: Z.L3.code, zweifaktor: verbraucht })).status).toBe(200);
    for (const [was, zweifaktor] of [["ohne Code", undefined], ["Wiederherstellungscode", F.L3.wiederherstellung[1]],
      ["schon verwendet", verbraucht], ["veraltet", totp(F.L3.geheimnis, -3)]]) {
      for (const aktion of ["verlust-freigeben", "verlust-ablehnen"]) {
        const versuch = (fall) => anmelden({ zugangscode: Z.L3.code, zweifaktorAktion: aktion, zweifaktor, fall,
          verfahren: "persoenlich", grund: "identitaet-zweifelhaft", personalnummer: PN("t8") });
        const echt = await versuch(m.fall);
        expect(echt.status, `${was} ${aktion}: ${echt.roh}`).toBe(401);
        expect(echt.freigabe, was).toBeUndefined();
        expect(echt.roh, `${was} ${aktion}`).toBe((await versuch(FALL_UNBEKANNT)).roh);
      }
    }
    expect(await stand("L3")).toMatchObject({ wiederherstellungUebrig: 9 });
    /* Fall unverändert: die nächste echte Freigabe ist die erste. */
    expect((await freigeben("L1", m.fall)).stand).toBe("teilfreigegeben");
  }, LIMIT);
});

describe("WR-5 M11 (T17): Die erste Freigebende verliert ihre Berechtigung", () => {
  const rolleEntziehen = async () => {
    const g = await B.bestandLesenStreng(laden(), RAUM);
    const bestand = structuredClone(g.bestand);
    bestand.mandanten.find((x) => x.id === "m1").personen.find((p) => p.id === "l4").rolle = "mitarbeiter";
    await B.bestandSchreiben(laden(), RAUM, bestand, { durch: "WR-5" });
  };
  const zugangSperren = async () => {
    const schluessel = CODES.ablageSchluessel(Z.L3.code);
    await K.kontoSchreiben(laden(), schluessel, { ...(await K.kontoLesenStreng(laden(), schluessel)), gesperrt: true });
  };

  it.each([["L4", "Person ist nicht mehr Leitung", rolleEntziehen, "T7"],
    ["L3", "Zugang gesperrt", zugangSperren, "T8"]])("%s — %s: Freigabe verfällt, kein Token", async (erste, _was, entziehen, traeger) => {
    /* Eigener Fall: den aus M10 zurückziehen und neu eröffnen. */
    weiter();
    expect((await anmelden({ zugangscode: Z[traeger].code, zweifaktorAktion: "verlust-zurueckziehen" })).status).toBe(200);
    const m = await melden(traeger);
    expect(m.status, m.roh).toBe(200);
    expect((await freigeben(erste, m.fall)).stand).toBe("teilfreigegeben");
    await entziehen();
    const zweite = await freigeben("L1", m.fall);
    expect(zweite, zweite.roh).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    expect(zweite.freigabe).toBeUndefined();
    expect((await einloesen(traeger, "A".repeat(43))).status).toBe(401);
    /* Erst eine zweite noch Berechtigte ergibt das Token. */
    const dritte = await freigeben("L2", m.fall);
    expect(dritte, dritte.roh).toMatchObject({ status: 200, stand: "freigegeben" });
  }, LIMIT);
});
