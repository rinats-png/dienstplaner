/* ==========================================================================
   BREMSE — der prozesslokale Zähler und entlasten()

   bremse() zählt Versuche an drei Stellen: in der Ablage, optional atomar
   im Fremddienst und in einer Karte im Speicher des Prozesses. entlasten()
   nimmt nach einem Erfolg alle drei zurück — der Speicher wurde dabei
   lange übersehen, was auf kurzlebigen Funktionsinstanzen nicht auffiel.
   Auf einem dauerhaften Server hätte es nach acht Anmeldungen hinter
   derselben Adresse auch die richtigen ausgesperrt. Das darf nicht wieder
   passieren.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Gezielte Störungen der Ablage. Die echte Ablage bleibt darunter; nur wenn
   `stoerung` für eine Methode und einen Schlüssel ja sagt, wirft der Aufruf
   wie ein Plattenfehler (EIO). */
const { stoerung } = vi.hoisted(() => ({ stoerung: { wirft: null, nach: null } }));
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
          return async (...args) => {
            const key = typeof args[0] === "string" ? args[0]
              : args[0] && args[0].prefix !== undefined ? args[0].prefix : "";
            if (stoerung.wirft && stoerung.wirft(String(name), key, ablage)) {
              const e = new Error(`EIO: gestört (${String(name)} ${key})`);
              /** @type {any} */ (e).code = "EIO";
              throw e;
            }
            const res = await wert.apply(ziel, args);
            if (stoerung.nach) await stoerung.nach(String(name), key, ablage);
            return res;
          };
        },
      });
    },
  };
});

let wurzel, bremse, entlasten, gesamtGrenze, zuVielAntwort, GRENZEN, WEITERE, GLEICHZEITIG_DICHT, notbremse, NOTGRENZEN;

/* Jeder Bremsaufruf geht mehrfach auf die Platte; auf einem belasteten
   Rechner dauert eine Reihe von hundert Aufrufen mehr als fünf Sekunden. */
vi.setConfig({ testTimeout: 30000 });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-bremse-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  delete process.env.REDIS_REST_URL;
  ({ bremse, entlasten, gesamtGrenze, zuVielAntwort, GRENZEN, WEITERE, GLEICHZEITIG_DICHT, notbremse, NOTGRENZEN } =
    await import("../server/lib/schutz.mjs"));
});

