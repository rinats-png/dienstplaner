/* ==========================================================================
   Sicherungsalarm (Betreiberentscheidung 8) mit der ECHTEN Ablaufprüfung der Sicherungsschlüssel
   (server/lib/sicherungsschluessel-ablauf.mjs, Betreiberentscheidung 9): bald ablaufender und fehlender Schlüssel wird
   gemeldet, die Prüfung liest nur (Bestand vorher/nachher gleich, auch auf einem schreibgeschützten Verzeichnisbaum),
   und in Meldung, Zustand und Lagebericht stehen weder Schlüssel noch Betriebskennungen.

   Aufruf: npx vitest run pruefungen/sicherung-alarm-schluessel.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, chmod, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufbauen, hash } from "./hilfen/szenario.mjs";
import * as A from "../werkzeug/sicherung-alarm.mjs";

const LIMIT = 60000;
const TAG = 86400000;
const MIN = 60000;
const T0 = Date.parse("2027-03-01T09:00:00Z");
const MODUL = path.resolve("server/lib/sicherungsschluessel-ablauf.mjs");
let Z, status;
let statusDir;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  Z = await aufbauen("alarm-sk");
  statusDir = await mkdtemp(path.join(tmpdir(), "alarm-sk-status-"));
}, LIMIT);
afterAll(async () => { vi.useRealTimers(); await Z.abbauen(); await rm(statusDir, { recursive: true, force: true }); });
beforeEach(async () => { await Z.taktLeeren(); });

const zeitStellen = (tage, min = 0) => vi.setSystemTime(new Date(T0 + tage * TAG + min * MIN));
async function anlegen(b, tage = 180) {
  const a = await Z.bearer(Z.daten, "/api/sicherungsschluessel", b.token, { methode: "POST", rumpf: { tage } });
  expect(a.status, JSON.stringify(a.daten)).toBe(200);
  return a.daten.schluessel;
}
const satz = (roh) => Z.ablageArbeit().get(`sk:${hash(roh)}`, { type: "json" });
const aendern = async (roh, felder) => Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, { ...(await satz(roh)), ...felder });

/** Baum aus Pfad, Größe, Änderungszeit und Prüfsumme: ändert sich etwas, ändert sich diese Zeichenkette. */
async function baum(wurzel) {
  const aus = [];
  const geh = async (d) => {
    for (const e of (await readdir(d, { withFileTypes: true })).sort((x, y) => x.name.localeCompare(y.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { aus.push(`d ${path.relative(wurzel, p)}`); await geh(p); continue; }
      const st = await stat(p);
      aus.push(`f ${path.relative(wurzel, p)} ${st.size} ${st.mtimeMs} ${createHash("sha256").update(await readFile(p)).digest("hex")}`);
    }
  };
  await geh(wurzel);
  return aus.join("\n");
}

async function lauf(t, kanal, mehr = {}) {
  vi.setSystemTime(new Date(t));
  const frisch = (ms) => new Date(t - ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  await writeFile(path.join(statusDir, "status.json"), JSON.stringify({ zeit: frisch(3 * 3600000), ergebnis: "ok", schritt: "fertig", dateien: 10, bytes: 10, snapshot_id: "4".repeat(64) }));
  await writeFile(path.join(statusDir, "letzte-erfolgreiche.json"), JSON.stringify({ zeit: frisch(3 * 3600000) }));
  await writeFile(path.join(statusDir, "widerrufbuch-status.json"), JSON.stringify({ zeit: frisch(10 * MIN), ergebnis: "ok", schritt: "fertig", letzte_erfolgreiche: frisch(10 * MIN), snapshot_id: "7".repeat(64), buecher: 2, fehlend: 0, nachweis: "check+liste+rueckholung+siegel" }));
  await writeFile(path.join(statusDir, "probe-status.json"), JSON.stringify({ zeit: frisch(2 * TAG), ergebnis: "ok", schritt: "fertig", manifest: 5, gleich: 5, abweichend: 0, fehlend: 0, ueberzaehlig: 0, bestaende_erwartet: 6, bestaende_lesbar: 6, healthy: "ja" }));
  await writeFile(path.join(statusDir, "widerrufbuch-probe-status.json"), JSON.stringify({ zeit: frisch(2 * TAG), ergebnis: "ok", schritt: "fertig", neuester: "9".repeat(64), vergleich: "9".repeat(64), live_fehlend: 0, gegenprobe: "nicht-moeglich", gegenprobe_fehlend: 0 }));
  return A.serverLauf({ statusVerz: statusDir, zustandVerz: path.join(statusDir, "z"), jetzt: t, kanaele: [kanal], senden: true, schluesselModul: MODUL,
    g: { ...A.GRENZEN, tagesberichtStundeUtc: 23 }, ...mehr });
}
const mailAttrappe = () => { const k = { name: "mail", gesendet: [], async senden(n) { k.gesendet.push(n); return { ok: true }; } }; return k; };

describe("Ablaufprüfung der Sicherungsschlüssel im Sicherungsalarm", () => {
  it("ohne Schlüssel im Bestand und ohne Schlüsselepoche (frische Ablage): keine Schlüsselmeldung, aber nicht „alles in Ordnung“, sondern „Epoche nicht lesbar“ (und nicht „Modul fehlt“)", async () => {
    zeitStellen(0);
    const r = await A.schluesselPruefen(MODUL);
    expect(r).toMatchObject({ ok: true, meldungen: [], epoche: { ok: false } });
    expect(A.schluesselBefunde(r).map((x) => x.id)).toEqual(["sk:epoche-nicht-lesbar"]);
  }, LIMIT);

  it("bald ablaufend: Warnung nach zwei Läufen, dringend sofort (verschärft), Erneuerung beendet die Meldung; keine Kennungen oder Schlüssel in Meldungen", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("alarm-sk-eins");
    const roh = await anlegen(b);
    const kennung = hash(roh).slice(0, 8);
    const k = mailAttrappe();

    const tag = (n) => T0 + n * TAG;
    let r = await lauf(tag(100), k);
    expect(r.befunde.filter((x) => x.id.startsWith("sk:")), "100 Tage vor Ablauf: nichts").toEqual([]);

    r = await lauf(tag(150), k);                      // 30 Tage vor Ablauf: bald, aber erst eine Beobachtung
    expect(k.gesendet).toEqual([]);
    r = await lauf(tag(150) + 15 * MIN, k);
    expect(k.gesendet).toHaveLength(1);
    expect(k.gesendet[0].text).toContain(kennung);
    expect(k.gesendet[0].text).toContain("[WARNUNG]");

    r = await lauf(tag(150) + 30 * MIN, k);
    expect(k.gesendet, "unverändert: keine Wiederholung").toHaveLength(1);

    r = await lauf(tag(173), k);                      // 7 Tage vor Ablauf: dringend (kritisch), verschärft sofort
    expect(k.gesendet).toHaveLength(2);
    expect(k.gesendet[1].text).toContain("VERSCHÄRFT");
    expect(k.gesendet[1].text).toContain("[KRITISCH]");

    // Erneuerung: neuer Schlüssel mit langer Laufzeit, danach ist die Kette in Ordnung
    zeitStellen(173);
    const alt = await satz(roh);
    await Z.ablageArbeit().setJSON(`sk:${"f".repeat(64)}`, { ...alt, angelegt: new Date(tag(173)).toISOString(), bis: tag(173 + 180) });
    await lauf(tag(174), k);
    await lauf(tag(174) + 15 * MIN, k);
    expect(k.gesendet.at(-1).text, "Entwarnung").toContain("BEHOBEN");

    const alles = k.gesendet.map((n) => n.betreff + n.text).join("\n") + JSON.stringify(r.lagebericht)
      + await readFile(path.join(statusDir, "z", "zustand.json"), "utf8") + await readFile(path.join(statusDir, "z", "lagebericht.json"), "utf8");
    expect(alles).not.toContain(roh);
    expect(alles).not.toContain(hash(roh));
    expect(alles).not.toContain(b.raum);
  }, LIMIT);

  it("abgelaufen und kein Nachfolger („fehlender“ Schlüssel): kritisch, sofort", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("alarm-sk-zwei");
    await anlegen(b);
    const k = mailAttrappe();
    await lauf(T0 + 185 * TAG, k);
    expect(k.gesendet).toHaveLength(1);
    expect(k.gesendet[0].text).toContain("kein wirksamer Sicherungsschlüssel");
    expect(k.gesendet[0].text).toContain("[KRITISCH]");
  }, LIMIT);

  it("die Prüfung verändert nichts: Bestand und Zustandsordner vorher/nachher gleich, auch schreibgeschützt", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("alarm-sk-drei");
    await anlegen(b);
    zeitStellen(155);
    const zustandDir = `${Z.wurzel}-zustand`;
    await mkdir(zustandDir, { recursive: true });
    const vorher = (await baum(Z.wurzel)) + "\n--\n" + (await baum(zustandDir));
    const frei = await A.schluesselPruefen(MODUL);
    expect(frei.ok).toBe(true);
    expect(frei.meldungen.length).toBeGreaterThan(0);
    expect((await baum(Z.wurzel)) + "\n--\n" + (await baum(zustandDir))).toBe(vorher);

    // schreibgeschützt: ein Schreibversuch würde scheitern und als „unbekannt“ erscheinen
    const sperren = async (d, modus) => {
      for (const e of await readdir(d, { withFileTypes: true })) { if (e.isDirectory()) await sperren(path.join(d, e.name), modus); }
      await chmod(d, modus);
    };
    for (const d of [Z.wurzel, zustandDir]) await sperren(d, 0o555);
    try {
      const gesperrt = await A.schluesselPruefen(MODUL);
      expect(gesperrt.ok, "auch auf schreibgeschütztem Bestand lesbar").toBe(true);
      expect(gesperrt.meldungen.map((m) => m.art)).toEqual(frei.meldungen.map((m) => m.art));
    } finally {
      for (const d of [Z.wurzel, zustandDir]) await sperren(d, 0o755);
    }
    expect((await baum(Z.wurzel)) + "\n--\n" + (await baum(zustandDir))).toBe(vorher);
  }, LIMIT);
});
