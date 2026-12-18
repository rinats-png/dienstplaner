/* ==========================================================================
   Statusbereitstellung des Sicherungsjobs der Widerrufbücher — gesiegelte Projektion im Zustandsverzeichnis
   (18.12.2026; server/lib/sicherungsstatus.mjs, werkzeug/ablage-sicherung.mjs sicherungsstatus-*, Leseseite in
   server/lib/widerrufbuchsicherung.mjs). Der Container hängt nur data und zustand ein; ein weiterer Mount scheitert an der
   Härtung (w88-f14e-haertung.test.js). Der Host legt deshalb eine minimale, gesiegelte Projektion in <Zustand>/sicherung-status/ ab.

   Geprüft: Mindestfelder (Allowlist), Siegel (HMAC, Schlüssel aus dem Pfeffer), Siegelpflicht außerhalb von development/test,
   Beglaubigung der Kopien der Bücher, fail-closed bei fehlender, veralteter, veränderter oder fremder Datei, die Vorprüfung
   „Ablösebuch bereit / Verlustweg bereit“ und das Werkzeug des Hosts. Der Lauf des echten Jobs (Stub-restic, Stub-docker) mit
   dem Dienst in der Auslieferung steht in be3-widerrufbuch-sicherung.test.js. Feste Uhr; echte Dateien im Temp-Verzeichnis.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, mkdir, copyFile, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PFEFFER = "pfeffer-statusbereitstellung-0123456789abcdef";
const FREMD = "fremder-pfeffer-statusbereitstellung-fedcba9876";
const Z = "2026-12-18T08:00:00Z";
const JETZT = Date.parse("2026-12-18T08:30:00Z");
const SNAP = "a".repeat(64);
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ROH_JOB = { art: "widerrufbuch", zeit: Z, ergebnis: "ok", schritt: "fertig", code: 0, host: "centric", letzte_erfolgreiche: Z,
  snapshot_id: SNAP, snapshots: 1, buecher: 2, eintraege_codes: 0, eintraege_konten: 0, fehlend: 0, nachweis: "check+liste+rueckholung+siegel",
  dauer_s: 1, bild: "sha256:pruefung", repo: "0123456789abcdef", getrennt: "repo+passwort" };
const ROH_PROBE = { art: "widerrufbuch-probe", zeit: Z, ergebnis: "ok", schritt: "fertig", code: 0, snapshots: 1, neuester: SNAP, vergleich: "",
  live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1, pruefsummen: "zugang-widerrufe.json=ab", dauer_s: 1, bild: "sha256:pruefung",
  repo: "0123456789abcdef", getrennt: "repo+passwort", check: "read-data" };

let wurzel, zustand, laden, KB, WS, SS, H, hilfe, temp;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ssb-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  SS = await import("../server/lib/sicherungsstatus.mjs");
  H = await import("./hilfen/abloesebuch-wirksam.mjs");
});
afterAll(async () => { for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true }); });
beforeEach(async () => { temp = await mkdtemp(path.join(tmpdir(), "centric-ssb-t-")); });
afterEach(async () => {
  if (hilfe) { await hilfe.aufraeumen(); hilfe = null; }
  delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
  process.env.NODE_ENV = "test";
  await rm(temp, { recursive: true, force: true });
});

/** Mit Siegelpflicht wie in der Auslieferung (NODE_ENV des Prozesses). */
async function inProduktion(fn) {
  const vorher = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try { return await fn(); } finally { process.env.NODE_ENV = vorher; }
}
const punkt = (e, id) => e.punkte.find((p) => p.id === id);
const eingabe = async (name, o) => { const d = path.join(temp, name); await writeFile(d, JSON.stringify(o)); return d; };
const veroeffentlichen = async (ziel, { kopien = null, pfeffer = PFEFFER, probe = true } = {}) => {
  const buecher = Object.values(WS.BUECHER);
  await SS.veroeffentlichen({ art: "widerrufbuch", eingabe: await eingabe("job.json", ROH_JOB), ziel, kopien, buecher, pfeffer });
  if (probe) await SS.veroeffentlichen({ art: "widerrufbuch-probe", eingabe: await eingabe("probe.json", ROH_PROBE), ziel, buecher, pfeffer });
};