afterEach(() => {
  stoerung.wirft = null;
  stoerung.nach = null;
  vi.useRealTimers();
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

/** Ein Zeitpunkt `vorMs` vor einer vollen Fenstergrenze von `fenster` Sekunden. */
function vorGrenze(fenster, vorMs) {
  const p = fenster * 1000;
  const grenze = Math.ceil((Date.now() + 10 * p) / p) * p;
  return grenze - vorMs;
}

/** Index (1-basiert) des ersten gebremsten Versuchs, sonst null. */
const ersteSperre = (liste) => { const i = liste.findIndex((b) => b.frei === false); return i < 0 ? null : i + 1; };

describe("Die Bremse für das Anmelden", () => {
  it("lässt so viele Fehlversuche zu, wie die Grenze nennt, und dann keinen mehr", async () => {
    const k = "a:fehlversuche";
    for (let i = 1; i <= GRENZEN.anmelden.versuche; i++)
      expect((await bremse("anmelden", k)).frei, `Versuch ${i}`).toBe(true);
    const zuViel = await bremse("anmelden", k);
    expect(zuViel.frei).toBe(false);
    expect(zuViel.wartet).toBeGreaterThan(0);
  });

  it("hält die Sperre auch über den lokalen Zähler hinaus", async () => {
    /* Einmal gesperrt, bleibt gesperrt — unabhängig davon, welcher der
       drei Zähler die Grenze gerissen hat. */
    expect((await bremse("anmelden", "a:fehlversuche")).frei).toBe(false);
  });

  it("zählt erfolgreiche Anmeldungen nicht gegen die Adresse", async () => {
    /* Das Bild aus dem Betrieb: eine Station, ein Anschluss, ein Dutzend
       Personen, die sich nacheinander mit richtigem Code anmelden. */
    const k = "a:station";
    for (let i = 1; i <= GRENZEN.anmelden.versuche * 2; i++) {
      const b = await bremse("anmelden", k);
      expect(b.frei, `Anmeldung ${i}`).toBe(true);
      await entlasten("anmelden", k);
    }
  });

  it("setzt nach einem Erfolg auch den Speicherzähler zurück", async () => {
    const k = "a:vertippt";
    const fast = GRENZEN.anmelden.versuche - 1;
    for (let i = 0; i < fast; i++) expect((await bremse("anmelden", k)).frei).toBe(true);
    await entlasten("anmelden", k);                       // richtig eingegeben
    for (let i = 0; i < fast; i++)                        // wieder vertippt — von vorn gezählt
      expect((await bremse("anmelden", k)).frei, `nach Erfolg, Versuch ${i + 1}`).toBe(true);
  });

  it("entlastet nur die genannte Kennung", async () => {
    const k1 = "a:eins", k2 = "a:zwei";
    for (let i = 0; i < GRENZEN.anmelden.versuche; i++) { await bremse("anmelden", k1); await bremse("anmelden", k2); }
    await entlasten("anmelden", k1);
    expect((await bremse("anmelden", k1)).frei).toBe(true);
    expect((await bremse("anmelden", k2)).frei).toBe(false);
  });
});

/* ==========================================================================
   FENSTERGRENZE (WP-46)

   Das Zählfenster war fest: An jeder vollen Fünf-Minuten-Grenze begannen alle
   Zähler bei null. Lag die Grenze mitten in einer Versuchsreihe, kamen bis zu
   zweimal acht Fehlversuche durch — belegt im CI-Lauf 41493388310 (14 × 401,
   gesperrt ab „nie“). Jetzt zählt das vorige Fenster anteilig mit.
   ========================================================================== */
describe("Die Bremse an der Fenstergrenze", () => {
  it("sperrt spätestens beim neunten Versuch, auch wenn eine Grenze mitten in der Reihe liegt (CI-Bild)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = vorGrenze(GRENZEN.anmelden.fenster, 1800);
    const stati = [];
    for (let i = 0; i < 14; i++) {
      vi.setSystemTime(start + i * 250);
      stati.push(await bremse("anmelden", "a:grenze-ci"));
    }
    const ab = ersteSperre(stati);
    expect(ab, JSON.stringify(stati.map((b) => b.frei))).not.toBeNull();
    expect(ab).toBeLessThanOrEqual(GRENZEN.anmelden.versuche + 1);
    expect(stati.slice(ab - 1).every((b) => b.frei === false)).toBe(true);
  });

  it("hält die Grenze für jede Lage der Grenze innerhalb der Reihe", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const g = GRENZEN.anmelden;
    for (let vorher = 1; vorher <= g.versuche; vorher++) {
      const k = `a:grenze-lage-${vorher}`;
      /* `vorher` Versuche kurz vor der Grenze, der Rest kurz danach. */
      const basis = vorGrenze(g.fenster, vorher * 100 - 50);
      const stati = [];
      for (let i = 0; i < g.versuche + 4; i++) {
        vi.setSystemTime(basis + i * 100);
        stati.push(await bremse("anmelden", k));
      }
      const ab = ersteSperre(stati);
      expect(ab, `Grenze nach ${vorher} Versuchen: ${JSON.stringify(stati.map((b) => b.frei))}`)
        .not.toBeNull();
      expect(ab).toBeLessThanOrEqual(g.versuche + 1);
    }
  });

  it("vergisst alte Versuche: ein volles Fenster später ist wieder alles frei", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const g = GRENZEN.anmelden;
    const start = vorGrenze(g.fenster, 1000);
    for (let i = 0; i < g.versuche; i++) {
      vi.setSystemTime(start + i * 10);
      expect((await bremse("anmelden", "a:vergessen")).frei).toBe(true);
    }
    const spaeter = start + 1000 + g.fenster * 1000 + 1000;
    for (let i = 0; i < g.versuche; i++) {
      vi.setSystemTime(spaeter + i * 10);
      expect((await bremse("anmelden", "a:vergessen")).frei, `Versuch ${i + 1}`).toBe(true);
    }
  });

  it("entlastet nach einem Erfolg auch das vorige Fenster", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const g = GRENZEN.anmelden;
    const start = vorGrenze(g.fenster, 500);
    for (let i = 0; i < g.versuche - 1; i++) {                 // vertippt, kurz vor der Grenze
      vi.setSystemTime(start + i * 10);
      expect((await bremse("anmelden", "a:ueber-grenze")).frei).toBe(true);
    }
    vi.setSystemTime(start + 1000);                            // nach der Grenze: richtig
    await entlasten("anmelden", "a:ueber-grenze");
    for (let i = 0; i < g.versuche - 1; i++) {
      vi.setSystemTime(start + 1000 + i * 10);
      expect((await bremse("anmelden", "a:ueber-grenze")).frei, `nach Erfolg, Versuch ${i + 1}`).toBe(true);
    }
  });

  it("nach Ablauf der Sperre ist der erste Versuch frei — erneuter Missbrauch steigert weiter", async () => {
    /* Review N1: Das vorige Fenster zählte nach der Sperre gewichtet weiter.
       Wer Retry-After befolgte, wurde sofort wieder gesperrt, doppelt so
       lange. Die Sperre trägt die Strafe, der Zählstand wird beim Sperren
       geleert. */
    vi.useFakeTimers({ toFake: ["Date"] });
    const g = GRENZEN.anmelden;
    const k = "a:retry-after";
    const p = g.fenster * 1000;
    const start = Math.ceil((Date.now() + 10 * p) / p) * p + 10000;   // 10 s nach Fensterbeginn
    let b;
    for (let i = 0; i <= g.versuche; i++) {
      vi.setSystemTime(start + i * 100);
      b = await bremse("anmelden", k);
    }
    expect(b.frei).toBe(false);
    expect(b.wartet).toBe(g.sperre);
    const nach = start + g.versuche * 100 + (b.wartet + 1) * 1000;
    vi.setSystemTime(nach);
    const erster = await bremse("anmelden", k);
    expect(erster.frei, JSON.stringify(erster)).toBe(true);
    /* Wer danach wieder anrennt, wird wieder gesperrt — mit doppelter Dauer. */
    let zweite = erster, n = 1;
    while (zweite.frei && n < 3 * g.versuche) {
      vi.setSystemTime(nach + n * 100);
      zweite = await bremse("anmelden", k);
      n++;
    }
    expect(zweite.frei).toBe(false);
    expect(n).toBe(g.versuche + 1);
    expect(zweite.wartet).toBe(g.sperre * 2);
  });

  it("entlastet auch den atomaren Zähler (laufendes und voriges Fenster)", async () => {
    /* Review N3: entlasten() ließ die Redis-Schlüssel stehen. */
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      aufrufe.push({ url: String(url), rumpf: JSON.parse(init.body) });
      return new Response(JSON.stringify([{ result: 1 }, { result: 1 }, { result: null }]),
        { status: 200, headers: { "content-type": "application/json" } });
    });
    process.env.REDIS_REST_URL = "https://redis.invalid";
    process.env.REDIS_REST_TOKEN = "nur-pruefung";
    try {
      await entlasten("anmelden", "a:redis");
    } finally {
      delete process.env.REDIS_REST_URL;
      delete process.env.REDIS_REST_TOKEN;
      vi.unstubAllGlobals();
    }
    const f = Math.floor(Date.now() / 1000 / GRENZEN.anmelden.fenster);
    const geloescht = aufrufe.flatMap((a) => a.rumpf).filter((c) => c[0] === "DEL").map((c) => c[1]);
    expect(geloescht).toContain(encodeURIComponent(`centric:takt:anmelden:a:redis:${f}`));
    expect(geloescht).toContain(encodeURIComponent(`centric:takt:anmelden:a:redis:${f - 1}`));
  });

  it("gilt auch für die Notbremse", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const n = NOTGRENZEN["anmelden-konto"];
    const start = vorGrenze(n.fenster, 1000);
    const stati = [];
    for (let i = 0; i < 2 * n.versuche - 2; i++) {             // je knapp unter der Grenze je Fenster
      vi.setSystemTime(start + Math.floor(i * 2000 / (2 * n.versuche - 2)));
      stati.push(notbremse("anmelden-konto", "a:not-grenze"));
    }
    const ab = ersteSperre(stati);
    expect(ab, JSON.stringify(stati.map((b) => b.frei))).not.toBeNull();
    expect(ab).toBeLessThanOrEqual(n.versuche + 1);
  });
});

