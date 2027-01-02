/* ==========================================================================
   ABBILD GEGEN IMPORTHÜLLE

   Das Laufzeitbild (Stufe „bild") kopiert einzelne Dateien, und zwar in zwei
   Bauwegen: Dockerfile und tor/Dockerfile (Freigabetor). Beide werden geprüft. Lädt
   der Server oder ein mitkopiertes Werkzeug eine Datei, die dort fehlt, fällt
   das im Repository nicht auf (dort liegt alles), sondern erst im Betrieb mit
   ERR_MODULE_NOT_FOUND.

   Geprüft wird darum das Bild, wie es die COPY-Zeilen beschreiben: Ausgehend
   von server.mjs, server/ und den Werkzeugen wird jedem Import gefolgt, auch
   dem dynamischen, `imp("…")` der Werkzeuge und `new URL(…, import.meta.url)`
   der Worker. Rot wird die Prüfung, wenn
     - ein Ziel im Bild fehlt (auch: an falscher Stelle liegt),
     - eine Datei aus src/ im Bild liegt, die niemand lädt,
     - ein Paket geladen wird, das nicht unter „dependencies" steht,
     - ein neuer berechneter Import auftaucht, dem die Prüfung nicht folgen kann,
     - die beiden Bauwege verschiedene Dateien ins Bild legen.

   Aufruf: npx vitest run pruefungen/abbild-huelle.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import ts from "typescript";

const WURZEL = process.cwd();
const lies = (f) => readFileSync(path.join(WURZEL, f), "utf8").replace(/\r\n/g, "\n");
const PAKETE = Object.keys(JSON.parse(lies("package.json")).dependencies || {});

/* Berechnete import(), deren Ziele anderweitig erfasst sind (Anzahl je Datei):
   server.mjs lädt alle Dateien aus server/funktionen/ (liegen vollständig im Bild)
   sowie verzögert und fail-closed server/lib/intelligence/transport/batch-nachtlauf-takt.mjs (P33-W01);
   in den beiden Werkzeugen ist es die Definition von imp(), deren Aufrufe verfolgt werden. */
const BEKANNT_BERECHNET = {
  "server.mjs": 2,
  "server/funktionen/ki-kosten.mjs": 2,
  "werkzeug/betreiber-2fa-zuruecksetzen.mjs": 1,
  "werkzeug/ersteinrichtungscode-neu.mjs": 1,
};

const unter = (ordner) => readdirSync(path.join(WURZEL, ordner), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? unter(`${ordner}/${e.name}`) : [`${ordner}/${e.name}`]));

/** Dateien der Stufe „bild" aus dem Bau-Kontext: Pfad im Bild → Pfad im Repository. */
function bildDateien(dockerfile) {
  const bild = dockerfile.slice(dockerfile.lastIndexOf("\nFROM ")).replace(/\\\n/g, " ");
  const dateien = new Map();
  for (const m of bild.matchAll(/^COPY\s+(.+)$/gm)) {
    const teile = m[1].trim().split(/\s+/);
    if (teile.some((t) => t.startsWith("--from="))) continue;
    const ziel = teile.pop();
    for (const quelle of teile) {
      if (statSync(path.join(WURZEL, quelle)).isDirectory()) {
        for (const d of unter(quelle.replace(/\/$/, ""))) dateien.set(path.posix.join(ziel, path.posix.relative(quelle, d)), d);
      } else {
        dateien.set(path.posix.join(ziel, ziel.endsWith("/") ? path.posix.basename(quelle) : ""), quelle);
      }
    }
  }
  return dateien;
}

const zwischenspeicher = new Map();
/** Alle Ladeziele einer Quelldatei (Syntaxbaum, damit Kommentare und Zeichenketten nicht zählen). */
function ladeziele(repoPfad) {
  if (zwischenspeicher.has(repoPfad)) return zwischenspeicher.get(repoPfad);
  const baum = ts.createSourceFile(repoPfad, lies(repoPfad), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {{ relativ: string[], ab_wurzel: string[], berechnet: string[] }} */
  const z = { relativ: [], ab_wurzel: [], berechnet: [] };
  const besuche = (n) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) {
      z.relativ.push(/** @type {ts.StringLiteral} */ (n.moduleSpecifier).text);
    } else if (ts.isCallExpression(n)) {
      const dynamisch = n.expression.kind === ts.SyntaxKind.ImportKeyword;
      const helfer = ts.isIdentifier(n.expression) && n.expression.text === "imp";
      if (dynamisch || helfer) {
        const a = n.arguments[0];
        if (a && ts.isStringLiteralLike(a)) (helfer ? z.ab_wurzel : z.relativ).push(a.text);
        else z.berechnet.push(n.getText());
      }
    } else if (ts.isNewExpression(n) && n.expression.getText() === "URL" && n.arguments?.[1]?.getText() === "import.meta.url") {
      const a = n.arguments[0];
      if (ts.isStringLiteralLike(a) && /\.m?js$/.test(a.text)) z.relativ.push(a.text);
    }
    ts.forEachChild(n, besuche);
  };
  besuche(baum);
  zwischenspeicher.set(repoPfad, z);
  return z;
}