describe("Projektion und Siegel (rein)", () => {
  it("übernimmt nur die Mindestfelder: kein Host, kein Bild, keine Dauer, keine Zähler der Einträge, keine Prüfsummen", () => {
    const p = SS.projizieren("widerrufbuch", ROH_JOB, PFEFFER);
    expect(Object.keys(p).sort()).toEqual(["art", "buecher", "code", "ergebnis", "fehlend", "getrennt", "letzte_erfolgreiche", "nachweis",
      "projektion", "repo", "schritt", "siegel", "snapshot_id", "snapshots", "zeit"]);
    const q = SS.projizieren("widerrufbuch-probe", ROH_PROBE, PFEFFER);
    for (const f of ["bild", "dauer_s", "pruefsummen", "vergleich"]) expect(q, f).not.toHaveProperty(f);
    expect(JSON.stringify([p, q])).not.toContain(PFEFFER);
  });

  it("verweigert ein Feld in unzulässiger Form, eine fremde Art und eine unbekannte Art — nichts wird abgeschnitten oder geraten", () => {
    const zu = (roh, art = "widerrufbuch") => () => SS.projizieren(art, roh, PFEFFER);
    expect(zu({ ...ROH_JOB, snapshot_id: "/pfad/zur/datei" })).toThrow(/snapshot_id/);
    expect(zu({ ...ROH_JOB, zeit: "gestern" })).toThrow(/zeit/);
    expect(zu({ ...ROH_JOB, code: "0" })).toThrow(/code/);
    expect(zu({ ...ROH_JOB, repo: undefined })).toThrow(/repo/);
    expect(zu({ ...ROH_JOB, ergebnis: "ok\n" })).toThrow(/ergebnis/);
    expect(zu(ROH_PROBE)).toThrow(/gehört nicht zur Art/);
    expect(zu(ROH_JOB, "etwas-anderes")).toThrow(/unbekannte Art/);
    expect(zu(null)).toThrow();
    expect(() => SS.projizieren("widerrufbuch", ROH_JOB, "")).toThrow(/CENTRIC_PFEFFER/);
    expect(() => SS.projizieren("widerrufbuch", ROH_JOB, undefined)).toThrow(/CENTRIC_PFEFFER/);
  });

  it("Siegel: jede Änderung, ein fremder Pfeffer, ein fehlendes Siegel und ein fehlender Pfeffer machen es ungültig", () => {
    const p = SS.projizieren("widerrufbuch", ROH_JOB, PFEFFER);
    expect(SS.siegelGueltig(p, PFEFFER)).toBe(true);
    expect(SS.siegelGueltig(p, FREMD)).toBe(false);
    expect(SS.siegelGueltig(p, "")).toBe(false);
    expect(SS.siegelGueltig(p, undefined)).toBe(false);
    for (const [k, v] of [["snapshots", 2], ["zeit", "2026-12-18T09:00:00Z"], ["ergebnis", "fehler"], ["extra", 1]])
      expect(SS.siegelGueltig({ ...p, [k]: v }, PFEFFER), k).toBe(false);
    const { siegel, ...ohne } = p; void siegel;
    expect(SS.siegelGueltig(ohne, PFEFFER)).toBe(false);
    expect(SS.siegelGueltig({ ...p, siegel: "xyz" }, PFEFFER)).toBe(false);
    expect(SS.siegelGueltig({ ...p, siegel: p.siegel.toUpperCase() }, PFEFFER)).toBe(false);
    /* Reihenfolge der Schlüssel ist ohne Belang (kanonische Form). */
    expect(SS.siegelGueltig(Object.fromEntries(Object.entries(p).reverse()), PFEFFER)).toBe(true);
    /* Das Siegel des Status ist kein Siegel eines Buchs: der Kontext ist ein eigener. */
    expect(SS.siegelVon({ a: 1 }, PFEFFER)).not.toBe(KB.kontobuchSiegel({ a: 1 }, PFEFFER));
  });

  it("Siegelpflicht: außerhalb von development/test immer, auch bei fehlender oder leerer NODE_ENV", () => {
    for (const [wert, pflicht] of [["production", true], ["staging", true], ["", true], [undefined, true], [" Production ", true], ["development", false], ["test", false], ["TEST", false]])
      expect(SS.siegelPflicht({ NODE_ENV: wert }), String(wert)).toBe(pflicht);
  });

  it("Bewertung: nicht beglaubigt ist ein eigener Grund; Warnung des Jobs nennt es, ohne Pfade", () => {
    const l = WS.sicherungLage(SS.NICHT_BEGLAUBIGT, { jetzt: JETZT });
    expect(l.stufe).toBe("warnung");
    expect(l.text).toMatch(/nicht beglaubigt/);
    expect(l.text).not.toMatch(/\/zustand|\/home/);
    const ok = SS.projizieren("widerrufbuch", ROH_JOB, PFEFFER);
    const pr = SS.projizieren("widerrufbuch-probe", ROH_PROBE, PFEFFER);
    expect(WS.nachweisLage(SS.NICHT_BEGLAUBIGT, pr, { jetzt: JETZT })).toEqual({ ok: false, grund: "status-siegel" });
    expect(WS.nachweisLage(ok, SS.NICHT_BEGLAUBIGT, { jetzt: JETZT })).toEqual({ ok: false, grund: "probe-siegel" });
    /* Die Projektion selbst (mit Siegelfeld) erfüllt den Nachweis, wenn sie gelesen wurde: das Siegelfeld stört nicht. */
    expect(WS.nachweisLage(ok, pr, { jetzt: JETZT })).toEqual({ ok: true });
  });
});

