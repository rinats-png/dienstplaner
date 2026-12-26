/* ==========================================================================
   W-CRYSTAL-B — Regressionstests für CR-12 (C.violet, 8 UI-Radien auf
   --v4-r-mikro: 4 px), CR-14 (obsolete startbild.jsx-Ausnahme),
   FB7-09/12/13/14/15/17/18 und die 404-on-Mount-Guards (Stapeleinladung,
   Selbstbuchung, Vertragsunterlagen, Registrierungsangebot inkl. echtem
   HTTP-Verhaltenstest für server.mjs).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { V4_FARBEN, V4_RADIEN, V4_RADIUS_MIKRO } from "../src/v4/tokens.js";
import { v4AppVariablen, v4RadienVariablen, v4Variablen } from "../src/v4/stil.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { SCHRIFT_AUSNAHMEN, findeSchriftVorrangVerstoesse } from "./cr14-crystal-waechter.test.js";
import { Ladefehlerseite } from "../src/ansichten/ladefehler.jsx";
import { Seg } from "../src/ui/bausteine.jsx";
import { Zelle } from "../src/ui/leisten.jsx";
import { ROLLE_FARBE } from "../src/ansichten/ablauf.jsx";
import { auswertungAn, auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { registrierungAngebot, registrierungAngebotenSetzen } from "../src/lib/konto-api.js";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { oeffentlicheRegistrierungOffen } from "../server/funktionen/registrierung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

function freierPort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
  });
}

function httpGetRoh(port, pfad, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: pfad, method: "GET", headers }, (res) => {
      const teile = [];
      res.on("data", (c) => teile.push(c));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(teile),
      }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function mitServer(envExtra, statikDir, datenDir, fn) {
  const port = await freierPort();
  const proc = spawn(process.execPath, ["server.mjs"], {
    cwd: WURZEL,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: "development",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_STATIK: statikDir,
      CENTRIC_DATEN: datenDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_AUFRAEUMEN: "aus",
      ...envExtra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let bereit = false;
  let stderr = "";
  proc.stderr.on("data", (c) => { stderr += c.toString(); });
  try {
    // zeit-ok: Wallclock-Timeout für Bereitschafts-Polling des lokalen Testservers
    const frist = Date.now() + 15000;
    while (Date.now() < frist) {
      if (proc.exitCode !== null) throw new Error(`server.mjs vorzeitig beendet (${proc.exitCode}): ${stderr}`);
      try {
        const r = await httpGetRoh(port, "/gesund");
        if (r.status === 200) { bereit = true; break; }
      } catch { /* wartet auf Bind */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!bereit) throw new Error(`server.mjs nicht rechtzeitig bereit: ${stderr}`);
    await fn(port);
  } finally {
    if (proc.exitCode === null) {
      proc.kill("SIGTERM");
      await new Promise((r) => {
        const t = setTimeout(() => { proc.kill("SIGKILL"); r(); }, 3000);
        proc.once("exit", () => { clearTimeout(t); r(); });
      });
    }
  }
}

afterEach(() => {
  auswertungSchalterSetzen({});
  registrierungAngebotenSetzen(null);
});