/* ==========================================================================
   FAIL-CLOSED (WP-46)

   Vorher gab bremse() bei jeder Ausnahme der Ablage `{frei: true}` zurück —
   und der Speicherzähler lief erst nach den Ablagezugriffen, eine frühe
   Ausnahme übersprang ihn also mit. Ein beschädigter Sperreintrag öffnete
   die Bremse damit dauerhaft. Jetzt: Ablagefehler → weiterzählen im
   Prozessspeicher; unlesbarer Sperreintrag → gesperrt.
   ========================================================================== */
describe("Die Bremse bei kaputter Ablage", () => {
  it("bleibt gesperrt, wenn der Sperreintrag beschädigt ist", async () => {
    const k = "a:kaputte-sperre";
    for (let i = 0; i <= GRENZEN.anmelden.versuche; i++) await bremse("anmelden", k);
    expect((await bremse("anmelden", k)).frei).toBe(false);
    const ort = path.join(wurzel, "centric-takt");
    const datei = (await readdir(ort)).find((n) => n.startsWith("sperre%3Aanmelden%3Aa%3Akaputte-sperre"));
    expect(datei).toBeTruthy();
    await writeFile(path.join(ort, datei), "{kaputt");
    const danach = [];
    for (let i = 0; i < 20; i++) danach.push(await bremse("anmelden", k));
    expect(danach.every((b) => b.frei === false), JSON.stringify(danach[0])).toBe(true);
    expect(danach[0].wartet).toBeGreaterThan(0);
  });

  it("lässt nichts durch, wenn sich die Sperre nicht schreiben lässt", async () => {
    const k = "a:sperre-unschreibbar";
    stoerung.wirft = (methode, key) => methode === "setJSON" && key.startsWith("sperre:");
    const stati = [];
    for (let i = 0; i < GRENZEN.anmelden.versuche + 6; i++) stati.push(await bremse("anmelden", k));
    expect(stati.slice(0, GRENZEN.anmelden.versuche).every((b) => b.frei)).toBe(true);
    expect(stati.slice(GRENZEN.anmelden.versuche).every((b) => b.frei === false),
      JSON.stringify(stati.slice(GRENZEN.anmelden.versuche))).toBe(true);
  });

  it("zählt bei Schreib- und Listenausfall im Prozessspeicher weiter", async () => {
    const k = "a:ablage-weg";
    stoerung.wirft = (methode) => methode !== "get";
    const stati = [];
    for (let i = 0; i < GRENZEN.anmelden.versuche + 6; i++) stati.push(await bremse("anmelden", k));
    expect(stati.slice(0, GRENZEN.anmelden.versuche).every((b) => b.frei)).toBe(true);
    expect(stati.slice(GRENZEN.anmelden.versuche).every((b) => b.frei === false)).toBe(true);
    /* Der Ausfall bleibt nicht stumm. */
    expect(stati.every((b) => typeof b.fehler === "string" && b.fehler.length > 0)).toBe(true);
  });

  it("lässt nichts durch, wenn sich der Sperreintrag nicht lesen lässt (Plattenfehler)", async () => {
    /* Eine Langzeitsperre aus einem früheren Prozess: Im Speicher ist von
       ihr nichts bekannt. Ein Lesefehler darf sie nicht übergehen. */
    const k = "a:sperre-unlesbar-eio";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const jetzt = Math.floor(Date.now() / 1000);
    await getStore({ name: "centric-takt" }).setJSON(`sperre:anmelden:${k}`, { bis: jetzt + 7200, seit: jetzt, stufe: 4 });
    stoerung.wirft = (methode, key) => methode === "get" && key.startsWith("sperre:");
    const stati = [];
    for (let i = 0; i < 5; i++) stati.push(await bremse("anmelden", k));
    expect(stati.every((b) => b.frei === false), JSON.stringify(stati[0])).toBe(true);
    expect(stati.every((b) => typeof b.fehler === "string")).toBe(true);
    /* Ist die Ablage wieder da, gilt die gespeicherte Sperre — sie wurde
       nicht durch eine kürzere ersetzt. */
    stoerung.wirft = null;
    const b = await bremse("anmelden", k);
    expect(b.frei).toBe(false);
    expect(b.wartet).toBeGreaterThan(GRENZEN.anmelden.sperre);
  });

  it("Plattenfehler am Sperreintrag: lesen bleibt frei (gezählt), anmelden gesperrt", async () => {
    /* Nur sicherheitskritische Arten (failClosed) sperren bei einem
       Lesefehler der Sperre. Lesen, Schreiben und Co. zählen degradiert im
       Speicher weiter — ein Plattenfehler im Zählerstore soll nicht die
       ganze Anwendung lahmlegen. */
    stoerung.wirft = (methode, key) => methode === "get" && key.startsWith("sperre:");
    const lesen = [];
    for (let i = 0; i < 5; i++) lesen.push(await bremse("lesen", "s:platte-lesen"));
    expect(lesen.every((b) => b.frei === true), JSON.stringify(lesen[0])).toBe(true);
    expect(lesen.every((b) => typeof b.fehler === "string")).toBe(true);
    /* Gezählt wird trotzdem: über der Grenze ist auch Lesen zu. */
    let b = lesen[4], n = 5;
    while (b.frei && n < GRENZEN.lesen.versuche + 5) { b = await bremse("lesen", "s:platte-lesen"); n++; }
    expect(b.frei).toBe(false);
    expect(n).toBe(GRENZEN.lesen.versuche + 1);

    const anm = await bremse("anmelden", "a:platte-anmelden");
    expect(anm.frei).toBe(false);
    expect(typeof anm.fehler).toBe("string");
    for (const art of ["anmelden", "anmelden-konto", "registrierung", "starten", "einrichten", "zugaenge", "demo"])
      expect(GRENZEN[art].failClosed, art).toBe(true);
    for (const art of ["lesen", "schreiben", "zustellen", "sicherung", "wiederherstellen"])
      expect(GRENZEN[art].failClosed, art).toBeFalsy();
  });

  it("zählt Versuche vor dem Ausfall mit", async () => {
    const k = "a:ablage-faellt-aus";
    const stati = [];
    for (let i = 0; i < 5; i++) stati.push(await bremse("anmelden", k));
    stoerung.wirft = () => true;
    for (let i = 0; i < GRENZEN.anmelden.versuche; i++) stati.push(await bremse("anmelden", k));
    const ab = ersteSperre(stati);
    expect(ab).not.toBeNull();
    expect(ab).toBeLessThanOrEqual(GRENZEN.anmelden.versuche + 1);
  });

  it("gibt dem Zugangscode-Anmelden eine Notbremse", () => {
    const n = NOTGRENZEN.anmelden;
    expect(n).toBeTruthy();
    expect(n.fenster).toBe(GRENZEN.anmelden.fenster);
    let b = { frei: true }, i = 0;
    while (b.frei && i < 100) { b = notbremse("anmelden", "a:not-code"); i++; }
    expect(b.frei).toBe(false);
    expect(i).toBe(n.versuche + 1);
  });
});

