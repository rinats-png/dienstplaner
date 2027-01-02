/* ==========================================================================
   W26-W15 — Mobile, Tablet, PWA & Integrationen
   Ziel-IDs: 74, 75, 77, 78, 79, 81, PB-39, PB-41, PB-49

   Prueft lokal und ohne Netz:
     1. PB-49 / 78 / 79 / 81: Gezielte Touch-Ziel-Regeln (>= 44x44 px) in
        src/app/start-stil.js fuer pruef (820x1180: Monat zurueck/vor,
        Alle-Befunde-Knopf, Untergrenzen-Tageszellen im horizontalen
        Scroll-Container), MonatsKnopf und Feldmodus-Schalter (320x700)
        unter @media (pointer: coarse), (min-width: 600px) and (max-width: 1199px),
        (max-width: 599px) — ohne Desktop-Regression (>= 1200 px, feiner Zeiger).
     2. Render-Vertrag fuer Pruefung (inkl. Befunde + Untergrenzen) und
        MonatsKnopf sowie Feldmodus-Schalter in rahmen.jsx.
     3. PB-39: SMTP-/VAPID-Bereitschaftspruefung (post-smtp.mjs, webpush.mjs,
        einrichten.mjs).
     4. PB-41 (E-21): Feed-Widerruf bei Passwortwechsel/Sicherheitsreset
        (feedwiderruf.mjs + accounts.mjs) inkl. Erhalt fremder Feeds.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";

import { startStil } from "../src/app/start-stil.js";
import { uebersichtStil } from "../src/komponenten/uebersichten-stil.js";
import { MonatsKnopf } from "../src/komponenten/monatsknopf.jsx";
import { Pruefung } from "../src/ansichten/pruefung.jsx";
import { demobestand } from "../src/lib/fachlogik.js";
import { smtpKonfig } from "../server/lib/post-smtp.mjs";
import { pushKlasse } from "../server/lib/webpush.mjs";
import { accountFeedsWiderrufen } from "../server/lib/feedwiderruf.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, " ");

function speicherAttrappe(anfang = {}) {
  const daten = new Map(Object.entries(anfang).map(([k, v]) => [k, structuredClone(v)]));
  return {
    daten,
    async get(schluessel) {
      return daten.has(schluessel) ? structuredClone(daten.get(schluessel)) : null;
    },
    async delete(schluessel) {
      daten.delete(schluessel);
    },
  };
}

describe("W26-W15 — PB-49/78/79/81: Touch-Ziele (>= 44 px) ohne Desktop-Regression", () => {
  const css = startStil();
  const marker = "/* W26-W15 (PB-49):";
  const blockStart = css.indexOf(marker);
  const blockEnde = css.indexOf("/* CR425-LANDSCAPE-POLISH (P1-8.5):", blockStart);
  const pb49Roh = blockStart >= 0 && blockEnde > blockStart ? css.slice(blockStart, blockEnde) : "";
  const pb49 = ohneKommentare(pb49Roh);

  it("definiert gezielte Media-Queries fuer pointer: coarse, 600–1199 px und <= 599 px ohne Farbliterale", () => {
    expect(blockStart).toBeGreaterThan(0);
    expect(blockEnde).toBeGreaterThan(blockStart);
    expect(pb49).toContain("@media (pointer: coarse), (min-width: 600px) and (max-width: 1199px), (max-width: 599px){");
    expect(pb49).toContain("@media (forced-colors: active) and (pointer: coarse), (forced-colors: active) and (min-width: 600px) and (max-width: 1199px), (forced-colors: active) and (max-width: 599px){");
    expect(pb49).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(pb49.replace(/font-family:inherit/g, "")).not.toMatch(/font-family/);
    for (const r of pb49.matchAll(/border-radius:([^;]+);/g)) {
      expect(r[1].trim()).toMatch(/^(var\(--(v4-r-(klein|mittel|gross|pille)|st-r)\)|50%)$/);
    }
  });

  it("setzt min-width/min-height 44px fuer MonatsKnopf, pruef-Header, Alle-Befunde-Knopf, Tageszellen und Scroll-Container", () => {
    for (const selektor of [
      "html[data-v4-app] .mp-kompakt > div:first-child .btn",
      "html[data-v4-app] .plan-kompakt > div:first-child .btn",
      "html[data-v4-app] .pr-kompakt > div:first-child .btn",
      "html[data-v4-app] .pr-kompakt .btn-sm",
      "html[data-v4-app] .pr-kompakt .seg button",
      "html[data-v4-app] .st-bereich-knopf",
      "html[data-v4-app] .mk-monat button",
      "html[data-v4-app] .mk-monat-pfeil",
      "html[data-v4-app] .uv-knopf",
      "html[data-v4-app] .uv-zelle",
    ]) {
      expect(pb49, selektor).toContain(selektor);
    }
    expect(pb49).toContain("min-width:44px; min-height:44px; box-sizing:border-box;");
    expect(pb49).toContain("overflow-x:auto;");
    expect(pb49).toContain("overscroll-behavior-x:contain;");
    expect(pb49).toContain("max-width:100%; min-width:0;");
    expect(pb49).toContain("grid-template-columns:minmax(48px, 76px) repeat(7, minmax(44px, 1fr)) !important;");
  });

  it("vergroessert den Feldmodus-Schalter (.schalter) auf 44x44 px bei zentrierter 40x24 px Pille und forced-colors-Fallback", () => {
    expect(pb49).toMatch(/html\[data-v4-app\] \.schalter\{[^}]*min-width:44px;[^}]*min-height:44px;[^}]*width:44px;[^}]*height:44px;[^}]*background:transparent;/);
    expect(pb49).toMatch(/html\[data-v4-app\] \.schalter::before\{[^}]*width:40px;[^}]*height:24px;[^}]*border-radius:var\(--v4-r-pille\);/);
    expect(pb49).toContain("html[data-v4-app] .schalter.on::before{background:var(--v4-accent);}");
    expect(pb49).toContain("html[data-v4-app] .schalter::before{border:1px solid ButtonText;}");
    expect(lies("src/gestalt/rahmen.jsx")).toContain('<Schalt an={feldmodus} onWahl={onFeldmodus} label="Feldmodus" />');
  });

  it("laesst Desktop-Basisregeln (>= 1200 px, feiner Zeiger) unveraendert", () => {
    const vorBlock = ohneKommentare(css.slice(0, blockStart));
    expect(vorBlock).toMatch(/\.mk-monat button\{[^}]*height:40px;/);
    expect(vorBlock).toMatch(/\.mk-monat-pfeil\{width:40px;/);
    expect(uebersichtStil()).toMatch(/\.uv-knopf\{[^}]*min-height:42px;/);
    expect(vorBlock).not.toContain("html[data-v4-app] .uv-raster");
    expect(vorBlock).not.toContain("html[data-v4-app] .schalter");
    expect(pb49).not.toContain("min-width: 1200px");
  });

  it("rendert die betroffenen Bedienelemente in MonatsKnopf und Pruefung mit den erwarteten Klassen", () => {
    const mkHtml = renderToStaticMarkup(h(MonatsKnopf, { ym: "2026-10", setYm: () => {} }));
    expect(mkHtml).toContain('aria-label="Monat zurück"');
    expect(mkHtml).toContain('aria-label="Monat vor"');
    expect(mkHtml).toContain("mk-monat-pfeil");
    expect(mkHtml).toContain("mk-monat-knopf");

    const db = demobestand();
    const m = db.mandanten.find((x) => x.id === "m-lindenhof") || db.mandanten[0];
    const ich = m.personen.find((p) => p.rolle === "leitung") || { ...m.personen[0], rolle: "leitung", bereich: "ALLE" };
    const sitz = { rolle: "kunde", db, mandant: m, person: ich };
    const prHtml = renderToStaticMarkup(h(Pruefung, {
      sitz,
      ym: "2026-10",
      setYm: () => {},
      oeffneTag: () => {},
      akt: new Proxy({}, { get: () => () => {} }),
    }));
    expect(prHtml).toContain("plan-kompakt pr-kompakt");
    expect(prHtml).toContain('aria-label="Monat zurück"');
    expect(prHtml).toContain('aria-label="Monat vor"');
    expect(prHtml).toContain("uv-raster");
    expect(prHtml).toContain("uv-zelle");
  });
});

describe("W26-W15 — PB-39: SMTP- & VAPID-Bereitschaft", () => {
  it("smtpKonfig bleibt ohne CENTRIC_MAIL_WEG=smtp im Standard und meldet Konfigurationsfehler fail-closed", () => {
    expect(smtpKonfig({})).toEqual({ zustand: "standard" });
    expect(smtpKonfig({ CENTRIC_MAIL_WEG: "resend" })).toEqual({ zustand: "standard" });
    expect(smtpKonfig({ CENTRIC_MAIL_WEG: "smtp" }).zustand).toBe("fehler");
    expect(smtpKonfig({
      CENTRIC_MAIL_WEG: "smtp",
      RESEND_API_KEY: "vorhanden",
      CENTRIC_SMTP_HOST: "mail.beispiel.invalid",
      CENTRIC_SMTP_BENUTZER: "post@beispiel.invalid",
      CENTRIC_SMTP_PASSWORT: "platzhalter",
      CENTRIC_SMTP_ABSENDER: "post@beispiel.invalid",
    }).zustand).toBe("fehler");
  });

  it("pushKlasse trennt erloschen, dauerhaft, konfiguration und temporaer; einrichten.mjs prueft SMTP & VAPID-Paar", () => {
    expect(pushKlasse(404)).toBe("erloschen");
    expect(pushKlasse(410)).toBe("erloschen");
    expect(pushKlasse(400)).toBe("dauerhaft");
    expect(pushKlasse(413)).toBe("dauerhaft");
    expect(pushKlasse(401)).toBe("konfiguration");
    expect(pushKlasse(403)).toBe("konfiguration");
    expect(pushKlasse(429)).toBe("temporaer");
    expect(pushKlasse(503)).toBe("temporaer");

    const einr = lies("server/funktionen/einrichten.mjs");
    expect(einr).toContain('smtp === "fehlerhaft"');
    expect(einr).toContain('gesetzt("VAPID_PUBLIC") !== gesetzt("VAPID_PRIVATE")');
    expect(einr).toContain("pushOeffentlich: gesetzt(\"VAPID_PUBLIC\")");
    expect(einr).toContain("pushPrivat: gesetzt(\"VAPID_PRIVATE\")");
    expect(einr).toContain("mailweg,");
  });
});

describe("W26-W15 — PB-41 (E-21): Feed-Widerruf bei Passwortwechsel & Sicherheitsreset", () => {
  it("accountFeedsWiderrufen widerruft eigenen Kontofeed und herkunftslosen Altfeed, laesst fremde Feeds unberuehrt", async () => {
    const store = speicherAttrappe({
      "feedperson:r1:m1:p1": { hash: "h-eigen" },
      "feed:h-eigen": { bestand: "r1", mandantId: "m1", personId: "p1", herkunft: { art: "account", accountId: "acc-1" } },
      "feeddaten:h-eigen": { ics: "eigen" },
      "feedperson:r1:m1:p2": { hash: "h-alt" },
      "feed:h-alt": { bestand: "r1", mandantId: "m1", personId: "p2" },
      "feeddaten:h-alt": { ics: "alt" },
      "feedperson:r1:m1:p3": { hash: "h-fremd" },
      "feed:h-fremd": { bestand: "r1", mandantId: "m1", personId: "p3", herkunft: { art: "account", accountId: "acc-2" } },
      "feedperson:r1:m1:p4": { hash: "h-code" },
      "feed:h-code": { bestand: "r1", mandantId: "m1", personId: "p4", herkunft: { art: "code", codeHash: "c1" } },
    });

    const erg = await accountFeedsWiderrufen(store, "acc-1", [
      { raum: "r1", mandantId: "m1", personId: "p1" },
      { raum: "r1", mandantId: "m1", personId: "p2" },
      { raum: "r1", mandantId: "m1", personId: "p3" },
      { raum: "r1", mandantId: "m1", personId: "p4" },
    ]);

    expect(erg).toEqual({ widerrufen: 2, fehler: 0 });
    expect(store.daten.has("feed:h-eigen")).toBe(false);
    expect(store.daten.has("feeddaten:h-eigen")).toBe(false);
    expect(store.daten.has("feedperson:r1:m1:p1")).toBe(false);
    expect(store.daten.has("feed:h-alt")).toBe(false);
    expect(store.daten.has("feeddaten:h-alt")).toBe(false);
    expect(store.daten.has("feedperson:r1:m1:p2")).toBe(false);
    expect(store.daten.has("feed:h-fremd")).toBe(true);
    expect(store.daten.has("feed:h-code")).toBe(true);

    const accounts = lies("server/lib/accounts.mjs");
    expect((accounts.match(/accountFeedsWiderrufen\(/g) || []).length).toBeGreaterThanOrEqual(2);
  });
});