describe("Lesen: Siegelpflicht und Kopien (echte Dateien)", () => {
  it("in der Auslieferung zählt nur eine gültig gesiegelte Datei; fehlt oder kaputt: null; sonst nicht beglaubigt", async () => {
    await veroeffentlichen(temp);
    const datei = path.join(temp, "widerrufbuch-status.json");
    const lies = (art = "widerrufbuch", streng = true, env = { CENTRIC_PFEFFER: PFEFFER }) => SS.statusLesen(datei, art, { env, streng });
    const gut = await lies();
    expect(gut).toMatchObject({ art: "widerrufbuch", ergebnis: "ok", snapshot_id: SNAP });
    expect(gut).not.toHaveProperty("siegel");
    expect(await lies("widerrufbuch-probe")).toBe(SS.NICHT_BEGLAUBIGT);                      // Art passt nicht zur erwarteten
    expect(await lies("widerrufbuch", true, { CENTRIC_PFEFFER: FREMD })).toBe(SS.NICHT_BEGLAUBIGT);
    expect(await lies("widerrufbuch", true, {})).toBe(SS.NICHT_BEGLAUBIGT);                  // kein Pfeffer
    expect(await SS.statusLesen(path.join(temp, "gibt-es-nicht.json"), "widerrufbuch", { streng: true })).toBeNull();
    await writeFile(datei, "{ halb geschrieben");
    expect(await lies()).toBeNull();
    await writeFile(datei, JSON.stringify(ROH_JOB));                                          // ohne Siegel (der Status des Hosts)
    expect(await lies()).toBe(SS.NICHT_BEGLAUBIGT);
    expect(await lies("widerrufbuch", false), "Prüfläufe ohne Pflicht: angenommen").toMatchObject({ art: "widerrufbuch" });
    await writeFile(datei, JSON.stringify({ ...ROH_JOB, siegel: "0".repeat(64) }));
    expect(await lies("widerrufbuch", false), "ein falsches Siegel gilt auch ohne Pflicht nicht").toBe(SS.NICHT_BEGLAUBIGT);
    await writeFile(datei, "[1,2,3]");
    expect(await lies()).toEqual([1, 2, 3]);                                                  // kein Objekt: die Bewertung lehnt es ab
    expect(WS.sicherungLage([1, 2, 3], { jetzt: JETZT }).text).toMatch(/nicht lesbar/);
  });

  it("Kopien: beglaubigt und unverändert gilt; ersetzt, entfernt, ergänzt oder ohne Beglaubigung gilt nicht; nichts da ist kein Fehler", async () => {
    const namen = Object.values(WS.BUECHER);
    const ordner = path.join(temp, "widerrufbuch-letzte");
    const quelle = path.join(temp, "quelle");
    await mkdir(quelle);
    await writeFile(path.join(quelle, namen[0]), "buch-a-v2");
    await writeFile(path.join(quelle, namen[1]), "buch-b-v2");
    const pruefen = (streng = true, env = { CENTRIC_PFEFFER: PFEFFER }) => SS.kopienPruefen(ordner, namen, { env, streng });
    expect(await pruefen(), "noch nichts da: kein Fehler, keine Kopie").toEqual({ fehler: null, vorhanden: [] });
    await SS.veroeffentlichen({ art: "widerrufbuch", eingabe: await eingabe("j.json", ROH_JOB), ziel: temp, kopien: quelle, buecher: namen, pfeffer: PFEFFER });
    expect(await pruefen()).toEqual({ fehler: null, vorhanden: [namen[0], namen[1]] });
    expect((await pruefen(true, { CENTRIC_PFEFFER: FREMD })).fehler).toMatch(/Beglaubigung der Kopien ungültig/);
    expect((await readdir(ordner)).sort()).toEqual([namen[0], namen[1], "kopien.json"].sort());
    /* Eine ältere, gültig gesiegelte Kopie an Stelle der neuen. */
    await writeFile(path.join(ordner, namen[0]), "buch-a-v1");
    expect((await pruefen()).fehler).toBe(`Kopie ${namen[0]} weicht von der Beglaubigung ab`);
    await writeFile(path.join(ordner, namen[0]), "buch-a-v2");
    expect((await pruefen()).fehler).toBeNull();
    /* Entfernt, ergänzt, Beglaubigung verändert oder gelöscht. */
    await rm(path.join(ordner, namen[1]));
    expect((await pruefen()).fehler).toBe(`Kopie ${namen[1]} fehlt`);
    await writeFile(path.join(ordner, namen[1]), "buch-b-v2");
    await writeFile(path.join(ordner, namen[2]), "fremd");
    expect((await pruefen()).fehler).toBe(`Kopie ${namen[2]} ist nicht beglaubigt`);
    await rm(path.join(ordner, namen[2]));
    const m = JSON.parse(await readFile(path.join(ordner, "kopien.json"), "utf8"));
    await writeFile(path.join(ordner, "kopien.json"), JSON.stringify({ ...m, kopien: { ...m.kopien, [namen[0]]: "0".repeat(64) } }));
    expect((await pruefen()).fehler).toMatch(/Beglaubigung der Kopien ungültig/);
    await rm(path.join(ordner, "kopien.json"));
    expect((await pruefen()).fehler, "Kopien ohne Beglaubigung").toMatch(/Beglaubigung der Kopien fehlt/);
    expect((await pruefen(false)).fehler, "Prüfläufe ohne Pflicht: wie bisher angenommen").toBeNull();
    await writeFile(path.join(ordner, "kopien.json"), "{ kaputt");
    expect((await pruefen(false)).fehler, "eine unlesbare Beglaubigung gilt auch ohne Pflicht nicht").toMatch(/fehlt oder ist unlesbar/);
  });

  it("ein Buch, das diesmal nicht gesichert wurde, bleibt als ältere beglaubigte Kopie liegen (nie ein falscher Befund)", async () => {
    const namen = Object.values(WS.BUECHER);
    const q1 = path.join(temp, "q1"), q2 = path.join(temp, "q2");
    await mkdir(q1); await mkdir(q2);
    await writeFile(path.join(q1, namen[0]), "a"); await writeFile(path.join(q1, namen[1]), "b");
    await writeFile(path.join(q2, namen[0]), "a2");                       // das zweite Buch fehlt in dieser Stufe
    const e = await eingabe("j.json", ROH_JOB);
    await SS.veroeffentlichen({ art: "widerrufbuch", eingabe: e, ziel: temp, kopien: q1, buecher: namen, pfeffer: PFEFFER });
    await SS.veroeffentlichen({ art: "widerrufbuch", eingabe: e, ziel: temp, kopien: q2, buecher: namen, pfeffer: PFEFFER });
    const k = await SS.kopienPruefen(path.join(temp, "widerrufbuch-letzte"), namen, { env: { CENTRIC_PFEFFER: PFEFFER }, streng: true });
    expect(k).toEqual({ fehler: null, vorhanden: [namen[0], namen[1]] });
    expect(await readFile(path.join(temp, "widerrufbuch-letzte", namen[0]), "utf8")).toBe("a2");
    expect(await readFile(path.join(temp, "widerrufbuch-letzte", namen[1]), "utf8")).toBe("b");
  });

  it("Veröffentlichen schreibt nichts, wenn die Eingabe nicht passt (kein halber Stand), und legt keine Datei mit offenen Rechten an", async () => {
    const namen = Object.values(WS.BUECHER);
    const ziel = path.join(temp, "ziel");
    const kaputt = await eingabe("k.json", { ...ROH_JOB, repo: "/pfad" });
    await expect(SS.veroeffentlichen({ art: "widerrufbuch", eingabe: kaputt, ziel, kopien: null, buecher: namen, pfeffer: PFEFFER })).rejects.toThrow(/repo/);
    await expect(SS.veroeffentlichen({ art: "widerrufbuch", eingabe: path.join(temp, "fehlt.json"), ziel, buecher: namen, pfeffer: PFEFFER })).rejects.toThrow(/nicht lesbar/);
    await expect(SS.veroeffentlichen({ art: "widerrufbuch", eingabe: await eingabe("g.json", ROH_JOB), ziel, kopien: temp, buecher: namen, pfeffer: PFEFFER }))
      .rejects.toThrow(/Kein Widerrufbuch/);
    await expect(readdir(ziel)).rejects.toThrow();                    // nichts angelegt
    await SS.veroeffentlichen({ art: "widerrufbuch", eingabe: await eingabe("g2.json", ROH_JOB), ziel, buecher: namen, pfeffer: PFEFFER });
    const { statSync } = await import("node:fs");
    expect(statSync(path.join(ziel, "widerrufbuch-status.json")).mode & 0o077, "nur der Eigentümer").toBe(0);
    expect((await readdir(ziel)).filter((n) => n.endsWith(".neu"))).toEqual([]);
  });
});

