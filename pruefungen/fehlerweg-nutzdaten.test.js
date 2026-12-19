/* ==========================================================================
   I13 (RG) — Der Fehlerweg und protokoll() tragen keine Nutzdaten

   Ein Fehler beim Lesen einer gespeicherten Datei (JSON.parse) nennt in seiner Meldung einen Ausschnitt des Inhalts
   (`Unexpected token 'x', "…Ausschnitt…" is not valid JSON`). bestand.mjs hängt diese Meldung an BESTAND_UNLESBAR; die Route
   schreibt sie in die Spur (protokoll) und in die Konsole, server.mjs gibt bei jedem unerwarteten Fehler den Stack aus.
   Hier: ein Monatsstand mit Personendaten und einem Syntaxfehler. Weder Antwort noch Spur noch Konsole nennen die Daten.
   Nur synthetische Daten, eigene temporäre Ablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import util from "node:util";
import { aufbauen } from "./hilfen/szenario.mjs";

const LIMIT = 60000;
const RAUM = "r-rg-i13";
/* Bei einem Wert ohne Anführungszeichen nennt V8 den Inhalt (bis etwa 40 Zeichen) in der Meldung. */
const GEHEIM = "Zzmarke";
let Z, nr = 0, ablage;

const person = (id, rolle) => ({ id, vorname: "V", nachname: `${GEHEIM}-${id}`, rolle, status: "aktiv", bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] });
const betrieb = () => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  personen: [person("al", "leitung"), person("am", "mitarbeiter")], abweichungen: { "am|2026-10-05": "F" }, nachrichten: [], notrufe: [], anfragen: [] });

beforeAll(async () => {
  Z = await aufbauen("rg-i13");
  ({ ablageSchluessel: ablage } = await import("../server/lib/codes.mjs"));
  const e = await Z.B.bestandSchreiben(Z.laden(), RAUM, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
}, LIMIT);
afterAll(async () => { vi.restoreAllMocks(); await Z.abbauen(); });

async function leitung(raum = RAUM) {
  const code = `RGIN-${String(++nr).padStart(4, "0")}-CODE`;
  await Z.K.kontoSchreiben(Z.laden(), ablage(code), { name: "leitung", bestand: raum, rolle: "leitung", person: "al", betrieb: 0, mandantId: "m1" });
  const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.daten.token).toBeTruthy();
  return a.daten.token;
}

/* Die Aufrufer kürzen die Meldung (bestand.mjs 120, daten.mjs 200, Konsole 300) VOR dem Bereinigen: je nach Länge der
   Raumkennung fehlt der Schwanz " is not valid JSON" (Review rg A3, Kennungen von 41 bis 64 Zeichen). */
const RAEUME = ["r-rg-i13", `r-rg-i13-${"k".repeat(32)}`, `r-rg-i13-${"l".repeat(43)}`, `r-rg-i13-${"m".repeat(55)}`];

