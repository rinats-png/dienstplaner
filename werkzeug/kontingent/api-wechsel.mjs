#!/usr/bin/env node
// CENTRIC W240 – Wechselautomatik Abo/Zusatzguthaben → API-Überbrückung (Entwurf, NICHT aktiviert).
// Grundlage: docs/acc45/API-WECHSEL-AUTOMATIK.md. Deterministisch, ohne Netz, ohne Modellaufrufe.
// Entscheidet aus lokalen Messdaten (Statuszeile), Signalen (StopFailure-Hook, /usage-Bericht) und dem
// API-Verbrauchsbuch. Fail-closed: Gewechselt wird nur bei positivem, dokumentiertem Erschöpfungsbeleg.
//
//   api-wechsel.mjs pruefen [--ausfuehren] [--jetzt <epoch-s>]   Entscheidung; ohne --ausfuehren nur Trockenlauf
//   api-wechsel.mjs signal                 StopFailure-Hook-Eingabe (stdin) klassifizieren und ablegen
//   api-wechsel.mjs nutzung [<datei>] [--abfragen]   stream-json-Ausgabe eines /usage-Laufs (Datei/stdin bzw. ein
//                                          Lauf von CENTRIC_CLAUDE_BIN mit --abfragen) auswerten und ablegen
//   api-wechsel.mjs quittung <grund>       Betreiberquittung: Sperre und Fehlversuch zurücksetzen
//
// Exitcodes: 0 nichts zu tun · 10 Wechsel zur API ausgeführt/empfohlen · 11 Rückkehr zum Abo · 12 Pause (Budget)
//            20 unklar (fail-closed, nichts getan) · 21 Halt (Fehler, Quittung nötig) · 2 Bedienfehler
// Verzeichnis: CENTRIC_API_DIR (Vorgabe ~/.config/centric-api); Kein Standardprogramm für externe Aufrufe.
// Schlüssel- und Einstellungsdateien werden nie gelesen.
import { readFileSync, writeFileSync, appendFileSync, openSync, closeSync, fsyncSync, renameSync, unlinkSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const GRENZE_USD = 100;          // harte Gesamtgrenze API-Überbrückung (Betreiber 07.12.2026)
export const MIN_AUFTRAG_USD = 5;       // kleinster sinnvoller Auftrag; darunter kein Wechsel
export const RESERVE_CONSOLE_USD = 10;  // wie centric-kontingent startpruefung
export const SIGNAL_MAX_ALTER_S = 2 * 3600;
export const MESSUNG_MAX_ALTER_S = 30 * 60;
export const WOCHE_S = 7 * 86400;
export const CODE = { nichts: 0, wechsel_api: 10, rueckkehr_abo: 11, pause: 12, unklar: 20, halt: 21, bedienung: 2 };

const STOPFAILURE_TYPEN = new Set(["rate_limit", "authentication_failed", "oauth_org_not_allowed", "account_on_hold",
  "billing_error", "invalid_request", "model_not_found", "server_error", "max_output_tokens", "cloud_credential_error", "unknown"]);
const LIMIT_TYPEN = new Set(["rate_limit", "billing_error", "unknown"]);

/** StopFailure-Hook-Eingabe → Signalklasse. Nur wörtlich dokumentierte Meldungen (code.claude.com/docs/en/errors). */
export function klassifiziereStopFailure(e) {
  if (!e || typeof e !== "object" || e.hook_event_name !== "StopFailure") return { klasse: "unklar", grund: "keine StopFailure-Eingabe" };
  if (!STOPFAILURE_TYPEN.has(e.error)) return { klasse: "unklar", grund: `unbekannter Fehlertyp ${String(e.error)}` };
  // Nur Kontingent-/Abrechnungstypen tragen Limitmeldungen; ein Limittext unter anderem Typ (z. B. model_not_found
  // mit eingebettetem Text) zählt nie als Beleg.
  if (!LIMIT_TYPEN.has(e.error)) return { klasse: "sonstig", grund: `Fehlertyp ${e.error} trägt kein Kontingentsignal` };
  const t = String(e.last_assistant_message ?? "");
  // Meldungen werden nur am Anfang erkannt (optional mit dem Präfix „API Error: “), nie eingebettet.
  const A = "^(?:API Error: )?";
  // Organisations-/Team-/Kanalformen zuerst ausschließen: betreffen nicht das Einzelkonto.
  if (new RegExp(A + "You've hit your (individual spend limit|org's monthly spend limit|team's shared budget|channel's monthly spend limit|individual usage limit)").test(t))
    return { klasse: "unklar", grund: "Ausgabenlimit einer Organisation/Gruppe – nicht zuordenbar" };
  // Eigenes Konto (Pro/Max/Ultra): Planfenster erschöpft UND Zusatzguthaben am Ausgabenlimit.
  if (new RegExp(A + "You've hit your monthly spend limit(?: ·|$)").test(t)) return { klasse: "zusatz_erschoepft", grund: "monthly spend limit" };
  if (new RegExp(A + "Usage credits ran out before the response was finished\\.").test(t)) return { klasse: "zusatz_erschoepft", grund: "usage credits ran out" };
  // Planlimit ohne Zusatzguthaben-Übernahme: bei eingeschaltetem Zusatzguthaben widersprüchlich.
  if (new RegExp(A + "You've hit your (session|weekly|Opus|Sonnet) limit").test(t)) return { klasse: "unklar", grund: "Planlimit ohne Zusatzguthaben – Zusatzguthaben aus?" };
  if (new RegExp(A + "Credit balance (is )?too low").test(t)) return { klasse: "api_guthaben_leer", grund: "Console-Guthaben zu niedrig" };
  return { klasse: "sonstig", grund: `nicht kontingentbezogen (${e.error})` };
}

/** SDKUsageReport (experimentell) → Signalklasse. Beträge in Minor Units (Cent). */
export function klassifiziereNutzung(bericht) {
  const ex = bericht?.rate_limits?.extra_usage;
  if (!ex || typeof ex !== "object") return { klasse: "unklar", grund: "extra_usage fehlt" };
  if (ex.currency != null && ex.currency !== "USD") return { klasse: "unklar", grund: `Währung ${ex.currency}` };
  const zahl = (x) => typeof x === "number" && Number.isFinite(x);
  const amLimit = (zahl(ex.used_credits) && zahl(ex.monthly_limit) && ex.monthly_limit > 0 && ex.used_credits >= ex.monthly_limit)
    || (zahl(ex.utilization) && ex.utilization >= 100);
  if (typeof ex.is_enabled !== "boolean") return { klasse: "unklar", grund: "is_enabled fehlt" };
  if (amLimit) return { klasse: "zusatz_erschoepft", grund: "extra_usage am Limit" };
  if (!ex.is_enabled) return { klasse: "unklar", grund: "Zusatzguthaben aus, Limit nicht erreicht" };
  if (zahl(ex.used_credits) && zahl(ex.monthly_limit)) return { klasse: "zusatz_verfuegbar", grund: "extra_usage unter Limit" };
  return { klasse: "unklar", grund: "extra_usage ohne Beträge" };
}

/** Aus stream-json-Zeilen den usage_report eines /usage-Laufs holen. */
export function usageReportAus(text) {
  let gefunden = null;
  for (const z of String(text).split(/\r?\n/)) {
    if (!z.trim()) continue;
    let o; try { o = JSON.parse(z); } catch { continue; }
    if (o && o.type === "assistant" && o.usage_report) gefunden = o.usage_report;
  }
  return gefunden;
}

/** Verbrauchsbuch summieren; jede unlesbare Zeile ⇒ Fehler (fail-closed). */
export function verbrauch(buchText) {
  let s = 0;
  const zeilen = String(buchText).split(/\r?\n/);
  for (let i = 0; i < zeilen.length; i++) {
    const l = zeilen[i].trim();
    if (!l) continue;
    let u;
    try { u = JSON.parse(l)?.usd; } catch { u = undefined; }
    // Nur echte Zahlen: "12", null, true oder [] würden über Number() still zu Beträgen.
    if (typeof u !== "number" || !Number.isFinite(u) || u < 0) return { ok: false, grund: `Verbrauchsbuch Zeile ${i + 1} unlesbar` };
    s += u;
  }
  return { ok: true, usd: Math.round(s * 1e6) / 1e6 };
}

function jsonl(text) {
  const r = [];
  for (const z of String(text ?? "").split(/\r?\n/)) {
    if (!z.trim()) continue;
    try { r.push(JSON.parse(z)); } catch { r.push({ kaputt: true }); }
  }
  return r;
}

/**
 * Reine Entscheidung. z = { jetzt, modus, messungen[], signale[], buchText|null, buchFehler?, zyklus|null, zustand{} }
 * Rückgabe { aktion, code, gruende[], daten }.
 */
export function entscheide(z) {
  const g = [];
  const aus = (aktion, ...gr) => ({ aktion, code: CODE[aktion], gruende: [...g, ...gr], daten });
  const daten = {};
  const zst = z.zustand || {};
  if (zst.fehlgeschlagen) return aus("halt", `vorheriger Versuch fehlgeschlagen (${zst.fehlgeschlagen.aktion}) – Betreiberquittung nötig, keine Wiederholung`);
  if (z.buchFehler) return aus("halt", z.buchFehler);
  const v = verbrauch(z.buchText ?? "");
  if (!v.ok) return aus("halt", v.grund);
  daten.verbraucht = v.usd; daten.rest = Math.round((GRENZE_USD - v.usd) * 1e6) / 1e6;
  const modus = z.modus ?? "abo";
  if (modus !== "abo" && modus !== "api") return aus("unklar", `Modus ${modus} unbekannt`);
  daten.modus = modus;
  const mess = (z.messungen || []).filter((x) => x && typeof x.w === "number" && typeof x.t === "number");
  const m = mess.length ? mess[mess.length - 1] : null;
  daten.messung = m;
  const budgetOk = daten.rest >= MIN_AUFTRAG_USD;

  if (modus === "api") {
    const sig = letztesSignal(z.signale, z.jetzt, null);
    if (!budgetOk) return aus("pause", `API-Budget erschöpft: Rest ${daten.rest} USD < ${MIN_AUFTRAG_USD} USD (Grenze ${GRENZE_USD} USD) – keine Aufladung`);
    if (sig?.klasse === "api_guthaben_leer") return aus("pause", "Console meldet Guthaben zu niedrig – keine Aufladung");
    const reset = zst.abo_reset_bei_wechsel ?? (m && m.w >= 100 ? m.w_reset : null);
    if (!reset) return aus("unklar", "Reset-Zeitpunkt des Abos unbekannt");
    daten.abo_reset = reset;
    if (z.jetzt < reset) return aus("nichts", "API-Betrieb, Abo-Reset steht aus");
    if (m && m.t >= reset && z.jetzt - m.t <= MESSUNG_MAX_ALTER_S && m.w < 100)
      return aus("rueckkehr_abo", `Reset bestätigt: Messwert ${m.w} % nach dem Reset`);
    return aus("unklar", "Reset-Zeitpunkt erreicht, aber kein frischer Messwert danach – API-Aufträge verweigert centric-api ohnehin");
  }

  // Modus abo
  if (!m) return aus("unklar", "kein Messwert des Wochenkontingents (Statuszeile)");
  if (m.w < 100) return aus("nichts", `Abo verfügbar (Woche ${m.w} %)`);
  if (!m.w_reset || m.w_reset <= z.jetzt) return aus("unklar", "Abo-Messwert 100 %, Reset vorbei oder unbekannt – frischer Messwert nötig");
  const sig = letztesSignal(z.signale, z.jetzt, m.w_reset - WOCHE_S);
  daten.signal = sig;
  if (!sig) return aus("nichts", "Abo erschöpft, kein Erschöpfungssignal des Zusatzguthabens – Zusatzguthaben trägt");
  if (sig.klasse === "zusatz_verfuegbar") return aus("nichts", "Zusatzguthaben laut /usage verfügbar");
  if (sig.klasse !== "zusatz_erschoepft") return aus("unklar", `letztes Signal ${sig.klasse}: ${sig.grund}`);
  if (!budgetOk) return aus("pause", `Zusatzguthaben erschöpft, API-Budget erschöpft (Rest ${daten.rest} USD) – kontrollierte Pause`);
  const cg = z.zyklus?.console_guthaben_usd;
  if (cg == null) return aus("unklar", "Console-Guthaben nicht vom Betreiber bestätigt (zyklus.json)");
  if (!(Number(cg) > RESERVE_CONSOLE_USD)) return aus("pause", `Console-Guthaben ≤ Reserve ${RESERVE_CONSOLE_USD} USD`);
  daten.abo_reset = m.w_reset;
  return aus("wechsel_api", `Abo erschöpft (${m.w} %, Reset ${m.w_reset}) und Zusatzguthaben erschöpft (${sig.quelle}: ${sig.grund})`);
}

/** Jüngstes relevantes Signal (sonstige ignoriert); zu alt oder vor dem Zyklus ⇒ keines. */
function letztesSignal(signale, jetzt, zyklusBeginn) {
  const r = (signale || []).filter((s) => s && !s.kaputt && typeof s.t === "number" && s.klasse && s.klasse !== "sonstig"
    && s.t <= jetzt && jetzt - s.t <= SIGNAL_MAX_ALTER_S && (zyklusBeginn == null || s.t >= zyklusBeginn));
  if ((signale || []).some((s) => s?.kaputt)) return { klasse: "unklar", grund: "Signaldatei enthält unlesbare Zeilen", quelle: "datei" };
  return r.length ? r[r.length - 1] : null;
}

// ---------------------------------------------------------------------------------------------- CLI
function pfade(env) {
  const D = env.CENTRIC_API_DIR || path.join(homedir(), ".config", "centric-api");
  return {
    D, mess: path.join(D, "kontingent.jsonl"), buch: path.join(D, "verbrauch.jsonl"), zyklus: path.join(D, "zyklus.json"),
    modus: path.join(D, "modus"), signale: path.join(D, "wechsel-signale.jsonl"), zustand: path.join(D, "wechsel-zustand.json"),
    protokoll: path.join(D, "wechsel.jsonl"), sperre: path.join(D, "wechsel.sperre"),
    bin: env.CENTRIC_API_BIN,
  };
}
const lies = (p) => { try { return readFileSync(p, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
const liesJson = (p) => { const t = lies(p); if (t == null) return null; try { return JSON.parse(t); } catch { return { kaputt: true }; } };
const jetztS = () => Math.floor(Date.now() / 1000); // zeit-ok: Wanduhr nur als Vorgabe, Tests übergeben --jetzt

function prozessLebt(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

function protokolliere(P, eintrag) {
  mkdirSync(P.D, { recursive: true, mode: 0o700 });
  appendFileSync(P.protokoll, JSON.stringify(eintrag) + "\n", { mode: 0o600 });
}

function legeSignalAb(P, s) {
  mkdirSync(P.D, { recursive: true, mode: 0o700 });
  appendFileSync(P.signale, JSON.stringify(s) + "\n", { mode: 0o600 });
}

function schreibeJsonAtomar(datei, wert) {
  const tmp = `${datei}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(tmp, "wx", 0o600);
  let geschlossen = false;
  try {
    writeFileSync(fd, JSON.stringify(wert) + "\n");
    fsyncSync(fd);
    closeSync(fd);
    geschlossen = true;
    renameSync(tmp, datei);
  } catch (e) {
    if (!geschlossen) { try { closeSync(fd); } catch { /* schon zu */ } }
    try { unlinkSync(tmp); } catch { /* nicht vorhanden */ }
    throw e;
  }
}

export function main(argv, { env = process.env, stdin = "", aus = console.log } = {}) {
  const P = pfade(env);
  const [befehl, ...rest] = argv;
  const opt = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
  const jetzt = opt("--jetzt") != null ? Number(opt("--jetzt")) : jetztS();
  if (!Number.isFinite(jetzt)) { aus("api-wechsel: --jetzt ungültig"); return CODE.bedienung; }

  if (befehl === "signal") {
    let e; try { e = JSON.parse(stdin); } catch { e = null; }
    const k = klassifiziereStopFailure(e);
    // Nur Klasse, Fehlertyp und Grund ablegen; die Meldung selbst nicht (kann URLs/Kontext enthalten).
    legeSignalAb(P, { t: jetzt, quelle: "stopfailure", fehler: e?.error ?? null, ...k });
    aus(`Signal: ${k.klasse} (${k.grund})`);
    return CODE.nichts;
  }
  if (befehl === "nutzung") {
    const datei = rest.find((x) => !x.startsWith("--") && x !== opt("--jetzt"));
    let text = datei ? lies(datei) ?? "" : stdin;
    if (rest.includes("--abfragen")) {
      if (!path.isAbsolute(env.CENTRIC_CLAUDE_BIN || "")) { aus("Kein absoluter Pfad zum Abfrageprogramm"); return CODE.halt; }
      const r = spawnSync(env.CENTRIC_CLAUDE_BIN, ["-p", "/usage", "--output-format", "stream-json", "--verbose"],
        { encoding: "utf8", timeout: 60000, env: { PATH: env.PATH ?? "", HOME: env.HOME ?? "" } });
      text = r.status === 0 ? r.stdout : "";
    }
    const r = usageReportAus(text);
    const k = r ? klassifiziereNutzung(r) : { klasse: "unklar", grund: "kein usage_report in der Ausgabe" };
    legeSignalAb(P, { t: jetzt, quelle: "usage", ...k });
    aus(`Nutzung: ${k.klasse} (${k.grund})`);
    return k.klasse === "unklar" ? CODE.unklar : CODE.nichts;
  }
  if (befehl === "quittung") {
    const grund = rest.filter((x) => !x.startsWith("--")).join(" ").trim();
    if (!grund) { aus("api-wechsel: quittung braucht einen Grund"); return CODE.bedienung; }
    const modusText = lies(P.modus);
    const modus = modusText == null ? "abo" : modusText.trim();
    aus(`Modus: ${modus}`);
    if (modus !== "abo" && modus !== "api") { aus("api-wechsel: Modus unbekannt – nicht quittiert, erst Modus klären"); return CODE.halt; }
    const sperre = lies(P.sperre);
    if (sperre != null) {
      const pid = Number(String(sperre).split(" ")[0]);
      if (!Number.isInteger(pid) || pid <= 0) { aus("api-wechsel: Sperre unlesbar – nicht quittiert, Sperre nach Prüfung von Hand entfernen"); return CODE.halt; }
      if (prozessLebt(pid)) { aus(`api-wechsel: Lauf aktiv (PID ${pid}) – nicht quittiert`); return CODE.halt; }
    }
    const zst = liesJson(P.zustand) || {};
    delete zst.fehlgeschlagen;
    mkdirSync(P.D, { recursive: true, mode: 0o700 });
    schreibeJsonAtomar(P.zustand, zst);
    if (sperre != null && lies(P.sperre) === sperre) unlinkSync(P.sperre);
    protokolliere(P, { t: jetzt, aktion: "quittung", grund, modus });
    aus(`quittiert (Modus ${modus}${modus === "api" ? ": API-Überbrückung ist aktiv" : ""})`);
    return CODE.nichts;
  }
  if (befehl !== "pruefen") { aus("Aufruf: api-wechsel.mjs pruefen [--ausfuehren] [--jetzt s] | signal | nutzung [datei] | quittung <grund>"); return CODE.bedienung; }

  const ausfuehren = rest.includes("--ausfuehren");
  let fd = null;
  const eigeneSperre = `${process.pid} ${randomBytes(8).toString("hex")}`;
  if (ausfuehren) {
    if (!path.isAbsolute(P.bin || "")) { aus("Kein absoluter Pfad zum Wechselprogramm"); return CODE.halt; }
    mkdirSync(P.D, { recursive: true, mode: 0o700 });
    // Eine Instanz; eine liegengebliebene Sperre löst nur die Betreiberquittung (keine automatische Übernahme).
    try { fd = openSync(P.sperre, "wx", 0o600); } catch { aus("api-wechsel: Sperre besteht (läuft bereits oder Abbruch) – quittung nötig"); return CODE.halt; }
    writeFileSync(fd, eigeneSperre);
  }
  try {
    let buchText = null, buchFehler = null;
    try { buchText = lies(P.buch) ?? ""; } catch (e) { buchFehler = `Verbrauchsbuch nicht lesbar (${e.code})`; }
    const zustand = liesJson(P.zustand) || {};
    const zyklus = liesJson(P.zyklus);
    const modusText = lies(P.modus);
    const ent = entscheide({
      jetzt, modus: modusText == null ? "abo" : modusText.trim(), messungen: jsonl(lies(P.mess)), signale: jsonl(lies(P.signale)),
      buchText, buchFehler, zyklus: zyklus?.kaputt ? null : zyklus, zustand: zustand.kaputt ? { fehlgeschlagen: { aktion: "zustand unlesbar" } } : zustand,
    });
    aus(`${ausfuehren ? "" : "[Trockenlauf] "}${ent.aktion}: ${ent.gruende.join("; ")}`);
    if (!ausfuehren) return ent.code;
    const befehlFuer = { wechsel_api: "start", rueckkehr_abo: "zurueck", pause: "zurueck" }[ent.aktion];
    let code = ent.code;
    if (befehlFuer && !(ent.aktion === "pause" && ent.daten.modus === "abo")) {
      // Genau ein Aufruf, keine Wiederholung. centric-api start prüft selbst (startpruefung, flock: ein Worker).
      const r = spawnSync(P.bin, [befehlFuer], { encoding: "utf8", timeout: 120000, env: { PATH: env.PATH ?? "", HOME: env.HOME ?? "" } });
      const ok = r.status === 0;
      const neu = { ...zustand };
      if (ok) {
        neu.letzteAktion = { aktion: ent.aktion, t: jetzt };
        if (ent.aktion === "wechsel_api") neu.abo_reset_bei_wechsel = ent.daten.abo_reset;
        else delete neu.abo_reset_bei_wechsel;
      } else {
        neu.fehlgeschlagen = { aktion: ent.aktion, t: jetzt, status: r.status, meldung: String(r.stderr || r.error?.message || "").slice(0, 300) };
        code = CODE.halt;
      }
      schreibeJsonAtomar(P.zustand, neu);
      aus(ok ? `ausgeführt: centric-api ${befehlFuer}` : `FEHLGESCHLAGEN: centric-api ${befehlFuer} (Status ${r.status}) – keine Wiederholung, Quittung nötig`);
    }
    protokolliere(P, { t: jetzt, aktion: ent.aktion, code, gruende: ent.gruende, verbraucht: ent.daten.verbraucht });
    return code;
  } finally {
    // Nur die eigene Sperre entfernen (Kennung aus PID und Zufallswert), nie eine fremde.
    if (fd != null) { closeSync(fd); try { if (lies(P.sperre) === eigeneSperre) unlinkSync(P.sperre); } catch { /* bereits entfernt */ } }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let stdin = "";
  if (["signal", "nutzung"].includes(process.argv[2]) && !process.stdin.isTTY) { try { stdin = readFileSync(0, "utf8"); } catch { stdin = ""; } }
  process.exitCode = main(process.argv.slice(2), { stdin });
}