describe("Vorprüfung und Verlustweg mit der Projektion in der Auslieferung", () => {
  async function einrichten() {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    await KB.abloesungVermerken(laden(), ["faktor|ssb-a|g:1"], "probe");
    await veroeffentlichen(hilfe.status, { kopien: zustand });
    /* Die Statusdateien der Hilfe (ohne Siegel) sind überschrieben; der Leser der Hilfe gilt nur bei NODE_ENV=test. */
    return hilfe.status;
  }
  const vorpruefen = (extra = {}) => inProduktion(() => WS.abloesebuchVorpruefung({ jetzt: JETZT, env: { ...process.env, NODE_ENV: "production" }, ...extra }));

  it("alles beglaubigt: Ablösebuch und Verlustweg bereit; die Ausgabe nennt keinen Pfad", async () => {
    await einrichten();
    const e = await vorpruefen();
    expect(e.punkte.filter((p) => !p.ok), JSON.stringify(e.punkte)).toEqual([]);
    expect(e.abloesebuchBereit).toBe(true);
    expect(e.verlustwegBereit).toBe(true);
    expect(JSON.stringify(e)).not.toContain(wurzel);
    const g = await inProduktion(() => WS.widerrufbuchSicherungPruefen({ jetzt: JETZT }));
    expect(g.stufe).toBe("ok");
    expect(await inProduktion(() => WS.z10Sicherungsnachweis({ jetzt: JETZT }))).toEqual({ ok: true });
  });

  it("Status des Hosts unverändert hineinkopiert (ohne Siegel): nicht bereit, Grund „nicht beglaubigt“ bzw. status-siegel", async () => {
    const verz = await einrichten();
    await writeFile(path.join(verz, "widerrufbuch-status.json"), JSON.stringify(ROH_JOB));
    const e = await vorpruefen();
    expect(punkt(e, "status").ok).toBe(false);
    expect(punkt(e, "status").text).toMatch(/nicht beglaubigt/);
    expect(e.abloesebuchBereit).toBe(false);
    expect(e.verlustwegBereit).toBe(false);
    expect(punkt(e, "sicherungsnachweis").text).toMatch(/status-siegel/);
  });

  it("Probe verändert: Ablösebuch bereit, Verlustweg nicht (probe-siegel)", async () => {
    const verz = await einrichten();
    const d = path.join(verz, "widerrufbuch-probe-status.json");
    await writeFile(d, (await readFile(d, "utf8")).replace(/"check":"read-data"/, '"check":"read-data-nein"'));
    const e = await vorpruefen();
    expect(e.abloesebuchBereit).toBe(true);
    expect(e.verlustwegBereit).toBe(false);
    expect(punkt(e, "sicherungsnachweis").text).toMatch(/probe-siegel/);
  });

  it("Status älter als drei Stunden oder fehlend: nicht bereit (fail-closed), auch mit gültigem Siegel", async () => {
    const verz = await einrichten();
    const spaet = await vorpruefen({ jetzt: JETZT + 4 * 3600000 });
    expect(punkt(spaet, "status").ok).toBe(false);
    expect(spaet.verlustwegBereit).toBe(false);
    expect(punkt(spaet, "sicherungsnachweis").text).toMatch(/status-alt/);
    await rm(path.join(verz, "widerrufbuch-status.json"));
    const weg = await vorpruefen();
    expect(weg.abloesebuchBereit).toBe(false);
    expect(punkt(weg, "sicherungsnachweis").text).toMatch(/status-fehlt/);
  });

  it("Kopie ersetzt, Beglaubigung entfernt oder Zustand gegenüber der Kopie zurückgesprungen: nicht bereit", async () => {
    const verz = await einrichten();
    const kopie = path.join(verz, "widerrufbuch-letzte", KB.KONTOBUCH_DATEI);
    const gut = await readFile(kopie);
    /* ältere gültige Kopie (Buch ohne den Eintrag) an Stelle der beglaubigten */
    const buch = path.join(zustand, KB.KONTOBUCH_DATEI);
    const jetztBuch = await readFile(buch);
    await KB.abloesungVermerken(laden(), ["faktor|ssb-b|g:1"], "probe");
    await veroeffentlichen(verz, { kopien: zustand });           // neuer, beglaubigter Stand mit zwei Einträgen
    await writeFile(kopie, jetztBuch);                           // gültig gesiegelt, aber älter als beglaubigt
    let e = await vorpruefen();
    expect(punkt(e, "kopie").ok).toBe(false);
    expect(punkt(e, "kopie").text).toMatch(/weicht von der Beglaubigung ab/);
    expect(e.abloesebuchBereit).toBe(false);
    /* Rücksprung des Zustands gegen die beglaubigte Kopie wird weiterhin erkannt */
    await veroeffentlichen(verz, { kopien: zustand });
    await writeFile(buch, jetztBuch);
    e = await vorpruefen();
    expect(punkt(e, "kopie").ok).toBe(false);
    expect(punkt(e, "kopie").text).toMatch(/Rücksprung des Zustands/);
    expect(gut.length).toBeGreaterThan(0);
  });
});

