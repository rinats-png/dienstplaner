/* W36-PLAYWRIGHT-ISOLATION: Kanonische Liste der selbst-startenden E2E-Specs ohne global-setup-Abhängigkeit.
   Diese Specs starten ihren eigenen Produktions-Testserver (server.mjs auf 127.0.0.1 mit Wegwerfdaten und
   kollisionsfreiem Port aus e2e/freie-ports.mjs) und laufen über `npm run e2e:eigenserver`
   (playwright.eigenserver.config.mjs) statt über die globalSetup-gebundenen VIEWPORTS-Projekte.

   Bewusst NICHT enthalten:
   - w9/w13/w14/w15/w22/w24/w28-*.spec.mjs: erwarten E2E_W*_META aus ihren eigenen e2e/w*-lauf.mjs-Skripten
     und überspringen sich ohne diese selbst.
   - ansichten-rundlauf-200.spec.mjs: läuft über playwright.rundlauf.config.mjs (E2E_RUNDLAUF_200=1).
   - hl07-einrichtungszugriff-sicherheit.spec.mjs: läuft über playwright.hl07.config.mjs (npm run e2e:hl07, Projekte 1280x800 + 390x844;
     braucht gebautes dist/ und wird deshalb in playwright.config.mjs und browser-abnahme separat ausgeschlossen).
   - 8 Einzel-Config-Specs (EINZELCONFIG_EINTRAEGE unten): laufen über eigene playwright.*.config.mjs mit --workers=1
     (npm run e2e:s24-20/21/22/23, e2e:p0c, e2e:intelligence-karten, e2e:w3b-e2e2-a11y, e2e:w3b-e2e2) und im
     CI-Job einzelconfigs-e2e; brauchen gebautes dist/ und bleiben bewusst außerhalb von EIGENSERVER_DATEIEN. */

/** Dateinamen (relativ zu e2e/) aller echten Eigenserver-Specs ohne global-setup-Abhängigkeit. */
export const EIGENSERVER_DATEIEN = Object.freeze([
  "w32-kundenablauf-gesamt.spec.mjs",
  "w33-sicherheit-klinik-z5-ablauf.spec.mjs",
  "w34-pakete-kanten-pflege-industrie.spec.mjs",
  "w39-enterprise-inklusiv-ui.spec.mjs",
  "w40-betreiber-wcag.spec.mjs",
  "w47-neuaktiviert-mobil.spec.mjs",
  "w49-self-service-vollweg.spec.mjs",
  "w49-schicht-kalender-mobil.spec.mjs",
  "w50-z22-konto-2fa-mobil.spec.mjs",
  "w50-wcag-1412-zoom.spec.mjs",
  "w52-e7w-notwege-mobil.spec.mjs",
  "w53-tiefendialoge-mobil.spec.mjs",
  "w69-p3-betreiber-vollweg.spec.mjs",
  "hl08-branchenmodule-12-rollen.spec.mjs",
  "fb3-20-branchenmodule-rollen.spec.mjs",
]);

/** Muster für testIgnore der globalSetup-gebundenen VIEWPORTS-Projekte in playwright.config.mjs. */
export const EIGENSERVER_SPECS = /(?:w32-kundenablauf-gesamt|w33-sicherheit-klinik-z5-ablauf|w34-pakete-kanten-pflege-industrie|w39-enterprise-inklusiv-ui|w40-betreiber-wcag|w47-neuaktiviert-mobil|w49-self-service-vollweg|w49-schicht-kalender-mobil|w50-z22-konto-2fa-mobil|w50-wcag-1412-zoom|w52-e7w-notwege-mobil|w53-tiefendialoge-mobil|w69-p3-betreiber-vollweg|hl08-branchenmodule-12-rollen|fb3-20-branchenmodule-rollen)\.spec\.mjs$/;

/** Eigenständige HL-W07-Echtserver-Spec (eigene playwright.hl07.config.mjs mit 1280x800 + 390x844, braucht dist/). */
export const HL07_SPEC = /hl07-einrichtungszugriff-sicherheit\.spec\.mjs$/;

