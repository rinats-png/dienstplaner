/* ==========================================================================
   HÄRTUNG 11.12.2026 — Rumpfformen, Lesegrenzen, Kalenderdatei, Fehlertexte

   Geprüft werden die echten Handler im selben Prozess (pruefungen/hilfen/szenario.mjs), Uhr fest (nur Date):
     1  /einrichten: Ein Rumpf, der kein JSON-Objekt ist (null, Zahl, Liste, Text), wird wie ein leerer behandelt —
        Antwort 401 „Schlüssel stimmt nicht", keine Ausnahme.
     2  /zustellung/anmelden: Ein Rumpf, der kein JSON-Objekt ist, ergibt 400, keine Ausnahme.
     3  GET /api/bestand: Eine Person allein bringt die Raumgrenze nicht zum Greifen; die anderen Personen des Raums
        lesen weiter. Gegenprobe: Die Raumgrenze selbst greift weiter, wenn mehrere Personen zusammen sie erreichen.
     4  Kalenderdatei: Steuerzeichen (außer Tabulator) erscheinen nicht; Zeilenumbrüche bleiben maskiert.
     5  Feed unbekannt: 404 mit cache-control no-store.
     6  Rollenvergabe: Eine fehlende oder unbekannte Rolle wird mit einem eigenen Satz abgewiesen, nie mit „undefined".
     7  Dienstart-Uhrzeiten: Beim Schreiben nur SS:MM (Ende auch 24:00) für neue oder geänderte Werte; gespeicherte
        Altwerte bleiben speicherbar. Die Kalenderdatei lässt Termine mit anderer Form aus.
   Der Weg ohne Antwort bei einer Ausnahme nach gelesenem Rumpf (server.mjs) steht in haertung-1112-server.test.js.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { aufbauen, WIRT } from "./hilfen/szenario.mjs";

const LIMIT = 60000;
const FEST = Date.parse("2026-12-11T09:00:00Z");
const VERWALTUNG_PRUEF = "verwaltung-nur-zum-pruefen-haertung-1112-7d41";
let Z, SCH, einrichten, baueICS, darfVergeben, pruefeRollenwechsel, dienstartenFehler;
let herkunftZaehler = 0;
const herkunft = () => `10.211.${Math.floor(++herkunftZaehler / 250) + 1}.${(herkunftZaehler % 250) + 1}`;

const ADMIN_VORHER = process.env.CENTRIC_ADMIN;
const GRENZEN_VORHER = {};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FEST);
  process.env.CENTRIC_ADMIN = VERWALTUNG_PRUEF;
  Z = await aufbauen("haertung-1112");
  SCH = await import("../server/lib/schutz.mjs");
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  ({ baueICS } = await import("../server/funktionen/kalender.mjs"));
  ({ darfVergeben, pruefeRollenwechsel } = await import("../server/lib/rollenvergabe.mjs"));
  ({ dienstartenFehler } = await import("../server/lib/gestalt.mjs"));
  for (const art of ["lesen", "bestandlesen"]) GRENZEN_VORHER[art] = SCH.GRENZEN[art];
}, LIMIT);

afterAll(async () => {
  for (const [art, g] of Object.entries(GRENZEN_VORHER)) SCH.GRENZEN[art] = g;
  if (ADMIN_VORHER === undefined) delete process.env.CENTRIC_ADMIN; else process.env.CENTRIC_ADMIN = ADMIN_VORHER;
  vi.useRealTimers();
  await Z.abbauen();
});

beforeEach(async () => {
  await Z.taktLeeren();
});

/** Rohe Anfrage mit genau diesem Rumpftext (kein JSON.stringify eines Objekts). */
const roh = (pfad, rumpfText, { token = null, methode = "POST" } = {}) => {
  const kopf = { host: WIRT, "x-forwarded-for": herkunft(), "content-type": "application/json" };
  if (token) kopf.authorization = `Bearer ${token}`;
  return new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, body: rumpfText });
};