describe("Meldung „Rücksprung“ des Sicherungsjobs gilt auch im Dienst", () => {
  /* Die Kopie der Bücher liegt im Zustandsverzeichnis: nach einem Schnappschuss über Ablage UND Zustand läge sie mit zurück.
     Der Job vergleicht dagegen mit seiner Sicherung außer Haus und meldet „ruecksprung“; der Dienst nimmt das als Befund. */
  const jobStatus = (extra) => ({ ...ROH_JOB, ...extra });
  it("beglaubigter Status „ruecksprung“: Befund mit Zahl, Vorprüfung nicht bereit; nach dem nächsten guten Lauf wieder bereit", async () => {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    await KB.abloesungVermerken(laden(), ["faktor|ssb-m|g:1"], "probe");
    const buecher = Object.values(WS.BUECHER);
    const schreiben = (roh) => SS.veroeffentlichen({ art: "widerrufbuch", eingabe: roh, ziel: hilfe.status, kopien: zustand, buecher, pfeffer: PFEFFER });
    await veroeffentlichen(hilfe.status, { kopien: zustand });
    const vorpruefen = () => inProduktion(() => WS.abloesebuchVorpruefung({ jetzt: JETZT, env: { ...process.env, NODE_ENV: "production" } }));
    expect(punkt(await vorpruefen(), "kopie").ok).toBe(true);
    await schreiben(await eingabe("r.json", jobStatus({ ergebnis: "ruecksprung", schritt: "pruefen", code: 3, fehlend: 3 })));
    const e = await vorpruefen();
    expect(punkt(e, "kopie").ok).toBe(false);
    expect(punkt(e, "kopie").text).toMatch(/Rücksprung des Zustands: 3 Einträge .* Meldung des Sicherungsjobs/);
    expect(e.abloesebuchBereit).toBe(false);
    const rs = await inProduktion(() => WS.zustandRuecksprungPruefen());
    expect(rs).toMatchObject({ fehlend: 3, buecher: [WS.JOB_MELDUNG] });
    /* ein Fehlschlag anderer Art (restic) ist kein Rücksprung */
    await schreiben(await eingabe("f.json", jobStatus({ ergebnis: "fehler", schritt: "restic-backup", code: 4 })));
    expect(punkt(await vorpruefen(), "kopie").ok).toBe(true);
    await schreiben(await eingabe("g.json", jobStatus({})));
    expect(punkt(await vorpruefen(), "kopie").ok).toBe(true);
    /* ohne Siegel gilt die Meldung nicht als Befund (und der Status ohnehin nicht) */
    const d = path.join(hilfe.status, "widerrufbuch-status.json");
    await writeFile(d, JSON.stringify(jobStatus({ ergebnis: "ruecksprung", schritt: "pruefen", code: 3, fehlend: 3 })));
    const ohne = await vorpruefen();
    expect(punkt(ohne, "kopie").ok).toBe(true);
    expect(punkt(ohne, "status").ok).toBe(false);
  });
});

