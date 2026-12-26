/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: Mandantenbindung der Zähler und Ausfallverhalten der Gesamtgrenze
   (server/lib/schutz.mjs)

   - kennungPerson / kennungBetrieb: Zähler gelten je Raum UND je Betrieb; zwei Betriebe oder zwei Räume teilen sich nie
     einen Zähler (sonst sperrt oder entlastet der eine den anderen). Mutanten H10, H12, H13.
   - herkunftErlaubt: ein unlesbarer Origin ist eine Absage (H09).
   - gesamtGrenze: fällt die Ablage aus, bleibt eine failClosed-Art gesperrt, eine andere läuft weiter (H16).
   Synthetische Daten; die Ablage liegt in einem eigenen Wegwerfverzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const zustand = { ausfall: false };
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const m = await original();
  return { ...m, getStore: (o) => {
    const s = m.getStore(o);
    if (!o || o.name !== "centric-takt") return s;
    return new Proxy(s, { get: (t, p) => (zustand.ausfall && ["list", "get", "set", "setJSON", "delete"].includes(String(p))
      ? async () => { throw Object.assign(new Error("Ablage nicht erreichbar"), { code: "EIO" }); } : (typeof t[p] === "function" ? t[p].bind(t) : t[p])) });
  } };
});

let wurzel, S;
let zaehler = 0;   // eindeutige Kennungen je Aufruf
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-mu2-schutz-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  S = await import("../server/lib/schutz.mjs");
});
afterAll(async () => { zustand.ausfall = false; await rm(wurzel, { recursive: true, force: true }); });

describe("MU2: Kennungen der Zähler tragen Raum und Betrieb", () => {
  const sitz = (extra = {}) => ({ bestand: "raum-a", mandantId: "m1", person: "p1", rolle: "leitung", ...extra });
  it("kennungPerson: andere Person, anderer Betrieb (Kennung oder Stelle), anderer Raum ergeben je eine andere Kennung", () => {
    const k = S.kennungPerson(sitz());
    expect(S.kennungPerson(sitz())).toBe(k);
    expect(S.kennungPerson(sitz({ person: "p2" })), "andere Person").not.toBe(k);
    expect(S.kennungPerson(sitz({ mandantId: "m2" })), "anderer Betrieb (Kennung)").not.toBe(k);
    expect(S.kennungPerson(sitz({ mandantId: undefined, betrieb: 0 })), "Betrieb über die Stelle").not.toBe(S.kennungPerson(sitz({ mandantId: undefined, betrieb: 1 })));
    expect(S.kennungPerson(sitz({ bestand: "raum-b" })), "anderer Raum").not.toBe(k);
    expect(S.kennungPerson(sitz({ person: null, rolle: "mitarbeiter" })), "ohne Person zählt die Rolle").not.toBe(S.kennungPerson(sitz({ person: null, rolle: "planer" })));
  });
  it("kennungBetrieb: je Betrieb und je Raum eine Kennung, nie der Klartext", () => {
    const k = S.kennungBetrieb(sitz());
    expect(S.kennungBetrieb(sitz({ person: "p2" })), "alle Personen eines Betriebs teilen den Zähler").toBe(k);
    expect(S.kennungBetrieb(sitz({ mandantId: "m2" })), "anderer Betrieb").not.toBe(k);
    expect(S.kennungBetrieb(sitz({ bestand: "raum-b" })), "anderer Raum").not.toBe(k);
    expect(S.kennungBetrieb(sitz({ mandantId: undefined, betrieb: 0 }))).not.toBe(S.kennungBetrieb(sitz({ mandantId: undefined, betrieb: 1 })));
    for (const s of [k, S.kennungPerson(sitz())]) expect(s, "kein Klartext").not.toMatch(/raum-a|m1|p1/);
  });
  it("kennungRaum und kennungCode: je Eingabe ein anderer Hashwert", () => {
    expect(S.kennungRaum("a")).not.toBe(S.kennungRaum("b"));
    expect(S.kennungCode("a")).not.toBe(S.kennungCode("b"));
    expect(S.kennungRaum("a")).not.toBe(S.kennungCode("a"));
  });
});

describe("MU2: herkunftErlaubt", () => {
  const req = (methode, kopf) => new Request("https://app.example/api/x", { method: methode, headers: kopf });
  it("Origin: eigener Wirt ja; fremder, unlesbarer und doppelter Origin nein; ohne Origin und lesend frei", () => {
    expect(S.herkunftErlaubt(req("POST", { origin: "https://app.example" }))).toBe(true);
    expect(S.herkunftErlaubt(req("POST", { origin: "https://fremd.example" }))).toBe(false);
    expect(S.herkunftErlaubt(req("POST", { host: "intern:3000", "x-forwarded-host": "boese.example", origin: "https://boese.example" })), "ungeprüfter x-forwarded-host").toBe(false);
    expect(S.herkunftErlaubt(req("POST", { origin: "kein ursprung" })), "unlesbar").toBe(false);
    expect(S.herkunftErlaubt(req("POST", { origin: "https://app.example, https://fremd.example" })), "zwei Köpfe").toBe(false);
    expect(S.herkunftErlaubt(req("POST", {})), "Skript ohne Browserblatt").toBe(true);
    expect(S.herkunftErlaubt(req("GET", { origin: "https://fremd.example" }))).toBe(true);
  });
});

