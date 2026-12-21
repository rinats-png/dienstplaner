/* W36-PLAYWRIGHT-ISOLATION: Kanonische Liste der selbst-startenden E2E-Specs ohne global-setup-Abhängigkeit.
   Diese Specs starten ihren eigenen Produktions-Testserver (server.mjs auf 127.0.0.1 mit Wegwerfdaten und
   kollisionsfreiem Port aus e2e/freie-ports.mjs) und laufen über `npm run e2e:eigenserver`
   (playwright.eigenserver.config.mjs) statt über die globalSetup-gebundenen VIEWPORTS-Projekte.

   Bewusst NICHT enthalten:
   - w9/w13/w14/w15/w22/w24/w28-*.spec.mjs: erwarten E2E_W*_META aus ihren eigenen e2e/w*-lauf.mjs-Skripten
     und überspringen sich ohne diese selbst.
   - ansichten-rundlauf-200.spec.mjs: läuft über playwright.rundlauf.config.mjs (E2E_RUNDLAUF_200=1).
   - hl07-einrichtungszugriff-sicherheit.spec.mjs: läuft über playwright.hl07.config.mjs (npm run e2e:hl07, Projekte 1280x800 + 390x844;
     braucht gebautes dist/ und wird deshalb in playwright.config.mjs und browser-abnahme separat ausgeschlossen). */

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
