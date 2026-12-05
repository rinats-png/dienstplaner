#!/usr/bin/env node
/* ==========================================================================
   W182 (F25, docs/acc45/F25-LASTABNAHME.md) — NETZCLIENT FÜR DIE LASTABNAHME

     node werkzeug/last/netz-lauf.mjs --ziel=https://wegwerf-last-150.example.org \
          --bestaetigung=wegwerf-last-150.example.org --codes=<codes.json aus einspielen.mjs> \
          [--szenario=L1|lesen|alle] [--parallel=50] [--runden=2] [--lesen=20] [--aus=ergebnis.json]
     Nur für lokale Proben: --ziel=http://127.0.0.1:<port> --bestaetigung=127.0.0.1:<port> --loopback-port=<port>

   Genau EINE Instanz, nur eine Wegwerfinstanz (werkzeug/last/ziel.mjs): Sperrliste der Produktion, Wegwerf-Marke,
   Bestätigung, DNS-Vergleich mit der Produktion, Verbindung an die geprüften Adressen gebunden, keine Proxy-Umgebung,
   keine Umleitungen. Loopback nur mit --loopback-port. Ohne gültiges Ziel wird keine einzige Anfrage gestellt. Es gibt
   keinen Vorgabewert für das Ziel.

   Szenarien (Teilmenge des Plans, über das Netz):
     L1     Schichtwechsel: `parallel` Beschäftigte stempeln gleichzeitig, `runden` Mal (start, dann ende).
            Gezählt: Status, p50/p95/p99; danach liest die Leitung den Bestand und zählt, ob jede Erfolgsmeldung als
            Stempel steht (Verluste).
     lesen  GET /api/bestand als Leitung, `lesen` Mal nacheinander; p50/p95/p99, Bytes.
   /gesund wird vor und nach dem Lauf gelesen (nur Stufe).

   Ergebnis ohne Codes, Token oder Inhalte (nur Zahlen, Statuscodes, Raumnamen der synthetischen Räume).
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { zielPruefen, zielAufloesen, netzClient } from "./ziel.mjs";

const arg = (n, v) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : v; };

export function perzentile(werte) {
  const z = werte.slice().sort((a, b) => a - b);
  const q = (p) => (z.length ? Math.round(z[Math.min(z.length - 1, Math.ceil(p * z.length) - 1)]) : null);
  return { n: z.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: z.length ? Math.round(z[z.length - 1]) : null };
}
const statusZaehlen = (rs) => rs.reduce((a, r) => { const k = r.d && r.d.code ? `${r.status} ${r.d.code}` : String(r.status); a[k] = (a[k] || 0) + 1; return a; }, {});
const heute = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

async function anmelden(c, code) {
  const r = await c.ruf("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  return r.status === 200 && r.d && r.d.token ? { token: r.d.token, person: r.d.person } : { fehler: r.status };
}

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
  if (szen === "L1" || szen === "alle")
    aus.ergebnisse.L1 = await l1(c, gross, codes.raeume[gross], { parallel: Number(arg("parallel", 50)), runden: Number(arg("runden", 2)) });
  if (szen === "lesen" || szen === "alle")
    aus.ergebnisse.lesen = await lesen(c, gross, codes.raeume[gross], { anzahl: Number(arg("lesen", 20)) });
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
