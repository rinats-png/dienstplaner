/* ==========================================================================
   W74 [S] — B8: Probealarm für den externen Alarmkanal (werkzeug/alarm-probe.mjs)

   B8 („Überwachung mit externem Alarm“) ist live erst prüfbar, wenn der Webhook belegt ist (E-8). Damit die Prüfung
   danach ohne künstliche Störung gelingt, schickt dieses Werkzeug EINE gekennzeichnete Probenachricht — aber nur auf
   ausdrücklichen Wunsch:
     - Vorgabe ist der Trockenlauf: Es wird NICHTS gesendet; gezeigt werden nur der Ziel-Host (ohne Pfad, Abfrage,
       Zugangsdaten) und die Nutzlast.
     - Senden nur mit `--senden`; der Text trägt „PROBEALARM“.
     - Weder Webhook-URL noch Pfad/Token erscheinen in Ausgaben, auch nicht in Fehlermeldungen.
     - Ohne Kanal oder mit Nicht-https-Ziel: Abbruch (2), nichts gesendet.
   Aufruf im Container: `node /app/werkzeug/alarm-probe.mjs [--senden]` (liest CENTRIC_ALARM_WEBHOOK aus der Umgebung).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { probeLauf, probeNachricht, zielHost } from "../werkzeug/alarm-probe.mjs";

const GEHEIM_PFAD = "/hooks/T0000/B1111/geheim-token-xyz";
const URL_OK = `https://alarm.example.org${GEHEIM_PFAD}`;

function lauf(argv, env, antwort = { ok: true, status: 200 }) {
  const aufrufe = [];
  const zeilen = [];
  const holen = async (url, opt) => {
    aufrufe.push({ url, opt });
    if (antwort instanceof Error) throw antwort;
    return antwort;
  };
  return probeLauf({ argv, env, holen, ausgabe: (z) => zeilen.push(String(z)), jetzt: Date.parse("2026-12-04T12:00:00Z") })
    .then((code) => ({ code, aufrufe, text: zeilen.join("\n") }));
}
const ohneGeheimes = (text) => {
  expect(text).not.toContain(GEHEIM_PFAD);
  expect(text).not.toContain("geheim-token");
  expect(text).not.toContain("abc123");
  expect(text).not.toContain("schluessel=");
  expect(text).not.toContain("https://");
};

describe("Probealarm: Vorgabe Trockenlauf", () => {
  it("ohne --senden wird nichts gesendet; gezeigt werden nur Ziel-Host und Nutzlast", async () => {
    const r = await lauf([], { CENTRIC_ALARM_WEBHOOK: URL_OK });
    expect(r.code).toBe(0);
    expect(r.aufrufe).toEqual([]);
    expect(r.text).toContain("Trockenlauf");
    expect(r.text).toContain("alarm.example.org");
    expect(r.text).toContain("PROBEALARM");
    expect(r.text).toMatch(/nichts gesendet/i);
    ohneGeheimes(r.text);
  });

  it("Nutzlast: gekennzeichnet, keine Störung vorgetäuscht, keine Personendaten", () => {
    const n = probeNachricht(Date.parse("2026-12-04T12:00:00Z"));
    expect(n).toEqual({ dienst: "CENTRIC", art: "probe", stufe: "ok", betroffen: [],
      zeit: "2026-12-04T12:00:00.000Z", text: expect.stringContaining("PROBEALARM") });
    expect(n.text).toMatch(/kein Störfall/);
  });

  it("Ziel-Host ohne Zugangsdaten, Pfad und Abfrage; nur https", () => {
    expect(zielHost("https://nutzer:passwort@alarm.example.org:8443/x/y?z=1")).toBe("alarm.example.org:8443");
    expect(zielHost("http://alarm.example.org/x")).toBe(null);
    expect(zielHost("kein-url")).toBe(null);
    expect(zielHost("")).toBe(null);
  });
});

describe("Probealarm: Senden nur mit --senden", () => {
  it("sendet genau eine Nachricht, POST JSON, ohne Umleitung; Ausgabe ohne URL", async () => {
    const r = await lauf(["--senden"], { CENTRIC_ALARM_WEBHOOK: URL_OK });
    expect(r.code).toBe(0);
    expect(r.aufrufe.length).toBe(1);
    const { url, opt } = r.aufrufe[0];
    expect(url).toBe(URL_OK);
    expect(opt.method).toBe("POST");
    expect(opt.redirect).toBe("error");
    expect(opt.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(opt.body).text).toContain("PROBEALARM");
    expect(r.text).toContain("200");
    expect(r.text).toContain("alarm.example.org");
    ohneGeheimes(r.text);
  });

  it("Antwort ohne Erfolg: Code 1, Ausgabe ohne URL", async () => {
    const r = await lauf(["--senden"], { CENTRIC_ALARM_WEBHOOK: URL_OK }, { ok: false, status: 404 });
    expect(r.code).toBe(1);
    expect(r.text).toContain("404");
    ohneGeheimes(r.text);
  });

  it("nicht erreichbar: Code 1, nur der Fehlername, nie die Meldung (sie kann die URL enthalten)", async () => {
    const f = new TypeError(`fetch failed for ${URL_OK}`);
    const r = await lauf(["--senden"], { CENTRIC_ALARM_WEBHOOK: URL_OK }, f);
    expect(r.code).toBe(1);
    expect(r.text).toContain("TypeError");
    ohneGeheimes(r.text);
  });
});

describe("Probealarm: Abbruch ohne Versand", () => {
  it("kein Kanal eingerichtet: Code 2, nichts gesendet", async () => {
    for (const env of [{}, { CENTRIC_ALARM_WEBHOOK: "" }, { CENTRIC_ALARM_WEBHOOK: "   " }]) {
      const r = await lauf(["--senden"], env);
      expect(r.code).toBe(2);
      expect(r.aufrufe).toEqual([]);
      expect(r.text).toMatch(/kein Alarmkanal/);
    }
  });
  it("Nicht-https-Ziel: Code 2, nichts gesendet, Wert nicht ausgegeben", async () => {
    const r = await lauf(["--senden"], { CENTRIC_ALARM_WEBHOOK: `http://alarm.example.org${GEHEIM_PFAD}` });
    expect(r.code).toBe(2);
    expect(r.aufrufe).toEqual([]);
    expect(r.text).not.toContain(GEHEIM_PFAD);
    expect(r.text).not.toContain("alarm.example.org");
  });
  it("Abfrage, Hash oder Zugangsdaten in der URL: Code 2, nichts gesendet, Wert nicht ausgegeben", async () => {
    for (const url of [
      `https://alarm.example.org${GEHEIM_PFAD}?schluessel=abc123`,
      `https://alarm.example.org${GEHEIM_PFAD}#abc123`,
      `https://nutzer:geheim-token-xyz@alarm.example.org${GEHEIM_PFAD}`,
    ]) {
      const r = await lauf(["--senden"], { CENTRIC_ALARM_WEBHOOK: url });
      expect(r.code, url).toBe(2);
      expect(r.aufrufe).toEqual([]);
      expect(r.text).not.toContain(GEHEIM_PFAD);
      expect(r.text).not.toContain("alarm.example.org");
      ohneGeheimes(r.text);
    }
  });
  it("unbekanntes Argument: Code 2, nichts gesendet", async () => {
    for (const argv of [["--send"], ["senden"], ["--senden", "--x"]]) {
      const r = await lauf(argv, { CENTRIC_ALARM_WEBHOOK: URL_OK });
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.aufrufe).toEqual([]);
    }
  });
});

describe("Probealarm: Aufruf und Bild", () => {
  it("als Programm: Trockenlauf ohne Netz, Ausgabe ohne URL", () => {
    const datei = fileURLToPath(new URL("../werkzeug/alarm-probe.mjs", import.meta.url));
    const r = spawnSync(process.execPath, [datei], { encoding: "utf8", timeout: 20000,
      env: { PATH: process.env.PATH, CENTRIC_ALARM_WEBHOOK: URL_OK } });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Trockenlauf");
    ohneGeheimes(r.stdout + r.stderr);
  });
  it("das Bild enthält das Werkzeug", () => {
    expect(readFileSync(new URL("../Dockerfile", import.meta.url), "utf8")).toMatch(/COPY werkzeug\/alarm-probe\.mjs \.\/werkzeug\//);
  });
});