describe("MU2: gesamtGrenze bei Ausfall der Ablage", () => {
  it("failClosed-Art (einrichten): gesperrt mit Grund ausfall; Art ohne failClosed oder ohne Gesamtgrenze: frei", async () => {
    expect(S.GRENZEN.einrichten.failClosed).toBe(true);
    zustand.ausfall = true;
    try {
      const zu = await S.gesamtGrenze("einrichten");
      expect(zu).toMatchObject({ frei: false, grund: "ausfall", dimension: "gesamt" });
      expect(typeof zu.fehler).toBe("string");
      expect(await S.gesamtGrenze("gibt-es-nicht"), "Art ohne Gesamtgrenze").toEqual({ frei: true });
    } finally { zustand.ausfall = false; }
    const gut = await S.gesamtGrenze("einrichten");
    expect(gut.frei, "ohne Ausfall frei").toBe(true);
  });
  it("Art ohne failClosed mit Gesamtgrenze: Ausfall lässt durch und meldet den Fehler", async () => {
    const art = Object.keys(S.WEITERE).find((a) => S.WEITERE[a].gesamt && S.GRENZEN[a] && !S.GRENZEN[a].failClosed);
    if (!art) return;   // heute tragen alle Arten mit Gesamtgrenze failClosed; dann gibt es nichts durchzulassen
    zustand.ausfall = true;
    try {
      const r = await S.gesamtGrenze(art);
      expect(r.frei).toBe(true);
      expect(typeof r.fehler).toBe("string");
    } finally { zustand.ausfall = false; }
  });
});

describe("MU2: bremse bei Ausfall der Ablage", () => {
  it("H18: die Grenze gilt dann je Prozess weiter — der Versuch über der Grenze kommt nicht durch, jeder darunter schon", async () => {
    const art = "stempeln";   // keine failClosed-Art: bei Ausfall zählt der Prozessspeicher weiter
    expect(S.GRENZEN[art].failClosed).toBeFalsy();
    const grenze = S.GRENZEN[art].versuche;
    const kennung = `mu2-ausfall-${++zaehler}`;
    zustand.ausfall = true;
    try {
      for (let i = 1; i <= grenze; i++) {
        const r = await S.bremse(art, kennung);
        expect(r.frei, `Versuch ${i}: ${JSON.stringify(r)}`).toBe(true);
        expect(typeof r.fehler, "der Ausfall wird gemeldet").toBe("string");
      }
      const r = await S.bremse(art, kennung);
      expect(r).toMatchObject({ frei: false, grund: "zu viele Versuche" });
      expect(r.wartet).toBe(S.GRENZEN[art].sperre);
      /* eine andere Kennung ist davon nicht betroffen */
      expect((await S.bremse(art, `${kennung}-andere`)).frei).toBe(true);
    } finally { zustand.ausfall = false; }
  });

  it("H17: eine sicherheitskritische Art (failClosed) gilt bei Ausfall der Ablage als gesperrt, nie als frei", async () => {
    expect(S.GRENZEN.anmelden.failClosed).toBe(true);
    zustand.ausfall = true;
    try {
      expect(await S.bremse("anmelden", `mu2-zu-${++zaehler}`)).toMatchObject({ frei: false, grund: "gesperrt" });
    } finally { zustand.ausfall = false; }
  });
});

describe("MU2: sperrversuchZaehlen bei voller Karte", () => {
  it("H21: ist die Karte der gezählten Herkünfte voll, wird nichts vergessen — für alle gilt die harte Sperre bis zum Fensterende", () => {
    const alt = S.SPERRVERSUCHE.speicher;
    S.sperrversuchZuruecksetzen();
    S.SPERRVERSUCHE.speicher = 2;
    try {
      expect(S.sperrversuchZaehlen("herkunft-a"), "erste Herkunft").toMatchObject({ gesamtHart: false });
      expect(S.sperrversuchZaehlen("herkunft-b"), "zweite Herkunft").toMatchObject({ gesamtHart: false });
      expect(S.gueltigeDurchlassen("herkunft-a"), "noch durchlässig").toBe(true);
      const voll = S.sperrversuchZaehlen("herkunft-c");
      expect(voll, "dritte Herkunft über der Obergrenze").toEqual({ hart: true, gesamtHart: true });
      for (const k of ["herkunft-a", "herkunft-b", "herkunft-c", "herkunft-d"]) expect(S.gueltigeDurchlassen(k), k).toBe(false);
    } finally { S.SPERRVERSUCHE.speicher = alt; S.sperrversuchZuruecksetzen(); }
    expect(S.gueltigeDurchlassen("herkunft-a"), "nach dem Zurücksetzen wieder offen").toBe(true);
  });
});
