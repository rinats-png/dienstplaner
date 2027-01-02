/* ==========================================================================
   W-KIM-06 — Kundenansicht Intelligence-Credits & strenge Zero-Leak-Positivliste

   Prüft:
   1. Strenge explizite Allowlist in server/funktionen/governance.mjs (nie interne
      Euro-Kosten, Margen, USD-Preise, Modellnamen, globale Budgets oder fremde
      Mandantendaten — weder im API-JSON noch im gerenderten HTML).
   2. Mandantenisoliertes Lesen aus centric-ki-lauf (ki:zaehler:roll + ungefaltete
      ki:zaehler:ev:*) über den SHA-256-Betriebsschlüssel (ohne Gateway-Import).
   3. Warnstufen 75 % / 90 % / 100 %, Zusatzpakete, Nachbuchungen, Jahreswechsel
      der nächsten Erneuerung in Europe/Berlin (2026-12 -> 2027-01-01), ehrlicher
      leerer Tagesverlauf und Vorschau je Aktion.
   4. Crystal 1.5 Hygiene in ki-credits-karte.jsx & ki-gemini-status.css
      (0 Inline-Stile, 0 Farb-Literale, 0 literale ✓/✕, rein lesend).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KiCreditsKarte, creditPaketBezeichnung } from "../src/komponenten/ki-credits-karte.jsx";
import { CREDITS_JE_ART, VERBRAUCH_KALKULATION_2027 } from "../server/lib/intelligence/credits-vorgaben.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LEAK_RE = /apiBudget|budgetMikro|restErloes|deckungsbeitrag|einkaufspreis|euroJeUsd|kMonat|kostenIst|kostenMax|gemini-|monatsbudget|tagesbudget|projektObergrenze|API_KEY|SCHLUESSEL/i;
const betriebHash = (betrieb) => createHash("sha256").update(["b", betrieb].join("\u0001")).digest("hex").slice(0, 16);

const ERLAUBTE_KEYS = [
  "auslastungProzent",
  "creditsGesamt",
  "creditsRest",
  "creditsVerbraucht",
  "gesperrt",
  "nachbuchungHinweis",
  "nachbuchungen",
  "naechsteErneuerung",
  "preisversion",
  "tarifId",
  "tarifName",
  "verlaufTage",
  "vorschauJeAktion",
  "warnstufe",
  "zusatzpakete",
];

function assertKeineLeaksRekursiv(wert, pfad = "root") {
  if (wert === null || wert === undefined) return;
  if (typeof wert === "string") {
    expect(wert, `${pfad} (string)`).not.toMatch(LEAK_RE);
    return;
  }
  if (Array.isArray(wert)) {
    wert.forEach((item, idx) => assertKeineLeaksRekursiv(item, `${pfad}[${idx}]`));
    return;
  }
  if (typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) {
      expect(k, `${pfad}.${k} (key)`).not.toMatch(LEAK_RE);
      assertKeineLeaksRekursiv(v, `${pfad}.${k}`);
    }
  }
}

describe("W-KIM-06: Kundenansicht Governance & Zero-Leak-Allowlist", () => {
  let wurzel, govModul, getStoreFn, tokenA, tokenB;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T10:00:00.000Z") });
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-kim06-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-fuer-kim06-test-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    getStoreFn = getStore;
    const store = getStore({ name: "centric", consistency: "strong" });
    const kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const B = await import("../server/lib/bestand.mjs");
    govModul = await import("../server/funktionen/governance.mjs");

    await B.bestandSchreiben(store, "kim06", {
      version: 9,
      mandanten: [
        {
          id: "m-alpha",
          name: "Alpha Synthetisch GmbH",
          preisversion: "2026-12-24",
          preisgestaltung: {
            intelligence: {
              tarif: "plus",
              ab: "2026-12",
              zustimmung: { von: "Test Leitung", datum: "2026-12-01" },
              zusatzpakete: [
                { monat: "2026-12", anzahl: 1, zustimmung: { von: "Test Leitung", datum: "2026-12-10" } },
                { monat: "2026-11", anzahl: 3, zustimmung: { von: "Test Leitung", datum: "2026-11-05" } },
              ],
              nachbuchungen: [
                { monat: "2026-12", paketId: "nach_1000", anzahl: 1, zustimmung: { von: "Test Leitung", datum: "2026-12-15" } },
                { monat: "2026-11", paketId: "nach_2500", anzahl: 2, zustimmung: { von: "Test Leitung", datum: "2026-11-15" } },
              ],
            },
          },
          einheiten: [{ id: "e1" }],
          einstellungen: { kiSteuerung: { betrieb: { an: true, am: "2026-12-20T00:00:00.000Z", vonRolle: "leitung" } } },
          personen: [{ id: "la", vorname: "Anna", nachname: "Alpha", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
          abweichungen: {},
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
        {
          id: "m-beta",
          name: "Beta Geheim GmbH",
          preisversion: "2026-12-24",
          preisgestaltung: {
            intelligence: {
              tarif: "intelligence",
              ab: "2026-12",
              zustimmung: { von: "Beta Leitung", datum: "2026-12-01" },
            },
          },
          einheiten: [{ id: "e2" }],
          einstellungen: { kiSteuerung: { betrieb: { an: true, am: "2026-12-20T00:00:00.000Z", vonRolle: "leitung" } } },
          personen: [{ id: "lb", vorname: "Berta", nachname: "Beta", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }],
          abweichungen: {},
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
      ],
    }, { durch: "Pruefung" });

    const keyA = betriebHash("kim06|0");
    const keyB = betriebHash("kim06|1");
    await kiStore.setJSON("ki:zaehler:roll", {
      v: 2,
      betriebe: {
        [keyA]: { monat: "2026-12", tag: "2026-12-26", crMonat: 3000, crTag: 40, kMonat: 18_500_000, aufrufe: 12 },
        [keyB]: { monat: "2026-12", tag: "2026-12-27", crMonat: 888, crTag: 88, kMonat: 7_700_000, aufrufe: 99 },
      },
      gesamt: { tag: "2026-12-27", cr: 128, kTag: 500_000 },
      gefaltet: ["ki:zaehler:ev:2026-12-26:0000000000001-000001-folded"],
    });
    // Bereits gefaltetes Ereignis darf nicht doppelt gezählt werden.
    await kiStore.setJSON("ki:zaehler:ev:2026-12-26:0000000000001-000001-folded", {
      v: 2, t: 1, b: keyA, tag: "2026-12-26", monat: "2026-12", cr: 500, k: 999_000,
    });
    // Ungefaltete Ereignisse für Mandant A + fremdes Ereignis für Mandant B.
    await kiStore.setJSON("ki:zaehler:ev:2026-12-27:0000000000002-000001-aaaa01", {
      v: 2, t: 2, b: keyA, tag: "2026-12-27", monat: "2026-12", cr: 20, k: 123_000,
    });
    await kiStore.setJSON("ki:zaehler:ev:2026-12-28:0000000000003-000001-aaaa02", {
      v: 2, t: 3, b: keyA, tag: "2026-12-28", monat: "2026-12", cr: 80, k: 456_000,
    });
    await kiStore.setJSON("ki:zaehler:ev:2026-12-25:0000000000004-000001-bbbb01", {
      v: 2, t: 4, b: keyB, tag: "2026-12-25", monat: "2026-12", cr: 777, k: 654_000,
    });

    await kontoSchreiben(store, ablageSchluessel("KM06-AAAA-0001"), {
      name: "alpha", bestand: "kim06", rolle: "leitung", person: "la", betrieb: 0, mandantId: "m-alpha",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    await kontoSchreiben(store, ablageSchluessel("KM06-BBBB-0002"), {
      name: "beta", bestand: "kim06", rolle: "leitung", person: "lb", betrieb: 1, mandantId: "m-beta",
      angelegt: "2026-01-01T00:00:00.000Z",
    });

    const loginA = await daten(new Request("http://127.0.0.1:3000/api/anmelden", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-forwarded-for": "10.60.0.1" },
      body: JSON.stringify({ zugangscode: "KM06-AAAA-0001" }),
    }), {});
    tokenA = (await loginA.json()).token;

    const loginB = await daten(new Request("http://127.0.0.1:3000/api/anmelden", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-forwarded-for": "10.60.0.2" },
      body: JSON.stringify({ zugangscode: "KM06-BBBB-0002" }),
    }), {});
    tokenB = (await loginB.json()).token;
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("liefert für Mandant A ausschließlich allowgelistete Felder, korrekte Summen und 0 Fremd-/Kosten-Leaks", async () => {
    const res = await govModul.governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
      method: "GET",
      headers: { host: "127.0.0.1:3000", "x-forwarded-for": "10.60.0.10", authorization: `Bearer ${tokenA}` },
    }), true);
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toMatch(LEAK_RE);
    expect(raw).not.toContain("Beta Geheim");
    expect(raw).not.toContain("m-beta");
    expect(raw).not.toContain("18500000");

    const body = JSON.parse(raw);
    assertKeineLeaksRekursiv(body);
    const c = body.credits;
    expect(Object.keys(c).sort()).toEqual(ERLAUBTE_KEYS);
    expect(c.tarifId).toBe("plus");
    expect(c.tarifName).toBe("Intelligence Plus");
    expect(c.preisversion).toBe("2026-12-24");
    expect(c.creditsGesamt).toBe(4000); // 2500 + 500 Zusatzpaket + 1000 Nachbuchung
    expect(c.creditsVerbraucht).toBe(3100); // 3000 Rollup + 20 + 80 (gefaltetes 500-Event & Beta ignoriert)
    expect(c.creditsRest).toBe(900);
    expect(c.auslastungProzent).toBe(78);
    expect(c.warnstufe).toBe(75);
    expect(c.gesperrt).toBe(false);
    expect(c.zusatzpakete).toEqual({ anzahl: 1, credits: 500 });
    expect(c.nachbuchungen).toEqual([{ id: "nach_1000", anzahl: 1, credits: 1000 }]);
    expect(c.naechsteErneuerung).toBe("2027-01-01");
    expect(c.verlaufTage).toEqual([
      { tag: "2026-12-26", credits: 40 },
      { tag: "2026-12-27", credits: 20 },
      { tag: "2026-12-28", credits: 80 },
    ]);
    expect(c.vorschauJeAktion.length).toBeGreaterThanOrEqual(Object.keys(VERBRAUCH_KALKULATION_2027).length);
    expect(c.vorschauJeAktion.some((v) => v.credits === CREDITS_JE_ART.erweitert)).toBe(true);
    expect(c.vorschauJeAktion.some((v) => v.credits === CREDITS_JE_ART.tiefenanalyse)).toBe(true);
    expect(c.vorschauJeAktion.some((v) => v.credits === "50–150")).toBe(true);
    expect(c.vorschauJeAktion.some((v) => v.credits === "ab 100")).toBe(true);
  });

  it("trennt Mandanten strikt (Mandant B sieht niemals Daten oder Tagesverlauf von Mandant A)", async () => {
    const res = await govModul.governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
      method: "GET",
      headers: { host: "127.0.0.1:3000", "x-forwarded-for": "10.60.0.11", authorization: `Bearer ${tokenB}` },
    }), true);
    expect(res.status).toBe(200);
    const body = await res.json();
    assertKeineLeaksRekursiv(body);
    expect(body.credits.tarifId).toBe("intelligence");
    expect(body.credits.creditsGesamt).toBe(1000);
    expect(body.credits.creditsVerbraucht).toBe(1000); // 888 + 777 -> auf Kontingent 1000 gekappt
    expect(body.credits.creditsRest).toBe(0);
    expect(body.credits.warnstufe).toBe(100);
    expect(body.credits.gesperrt).toBe(true);
    expect(body.credits.verlaufTage).toEqual([
      { tag: "2026-12-25", credits: 777 },
      { tag: "2026-12-27", credits: 88 },
    ]);
    expect(body.credits.verlaufTage.some((t) => t.tag === "2026-12-26" || t.tag === "2026-12-28")).toBe(false);
    expect(body.credits.zusatzpakete).toEqual({ anzahl: 0, credits: 0 });
    expect(body.credits.nachbuchungen).toEqual([]);
  });

  it("fällt bei beschädigtem oder leerem centric-ki-lauf sanft zurück (kein 500, ehrliches leeres verlaufTage)", async () => {
    const kiStore = getStoreFn({ name: "centric-ki-lauf", consistency: "strong" });
    const sicherungRoll = await kiStore.get("ki:zaehler:roll", { type: "json" });
    await kiStore.delete("ki:zaehler:roll");
    await kiStore.delete("ki:zaehler:ev:2026-12-26:0000000000001-000001-folded");
    await kiStore.delete("ki:zaehler:ev:2026-12-27:0000000000002-000001-aaaa01");
    await kiStore.delete("ki:zaehler:ev:2026-12-28:0000000000003-000001-aaaa02");
    try {
      const res = await govModul.governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
        method: "GET",
        headers: { host: "127.0.0.1:3000", "x-forwarded-for": "10.60.0.13", authorization: `Bearer ${tokenA}` },
      }), true);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.credits.verlaufTage).toEqual([]);
      expect(body.credits.creditsVerbraucht).toBe(0);
    } finally {
      await kiStore.setJSON("ki:zaehler:roll", sicherungRoll);
    }
  });

  it("beachtet Europe/Berlin beim Jahreswechsel (2026-12-31T23:30Z ist bereits 2027-01)", async () => {
    expect(govModul.naechsteErneuerungAusMonat("2026-12")).toBe("2027-01-01");
    expect(govModul.naechsteErneuerungAusMonat("2026-01")).toBe("2026-02-01");
    expect(govModul.naechsteErneuerungAusMonat("ungueltig")).toBeNull();

    vi.setSystemTime(new Date("2026-12-31T23:30:00.000Z"));
    try {
      const daten = (await import("../server/funktionen/daten.mjs")).default;
      const loginNeu = await daten(new Request("http://127.0.0.1:3000/api/anmelden", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-forwarded-for": "10.60.0.99" },
        body: JSON.stringify({ zugangscode: "KM06-AAAA-0001" }),
      }), {});
      const tokenNeu = (await loginNeu.json()).token;
      const res = await govModul.governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
        method: "GET",
        headers: { host: "127.0.0.1:3000", "x-forwarded-for": "10.60.0.12", authorization: `Bearer ${tokenNeu}` },
      }), true);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.credits.naechsteErneuerung).toBe("2027-02-01");
      expect(body.credits.creditsVerbraucht).toBe(0); // kein Monatsübertrag
      expect(body.credits.zusatzpakete).toEqual({ anzahl: 0, credits: 0 });
      expect(body.credits.nachbuchungen).toEqual([]);
    } finally {
      vi.setSystemTime(new Date("2026-12-28T10:00:00.000Z"));
    }
  });

  it("kundenCreditsAllowlist verwirft sämtliche internen/verbotenen Felder", () => {
    const gefiltert = govModul.kundenCreditsAllowlist({
      tarifId: "plus",
      tarifName: "Intelligence Plus",
      preisversion: "2026-12-24",
      creditsGesamt: 2500,
      creditsVerbraucht: 2250,
      apiBudget: 20,
      budgetMikroEuro: 20_000_000,
      restErloesEuro: 19,
      deckungsbeitrag: 19,
      einkaufspreis: 1.5,
      euroJeUsd: 0.92,
      kMonat: 123456,
      kostenIst: 4.2,
      kostenMax: 20,
      modell: "gemini-3.5-flash-lite",
      monatsbudget: 200,
      tagesbudget: 20,
      projektObergrenze: 500,
      API_KEY: "secret",
      SCHLUESSEL: "secret2",
      zusatzpakete: { anzahl: 1, credits: 500, preis: 15, apiBudgetErhoehung: 4 },
      nachbuchungen: [{ id: "nach_500", anzahl: 1, credits: 500, preis: 15, apiBudget: 4 }],
      naechsteErneuerung: "2027-01-01",
      verlaufTage: [{ tag: "2026-12-28", credits: 40, kMonat: 999 }],
      vorschauJeAktion: [{ label: "Einfache Frage", credits: 1, einkaufspreis: 0.01 }],
    });
    expect(Object.keys(gefiltert).sort()).toEqual(ERLAUBTE_KEYS);
    assertKeineLeaksRekursiv(gefiltert);
    expect(gefiltert.warnstufe).toBe(90);
    expect(gefiltert.gesperrt).toBe(false);
    expect(gefiltert.zusatzpakete).toEqual({ anzahl: 1, credits: 500 });
    expect(gefiltert.nachbuchungen).toEqual([{ id: "nach_500", anzahl: 1, credits: 500 }]);
    expect(gefiltert.verlaufTage).toEqual([{ tag: "2026-12-28", credits: 40 }]);
    expect(gefiltert.vorschauJeAktion).toEqual([{ label: "Einfache Frage", credits: 1 }]);
  });
});

describe("W-KIM-06: KiCreditsKarte Darstellung, Warnstufen, Barrierefreiheit & Crystal 1.5", () => {
  it("rendert Tarif, Verbrauch, Zukäufe, Erneuerung (DD.MM.YYYY), Sparkline und Aktionsvorschau ohne Leaks", () => {
    const html = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: {
        tarifId: "plus",
        tarifName: "Intelligence Plus",
        preisversion: "2026-12-24",
        creditsGesamt: 4000,
        creditsVerbraucht: 3000,
        creditsRest: 1000,
        auslastungProzent: 75,
        zusatzpakete: { anzahl: 1, credits: 500 },
        nachbuchungen: [{ id: "nach_1000", anzahl: 1, credits: 1000 }],
        naechsteErneuerung: "2027-01-01",
        warnstufe: 75,
        gesperrt: false,
        nachbuchungHinweis: "Mehr als 75 % des monatlichen Credit-Kontingents sind verbraucht.",
        verlaufTage: [
          { tag: "2026-12-27", credits: 25 },
          { tag: "2026-12-28", credits: 100 },
        ],
        vorschauJeAktion: [
          { label: "Einfache Frage", credits: 1 },
          { label: "KI-Dienstplanentwurf", credits: "50–150" },
        ],
        apiBudget: 20,
        restErloesEuro: 19,
        modell: "gemini-3.5-flash-lite",
      },
    }));
    expect(html).toContain('data-testid="ki-credits-karte"');
    expect(html).toContain("Intelligence Plus");
    expect(html).toContain("3000 / 4000");
    expect(html).toContain("1000 Credits");
    expect(html).toContain("01.01.2027");
    expect(html).toContain("Hinweis (75 %):");
    expect(html).toContain("Zusatzpakete (1)");
    expect(html).toContain("+500 Credits");
    expect(html).toContain("Nachbuchung 1.000 Credits (1)");
    expect(html).not.toContain("nach_1000");
    expect(html).toContain("+1000 Credits");
    expect(html).toContain('aria-label="Tagesverlauf der verbrauchten Credits"');
    expect(html).toContain("27.12.2026: 25 Credits");
    expect(html).toContain("28.12.2026: 100 Credits");
    expect(html).toContain("<details");
    expect(html).toContain("Geschätzter Verbrauch je Aktion");
    expect(html).toContain("50–150 Credits");
    expect(html).not.toMatch(LEAK_RE);
    expect(html).not.toMatch(/class="c15-gem-[^"]*"[^>]*\bstyle=/i);
    expect(html).not.toMatch(/\bstyle="[^"]*"[^>]*class="c15-gem-/i);
  });

  it("zeigt Warnstufen 90 % und 100 % sowie ehrlichen leeren Tagesverlauf", () => {
    const html70 = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: {
        tarifId: "intelligence",
        tarifName: "Intelligence",
        creditsGesamt: 1000,
        creditsVerbraucht: 700,
        creditsRest: 300,
        auslastungProzent: 70,
        warnstufe: 70,
        gesperrt: false,
        nachbuchungHinweis: "Mehr als 70 % des monatlichen Credit-Kontingents sind verbraucht.",
        verlaufTage: [],
      },
    }));
    expect(html70).toContain("c15-gem-fuellung--warn");
    expect(html70).toContain("Hinweis (70 %): Mehr als 70 % des monatlichen Credit-Kontingents sind verbraucht.");

    const html90 = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: {
        tarifId: "intelligence",
        tarifName: "Intelligence",
        creditsGesamt: 1000,
        creditsVerbraucht: 920,
        creditsRest: 80,
        auslastungProzent: 92,
        warnstufe: 90,
        gesperrt: false,
        nachbuchungHinweis: "Mehr als 90 % des monatlichen Credit-Kontingents sind verbraucht. Zusatzpakete können nur aktiv gebucht werden.",
        verlaufTage: [],
      },
    }));
    expect(html90).toContain("Warnung (90 %):");
    expect(html90).toContain("c15-gem-warn");
    expect(html90).toContain("Noch kein Tagesverlauf vorhanden");

    const html100 = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: {
        tarifId: "intelligence",
        tarifName: "Intelligence",
        creditsGesamt: 1000,
        creditsVerbraucht: 1000,
        creditsRest: 0,
        auslastungProzent: 100,
        warnstufe: 100,
        gesperrt: true,
        nachbuchungHinweis: "Das monatliche Credit-Kontingent ist ausgeschöpft. Es erfolgt keine automatische kostenpflichtige Nachbuchung.",
        verlaufTage: [],
      },
    }));
    expect(html100).toContain("Kontingent erschöpft");
    expect(html100).toContain("c15-gem-gefahr");
    expect(html100).toContain("keine automatische kostenpflichtige Nachbuchung");

    const html100OhneHinweis = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: {
        tarifId: "intelligence",
        tarifName: "Intelligence",
        creditsGesamt: 1000,
        creditsVerbraucht: 1000,
        creditsRest: 0,
        warnstufe: 100,
        gesperrt: true,
        verlaufTage: [],
      },
    }));
    expect(html100OhneHinweis).toContain("c15-gem-gefahr");
    expect(html100OhneHinweis).toContain("Kontingent erschöpft: Das monatliche Credit-Kontingent ist ausgeschöpft. Es erfolgt keine automatische kostenpflichtige Nachbuchung.");
    expect(html100OhneHinweis).toContain('value="100"');

    const html90OhneHinweis = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: {
        tarifId: "intelligence",
        tarifName: "Intelligence",
        creditsGesamt: 1000,
        creditsVerbraucht: 910,
        creditsRest: 90,
        warnstufe: 90,
        gesperrt: false,
        verlaufTage: [],
      },
    }));
    expect(html90OhneHinweis).toContain("c15-gem-warn");
    expect(html90OhneHinweis).toContain("Warnung (90 %): Mehr als 90 % des monatlichen Credit-Kontingents sind verbraucht. Zusatzpakete können nur aktiv gebucht werden.");
    expect(html90OhneHinweis).toContain('value="91"');
  });

  it("formatiert zusatz_500, nach_500..nach_10000 und generische Credit-Paket-IDs lesbar ohne Rohschlüssel", () => {
    const html = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: {
        tarifId: "plus",
        tarifName: "Intelligence Plus",
        creditsGesamt: 25000,
        creditsVerbraucht: 5000,
        creditsRest: 20000,
        auslastungProzent: 20,
        nachbuchungen: [
          { id: "zusatz_500", anzahl: 1, credits: 500 },
          { id: "nach_500", anzahl: 1, credits: 500 },
          { id: "nach_1000", anzahl: 1, credits: 1000 },
          { id: "nach_2500", anzahl: 2, credits: 5000 },
          { id: "nach_5000", anzahl: 1, credits: 5000 },
          { id: "nach_10000", anzahl: 3, credits: 30000 },
          { id: "zusatz_1500", anzahl: 1, credits: 1500 },
          { id: "nach_750", anzahl: 2, credits: 1500 },
          { id: "nach_1", anzahl: 1, credits: 1 },
          { id: "nach_0", anzahl: 1, credits: 0 },
          { id: "zusatz_0", anzahl: 1, credits: 0 },
          { id: "Sonderpaket", anzahl: 1, credits: 200 },
        ],
        verlaufTage: [],
      },
    }));
    expect(html).toContain("Zusatzpaket 500 Credits (1)");
    expect(html).toContain("Nachbuchung 500 Credits (1)");
    expect(html).toContain("Nachbuchung 1.000 Credits (1)");
    expect(html).toContain("Nachbuchung 2.500 Credits (2)");
    expect(html).toContain("Nachbuchung 5.000 Credits (1)");
    expect(html).toContain("Nachbuchung 10.000 Credits (3)");
    expect(html).toContain("Zusatzpaket 1.500 Credits (1)");
    expect(html).toContain("Nachbuchung 750 Credits (2)");
    expect(html).toContain("Nachbuchung 1 Credit (1)");
    expect(html).toContain("<span>Nachbuchung (1)</span>");
    expect(html).toContain("<span>Zusatzpaket (1)</span>");
    expect(html).toContain("Nachbuchung Sonderpaket (1)");
    expect(html).not.toMatch(/\b(?:nach|zusatz)_\d+\b/i);

    expect(creditPaketBezeichnung("  nach_2500  ")).toBe("Nachbuchung 2.500 Credits");
    expect(creditPaketBezeichnung("ZUSATZ_500")).toBe("Zusatzpaket 500 Credits");
    expect(creditPaketBezeichnung("")).toBe("Nachbuchung");
    expect(creditPaketBezeichnung(null)).toBe("Nachbuchung");
  });

  it("erfüllt Crystal-1.5-Disziplin (0 Inline-Stile, 0 Farb-Literale, 0 literale Haken/Kreuze, 0 Gateway-Importe)", () => {
    const jsx = readFileSync(path.join(WURZEL, "src/komponenten/ki-credits-karte.jsx"), "utf8");
    const css = readFileSync(path.join(WURZEL, "src/crystal15/ki-gemini-status.css"), "utf8");
    const gov = readFileSync(path.join(WURZEL, "server/funktionen/governance.mjs"), "utf8");

    expect(jsx).not.toMatch(/\bstyle\s*=/);
    expect(jsx).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i);
    expect(jsx).not.toMatch(/[✓✕]/);
    expect(jsx).not.toMatch(/<button|<input/i);

    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i);
    expect(css).not.toMatch(/[✓✕]/);
    expect(css).toContain("--v4-");

    expect(gov).not.toMatch(/intelligence\/gateway/);
  });
});