describe("CR-12: C.violet semantisch bereinigt, Alpha-Konkatenation & WCAG-Kontrast", () => {
  it("Nachtarbeit nutzt var(--v4-nacht), Hinweis/Planer nutzt var(--v4-info), 0 C.violet, 0 var()-Alpha-Anhängsel", () => {
    for (const rel of [
      "src/ansichten/assistent2.jsx",
      "src/ansichten/dienstarten.jsx",
      "src/ansichten/mobil.jsx",
    ]) {
      const q = lies(rel);
      expect(q, rel).not.toContain("C.violet");
      expect(q, rel).toContain('"var(--v4-nacht)"');
    }
    for (const rel of [
      "src/ansichten/pruefung.jsx",
      "src/ansichten/jahresansicht.jsx",
      "src/ansichten/ablauf.jsx",
    ]) {
      const q = lies(rel);
      expect(q, rel).not.toContain("C.violet");
      expect(q, rel).toContain("var(--v4-info)");
    }
    expect(ROLLE_FARBE.planer).toBe("var(--v4-info)");
    const ablauf = lies("src/ansichten/ablauf.jsx");
    expect(ablauf).toContain('st.rolle === "planer" ? "var(--v4-info-light)" : `${f}12`');
    expect(ablauf).toContain('st.rolle === "planer" ? "var(--v4-info-light)" : `${ROLLE_FARBE[st.rolle]}18`');
  });

  it("var(--v4-nacht), var(--v4-info) und var(--v4-info-light) sind definiert und erfüllen >= 4,5:1 Kontrast", () => {
    for (const css of [v4AppVariablen(), v4Variablen()]) {
      expect(css).toContain(`--v4-info-light:${V4_FARBEN.hell.infoLight};`);
      expect(css).toContain(`--v4-info-light:${V4_FARBEN.dunkel.infoLight};`);
    }
    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      expect(kontrastVon(f.nacht, f.flaeche), `${thema} nacht/flaeche`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.nacht, f.flaecheStill), `${thema} nacht/flaecheStill`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.info, f.flaeche), `${thema} info/flaeche`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.info, f.infoLight), `${thema} info/infoLight`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("CR-12: 8 UI-Inline-Radien (4–6 px) auf --v4-r-mikro (4 px, keine Kreise/Kapseln)", () => {
  it("V4_RADIUS_MIKRO ist 4 px außerhalb von V4_RADIEN und wird als --v4-r-mikro ausgegeben", () => {
    expect(V4_RADIUS_MIKRO).toBe("4px");
    expect(Object.keys(V4_RADIEN)).toEqual(["klein", "mittel", "gross", "pille"]);
    expect(v4RadienVariablen()).toContain("--v4-r-mikro:4px;");
    expect(parseFloat(V4_RADIUS_MIKRO)).toBeLessThan(14 / 2);
    expect(parseFloat(V4_RADIUS_MIKRO)).toBeLessThan(15 / 2);
    expect(parseFloat(V4_RADIUS_MIKRO)).toBeLessThan(16 / 2);
  });

  it("alle 8 Zielstellen verwenden var(--v4-r-mikro) statt numerischer 4–6 px Literale oder 8-px-Kapsel", () => {
    expect(lies("src/ui/bausteine.jsx")).toContain('height: 14, borderRadius: "var(--v4-r-mikro)"');
    expect(lies("src/ansichten/belastbarkeit.jsx")).toContain('width: 26, height: 16, borderRadius: "var(--v4-r-mikro)"');
    expect(lies("src/ansichten/pruefung.jsx")).toContain('padding: "1px 7px", borderRadius: "var(--v4-r-mikro)"');
    const verf = lies("src/ansichten/verfuegbarkeit.jsx");
    expect((verf.match(/width: 15, height: 15, borderRadius: "var\(--v4-r-mikro\)"/g) || []).length).toBe(2);
    expect(lies("src/ansichten/zeitachse.jsx")).toContain('width: 14, height: 14, borderRadius: "var(--v4-r-mikro)"');
    expect(lies("src/App.jsx")).toContain('width: 320, height: 16, borderRadius: "var(--v4-r-mikro)"');
    expect(lies("src/main.jsx")).toContain('height: 15, borderRadius: "var(--v4-r-mikro)"');
    expect(lies("src/rechtstexte.jsx")).toContain('padding: "1px 5px", borderRadius: "var(--v4-r-mikro)"');
  });
});

describe("CR-14: Obsolete SCHRIFT_AUSNAHMEN-Eintrag entfernt", () => {
  it("src/startbild.jsx steht nicht mehr in SCHRIFT_AUSNAHMEN und verletzt den Schrift-Vorrang nicht", () => {
    expect(Object.hasOwn(SCHRIFT_AUSNAHMEN, "src/startbild.jsx")).toBe(false);
    expect(findeSchriftVorrangVerstoesse(lies("src/startbild.jsx"), "src/startbild.jsx")).toEqual([]);
  });
});

describe("FB7-09 / FB7-12 / FB7-13 / FB7-14 / FB7-15 / FB7-17 / FB7-18", () => {
  it("FB7-09: Toast berücksichtigt Safe-Area und kollisionsfreie Querformat-Positionierung", () => {
    expect(lies("src/App.jsx")).toContain('bottom: "calc(104px + env(safe-area-inset-bottom))"');
    expect(lies("src/App.jsx")).toContain('className="toast-hinweis"');
    const rs = rahmenStil();
    expect(rs).toContain("top:calc(8px + env(safe-area-inset-top)) !important;");
    expect(rs).toContain("bottom:calc(12px + env(safe-area-inset-bottom)) !important;");
  });

  it("FB7-12: CrystalAussparung respektiert html.weniger-bewegung und beobachtet dynamische Kinder", () => {
    const q = lies("src/crystal15/CrystalFormen.jsx");
    expect(q).toContain('classList?.contains("weniger-bewegung")');
    expect(q).toContain("new MutationObserver(");
  });

  it("FB7-13: Ladefehlerseite rendert <main> und <h1>", () => {
    const html = renderToStaticMarkup(h(Ladefehlerseite, {
      ladefehler: "Testfehler",
      onNeuLaden: () => {},
      onAbmelden: () => {},
    }));
    expect(html).toContain("<main");
    expect(html).toContain("<h1");
    expect(html).toContain("Die Daten lassen sich nicht laden</h1>");
    expect(html).toContain('role="alert"');
  });

  it("FB7-14: Seg bietet roving tabIndex, optionales aria-controls & Pfeiltasten; Umschalter ist radiogroup", () => {
    const ohnePanel = renderToStaticMarkup(h(Seg, {
      value: "b",
      onChange: () => {},
      options: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    }));
    expect(ohnePanel).toContain('<div class="seg" role="tablist">');
    expect(ohnePanel).toContain('aria-selected="true"');
    expect(ohnePanel).toContain('tabindex="0"');
    expect(ohnePanel).toContain('tabindex="-1"');
    expect(ohnePanel).not.toContain("aria-controls");

    const mitPanel = renderToStaticMarkup(h(Seg, {
      value: "a",
      onChange: () => {},
      panelId: "mein-panel",
      options: [{ id: "a", label: "A" }, { id: "b", label: "B", controls: "panel-b" }],
    }));
    expect(mitPanel).toContain('aria-controls="mein-panel"');
    expect(mitPanel).toContain('aria-controls="panel-b"');

    const rahmen = lies("src/gestalt/rahmen.jsx");
    expect(rahmen).toContain('role="radiogroup"');
    expect(rahmen).toContain('role="radio"');
    expect(rahmen).toContain("aria-checked={aktiv}");
    expect(rahmen).toContain('e.key === "ArrowRight"');
  });

  it("FB7-15: Zelle setzt role=img und aria-label für Leer-, Abwesenheits- und Dienstzellen", () => {
    const leer = renderToStaticMarkup(h(Zelle, {}));
    expect(leer).toContain('role="img"');
    expect(leer).toContain('aria-label="Kein Dienst"');

    const abw = renderToStaticMarkup(h(Zelle, { abw: { art: "urlaub" } }));
    expect(abw).toContain('role="img"');
    expect(abw).toContain('aria-label="Urlaub"');

    const dienst = renderToStaticMarkup(h(Zelle, {
      da: { name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", farbe: "#1f4e99" },
    }));
    expect(dienst).toContain('role="img"');
    expect(dienst).toContain('aria-label="Frühdienst 06:00–14:00"');
  });

  it("FB7-17: .m-tabs und .tabbar haben keine permanente 4-%-Fade-Maske mehr", () => {
    const css = rahmenStil();
    expect(css).not.toContain("96%, transparent 100%");
    expect(css).not.toContain("-webkit-mask-image:linear-gradient(to right");
  });

  it("FB7-18: Druck-/PDF-Dateien nutzen Geist statt Instrument Sans", () => {
    expect(lies("src/lib/handbuch.js")).toContain("CRYSTAL_DRUCK_FONT");
    expect(lies("src/lib/aushang.js")).toContain("CRYSTAL_DRUCK_FONT");
    expect(lies("src/ui/schriftart.js")).toContain("V4_SCHRIFT.familie");
    expect(lies("src/main.jsx")).toContain('fontFamily: "var(--v4-schrift)"');
    expect(lies("src/pruefung.jsx")).toContain("body{font-family:Geist,");
  });
});

describe("404-on-Mount-Guards: keine blinden Anfragen bei ausgeschalteten Schaltern", () => {
  it("oeffentlicheRegistrierungOffen() ist synchron (kein Promise)", () => {
    expect(typeof oeffentlicheRegistrierungOffen()).toBe("boolean");
  });

  it("server.mjs liefert /index.html bei ausgeschalteter Registrierung byte-identisch inkl. .br und unverändertem ETag; bei an mit Meta-Tag", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "w-crystal-b-srv-"));
    const statik = path.join(tmp, "dist");
    const datenAus = path.join(tmp, "daten-aus");
    const datenAn = path.join(tmp, "daten-an");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(statik);
    mkdirSync(datenAus);
    mkdirSync(datenAn);
    const indexHtml = "<!doctype html><html><head><title>Probe</title></head><body>ok</body></html>\n";
    const indexBuf = Buffer.from(indexHtml, "utf8");
    const indexBr = brotliCompressSync(indexBuf);
    writeFileSync(path.join(statik, "index.html"), indexBuf);
    writeFileSync(path.join(statik, "index.html.br"), indexBr);

    try {
      await mitServer({}, statik, datenAus, async (port) => {
        const plain = await httpGetRoh(port, "/");
        expect(plain.status).toBe(200);
        expect(plain.headers["content-encoding"]).toBeUndefined();
        expect(plain.body.equals(indexBuf)).toBe(true);
        expect(plain.body.toString("utf8")).not.toContain("centric-registrierung");
        expect(String(plain.headers.etag)).not.toContain("-reg");

        const br = await httpGetRoh(port, "/", { "accept-encoding": "br" });
        expect(br.status).toBe(200);
        expect(br.headers["content-encoding"]).toBe("br");
        expect(br.body.equals(indexBr)).toBe(true);
        expect(brotliDecompressSync(br.body).equals(indexBuf)).toBe(true);
        expect(String(br.headers.etag)).toMatch(/-br"$/);
      });

      await mitServer(
        { CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_DEMO_REGISTRIERUNG: "true" },
        statik,
        datenAn,
        async (port) => {
          const an = await httpGetRoh(port, "/", { "accept-encoding": "br" });
          expect(an.status).toBe(200);
          expect(an.headers["content-encoding"]).toBeUndefined();
          expect(an.body.toString("utf8")).toContain('<meta name="centric-registrierung" content="1">');
          expect(String(an.headers.etag)).toMatch(/-reg"$/);
        },
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30000);

  it("auswertung-schalter führt einladungStapel, vertragsunterlagen und selbstbuchung fail-closed", () => {
    for (const k of ["einladungStapel", "vertragsunterlagen", "selbstbuchung"]) {
      expect(auswertungAn(k), `${k} default`).toBe(false);
    }
    auswertungSchalterSetzen({ einladungStapel: 1, vertragsunterlagen: "true", selbstbuchung: null });
    for (const k of ["einladungStapel", "vertragsunterlagen", "selbstbuchung"]) {
      expect(auswertungAn(k), `${k} non-boolean`).toBe(false);
    }
    auswertungSchalterSetzen({ einladungStapel: true, vertragsunterlagen: true, selbstbuchung: true });
    for (const k of ["einladungStapel", "vertragsunterlagen", "selbstbuchung"]) {
      expect(auswertungAn(k), `${k} true`).toBe(true);
    }
  });

  it("registrierungAngebot() fragt ohne f nur ab, wenn registrierungStatus/Meta-Tag offen meldet", async () => {
    const origFetch = globalThis.fetch;
    let aufrufe = 0;
    globalThis.fetch = async () => { aufrufe += 1; return new Response("{}", { status: 404 }); };
    try {
      expect(await registrierungAngebot()).toBeNull();
      expect(aufrufe).toBe(0);

      registrierungAngebotenSetzen(false);
      expect(await registrierungAngebot()).toBeNull();
      expect(aufrufe).toBe(0);

      registrierungAngebotenSetzen(true);
      await registrierungAngebot();
      expect(aufrufe).toBe(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("Client-Komponenten, server.mjs und Server-Handler sind über die Status-/Bestandsflags verdrahtet", () => {
    const stapel = lies("src/ansichten/einladungen-stapel.jsx");
    expect(stapel).toContain('auswertungAn("einladungStapel")');
    expect(stapel).toContain("if (api.einladungStapel && aktivSchalter) laden(false);");

    const lf = lies("src/ansichten/lohnfreigabe-freigaben.jsx");
    expect(lf).toContain('auswertungAn("selbstbuchung")');
    expect(lf).toContain('auswertungAn("vertragsunterlagen")');

    const srv = lies("server.mjs");
    expect(srv).toContain('rel === "/index.html" && oeffentlicheRegistrierungOffen()');
    expect(srv).toContain('<meta name="centric-registrierung" content="1">');

    const daten = lies("server/funktionen/daten.mjs");
    expect(daten).toContain("!!s.mandantId && darf(s.rolle, \"roles.assign\") && einladungStapelAn()");
    expect(daten).toContain("einladungStapel: true");
    expect(daten).toContain("vertragsunterlagen: true");
    expect(daten).toContain("selbstbuchung: true");
  });
});
