/* Brotli-Vorkomprimierung: der Bauschritt (werkzeug/br-vorkomprimieren.mjs) und
   die Aushandlung in server.mjs, gegen den echten Prozess. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, utimes } from "node:fs/promises";
import { get, request } from "node:http";
import { randomBytes } from "node:crypto";
import { brotliDecompressSync } from "node:zlib";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serverStarten } from "./hilfen/port.mjs";
import { brVorkomprimieren } from "../werkzeug/br-vorkomprimieren.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = "console.log('probe');\n".repeat(500);
const SEITE = `<!doctype html><title>CENTRIC Probe</title>${"<p>Zeile</p>".repeat(100)}`;
const STIL = "a { color: red }\n".repeat(200);
const SVG = `<svg xmlns="http://www.w3.org/2000/svg">${"<rect/>".repeat(100)}</svg>`;

let statik, daten, kind, PORT, anzahl;

/* node:http statt fetch: fetch entpackt selbst und setzt eigene Köpfe. */
function holen(pfad, kopf = {}, methode = "GET") {
  return new Promise((erfuellt, verworfen) => {
    const r = (methode === "GET" ? get : request)({ host: "127.0.0.1", port: PORT, path: pfad, headers: kopf, method: methode }, (res) => {
      const teile = [];
      res.on("data", (d) => teile.push(d));
      res.on("end", () => erfuellt({ status: res.statusCode, kopf: res.headers, rumpf: Buffer.concat(teile) }));
    });
    r.on("error", verworfen);
    if (methode !== "GET") r.end();
  });
}
const br = (pfad, kopf = {}, methode = "GET") => holen(pfad, { "accept-encoding": "gzip, deflate, br, zstd", ...kopf }, methode);
/* Alles außer dem, was die Kodierung zwangsläufig ändert. */
const gleichbleibend = ({ date, etag, vary, "content-encoding": ce, "content-length": cl, ...rest }) => rest;