/** Folgt allen Ladezielen innerhalb des Bildes. */
function huelle(dockerfile) {
  const bild = bildDateien(dockerfile);
  const offen = [...bild.keys()].filter((p) => p === "server.mjs" || /^(server|werkzeug)\/.*\.mjs$/.test(p));
  const geladen = new Set();
  const fehlt = [], fremd = [], berechnet = {};
  while (offen.length) {
    const im = /** @type {string} */ (offen.pop());
    if (geladen.has(im)) continue;
    geladen.add(im);
    if (!/\.m?js$/.test(im) || im.startsWith("vendor/")) continue;
    const z = ladeziele(/** @type {string} */ (bild.get(im)));
    if (z.berechnet.length) berechnet[im] = z.berechnet.length;
    const ziele = [];
    for (const s of z.relativ) {
      if (s.startsWith(".")) ziele.push(path.posix.join(path.posix.dirname(im), s));
      else if (!isBuiltin(s) && !PAKETE.some((p) => s === p || s.startsWith(`${p}/`))) fremd.push(`${im}: ${s}`);
    }
    ziele.push(...z.ab_wurzel);
    for (const ziel of ziele) {
      if (bild.has(ziel)) offen.push(ziel);
      else fehlt.push(`${im} → ${ziel}`);
    }
  }
  const ueberzaehlig = [...bild.keys()].filter((p) => p.startsWith("src/") && !geladen.has(p)).sort();
  return { bild, geladen, fehlt: fehlt.sort(), ueberzaehlig, fremd, berechnet };
}

describe("beide Bauwege", () => {
  it("Dockerfile und tor/Dockerfile legen dieselben Dateien ins Bild", () => {
    const dateien = (df) => [...bildDateien(lies(df))].map(([im, aus]) => `${aus} → ${im}`).sort();
    expect(dateien("tor/Dockerfile")).toEqual(dateien("Dockerfile"));
  });
});

describe.each(["Dockerfile", "tor/Dockerfile"])("Laufzeitbild und Importhülle: %s", (datei) => {
  const dockerfile = lies(datei);
  const h = huelle(dockerfile);

  it("jedes Ladeziel von Server und Werkzeugen liegt im Bild", () => {
    expect(h.fehlt).toEqual([]);
  });
  it("aus src/ liegt nur im Bild, was geladen wird", () => {
    expect(h.ueberzaehlig).toEqual([]);
    expect([...h.bild.keys()].filter((p) => p.startsWith("src/") && !/^src\/(lib\/)?[\w-]+\.js$/.test(p))).toEqual([]);
  });
  it("geladene Pakete stehen unter dependencies", () => {
    expect(h.fremd).toEqual([]);
  });
  it("keine unbekannten berechneten Importe", () => {
    expect(h.berechnet).toEqual(BEKANNT_BERECHNET);
  });
  it("die Hülle reicht bis in die Fachlogik (Prüfung läuft nicht leer)", () => {
    expect(h.geladen).toContain("src/lib/fachlogik.js");
    expect(h.geladen).toContain("src/regelwerk.js");
    expect(h.geladen).toContain("server/lib/pfeffer-pruefen.mjs");
    expect(h.geladen).toContain("server/lib/planer-rechenworker.mjs");
  });

  /** Ersetzt genau einmal im Dockerfile. */
  const mit = (alt, neu) => {
    expect(dockerfile.split(alt).length, alt).toBe(2);
    return huelle(dockerfile.replace(alt, neu));
  };
  it("Gegenprobe: fehlende, verlegte und überzählige Dateien werden rot", () => {
    expect(mit("src/lib/datum.js ", "").fehlt).toContain("src/lib/fachlogik.js → src/lib/datum.js");
    expect(mit(" ./src/lib/\n", " ./src/\n").fehlt).toContain("server/funktionen/daten.mjs → src/lib/fachlogik.js");
    expect(mit("src/warnstufen.js ", "src/warnstufen.js src/main.jsx ").ueberzaehlig).toEqual(["src/main.jsx"]);
  });
});