describe("1 /einrichten: Rumpf ohne Objekt", () => {
  for (const rumpf of ["null", "42", "[]", "\"text-haertung\"", "true"]) {
    it(`Rumpf ${rumpf} → 401, keine Ausnahme`, async () => {
      const a = await einrichten(roh("/einrichten", rumpf), {});
      expect(a.status).toBe(401);
      expect((await a.json()).fehler).toBe("Verwaltungsschlüssel stimmt nicht.");
    }, LIMIT);
  }
  it("Gegenprobe: ein Objekt mit falschem Schlüssel ergibt dieselbe Absage", async () => {
    const a = await einrichten(roh("/einrichten", JSON.stringify({ verwaltung: "falsch-haertung-1112" })), {});
    expect(a.status).toBe(401);
  }, LIMIT);
});

describe("2 /zustellung/anmelden: Rumpf ohne Objekt", () => {
  it("null, Zahl und Liste → 400, keine Ausnahme; Objekt ohne Anmeldung ebenso 400", async () => {
    const raum = Z.raum("zustellung-rumpf");
    await Z.betriebAnlegen(raum, { rolle: "mitarbeiter" });
    const { token } = await Z.legacySitzung(raum, { rolle: "mitarbeiter", person: "p_2" });
    for (const rumpf of ["null", "7", "[]", "{}"]) {
      const a = await Z.zustellung(roh("/zustellung/anmelden", rumpf, { token }), {});
      expect(a.status, `Rumpf ${rumpf}`).toBe(400);
    }
  }, LIMIT);
});