/** W15-CI-8SPECS: Kanonische Liste der 8 selbst-startenden Einzel-Config-E2E-Specs
 *  (eigene playwright.*.config.mjs mit workers: 1, brauchen gebautes dist/, kein globalSetup). */
export const EINZELCONFIG_EINTRAEGE = Object.freeze([
  Object.freeze({
    id: "s24-23",
    datei: "s24-23-a11y-tastatur-fokus.spec.mjs",
    config: "playwright.s24-23.config.mjs",
    skript: "e2e:s24-23",
    projekte: Object.freeze(["desktop-1280x800", "tablet-820x1180"]),
    viewports: Object.freeze(["1280x800", "820x1180"]),
  }),
  Object.freeze({
    id: "s24-22",
    datei: "s24-22-p0ab-ui-e2e.spec.mjs",
    config: "playwright.s24-22.config.mjs",
    skript: "e2e:s24-22",
    projekte: Object.freeze(["1280x800", "390x844"]),
    viewports: Object.freeze(["1280x800", "390x844"]),
  }),
  Object.freeze({
    id: "s24-20",
    datei: "s24-20-mobil-kernablaeufe.spec.mjs",
    config: "playwright.s24-20.config.mjs",
    skript: "e2e:s24-20",
    projekte: Object.freeze(["chromium-touch-390x844", "chromium-touch-360x740"]),
    viewports: Object.freeze(["390x844", "360x740"]),
  }),
  Object.freeze({
    id: "s24-21",
    datei: "s24-21-betreiberkonsole-e2e.spec.mjs",
    config: "playwright.s24-21.config.mjs",
    skript: "e2e:s24-21",
    projekte: Object.freeze(["desktop-1440x900", "tablet-820x1180"]),
    viewports: Object.freeze(["1440x900", "820x1180"]),
  }),
  Object.freeze({
    id: "p0c",
    datei: "p0c-ausfallkette-e2e.spec.mjs",
    config: "playwright.p0c.config.mjs",
    skript: "e2e:p0c",
    projekte: Object.freeze(["1280x800", "390x844"]),
    viewports: Object.freeze(["1280x800", "390x844"]),
  }),
  Object.freeze({
    id: "intelligence-karten",
    datei: "intelligence-karten-e2e.spec.mjs",
    config: "playwright.intelligence-karten.config.mjs",
    skript: "e2e:intelligence-karten",
    projekte: Object.freeze(["1280x800", "390x844"]),
    viewports: Object.freeze(["1280x800", "390x844"]),
  }),
  Object.freeze({
    id: "w3b-e2e2-a11y",
    datei: "w3b-e2e2-a11y-startbild.spec.mjs",
    config: "playwright.w3b-e2e2-a11y.config.mjs",
    skript: "e2e:w3b-e2e2-a11y",
    projekte: Object.freeze(["desktop-1280x800", "mobil-390x844"]),
    viewports: Object.freeze(["1280x800", "390x844"]),
  }),
  Object.freeze({
    id: "w3b-e2e2",
    datei: "w3b-e2e2-betreiber-kaufmaennisch.spec.mjs",
    config: "playwright.w3b-e2e2.config.mjs",
    skript: "e2e:w3b-e2e2",
    projekte: Object.freeze(["desktop-1440x900"]),
    viewports: Object.freeze(["1440x900"]),
  }),
]);

/** Dateinamen (relativ zu e2e/) der 8 Einzel-Config-E2E-Specs. */
export const EINZELCONFIG_DATEIEN = Object.freeze(EINZELCONFIG_EINTRAEGE.map((e) => e.datei));

/** Muster für testIgnore der globalSetup-gebundenen VIEWPORTS-Projekte in playwright.config.mjs. */
export const EINZELCONFIG_SPECS = new RegExp(
  `(?:${EINZELCONFIG_DATEIEN.map((d) => d.replace(/\.spec\.mjs$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\.spec\\.mjs$`,
);