/* ==========================================================================
   ÜBER DEN ECHTEN ENDPUNKT: /api/anmelden (daten.mjs, WP-46)

   Der Zugangscode-Weg hatte als einziger Anmeldeweg keine Notbremse, und ein
   Ausfall der Zählerablage blieb ohne Protokoll. Mit der alten fail-open-
   Bremse hieß das: kaputte Ablage → unbegrenzt viele Versuche, unbemerkt
   (vorher gemessen: 12 × 401, kein 429). Am Ende der Datei, weil die
   Notbremse hier bis zur Gesamtgrenze gefüllt wird.
   ========================================================================== */
describe("/api/anmelden", () => {
  const WIRT = "127.0.0.1:3000";
  let daten, spurLesen;
  beforeAll(async () => {
    process.env.CENTRIC_PFEFFER = process.env.CENTRIC_PFEFFER || "pfeffer-nur-zum-pruefen-0123456789";
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ spurLesen } = await import("../server/lib/schutz.mjs"));
  });

  const anmelden = async (code, herkunft) => {
    const a = await daten(new Request(`http://${WIRT}/api/anmelden`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
        "x-forwarded-for": herkunft },
      body: JSON.stringify({ zugangscode: code }),
    }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  };

  it("sperrt bei kaputter Zählerablage spätestens beim neunten Fehlversuch und protokolliert den Ausfall", async () => {
    /* Nur die Zählerablage fällt aus; Konten und Protokoll bleiben heil. */
    stoerung.wirft = (methode, key, ablage) => ablage === "centric-takt";
    const stati = [];
    for (let i = 0; i < GRENZEN.anmelden.versuche + 4; i++)
      stati.push((await anmelden(`XXXX-XXXX-${String(i).padStart(4, "0")}`, "10.46.0.1")).status);
    stoerung.wirft = null;
    const ab = stati.indexOf(429) + 1;
    expect(ab, JSON.stringify(stati)).toBeGreaterThan(0);
    expect(ab).toBeLessThanOrEqual(GRENZEN.anmelden.versuche + 1);
    expect(stati.slice(ab - 1).every((s) => s === 429)).toBe(true);
    const spur = await spurLesen(1);
    expect(spur.some((z) => z.art === "anmelden" && z.ausgang === "bremse-ausfall")).toBe(true);
  }, 60000);

  it("hat eine Notbremse: erschöpftes Gesamtaufkommen weist auch eine unbelastete Herkunft ab", async () => {
    let n = { frei: true }, i = 0;
    while (n.frei && i < 2000) { n = notbremse("anmelden", `a:fuellung${i}`); i++; }
    expect(n.dimension).toBe("gesamt");
    const e = await anmelden("XXXX-XXXX-9999", "10.46.9.9");
    expect(e.status, JSON.stringify(e)).toBe(429);
    expect(Number(e.wartet)).toBeGreaterThan(0);
  }, 60000);
});

