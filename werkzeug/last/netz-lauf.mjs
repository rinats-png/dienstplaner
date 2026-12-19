#!/usr/bin/env node
/* ==========================================================================
   W182 (F25, docs/acc45/F25-LASTABNAHME.md) — NETZCLIENT FÜR DIE LASTABNAHME

     node werkzeug/last/netz-lauf.mjs --ziel=https://wegwerf-last-150.example.org \
          --bestaetigung=wegwerf-last-150.example.org --codes=<codes.json aus einspielen.mjs> \
          [--szenario=L1|L2|L3|L5|L6|lesen|alle] [--parallel=50] [--runden=2] [--lesen=20] [--aus=ergebnis.json]
          [--minuten=30] [--takt=30] [--planer=10] [--buendel=10] [--abstand=3] [--ab=50] [--loeschen-bestaetigt]
     Nur für lokale Proben: --ziel=http://127.0.0.1:<port> --bestaetigung=127.0.0.1:<port> --loopback-port=<port>

   Genau EINE Instanz, nur eine Wegwerfinstanz (werkzeug/last/ziel.mjs): Sperrliste der Produktion, Wegwerf-Marke,
   Bestätigung, DNS-Vergleich mit der Produktion, Verbindung an die geprüften Adressen gebunden, keine Proxy-Umgebung,
   keine Umleitungen. Loopback nur mit --loopback-port. Ohne gültiges Ziel wird keine einzige Anfrage gestellt. Es gibt
   keinen Vorgabewert für das Ziel.

   Szenarien (über das Netz; L2, L3, L5, L6 in netz-szenarien.mjs, W184):
     L1     Schichtwechsel: `parallel` Beschäftigte stempeln gleichzeitig, `runden` Mal (start, dann ende).
            Gezählt: Status, p50/p95/p99; danach liest die Leitung den Bestand und zählt, ob jede Erfolgsmeldung als
            Stempel steht (Verluste).
     lesen  GET /api/bestand als Leitung, `lesen` Mal nacheinander; p50/p95/p99, Bytes.
     L2     Monatsabschluss während L1 und allein, Korrekturrevision nach Lohnexport (Vier Augen).
     L3     fünf Betriebe planen parallel (`planer` je Betrieb, alle `takt` s, `minuten` lang), Lesen je Rolle.
     L5     Löschlauf der Leitung je Betrieb: Vorschau; bestätigt nur mit --loeschen-bestaetigt.
     L6     Mischlast: Stempelbündel (ab Beschäftigtem `ab`) und L3 gleichzeitig; Sicherung auf der VM.
     alle   L2 (mit L1), lesen, L3, L5, L6 nacheinander.
   /gesund wird vor und nach dem Lauf gelesen (nur Stufe).

   Ergebnis ohne Codes, Token oder Inhalte (nur Zahlen, Statuscodes, Raumnamen der synthetischen Räume).
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { zielPruefen, zielAufloesen, netzClient } from "./ziel.mjs";
import { perzentile, statusZaehlen, heuteBerlin as heute, anmelden, raeumeAus, l2, l3, l5, l6 } from "./netz-szenarien.mjs";

export { perzentile };

const arg = (n, v) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : v; };


export async function l1(c, raum, codes, { parallel = 50, runden = 2 } = {}) {
  const ma = codes.mitarbeiter.slice(0, parallel);
  if (ma.length < parallel) throw new Error(`nur ${ma.length} Codes für ${parallel} parallele Stempel`);
  const sitz = [];
  for (const code of ma) sitz.push(await anmelden(c, code));
  const leitung = await anmelden(c, codes.leitung[0]);
  const ohne = sitz.filter((s) => !s.token).length;
  const ergebnisse = [];
  for (let r = 0; r < runden; r++) {
    const art = r % 2 === 0 ? "start" : "ende";
    const rs = await Promise.all(sitz.filter((s) => s.token).map((s) =>
      c.ruf("/api/stempeln", { methode: "POST", token: s.token, rumpf: { datum: heute(), art } }).then((x) => ({ ...x, person: s.person, art }))));
    ergebnisse.push(...rs);
  }
  let verluste = null;
  if (leitung.token) {
    const g = await c.ruf("/api/bestand", { token: leitung.token });
    const m = g.d && g.d.bestand && Array.isArray(g.d.bestand.mandanten) ? g.d.bestand.mandanten[0] : null;
    if (m) {
      const st = m.einstempeln || {};
      verluste = ergebnisse.filter((x) => x.status === 200).filter((x) => {
        const e = st[`${x.person}|${heute()}`];
        return !e || (x.art === "start" ? !e.start : !e.ende);
      }).length;
    }
  }
  return { raum, parallel, runden, anmeldungOhneToken: ohne, leitungAngemeldet: !!leitung.token,
    status: statusZaehlen(ergebnisse), ms: perzentile(ergebnisse.map((x) => x.ms)), verluste };
}

export async function lesen(c, raum, codes, { anzahl = 20 } = {}) {
  const l = await anmelden(c, codes.leitung[0]);
  if (!l.token) return { raum, fehler: `Leitung nicht angemeldet (${l.fehler})` };
  const rs = [];
  for (let i = 0; i < anzahl; i++) rs.push(await c.ruf("/api/bestand", { token: l.token }));
  return { raum, status: statusZaehlen(rs), ms: perzentile(rs.map((x) => x.ms)),
    mbMax: Math.round(Math.max(...rs.map((x) => x.bytes)) / 10485.76) / 100 };
}

/** Codes-Datei lesen. Fehlermeldungen nennen nie einen Ausschnitt des Inhalts (er enthält Zugangscodes). */
export function codesLesen(datei) {
  let text;
  try { text = readFileSync(datei, "utf8"); } catch (e) { throw new Error(`Codes-Datei nicht lesbar (${/** @type {any} */ (e).code || "Fehler"})`); }
  let d;
  try { d = JSON.parse(text); } catch { throw new Error("Codes-Datei ist kein gültiges JSON (Inhalt wird nicht ausgegeben)"); }
  if (!d || typeof d !== "object" || !d.raeume || typeof d.raeume !== "object") throw new Error("Codes-Datei hat nicht die Form aus einspielen.mjs");
  return d;
}

