import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { swStempeln } from "./werkzeug/sw-fassung.mjs";
import { brVorkomprimieren } from "./werkzeug/br-vorkomprimieren.mjs";

/* Vendor-Bündel getrennt halten: React ändert sich selten, die Anwendung
   täglich. Getrennt kann der Browser React über Wochen zwischenspeichern,
   während neue Fassungen der Anwendung nachgeladen werden. */
/* Die strenge Content-Security-Policy aus server.mjs gilt dem gebauten
   Ergebnis — dort gibt es kein einziges Inline-Skript, geprüft im Build.

   Im Entwicklungsbetrieb schiebt Vite ein Inline-Skript für das schnelle
   Neuladen ein. Ohne diese Ausnahme bliebe die Seite lokal weiß, und die
   Prüfungen liefen ins Leere. Die Lockerung greift nur hier: `vite build`
   sieht sie nie. */
const cspNurFuerEntwicklung = {
  name: "csp-entwicklung",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((_req, res, next) => {
      res.setHeader("Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; "
        + "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        + "font-src 'self'; connect-src 'self' ws: wss:");
      next();
    });
  },
};

/* Im Entwicklungsbetrieb liefert Vite nur die Oberfläche. Alles, was der
   Server beantwortet, geht an einen parallel laufenden `node server.mjs`
   (Vorgabe Port 3000, siehe ENTWICKLUNG.md). Die Liste entspricht den
   Pfaden, die die Funktionen in `export const config = { path }` nennen,
   plus /gesund aus server.mjs. `vite build` sieht sie nie. */
const SERVER = process.env.CENTRIC_ENTWICKLUNG_SERVER || "http://localhost:3000";
const proxy = Object.fromEntries(
  ["/api", "/lage", "/starten", "/kalender", "/zustellung", "/einrichten", "/gesund"]
    .map((pfad) => [pfad, { target: SERVER, changeOrigin: false }]));

/* WP-37: Die Fassung des Dienstarbeiters kommt aus dem Bau (Hashwert über das
   Ergebnis), nicht aus einer von Hand gezählten Zeichenkette. Danach, nie
   daneben (writeBundle läuft parallel), entstehen die .br-Dateien. */
let swAus = "dist";
const swFassungAusBau = {
  name: "sw-fassung",
  apply: "build",
  /* writeBundle, nicht das Schlusssignal des Baus: Dieses läuft auch nach einem
     fehlgeschlagenen Bau und würde dessen Fehlermeldung mit einer Meldung
     über fehlende Dateien oder einen alten dist/-Ordner überdecken. */
  configResolved(c) { swAus = c.build.outDir; },
  writeBundle: { order: "post", async handler() { await swStempeln(swAus); await brVorkomprimieren(swAus); } },
};

export default defineConfig({
  plugins: [react(), cspNurFuerEntwicklung, swFassungAusBau],
  server: { proxy },
  /* vitest: die Playwright-Suite (e2e/*.spec.mjs, WP-33 Teil 3) läuft mit
     `npm run e2e`, nie unter vitest. Die übrigen Einträge sind die Vorgaben
     von vitest, die ein eigenes exclude sonst ersetzen würde.
     DEP-2 (Vitest 5): clearMocks war bis Vitest 4 aus; Vitest 5 schaltet es
     als Vorgabe ein und löscht vor jedem Test die Aufrufliste aller Mocks.
     Die Prüfungen sind unter der alten Vorgabe geschrieben (Aufrufe aus
     beforeAll und Modul-Mocks gelten über mehrere Tests). Der Wert bleibt
     darum ausdrücklich aus — keine stille Verhaltensänderung beim Update. */
  /* W247: Prüfserver aus Tests lauschen nur auf loopback. */
  test: { exclude: ["**/node_modules/**", "**/.git/**", "e2e/**", ".claude/**"], clearMocks: false,
    /* SELBSTSTART-1: Die öffentliche Anlage ist im Code geschlossen (server/lib/einwilligung.mjs). Die Prüfungen öffnen sie
       im eigenen Prozess mit Teststand und hoher Tagesgrenze; wer die Schließung prüft, schließt sie selbst wieder. */
    setupFiles: ["./pruefungen/hilfen/anlage-offen.mjs"],
    env: { CENTRIC_LAUSCHADRESSE: "127.0.0.1" } },
  build: {
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          /* Seit React 19 liegt der DOM-Renderer hinter „react-dom/client“; ohne den Eintrag landet er im App-Bündel. */
          react: ["react", "react-dom", "react-dom/client"],
        },
        /* Sprechende Namen statt Hashsalat in den Netzwerkwerkzeugen —
           hilft, wenn jemand meldet „es lädt ewig". */
        chunkFileNames: "assets/[name]-[hash].js",
      },
    },
  },
});