describe("Werkzeug des Hosts (ablage-sicherung.mjs sicherungsstatus-*)", () => {
  const werkzeug = (args, env = {}) => {
    const r = spawnSync(process.execPath, [path.join(WURZEL, "werkzeug", "ablage-sicherung.mjs"), ...args], { cwd: WURZEL, encoding: "utf8", timeout: 60000,
      env: { ...process.env, NODE_OPTIONS: "", CENTRIC_PFEFFER: PFEFFER, ...env } });
    return { code: r.status, aus: `${r.stdout}\n${r.stderr}` };
  };

  it("veröffentlichen und prüfen; ohne Pfeffer Code 2, nichts geschrieben; falsche Art oder Eingabe: nichts geschrieben", async () => {
    const ziel = path.join(temp, "ziel");
    const job = await eingabe("job.json", ROH_JOB);
    const probe = await eingabe("probe.json", ROH_PROBE);
    const quelle = path.join(temp, "quelle");
    await mkdir(quelle);
    await writeFile(path.join(quelle, WS.BUECHER.konten), "kontobuch");
    const ohne = werkzeug(["sicherungsstatus-veroeffentlichen", "--art", "widerrufbuch", "--eingabe", job, "--ziel", ziel], { CENTRIC_PFEFFER: "" });
    expect(ohne.code, ohne.aus).toBe(2);
    expect(ohne.aus).toMatch(/CENTRIC_PFEFFER fehlt/);
    for (const args of [["--art", "etwas", "--eingabe", job], ["--art", "widerrufbuch", "--eingabe", probe], ["--art", "widerrufbuch", "--eingabe", path.join(temp, "fehlt.json")]]) {
      const r = werkzeug(["sicherungsstatus-veroeffentlichen", ...args, "--ziel", ziel]);
      expect(r.code, r.aus).not.toBe(0);
    }
    await expect(readdir(ziel)).rejects.toThrow();
    const a = werkzeug(["sicherungsstatus-veroeffentlichen", "--art", "widerrufbuch", "--eingabe", job, "--ziel", ziel, "--kopien", quelle]);
    expect(a.code, a.aus).toBe(0);
    expect(a.aus).toMatch(/SICHERUNGSSTATUS veroeffentlicht=widerrufbuch-status\.json kopien=1 lesbar=ja kopienstand=ok/);
    const b = werkzeug(["sicherungsstatus-veroeffentlichen", "--art", "widerrufbuch-probe", "--eingabe", probe, "--ziel", ziel]);
    expect(b.code, b.aus).toBe(0);
    const p = werkzeug(["sicherungsstatus-pruefen", "--ziel", ziel]);
    expect(p.code, p.aus).toBe(0);
    expect(p.aus).toMatch(/SICHERUNGSSTATUS-PRUEFUNG job=ok probe=ok kopien=ok bereit=ja/);
    for (const text of [a.aus, b.aus, p.aus]) { expect(text).not.toContain(PFEFFER); expect(text).not.toContain(temp); }
    /* anderer Pfeffer: der Dienst nähme die Projektion nicht an */
    const fremd = werkzeug(["sicherungsstatus-pruefen", "--ziel", ziel], { CENTRIC_PFEFFER: FREMD });
    expect(fremd.code).toBe(1);
    expect(fremd.aus).toMatch(/job=nicht-beglaubigt/);
    /* leeres oder fehlendes Ziel: nicht bereit */
    const leer = werkzeug(["sicherungsstatus-pruefen", "--ziel", path.join(temp, "nirgends")]);
    expect(leer.code).toBe(1);
    expect(leer.aus).toMatch(/job=fehlt/);
    expect(werkzeug(["sicherungsstatus-pruefen"]).code).toBe(2);
  });
});

