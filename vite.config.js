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

const LAZY_GRUPPEN = [
  ["kaufmaennisch", (n) => [
    "/src/ansichten/betreibergrosskunden.jsx",
    "/src/komponenten/kaufmaennisch-konsole.jsx",
    "/src/komponenten/kaufmaennisch-angebote.jsx",
  ].some((p) => n.endsWith(p))],
  ["betreiber-konsole", (n) => [
    "/src/ansichten/betreibermandanten.jsx",
    "/src/ansichten/betreiberdetail.jsx",
    "/src/ansichten/betreiberrechnungen.jsx",
    "/src/ansichten/betreiberrabatte.jsx",
    "/src/ansichten/betreiber-tarife.jsx",
    "/src/ansichten/betreiber-governance.jsx",
    "/src/ansichten/betreiber-ki-loeschkontrolle.jsx",
    "/src/ansichten/betreiberdienstmodelle.jsx",
    "/src/ansichten/betreibermeldungen.jsx",
    "/src/ansichten/mandantenrechner.jsx",
    "/src/ansichten/mandantanlegen.jsx",
    "/src/ansichten/mandantneuanlegen.jsx",
    "/src/ansichten/selbststarts.jsx",
    "/src/ansichten/demozugaenge.jsx",
    "/src/ansichten/adressaenderungen.jsx",
    "/src/ansichten/pakete.jsx",
    "/src/ansichten/preisgestaltung.jsx",
    "/src/ansichten/einrichtungszugriff.jsx",
  ].some((p) => n.endsWith(p))],
  ["branchenregelwerke", (n) => [
    "/src/ansichten/BranchenregelwerkeEditor.jsx",
    "/src/lib/branchenregelwerk-ui-hilfen.js",
    "/server/lib/branchenregelwerke.mjs",
    "/src/ansichten/tarifwerk.jsx",
  ].some((p) => n.endsWith(p))],
  ["altplan-upload", (n) => [
    "/src/ansichten/AltplanUploadPanel.jsx",
    "/src/ansichten/lagebild.jsx",
  ].some((p) => n.endsWith(p))],
  ["planung-ansichten", (n) => [
    "/src/ansichten/monatsplan.jsx",
    "/src/ansichten/schichtfolge.jsx",
    "/src/ansichten/einsatzplan.jsx",
    "/src/ansichten/jahresansicht.jsx",
    "/src/ansichten/bereitschaft.jsx",
    "/src/ansichten/planstand.jsx",
    "/src/ansichten/selbstplanung.jsx",
    "/src/ansichten/sondereinsaetze.jsx",
  ].some((p) => n.endsWith(p)) || n.includes("/src/ansichten/intelligence/")],
  ["verwaltung-ansichten", (n) =>
    n.includes("/src/ansichten/") && !n.endsWith("/src/pruefung.jsx")],
];

/* W23 P1-3b: Monotone Hüllenpartition über den echten Rollup-Modulgraphen:
   1. mainSet (einstieg) und appSet (App-kern -> App-tarifwechsel -> App) bleiben frei von Lazy-Abhängigkeiten.
   2. Jede nachgeladene Funktionsgruppe bildet ihre abgeschlossene statische Hülle; Module im Schnitt >= 2
      Gruppen landen in „ansichten-basis“, exklusiv erreichbare Module genau in ihrer Gruppe — streng azyklisch. */