describe("3 GET /api/bestand: Anteil einer Person an der Raumgrenze", () => {
  const RAUM_GRENZE = 10;   // kleine Grenze, gleiche Mechanik (die Ablage ist langsam)
  const person = (id) => ({ id, vorname: `V-${id}`, nachname: `N-${id}`, rolle: "mitarbeiter", status: "aktiv",
    zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE" });
  /** Ein eigener Raum je Fall: Die Bremse zählt auch im Prozessspeicher, die Uhr steht. */
  const raumMitDrei = async (was) => {
    const raum = Z.raum(was);
    const e = await Z.B.bestandSchreiben(Z.laden(), raum, { version: 5, mandanten: [{ id: "m1", name: "Haus Lesegrenze",
      einheiten: [{ id: "e1", name: "Bereich 1" }], personen: [person("p_a"), person("p_b"), person("p_c")] }] }, { durch: "Pruefung" });
    expect(e.ok).toBe(true);
    const t = [];
    for (const p of ["p_a", "p_b", "p_c"]) t.push((await Z.legacySitzung(raum, { rolle: "mitarbeiter", person: p })).token);
    return t;
  };

  beforeAll(() => {
    SCH.GRENZEN.lesen = { ...SCH.GRENZEN.lesen, versuche: RAUM_GRENZE };
    SCH.GRENZEN.bestandlesen = { ...SCH.GRENZEN.bestandlesen, versuche: RAUM_GRENZE };
  });

  const lesen = (t) => Z.bearer(Z.daten, "/api/bestand", t);

  it("der Anteil ist die Hälfte der Raumgrenze, nie unter 1", () => {
    expect(SCH.lesenAnteilGrenze(1)).toBe(Math.floor(SCH.lesenGrenze(1) / 2));
    expect(SCH.lesenAnteilGrenze(SCH.LESEN_BYTES_JE_MINUTE * 10)).toBe(1);
    expect(SCH.GRENZEN["lesen-raum-anteil"].sperre).toBeGreaterThanOrEqual(SCH.GRENZEN["lesen-raum-anteil"].fenster);
    expect(SCH.GRENZEN["lesen-raum-anteil"].versuche).toBe(Math.floor(SCH.GRENZEN["lesen-raum"].versuche / 2));
  });

  it("eine Person erreicht ihren Anteil (429), die anderen Personen des Raums lesen weiter", async () => {
    const [tA, tB, tC] = await raumMitDrei("lesegrenze-eine");
    const anteil = SCH.lesenAnteilGrenze(undefined);
    expect(anteil).toBeLessThan(RAUM_GRENZE);
    for (let i = 0; i < anteil; i++) expect((await lesen(tA)).status, `Abruf ${i + 1}`).toBe(200);
    for (let i = 0; i < RAUM_GRENZE; i++) expect((await lesen(tA)).status).toBe(429);
    expect((await lesen(tB)).status).toBe(200);
    expect((await lesen(tC)).status).toBe(200);
  }, LIMIT);

  it("Gegenprobe: mehrere Personen zusammen erreichen die Raumgrenze weiterhin", async () => {
    const [tA, tB, tC] = await raumMitDrei("lesegrenze-alle");
    const anteil = SCH.lesenAnteilGrenze(undefined);
    const grenze = SCH.lesenGrenze(undefined);
    let erfolgreich = 0;
    for (const t of [tA, tB, tC]) {
      for (let i = 0; i < anteil; i++) if ((await lesen(t)).status === 200) erfolgreich++;
    }
    expect(erfolgreich).toBe(grenze);
    expect((await lesen(tC)).status).toBe(429);
  }, LIMIT);
});

describe("3b GET /api/bestand: Anteilgrenze mit fortschreitender Uhr (echte Grenzen)", () => {
  const person = (id) => ({ id, vorname: `V-${id}`, nachname: `N-${id}`, rolle: "mitarbeiter", status: "aktiv",
    zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE" });
  const DAUER_S = 240;          // vier Fenster
  const VERSUCHE_JE_S = 25;     // Person A, solange sie nicht warten muss

  beforeAll(() => { for (const [art, g] of Object.entries(GRENZEN_VORHER)) SCH.GRENZEN[art] = g; });

  it("Person A befolgt Retry-After und liest so oft wie möglich: Person B (1×/s) wird nie gesperrt", async () => {
    const start = Date.parse("2026-12-11T10:00:00Z");
    vi.setSystemTime(start);
    try {
      const raum = Z.raum("anteil-uhr");
      const e = await Z.B.bestandSchreiben(Z.laden(), raum, { version: 5, mandanten: [{ id: "m1", name: "Haus Anteil",
        einheiten: [{ id: "e1", name: "Bereich 1" }], personen: [person("p_a"), person("p_b")] }] }, { durch: "Pruefung" });
      expect(e.ok).toBe(true);
      const tA = (await Z.legacySitzung(raum, { rolle: "mitarbeiter", person: "p_a" })).token;
      const tB = (await Z.legacySitzung(raum, { rolle: "mitarbeiter", person: "p_b" })).token;
      let aWartetBis = 0, aErfolge = 0, aAbsagen = 0;
      const bAbsagen = [];
      for (let s = 0; s < DAUER_S; s++) {
        vi.setSystemTime(start + s * 1000);
        if (s >= aWartetBis) {
          for (let i = 0; i < VERSUCHE_JE_S; i++) {
            const r = await Z.bearer(Z.daten, "/api/bestand", tA);
            if (r.status === 200) { aErfolge++; continue; }
            expect(r.status).toBe(429);
            aAbsagen++;
            aWartetBis = s + Math.max(1, Number(r.daten.wartet) || 1);
            break;
          }
        }
        const rb = await Z.bearer(Z.daten, "/api/bestand", tB);
        if (rb.status !== 200) bAbsagen.push(`${s}s:${rb.status}`);
      }
      expect(bAbsagen, "B nie gesperrt").toEqual([]);
      expect(aAbsagen, "A wurde gebremst").toBeGreaterThan(0);
      expect(aErfolge, "A liest im Schnitt höchstens die Hälfte der Raumgrenze je Minute")
        .toBeLessThanOrEqual(Math.floor(SCH.GRENZEN.lesen.versuche / 2) * (DAUER_S / 60));   // kleiner Raum: Raumgrenze = GRENZEN.lesen
    } finally { vi.setSystemTime(FEST); }
  }, 180_000);
});

describe("4 Kalenderdatei: Steuerzeichen", () => {
  const termin = { id: "d-haertung-1112", datum: "2026-12-14", von: "06:00", endDatum: "2026-12-14", bisZeit: "14:00",
    titel: "Früh\u0000dienst\u0007", text: "Zeile eins\r\nZeile zwei\u001B[0m\tTab", ort: "Ort\u007FA" };
  const datei = () => baueICS("Haus\u0000Nord\u000B\r\nBEGIN:VEVENT", [termin], new Date(FEST));

  it("kein Steuerzeichen außer CR/LF der Zeilenenden und Tabulator", () => {
    const ohneZeilenenden = datei().replace(/\r\n/g, "");
    expect(ohneZeilenenden).not.toMatch(/[\u0000-\u0008\u000A-\u001F\u007F]/);
    expect(ohneZeilenenden).toContain("\t");
  });

  it("Zeilenumbrüche im Namen bleiben maskiert: genau ein Termin, Name in einer Zeile", () => {
    const d = datei();
    expect(d.match(/^BEGIN:VEVENT$/gm)).toHaveLength(1);
    expect(d).toContain("X-WR-CALNAME:Dienstplan HausNord\\nBEGIN:VEVENT");
    expect(d).toContain("SUMMARY:Frühdienst");
    expect(d).toContain("LOCATION:OrtA");
  });

  it("Gegenprobe: gewöhnlicher Text bleibt unverändert", () => {
    const d = baueICS("Haus Süd", [{ ...termin, titel: "Spätdienst", text: "", ort: "" }], new Date(FEST));
    expect(d).toContain("X-WR-CALNAME:Dienstplan Haus Süd");
    expect(d).toContain("SUMMARY:Spätdienst");
  });
});

describe("5 Feed unbekannt", () => {
  it("404 mit cache-control no-store", async () => {
    const geheim = "unbekannt-haertung-1112-abcdefghijklmn";
    const a = await Z.kalender(new Request(`http://${WIRT}/kalender/feed/${geheim}.ics`,
      { headers: { host: WIRT, "x-forwarded-for": herkunft() } }), {});
    expect(a.status).toBe(404);
    expect(a.headers.get("cache-control")).toBe("no-store");
  }, LIMIT);
  it("zu kurzes Geheimnis: ebenso", async () => {
    const a = await Z.kalender(new Request(`http://${WIRT}/kalender/feed/kurz.ics`,
      { headers: { host: WIRT, "x-forwarded-for": herkunft() } }), {});
    expect(a.status).toBe(404);
    expect(a.headers.get("cache-control")).toBe("no-store");
  }, LIMIT);
});

describe("6 Rollenvergabe: fehlende oder unbekannte Rolle", () => {
  it("undefined, Zahl und unbekannter Text: eigener Satz, abgewiesen", () => {
    for (const ziel of [undefined, null, 7, "rolle-unbekannt-1112", "__proto__", "constructor"]) {
      const u = darfVergeben("leitung", ziel, undefined);
      expect(u.ok, String(ziel)).toBe(false);
      expect(u.grund).toBe("Unbekannte oder fehlende Rolle.");
      expect(u.grund).not.toContain("undefined");
    }
  });
  it("Gegenprobe: bekannte Rollen wie bisher", () => {
    expect(darfVergeben("leitung", "planer", undefined)).toEqual({ ok: true, grund: null });
    expect(darfVergeben("planer", "leitung", undefined).grund).toBe("„leitung\" liegt nicht unterhalb der eigenen Rolle.");
    expect(darfVergeben("leitung", "betreiber", undefined).ok).toBe(false);
  });
  it("bestehender Person die Rolle entzogen (fehlt): abgewiesen mit eigenem Satz", () => {
    const r = pruefeRollenwechsel([{ id: "p_alt", rolle: "mitarbeiter" }], [{ id: "p_alt" }], "leitung");
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("Unbekannte oder fehlende Rolle.");
  });
});

describe("7 Dienstart-Uhrzeiten", () => {
  const MINDEST = { mo_do: 0, fr: 0, sa: 0, so: 0 };
  const da = (start, ende, id = "F") => ({ id, name: "Früh", start, ende, pause: 30, mindest: MINDEST });
  const stand = (...liste) => ({ version: 5, mandanten: [{ id: "m1", dienstarten: liste }] });

  it("neue Dienstart: Beginn oder Ende ohne Form SS:MM → Fehler mit Feld", () => {
    for (const [start, ende, feld] of [["06:00\r\nX-HAERTUNG", "14:00", "start"], ["6 Uhr", "14:00", "start"], ["25:00", "14:00", "start"],
      ["24:00", "06:00", "start"], ["06:00", "14:00\u0000", "ende"], ["06:00", "24:01", "ende"], ["06:00", 1400, "ende"]]) {
      const f = dienstartenFehler(stand(da(start, ende)), null);
      expect(f, `${JSON.stringify(start)}/${JSON.stringify(ende)}`).not.toBeNull();
      expect(f.feld).toBe(`mandanten[0].dienstarten[0].${feld}`);
    }
  });

  it("Gegenprobe: gültige Zeiten, Ende 24:00 und fehlende Angaben bleiben erlaubt", () => {
    expect(dienstartenFehler(stand(da("06:00", "14:00"), da("22:00", "06:00", "N"), da("16:00", "24:00", "S")), null)).toBeNull();
    expect(dienstartenFehler(stand(da(undefined, undefined), da("", "", "U"), da(null, null, "V")), null)).toBeNull();
  });

  it("gespeicherter Altwert bleibt speicherbar; eine Änderung wird geprüft", () => {
    const alt = stand(da("6:00", "14:00"));
    expect(dienstartenFehler(stand(da("6:00", "14:00")), alt)).toBeNull();
    expect(dienstartenFehler(stand(da("6 Uhr", "14:00")), alt)?.feld).toBe("mandanten[0].dienstarten[0].start");
    expect(dienstartenFehler(stand(da("06:00", "14:00")), alt)).toBeNull();
  });

  it("Kalenderdatei: Termine mit anderer Form werden ausgelassen, gültige bleiben", () => {
    const gut = { id: "d-gut-1112", datum: "2026-12-14", von: "06:00", endDatum: "2026-12-14", bisZeit: "14:00", titel: "Gut-1112", text: "", ort: "" };
    const schlecht = [
      { ...gut, id: "d-s1-1112", titel: "Schlecht-1112-a", von: "06:00\r\nX-HAERTUNG:1" },
      { ...gut, id: "d-s2-1112", titel: "Schlecht-1112-b", bisZeit: "6 Uhr" },
      { ...gut, id: "d-s3-1112", titel: "Schlecht-1112-c", datum: "2026-12-14\nX" },
      { ...gut, id: "d-s4-1112", titel: "Schlecht-1112-d", ganztags: true, bis: "morgen" },
    ];
    const d = baueICS("Haus", [gut, ...schlecht, { ...gut, id: "d-ende-1112", titel: "Ende-1112", bisZeit: "24:00" }], new Date(FEST));
    expect(d.match(/^BEGIN:VEVENT$/gm)).toHaveLength(2);
    expect(d).toContain("SUMMARY:Gut-1112");
    expect(d).toContain("SUMMARY:Ende-1112");
    expect(d).not.toContain("Schlecht-1112");
    expect(d).not.toContain("X-HAERTUNG");
  });

  it("PUT /api/bestand: neue Dienstart mit ungültigem Beginn → 422, gültige → 200", async () => {
    const raum = Z.raum("dienstart-zeit");
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    const { token } = await Z.legacySitzung(raum, { rolle: "leitung", person: "p_1" });
    const schreiben = async (dienstart) => {
      const g = await Z.bearer(Z.daten, "/api/bestand", token);
      expect(g.status).toBe(200);
      const b = JSON.parse(JSON.stringify(g.daten.bestand));
      b.mandanten[0].dienstarten = [...(b.mandanten[0].dienstarten || []), dienstart];
      return Z.bearer(Z.daten, "/api/bestand", token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
    };
    const r1 = await schreiben(da("06:00\r\nX-HAERTUNG", "14:00", "F1112"));
    expect(r1.status, JSON.stringify(r1.daten)).toBe(422);
    expect(r1.daten.feld).toMatch(/dienstarten\[\d+\]\.start$/);
    const r2 = await schreiben(da("06:00", "14:00", "F1112"));
    expect(r2.status, JSON.stringify(r2.daten)).toBe(200);
  }, LIMIT);
});