describe("Laufende Rücksprungprüfung: gleichzeitiges Schreiben sperrt nicht, ein echter Rücksprung schon", () => {
  /* Aufgefallen im Probelauf des Verlustwegs: Die Prüfung liest erst die Bücher, dann den Höchststand. Wird ein Buch dazwischen
     fortgeschrieben (der Schreiber setzt den Höchststand zusammen mit dem Buch), sah das gelesene Buch kürzer aus als der
     Höchststand — ein falscher Rücksprung, dessen Sperre auch einen Neustart überdauert. Nun wird vor dem Sperren einmal frisch gelesen. */
  let TOR, RS;
  const abloesen = (name) => KB.abloesungVermerken(laden(), [`faktor|${name}|g:1`], "probe");
  const zahl = async () => WS.eintragZahl(await KB.kontobuchLesen(zustand), "konten");
  beforeAll(async () => { TOR = await import("../server/lib/widerrufstand-tor.mjs"); RS = await import("../server/lib/widerrufstand.mjs"); });
  beforeEach(() => { RS.widerrufstandRuecksprungVergessen(); TOR.widerrufstandTorZuruecksetzen(); });
  afterEach(() => { RS.widerrufstandRuecksprungVergessen(); TOR.widerrufstandTorZuruecksetzen(); });

  async function ausgangslage(name) {
    await abloesen(`${name}-a`);
    const n0 = await zahl();
    await abloesen(`${name}-b`);
    const delta = (await zahl()) - n0;
    expect(delta, "jede Ablösung trägt Einträge ein").toBeGreaterThan(0);
    await RS.widerrufstandRuecksprungPruefen(laden());          // Höchststand an beiden Orten auf dem Stand des Buchs
    expect(TOR.widerrufstandRuecksprung()).toBeNull();
    return { n: await zahl(), delta };
  }
  const hoechstSetzen = async (n) => laden().setJSON(WS.HOECHSTSTAND, { ...(await laden().get(WS.HOECHSTSTAND, { type: "json" })), konten: n });

  it("Höchststand der Ablage schon vorn, das Buch folgt innerhalb der Wartezeit: keine Sperre", async () => {
    const { n, delta } = await ausgangslage("race");
    await hoechstSetzen(n + delta);
    const spaeter = new Promise((fertig) => setTimeout(() => abloesen("race-c").then(fertig), 80));
    await RS.widerrufstandRuecksprungPruefen(laden());
    await spaeter;
    expect(await zahl()).toBe(n + delta);
    expect(TOR.widerrufstandRuecksprung(), "kein falscher Rücksprung").toBeNull();
  });

  it("Höchststand vorn und das Buch bleibt kürzer (echter Rücksprung): gesperrt, Quelle hoechststand", async () => {
    const { n, delta } = await ausgangslage("echt");
    await hoechstSetzen(n + delta);
    await RS.widerrufstandRuecksprungPruefen(laden());
    expect(TOR.widerrufstandRuecksprung()).toMatchObject({ quelle: "hoechststand", fehlend: delta });
  });
});