const statikJeLauf = new WeakMap();
function statischeHuellen(meta) {
  let huellen = statikJeLauf.get(meta.getModuleInfo);
  if (huellen) return huellen;
  const alleIds = Array.from(meta.getModuleIds());
  const finde = (endung) => alleIds.find((x) => x.replace(/\\/g, "/").endsWith(endung));
  const sammel = (starts) => {
    const gesehen = new Set();
    const stapel = (Array.isArray(starts) ? starts : [starts]).filter(Boolean);
    while (stapel.length) {
      const akt = stapel.pop();
      if (gesehen.has(akt)) continue;
      gesehen.add(akt);
      const info = meta.getModuleInfo(akt);
      for (const imp of (info && info.importedIds) || []) {
        if (!gesehen.has(imp)) stapel.push(imp);
      }
    }
    return gesehen;
  };
  const mainSet = sammel(finde("/src/main.jsx"));
  const appSet = sammel(finde("/src/App.jsx"));
  const tarifWurzeln = new Set(
    [
      "/src/komponenten/tarifwechsel-karte.jsx",
      "/src/ansichten/lohnfreigabe-freigaben.jsx",
      "/src/komponenten/betreiber-notwege.jsx",
      /* W43-A1: Exportverlängerung gehört zu lohnfreigabe-freigaben in App-tarifwechsel, nicht in App-kern (<370 Module). */
      "/src/komponenten/exportverlaengerung-karte.jsx",
      "/src/lib/datenmitnahme-exportverlaengerung.js",
      /* OP09: Exklusive Untermodule von lohnfreigabe-freigaben gehören in App-tarifwechsel, nicht in App-kern (<370 Module). */
      "/src/komponenten/exportantrag.jsx",
      "/src/komponenten/vertragsfassung.jsx",
      "/src/komponenten/pilot-berechtigte.jsx",
      "/server/lib/vertragsfristen.mjs",
      "/server/lib/tarifempfehlung.mjs",
      /* S-9: Exklusives Untermodul von tarifwechsel-karte.jsx gehört in App-tarifwechsel, nicht in App-kern (<370 Module). */
      "/server/lib/wachstumsschutz.mjs",
    ].map(finde).filter(Boolean),
  );
  const tarifKernSet = new Set();
  for (const dep of sammel([...tarifWurzeln])) {
    if (!mainSet.has(dep) && !tarifWurzeln.has(dep)) tarifKernSet.add(dep);
  }
  const beansprucht = new Set();
  const gruppenSets = [];
  for (const [name, pruefe] of LAZY_GRUPPEN) {
    const wurzeln = alleIds.filter((x) => {
      if (mainSet.has(x) || appSet.has(x) || beansprucht.has(x)) return false;
      return pruefe(x.replace(/\\/g, "/"));
    });
    for (const w of wurzeln) beansprucht.add(w);
    const huelle = new Set(
      [...sammel(wurzeln)].filter((x) => !mainSet.has(x) && !appSet.has(x) && !x.replace(/\\/g, "/").endsWith(".css")),
    );
    gruppenSets.push([name, huelle]);
  }
  const lazyZuordnung = new Map();
  for (const x of alleIds) {
    if (mainSet.has(x) || appSet.has(x)) continue;
    const treffer = gruppenSets.filter(([, s]) => s.has(x)).map(([name]) => name);
    if (treffer.length >= 2) lazyZuordnung.set(x, "ansichten-basis");
    else if (treffer.length === 1) lazyZuordnung.set(x, treffer[0]);
  }
  huellen = { mainSet, appSet, tarifWurzeln, tarifKernSet, lazyZuordnung };
  statikJeLauf.set(meta.getModuleInfo, huellen);
  return huellen;
}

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
        manualChunks(id, meta) {
          const norm = id.replace(/\\/g, "/");
          if (norm.endsWith(".css")) return undefined;
          /* Seit React 19 liegt der DOM-Renderer hinter „react-dom/client“; ohne den Eintrag landet er im App-Bündel. */
          if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(norm) || norm.includes("commonjsHelpers")) return "react";
          /* Tabler-Icon-Laufzeit getrennt zwischenspeichern (über index.html per modulepreload im SW-Precache). */
          if (norm.includes("/node_modules/@tabler/icons-react/")) return "icons";
          const { mainSet, appSet, tarifWurzeln, tarifKernSet, lazyZuordnung } = statischeHuellen(meta);
          if (mainSet.has(id)) {
            return norm.endsWith("/src/main.jsx") ? undefined : "einstieg";
          }
          if (appSet.has(id)) {
            /* W23 P1-3b: Zyklenfreie Schichtung App -> App-tarifwechsel -> App-kern (Präfix „App-“ hält sw-fassung.mjs Precache intakt). */
            if (tarifWurzeln.has(id)) return "App-tarifwechsel";
            if (tarifKernSet.has(id)) return "App-kern";
            return "App";
          }
          return lazyZuordnung.get(id);
        },
        /* Sprechende Namen statt Hashsalat in den Netzwerkwerkzeugen —
           hilft, wenn jemand meldet „es lädt ewig". */
        chunkFileNames: "assets/[name]-[hash].js",
      },
    },
  },
});