/* ==========================================================================
   GLEICHZEITIG_DICHT (ABN-A2-Folge)

   Ziel- und Gesamtgrenzen zählen schwebende Vermerke synchron mit (ohne
   Doppeltzählung bereits sichtbarer Schlüssel), und eine ausgelöste lokale
   Sperre verhindert Durchschlupf sowie doppeltes Hochstufen der Sperre.
   ========================================================================== */
describe("GLEICHZEITIG_DICHT: Ziel-, Gesamt- und Herkunftsgrenzen unter Nebenläufigkeit", () => {
  it("deckt alle Arten in WEITERE ab", () => {
    for (const art of Object.keys(WEITERE)) {
      expect(GLEICHZEITIG_DICHT.has(art), art).toBe(true);
    }
  });

  it("anmelden, anmelden-konto, registrierung: genau die Grenze kommt gleichzeitig durch, keine vorzeitige Sperre und keine mehrfache Hochstufung", async () => {
    for (const art of ["anmelden", "anmelden-konto", "registrierung"]) {
      const g = GRENZEN[art].versuche;
      const k = `a:gl-${art}`;
      const erg = await Promise.all(Array.from({ length: g + 25 }, () => bremse(art, k)));
      expect(erg.filter((r) => r.frei).length, `${art}: exakt ${g} frei`).toBe(g);
      const gesperrt = erg.filter((r) => !r.frei);
      expect(gesperrt.length, `${art}: Rest gebremst`).toBe(25);
      expect(gesperrt.every((r) => r.wartet > 0), art).toBe(true);
      /* Genau einmal Stufe 0 ausgelöst — kein paralleler Wettlauf erhöht die Stufe auf 1+. */
      const { getStore } = await import("../server/lib/ablage.mjs");
      const stufe = await getStore({ name: "centric-takt" }).get(`stufe:${art}:${k}`, { type: "json" });
      expect(stufe && stufe.n, `${art}: Stufe nur einmal erhöht`).toBe(1);
    }
  });

  it("Zielgrenze registrierung (5/3600 s): 30 parallele Anfragen aus verschiedenen Herkünften lassen exakt 5 durch", async () => {
    const ziel = "ziel-race-reg";
    const erg = await Promise.all(Array.from({ length: 30 }, (_, i) => bremse("registrierung", `a:reg-z-${i}`, ziel)));
    expect(erg.filter((r) => r.frei).length).toBe(WEITERE.registrierung.ziel.versuche);
    const zu = erg.filter((r) => !r.frei);
    expect(zu.length).toBe(25);
    expect(zu.every((r) => r.dimension === "ziel" && r.wartet > 0)).toBe(true);
  });

  it("gestaffelt ohne Doppeltzählung: sichtbarer schwebender Vermerk wird nur einmal gezählt", async () => {
    const art = "registrierung";
    const ziel = "ziel-gestaffelt-reg";
    const grenze = WEITERE[art].ziel.versuche;
    /* (grenze - 2) Vermerke vorab: zusammen mit dem schwebenden (Nummer grenze - 1) bleibt exakt 1 Platz frei. */
    for (let i = 0; i < grenze - 2; i++) {
      expect((await bremse(art, `a:gest-vor-${i}`, ziel)).frei).toBe(true);
    }
    let geschrieben = false;
    let freigeben;
    const warte = new Promise((r) => { freigeben = r; });
    stoerung.nach = async (methode, key, ablage) => {
      if (!geschrieben && ablage === "centric-takt" && methode === "setJSON"
        && key.startsWith(`v:${art}:ziel:${ziel}:`)) {
        geschrieben = true;
        await warte;
      }
    };
    try {
      const halte = bremse(art, "a:gest-mitte-a", ziel);
      for (let i = 0; i < 200 && !geschrieben; i++) await new Promise((r) => setTimeout(r, 5));
      expect(geschrieben, "Vermerk liegt schon auf der Platte").toBe(true);
      /* Der nächste Aufruf liest ihn auf der Platte UND sieht ihn noch in schwebend: darf nicht doppelt zählen. */
      const letzter = await bremse(art, "a:gest-mitte-b", ziel);
      expect(letzter.frei, "darf nicht doppelt gezählt werden").toBe(true);
      freigeben();
      expect((await halte).frei).toBe(true);
      expect((await bremse(art, "a:gest-ueber", ziel)).frei).toBe(false);
    } finally {
      freigeben();
      stoerung.nach = null;
    }
  });

  it("gesamtGrenze (einrichten, 20/600 s): 45 parallele Aufrufe lassen exakt 20 durch", async () => {
    const erg = await Promise.all(Array.from({ length: 45 }, () => gesamtGrenze("einrichten")));
    expect(erg.filter((r) => r.frei).length).toBe(WEITERE.einrichten.gesamt.versuche);
    const zu = erg.filter((r) => !r.frei);
    expect(zu.length).toBe(25);
    expect(zu.every((r) => r.dimension === "gesamt" && r.wartet > 0)).toBe(true);
  });

  it("Abweisung an der Gesamtgrenze verbraucht keinen Zielvermerk (Rollback)", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const takt = getStore({ name: "centric-takt" });
    const bisher = (await takt.list({ prefix: "v:anmelden-konto:gesamt:" })).blobs.length;
    const alt = WEITERE["anmelden-konto"].gesamt.versuche;
    WEITERE["anmelden-konto"].gesamt.versuche = bisher + 1;
    try {
      expect((await bremse("anmelden-konto", "a:rb-1", "ziel-rb-a")).frei).toBe(true);
      const zu = await bremse("anmelden-konto", "a:rb-2", "ziel-rb-b");
      expect(zu.frei).toBe(false);
      expect(zu.dimension).toBe("gesamt");
    } finally {
      WEITERE["anmelden-konto"].gesamt.versuche = alt;
    }
    const { blobs } = await takt.list({ prefix: "v:anmelden-konto:ziel:ziel-rb-b:" });
    expect(blobs.length).toBe(0);
  });

  it("zuVielAntwort normalisiert Retry-After immer auf eine positive ganze Zahl", () => {
    for (const wert of [0, -5, NaN, undefined, 1.2]) {
      const a = zuVielAntwort(wert);
      expect(a.status).toBe(429);
      const ra = Number(a.headers.get("retry-after"));
      expect(Number.isInteger(ra) && ra >= 1, String(wert)).toBe(true);
    }
  });

  it("beschädigter stufe-Eintrag erzeugt keine NaN-Sperrdauer (fail-closed mindestens Grundsperre)", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const takt = getStore({ name: "centric-takt" });
    const g = GRENZEN.anmelden;
    for (const [nr, kaputt] of [
      ["obj", { n: "abc", ende: "bad" }],
      ["str", "kaputt"],
      ["neg", { n: -5 }],
      ["ende-bad", { n: 2, ende: "bad" }],
    ]) {
      const k = `a:stufe-kaputt-${nr}`;
      await takt.setJSON(`stufe:anmelden:${k}`, kaputt);
      let b;
      for (let i = 0; i <= g.versuche; i++) b = await bremse("anmelden", k);
      expect(b.frei, nr).toBe(false);
      expect(Number.isFinite(b.wartet), nr).toBe(true);
      expect(b.wartet, nr).toBeGreaterThanOrEqual(nr === "ende-bad" ? g.sperre * 4 : g.sperre);
      const gespeichert = await takt.get(`sperre:anmelden:${k}`, { type: "json" });
      expect(Number.isFinite(gespeichert?.bis), nr).toBe(true);
      expect(Number.isInteger(gespeichert?.stufe) && gespeichert.stufe >= 0, nr).toBe(true);
      await entlasten("anmelden", k);
    }
  });

  it("überlange Kennung (> NAME_MAX in ablage.mjs) sperrt fail-closed ohne Absturz", async () => {
    const k = `a:${"x".repeat(400)}`;
    const r = await bremse("anmelden", k);
    expect(r.frei).toBe(false);
    expect(r.wartet).toBe(GRENZEN.anmelden.sperre);
    /* Gegenprobe: lange, aber zulässige Kennung lässt die volle Grenze durch und entlastet sauber. */
    const kOk = `a:${"y".repeat(120)}`;
    const g = GRENZEN.anmelden;
    for (let i = 0; i < g.versuche; i++) expect((await bremse("anmelden", kOk)).frei).toBe(true);
    expect((await bremse("anmelden", kOk)).frei).toBe(false);
    await entlasten("anmelden", kOk);
    expect((await bremse("anmelden", kOk)).frei).toBe(true);
  });
});