const abbruch = (grund, code = 2) => {
  console.error(code === 2 ? `Abgebrochen, keine Anfrage gestellt: ${grund}` : `Abgebrochen: ${grund}`);
  process.exit(code);
};

async function main() {
  const lp = arg("loopback-port", "");
  const ziel = zielPruefen(arg("ziel", ""), { bestaetigung: arg("bestaetigung", ""), loopbackPorts: lp ? [Number(lp)] : [] });
  if (!ziel.ok) abbruch(ziel.grund);
  const token = await zielAufloesen(ziel);
  if (!token.ok) abbruch(token.grund);
  const datei = arg("codes", "");
  if (!datei) abbruch("--codes=<datei> fehlt");
  let codes;
  try { codes = codesLesen(datei); } catch (e) { abbruch(/** @type {any} */ (e).message); }
  const c = netzClient(token);
  const szen = arg("szenario", "alle");
  const raeume = Object.keys(codes.raeume || {});
  const gross = codes.gross || raeume[0];
  const g0 = await c.ruf("/gesund");
  if (g0.status === 0) { c.schliessen(); abbruch(`Ziel nicht erreichbar (${g0.fehler})`, 1); }
  const aus = { ziel: ziel.basis, beginn: new Date().toISOString(), gesundVorher: g0.status, ergebnisse: {} };
  const n = (k, v) => Number(arg(k, v));
  const ersteL1 = () => l1(c, gross, codes.raeume[gross], { parallel: n("parallel", 50), runden: n("runden", 2) });
  const plan = { minuten: n("minuten", 30), taktS: n("takt", 30), planer: n("planer", 10) };
  const alle = raeumeAus(codes);
  if (szen === "L1") aus.ergebnisse.L1 = await ersteL1();
  if (szen === "L2" || szen === "alle") aus.ergebnisse.L2 = await l2(c, gross, codes.raeume[gross], { waehrend: ersteL1 });
  if (szen === "lesen" || szen === "alle")
    aus.ergebnisse.lesen = await lesen(c, gross, codes.raeume[gross], { anzahl: n("lesen", 20) });
  if (szen === "L3" || szen === "alle") aus.ergebnisse.L3 = await l3(c, alle, plan);
  if (szen === "L5" || szen === "alle") aus.ergebnisse.L5 = await l5(c, alle, { bestaetigt: process.argv.includes("--loeschen-bestaetigt") });
  if (szen === "L6" || szen === "alle")
    aus.ergebnisse.L6 = await l6(c, alle, { ...plan, buendel: n("buendel", 10), abstandS: n("abstand", 3), ab: n("ab", 50) });
  if (!Object.keys(aus.ergebnisse).length) { c.schliessen(); abbruch(`unbekanntes Szenario ${szen}`, 1); }
  const g1 = await c.ruf("/gesund");
  aus.gesundNachher = g1.status;
  aus.ende = new Date().toISOString();
  const text = `${JSON.stringify(aus, null, 1)}\n`;
  if (arg("aus", "")) writeFileSync(arg("aus", ""), text);
  process.stdout.write(text);
  c.schliessen();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  /* Kein Absturz mit Stacktrace: ein Netzfehler, der doch durchschlägt, endet mit Meldung und Exit 2. */
  const ende = (e) => { console.error(`Abgebrochen: ${String(e && (e.code ? `${e.code} ` : "") + (e.message || e)).slice(0, 200)}`); process.exit(2); };
  process.on("uncaughtException", ende);
  process.on("unhandledRejection", ende);
  main().catch(ende);
}