describe("unlesbarer Monatsstand mit Personendaten", () => {
  it.each(RAEUME.map((r) => [r.length, r]))("Raumkennung mit %i Zeichen: Antwort, Konsole und Spur nennen keinen Ausschnitt der Daten, wohl aber Art und Ort des Fehlers", async (_n, raum) => {
    const e = await Z.B.bestandSchreiben(Z.laden(), raum, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
    const t = await leitung(raum);
    const [schluessel] = (await Z.laden().list({ prefix: `scherbe:${raum}:` })).blobs.map((x) => x.key);
    expect(schluessel, "Scherbe vorhanden").toBeTruthy();
    /* Als Text abgelegt, aber kein gültiges JSON: das Lesen als JSON nennt einen Ausschnitt in der Meldung. */
    await Z.laden().set(schluessel, `{"vorname":"V","nachname":${GEHEIM} Meier}`);
    const aus = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    /* Wie server.mjs beim Start: die Konsole gibt nur noch Bereinigtes aus (die Mocks sehen es). */
    (await import("../server/lib/fehlertext.mjs")).konsoleBereinigen(console);
    try {
      const r = await Z.bearer(Z.daten, "/api/vollausgabe", t);
      expect(r.status, JSON.stringify(r.daten)).toBe(503);
      expect(JSON.stringify(r.daten)).not.toContain(GEHEIM);
      const konsole = JSON.stringify([...aus.mock.calls, ...warn.mock.calls]);
      expect(konsole, "es wurde etwas zum Fehler ausgegeben").toContain("nicht lesbar");
      expect(konsole, "Konsole").not.toContain(GEHEIM);
      const spur = await (await import("../server/lib/schutz.mjs")).spurLesen(1);
      expect(spur.filter((z) => z.art === "fehler" && String(z.zusatz).includes(raum.slice(0, 20))).length, "Spur: Fehlerzeile").toBeGreaterThan(0);
      expect(JSON.stringify(spur), "Spur").not.toContain(GEHEIM);
    } finally { aus.mockRestore(); warn.mockRestore(); }
  }, LIMIT);
});

describe("die Bereinigung selbst", () => {
  it("server.mjs bereinigt die Konsole beim Start, vor dem ersten Handler", async () => {
    const { readFile } = await import("node:fs/promises");
    const q = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/import \{ konsoleBereinigen \} from "\.\/server\/lib\/fehlertext\.mjs"/);
    const i = q.indexOf("\nkonsoleBereinigen();");
    expect(i, "Aufruf vorhanden").toBeGreaterThan(0);
    expect(i, "vor dem Pfeffer-Start und den Handlern").toBeLessThan(q.indexOf("pfefferStartFehler()"));
  });
  it("die Konsole bleibt für andere Werte unverändert, die Bereinigung ist einmalig", async () => {
    const { konsoleBereinigen } = await import("../server/lib/fehlertext.mjs");
    const aus = [];
    const k = { error: (...a) => aus.push(a), warn: (...a) => aus.push(a) };
    konsoleBereinigen(k); konsoleBereinigen(k);
    const obj = { a: 1 };
    k.error("Frage: \"x\" is not valid JSON", obj, 3);
    expect(aus).toHaveLength(1);
    expect(aus[0][1]).toBe(obj);
    expect(aus[0][2]).toBe(3);
    expect(aus[0][0]).not.toContain('"x"');
  });
  it("fehlerBereinigen entfernt den Inhaltsausschnitt von JSON-Fehlern, nicht die Art des Fehlers", async () => {
    const { fehlerBereinigen } = await import("../server/lib/fehlertext.mjs");
    let meldung = "";
    try { JSON.parse(`{"n":${GEHEIM} Meier}`); } catch (e) { meldung = e.message; }
    expect(meldung, "Annahme: V8 nennt einen Ausschnitt").toContain(GEHEIM);
    const rein = fehlerBereinigen(`Bestand r: Monat nicht lesbar (${meldung})`);
    expect(rein).not.toContain(GEHEIM);
    expect(rein).toContain("Bestand r: Monat nicht lesbar");
    expect(fehlerBereinigen(new SyntaxError(meldung))).not.toContain(GEHEIM);
    const stapel = new SyntaxError(meldung).stack;
    expect(fehlerBereinigen(stapel)).not.toContain(GEHEIM);
    expect(fehlerBereinigen("ENOENT: Datei fehlt")).toBe("ENOENT: Datei fehlt");
    expect(fehlerBereinigen(undefined)).toBe("undefined");
  });

  /* Feste Meldungstexte (Node 22 und 24 nennen dieselbe Form), keine Abhängigkeit vom Host. */
  const MELDUNG = `Unexpected token 'Z', ..."nachname":${GEHEIM} Me"... is not valid JSON`;
  const KURZ = `Unexpected token 'Z', "${GEHEIM}" is not valid JSON`;

  it("jede Kürzung der Meldung (wie slice 120/160/200/300) lässt nie einen Teil des Ausschnitts stehen", async () => {
    const { fehlerBereinigen } = await import("../server/lib/fehlertext.mjs");
    for (const voll of [`Bestand r-x: Scherbe scherbe:r-x:m1:2026-10 nicht lesbar (${MELDUNG})`, `x (${KURZ})`]) {
      for (let n = 0; n <= voll.length; n++) {
        const rein = fehlerBereinigen(voll.slice(0, n));
        expect(rein, `Länge ${n}`).not.toMatch(/Zz|nachname":|"Z|Me"/);   // kollision-ok: feste Meldung, kein Zufall
      }
    }
  });
  it("Art, Ort, Schlüssel, Pfad und Syntaxfehler bleiben; nur der Ausschnitt geht", async () => {
    const { fehlerBereinigen } = await import("../server/lib/fehlertext.mjs");
    const a = fehlerBereinigen(`Pfad "a/b" und Schlüssel "scherbe:r:m1" kaputt: "x" is not valid JSON`);
    expect(a).toContain('Pfad "a/b" und Schlüssel "scherbe:r:m1" kaputt:');
    expect(a).not.toContain('"x"');
    const b = fehlerBereinigen(`SyntaxError: Unexpected token '}' in /pfad/zu/datei.js und später "y" is not valid JSON`);
    expect(b).toContain("Unexpected token '}' in /pfad/zu/datei.js");
    for (const ohne of ["Unexpected end of JSON input", "Expected ',' or '}' after property value in JSON at position 27 (line 1 column 28)",
      "Unterminated string in JSON at position 12", "ENOENT: no such file or directory, open '/data/centric/x'"])
      expect(fehlerBereinigen(ohne), ohne).toBe(ohne);
  });
  it("die Konsole behält cause, code, path und errors; ein Ausschnitt in der Ursache geht trotzdem", async () => {
    const { konsoleBereinigen } = await import("../server/lib/fehlertext.mjs");
    const aus = [];
    const k = { error: (...a) => aus.push(a), warn: (...a) => aus.push(a), log: (...a) => aus.push(a), info: (...a) => aus.push(a), debug: (...a) => aus.push(a) };
    konsoleBereinigen(k);
    const e = Object.assign(new Error("Lesen fehlgeschlagen", { cause: new SyntaxError(MELDUNG) }), { code: "EBUSY", path: "/data/x/y" });
    k.error("Fehler:", e);
    const text = util.inspect(aus[0][1]);
    for (const m of ["EBUSY", "/data/x/y", "Lesen fehlgeschlagen", "SyntaxError"]) expect(text, m).toContain(m);
    expect(text).not.toContain(GEHEIM);
    const heil = new Error("heil", { cause: "x" });
    k.warn(heil);
    expect(aus[1][0], "ohne Ausschnitt bleibt das Original").toBe(heil);
    /* Objekte und andere Ausgabewege */
    k.log({ fehler: MELDUNG }); k.info("a", { b: [KURZ] }); k.debug(MELDUNG);
    for (const a of aus.slice(2)) expect(util.inspect(a), "log/info/debug").not.toContain(GEHEIM);
    const o = { x: 1 };
    k.log(o);
    expect(aus[5][0], "Objekt ohne Ausschnitt bleibt").toBe(o);
  });
  it("Laufvermerke (aufraeumen, datenschutzlauf) und das Ergebnis der Raumlöschung tragen keinen Ausschnitt", async () => {
    const { vermerkBereinigen } = await import("../server/lib/fehlertext.mjs");
    const v = vermerkBereinigen({ fehler: [{ raum: null, grund: `Kern nicht lesbar: ${MELDUNG}` }, { schluessel: "k", grund: 5 }] });
    expect(JSON.stringify(v)).not.toContain(GEHEIM);
    expect(v.fehler[0].grund).toContain("Kern nicht lesbar:");
    const { readFile } = await import("node:fs/promises");
    for (const d of ["aufraeumen", "datenschutzlauf"]) {
      const q = await readFile(new URL(`../server/lib/${d}.mjs`, import.meta.url), "utf8");
      expect(q, d).toContain("store.setJSON(VERMERK, vermerkBereinigen(vermerk))");
    }
    /* Raumlöschung: ein Lesefehler mit Ausschnitt landet nie im Ergebnis. */
    const { raumLoeschen } = await import("../server/lib/raumloeschung.mjs");
    const echt = Z.laden();
    const stoert = new Proxy(echt, { get: (ziel, feld) => {
      if (feld === "get") return async (k, o) => { if (k === "konten") throw new SyntaxError(MELDUNG); return ziel.get(k, o); };
      const w = ziel[feld];
      return typeof w === "function" ? w.bind(ziel) : w;
    } });
    const r = await raumLoeschen(stoert, Z.ablageArbeit(), "r-rg-i13-loeschen");
    expect(r.vollstaendig).toBe(false);
    expect(JSON.stringify(r.fehler)).not.toContain(GEHEIM);
    expect(r.fehler.map((f) => f.schluessel)).toContain("konten");
  });
});