beforeAll(async () => {
  statik = await mkdtemp(path.join(tmpdir(), "centric-br-statik-"));
  daten = await mkdtemp(path.join(tmpdir(), "centric-br-daten-"));
  await mkdir(path.join(statik, "assets"));
  const schreiben = (n, i) => writeFile(path.join(statik, n), i);
  await schreiben("index.html", SEITE);
  await schreiben("sw.js", SKRIPT);
  await schreiben("assets/app-abc.js", SKRIPT);
  await schreiben("assets/app-abc.css", STIL);
  await schreiben("marke.svg", SVG);
  await schreiben("manifest.webmanifest", JSON.stringify({ name: "x".repeat(2000) }));
  await schreiben("assets/zufall.js", randomBytes(2000));
  anzahl = await brVorkomprimieren(statik);
  /* nach dem Packen: ohne Zwilling, veralteter Zwilling, Zwilling ist ein Ordner, Zwilling einer nicht vorgesehenen Endung */
  await schreiben("assets/ohne.js", SKRIPT);
  await schreiben("assets/alt.js", SKRIPT);
  await schreiben("assets/alt.js.br", "veraltet");
  await utimes(path.join(statik, "assets/alt.js.br"), new Date(0), new Date(0));
  await schreiben("assets/ordner.js", SKRIPT);
  await mkdir(path.join(statik, "assets/ordner.js.br"));
  await schreiben("manifest.webmanifest.br", "nie ausliefern");

  ({ kind, port: PORT } = await serverStarten({ cwd: WURZEL,
    env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", NODE_ENV: "production" } }));
}, 60000);

afterAll(async () => {
  if (kind && kind.exitCode === null) kind.kill("SIGKILL");
  await rm(statik, { recursive: true, force: true });
  await rm(daten, { recursive: true, force: true });
});

describe("Bauschritt", () => {
  it("legt Zwillinge nur für js, css, svg, html an und nur, wenn sie kleiner sind", async () => {
    expect(anzahl).toBe(5);
    const namen = (await readdir(statik, { recursive: true })).map((n) => n.replaceAll(path.sep, "/"));
    for (const n of ["index.html.br", "sw.js.br", "marke.svg.br", "assets/app-abc.js.br", "assets/app-abc.css.br"]) expect(namen).toContain(n);
    expect(namen).not.toContain("assets/zufall.js.br");
    expect(brotliDecompressSync(await readFile(path.join(statik, "assets/app-abc.js.br"))).toString()).toBe(SKRIPT);
  });

  it("vite.config packt nach dem Stempeln, und der Docker-Bau sieht das Werkzeug", async () => {
    const c = await readFile(path.join(WURZEL, "vite.config.js"), "utf8");
    expect(c).toMatch(/await swStempeln\(swAus\); await brVorkomprimieren\(swAus\);/);
    const ig = (await readFile(path.join(WURZEL, ".dockerignore"), "utf8")).split("\n").map((z) => z.trim());
    expect(ig).toContain("!werkzeug/br-vorkomprimieren.mjs");
    expect(await readFile(path.join(WURZEL, "Dockerfile"), "utf8")).toMatch(/^RUN npm run build$/m);
    expect(JSON.parse(await readFile(path.join(WURZEL, "package.json"), "utf8")).scripts.build).toBe("vite build");
  });
});

describe("Ausliefern mit br", () => {
  it.each([
    ["/assets/app-abc.js", "text/javascript; charset=utf-8", SKRIPT, "public, max-age=31536000, immutable"],
    ["/assets/app-abc.css", "text/css; charset=utf-8", STIL, "public, max-age=31536000, immutable"],
    ["/marke.svg", "image/svg+xml", SVG, "public, max-age=0, must-revalidate"],
    ["/sw.js", "text/javascript; charset=utf-8", SKRIPT, "no-cache"],
    ["/", "text/html; charset=utf-8", SEITE, "no-cache"],
    ["/index.html", "text/html; charset=utf-8", SEITE, "no-cache"],
    ["/einladung", "text/html; charset=utf-8", SEITE, "no-cache"],
  ])("%s: gleiche Bytes und gleiche Köpfe wie unkomprimiert", async (pfad, typ, inhalt, cache) => {
    const [klein, roh] = [await br(pfad), await holen(pfad)];
    expect(klein.status).toBe(200);
    expect(klein.kopf["content-encoding"]).toBe("br");
    expect(klein.kopf["content-type"]).toBe(typ);
    expect(klein.kopf["cache-control"]).toBe(cache);
    expect(Number(klein.kopf["content-length"])).toBe(klein.rumpf.length);
    expect(klein.rumpf.length).toBeLessThan(roh.rumpf.length);
    expect(brotliDecompressSync(klein.rumpf).equals(roh.rumpf)).toBe(true);
    expect(roh.rumpf.toString()).toBe(inhalt);
    expect(roh.kopf["content-encoding"]).toBeUndefined();
    expect([klein.kopf.vary, roh.kopf.vary]).toEqual(["Accept-Encoding", "Accept-Encoding"]);
    expect(gleichbleibend(klein.kopf)).toEqual(gleichbleibend(roh.kopf));
    expect(klein.kopf["content-security-policy"]).toMatch(/default-src 'self'/);
    expect(klein.kopf.etag).not.toBe(roh.kopf.etag);
  });

  it.each([
    [undefined, false], ["", false], ["gzip, zstd", false], ["*", false], ["brx", false],
    ["br;q=0", false], ["br; q=0.000, gzip", false], ["BR", true], ["gzip;q=1.0, br;q=0.5", true],
  ])("Accept-Encoding %j", async (wert, erwartet) => {
    const r = await holen("/assets/app-abc.js", wert === undefined ? {} : { "accept-encoding": wert });
    expect(r.kopf["content-encoding"]).toBe(erwartet ? "br" : undefined);
    if (!erwartet) expect(r.rumpf.toString()).toBe(SKRIPT);
  });

  it("HEAD nennt die Länge des Zwillings und schickt keinen Rumpf", async () => {
    const [kopf, voll] = [await br("/assets/app-abc.js", {}, "HEAD"), await br("/assets/app-abc.js")];
    expect(kopf.status).toBe(200);
    expect(kopf.rumpf.length).toBe(0);
    expect(kopf.kopf["content-encoding"]).toBe("br");
    expect(kopf.kopf["content-length"]).toBe(voll.kopf["content-length"]);
  });

  it("If-None-Match gilt je Fassung: 304 nur für das passende ETag", async () => {
    const [klein, roh] = [await br("/assets/app-abc.js"), await holen("/assets/app-abc.js")];
    const gleich = await br("/assets/app-abc.js", { "if-none-match": klein.kopf.etag });
    expect(gleich.status).toBe(304);
    expect(gleich.kopf.vary).toBe("Accept-Encoding");
    expect((await br("/assets/app-abc.js", { "if-none-match": roh.kopf.etag })).status).toBe(200);
    expect((await holen("/assets/app-abc.js", { "if-none-match": klein.kopf.etag })).status).toBe(200);
    expect((await holen("/assets/app-abc.js", { "if-none-match": roh.kopf.etag })).status).toBe(304);
  });

  it("mit Range bleibt es beim Original", async () => {
    const r = await br("/assets/app-abc.js", { range: "bytes=0-9" });
    expect(r.status).toBe(200);
    expect(r.kopf["content-encoding"]).toBeUndefined();
    expect(r.rumpf.toString()).toBe(SKRIPT);
  });

  it.each(["/assets/ohne.js", "/assets/alt.js", "/assets/ordner.js"])("%s ohne brauchbaren Zwilling wie bisher", async (pfad) => {
    const r = await br(pfad);
    expect(r.status).toBe(200);
    expect(r.kopf["content-encoding"]).toBeUndefined();
    expect(r.kopf.vary).toBeUndefined();
    expect(r.rumpf.toString()).toBe(SKRIPT);
  });

  it("andere Endungen nie, auch wenn eine .br daneben liegt", async () => {
    const r = await br("/manifest.webmanifest");
    expect(r.kopf["content-encoding"]).toBeUndefined();
    expect(r.rumpf.toString()).toMatch(/^\{"name"/);
  });

  it("Zwillinge sind nicht direkt abrufbar, Pfad-Traversal bleibt zu", async () => {
    for (const pfad of ["/assets/app-abc.js.br", "/assets/app-abc.js.BR", "/assets/app-abc.js%2Ebr", "/index.html.br",
      "/..%2f..%2fserver.mjs", "/assets/..%2f..%2f..%2fpackage.json"]) {
      const r = await br(pfad);
      expect(r.status, pfad).toBe(404);
      expect(r.kopf["content-encoding"], pfad).toBeUndefined();
    }
  });

  it("API-Antworten und /gesund bleiben unkomprimiert", async () => {
    for (const pfad of ["/gesund", "/api/bestand"]) {
      const r = await br(pfad);
      expect(r.kopf["content-type"], pfad).toMatch(/application\/json/);
      expect(r.kopf["content-encoding"], pfad).toBeUndefined();
    }
  });
});
