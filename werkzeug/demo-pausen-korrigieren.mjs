#!/usr/bin/env node
/* ==========================================================================
   DEMO-PAUSEN KORRIGIEREN — Dienstarten eines bereits angelegten Demobestands auf die gesetzliche Pause bringen

   Hintergrund (17.12.2026): Demobestände, die vor der Korrektur der Vorlage (src/lib/fachlogik.js, dienstartPause) angelegt
   wurden, tragen an allen Dienstarten Pause 0. Die Prüfung der Demo meldet deshalb für jeden langen Dienst „Ruhepause
   zu kurz“ (§ 4 ArbZG: mehr als 6 h Arbeitszeit 30 min, mehr als 9 h 45 min). Der Bestand liegt auf dem Server, nicht im
   Code; dieses Werkzeug setzt die Pausen über den vorhandenen Schreibweg (PUT /api/bestand) der Demo-Leitung.

   Welcher Weg geht (am isolierten Server geprüft, pruefungen/demo-pausen-werkzeug.mjs):
   - Die offenen Demozugänge (GET /api/demos, POST /api/demo) sind Leitungssitzungen mit Vollschreibrecht auf den eigenen
     Betrieb. Der Weg braucht KEIN Geheimnis und ist derselbe, den jede Besucherin der Demo hat.
   - Ist der Demozugang abgeschaltet (CENTRIC_DEMO nicht „true“) oder sind die Zugänge zurückgezogen, geht es mit dem
     Zugangscode eines Demozugangs der Leitung (--code-datei oder --code-eingabe).
   - Der Betreiber-Zugang taugt NICHT: Er hat bewusst kein Schreibrecht auf Dienstpläne (SCHREIBEN_BETREIBER). Ein
     Verwalterschlüssel ändert Dienstarten ebenso wenig.

   Aufruf (Trockenlauf ist Vorgabe — es wird nichts geschrieben):
     node werkzeug/demo-pausen-korrigieren.mjs --basis https://app.centric-dienstplanung.de [--raum demo-schau]
   Schreiben:
     node werkzeug/demo-pausen-korrigieren.mjs --basis https://app.centric-dienstplanung.de --ja
   Mit Codes statt der offenen Zugänge:
     … --code-datei <Datei>      eine Zeile je Zugangscode, „#“ Kommentar; Datei nur für den Eigentümer lesbar (chmod 600)
     … --code-eingabe            Codes verdeckt am Terminal eingeben (leere Zeile beendet)
   Weitere Angaben: --sicherung <Ordner> (Vorgabe ~/.local/share/centric-vertraulich/demo-pausen-sicherung)

   Verhalten:
   - Je Dienstart (ohne Rufbereitschaft) wird die kleinste Pause aus 0/30/45/60 min gesetzt, die pauseGenuegt (dieselbe
     Rechnung wie die Prüfung) für diesen Dienst erfüllt. Eine vorhandene größere Pause bleibt; nie wird eine Pause
     gesenkt. Alles andere am Bestand bleibt unverändert.
   - Vor dem Schreiben: Sicherungskopie der Sicht des Zugangs (GET /api/bestand) lokal, Rechte 600 (Ordner 700). Schlägt sie
     fehl, wird nicht geschrieben.
   - Nach dem Schreiben: der Bestand wird neu gelesen und die Pausen werden verglichen.
   - Zugangscodes, Sitzungsmarken und Antwortrümpfe stehen nie in der Ausgabe, nie auf der Kommandozeile und nie in der
     Sicherung. Nur https:// (oder Loopback), keine Weiterleitung. Es ändert nur Zugänge, die der Server als Demo meldet.
   - Ausgang: 0 = erledigt oder nichts zu tun (auch Trockenlauf), 1 = Fehler bei mindestens einem Zugang, 2 = Aufruffehler.
   ========================================================================== */
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pauseGenuegt } from "../server/lib/regelwerk.mjs";

export const STUFEN = [0, 30, 45, 60];
export const VORGABE_RAUM = "demo-schau";
const ZEITLIMIT = 30000;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;

export class Aufruffehler extends Error {}

/** Die kleinste Pause (Minuten), die § 4 ArbZG für diese Dienstart genügt, oder null, wenn die Zeiten unbrauchbar sind. */
export function benoetigtePause(da) {
  if (!da || typeof da !== "object" || !UHR.test(String(da.start)) || !UHR.test(String(da.ende))) return null;
  for (const pause of STUFEN) {
    if (pauseGenuegt({ start: da.start, ende: da.ende, zweiterAbschnitt: da.zweiterAbschnitt, pause })) return pause;
  }
  return null;
}

/**
 * Was an den Dienstarten eines Betriebs zu ändern ist.
 * @returns {{ aenderungen: {index: number, id: string, name: string, alt: number, neu: number}[], uebersprungen: {id: string, grund: string}[] }}
 */
export function pausenPlan(mandant) {
  const aenderungen = [], uebersprungen = [];
  const liste = mandant && Array.isArray(mandant.dienstarten) ? mandant.dienstarten : [];
  liste.forEach((da, index) => {
    if (!da || typeof da !== "object") return;
    const id = String(da.id ?? index);
    if (da.form === "ruf" || da.rufbereitschaft === true) return;
    const altRoh = da.pause;
    if (altRoh !== undefined && altRoh !== null && !(typeof altRoh === "number" && Number.isFinite(altRoh) && altRoh >= 0)) {
      uebersprungen.push({ id, grund: "Pause ist keine Zahl" });
      return;
    }
    const alt = typeof altRoh === "number" ? altRoh : 0;
    const noetig = benoetigtePause(da);
    if (noetig === null) { uebersprungen.push({ id, grund: "Zeiten unbrauchbar" }); return; }
    if (alt >= noetig) return;
    aenderungen.push({ index, id, name: String(da.name ?? id), alt, neu: noetig });
  });
  return { aenderungen, uebersprungen };
}

/** Wendet den Plan auf eine Kopie des Betriebs an; sonst bleibt alles gleich. */
export function planAnwenden(mandant, plan) {
  const kopie = JSON.parse(JSON.stringify(mandant));
  for (const a of plan.aenderungen) kopie.dienstarten[a.index].pause = a.neu;
  return kopie;
}

/** @param {string} roh  Der Wert von --basis: https:// oder Loopback, ohne Zugangsdaten und Pfad. */
export function basisPruefen(roh) {
  let u;
  try { u = new URL(String(roh)); } catch { throw new Aufruffehler("--basis ist keine gültige Adresse."); }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
  if (!(u.protocol === "https:" || (u.protocol === "http:" && loopback)))
    throw new Aufruffehler("--basis muss mit https:// beginnen (http:// nur für 127.0.0.1/localhost).");
  if (u.username || u.password || (u.pathname !== "/" && u.pathname !== "") || u.search || u.hash)
    throw new Aufruffehler("--basis nennt nur Rechner und Port, ohne Zugangsdaten, Pfad oder Parameter.");
  return u.origin;
}

/** @param {string[]} argv */
export function argumente(argv) {
  const a = { basis: null, raum: VORGABE_RAUM, ja: false, codeDatei: null, codeEingabe: false,
    sicherung: path.join(os.homedir(), ".local", "share", "centric-vertraulich", "demo-pausen-sicherung"), hilfe: false };
  const wert = (i, name) => {
    if (i + 1 >= argv.length || String(argv[i + 1]).startsWith("--")) throw new Aufruffehler(`${name} braucht einen Wert.`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--ja") a.ja = true;
    else if (k === "--code-eingabe") a.codeEingabe = true;
    else if (k === "--hilfe" || k === "-h") a.hilfe = true;
    else if (k === "--basis") a.basis = basisPruefen(wert(i++, k));
    else if (k === "--raum") a.raum = wert(i++, k);
    else if (k === "--code-datei") a.codeDatei = wert(i++, k);
    else if (k === "--sicherung") a.sicherung = wert(i++, k);
    else throw new Aufruffehler(`Unbekannte Angabe „${k.slice(0, 40)}“. Codes gehören nicht auf die Kommandozeile: --code-datei oder --code-eingabe.`);
  }
  if (a.hilfe) return a;
  if (!a.basis) throw new Aufruffehler("--basis fehlt (z. B. --basis https://app.centric-dienstplanung.de).");
  if (!/^demo-[a-z0-9_-]{1,70}$/i.test(a.raum)) throw new Aufruffehler("--raum nennt einen Demoraum (beginnt mit „demo-“).");
  if (a.codeDatei && a.codeEingabe) throw new Aufruffehler("Entweder --code-datei oder --code-eingabe, nicht beides.");
  return a;
}

/** Zugangscodes aus einer Datei: nur für den Eigentümer lesbar, eine Zeile je Code, „#“ Kommentar. */
export function codesAusDatei(datei) {
  let st;
  try { st = statSync(datei); } catch { throw new Aufruffehler("Die Codedatei ist nicht lesbar."); }
  if (!st.isFile()) throw new Aufruffehler("Die Codedatei ist keine Datei.");
  if ((st.mode & 0o077) !== 0) throw new Aufruffehler("Die Codedatei ist für andere lesbar. Bitte „chmod 600“ und noch einmal.");
  const codes = readFileSync(datei, "utf8").split(/\r?\n/).map((z) => z.replace(/#.*$/, "").trim()).filter(Boolean);
  if (!codes.length) throw new Aufruffehler("Die Codedatei enthält keinen Code.");
  return codes;
}

/** Verdeckte Eingabe am Terminal (kein Echo, nicht im Verlauf). Ohne Terminal: Abbruch statt sichtbarer Eingabe. */
export function verdeckteEingabe(frage) {
  return new Promise((erfuellt, verworfen) => {
    const ein = process.stdin;
    if (!ein.isTTY || typeof ein.setRawMode !== "function") return verworfen(new Aufruffehler("Verdeckte Eingabe ist ohne Terminal nicht möglich."));
    process.stderr.write(frage);
    let text = "";
    ein.setRawMode(true); ein.resume(); ein.setEncoding("utf8");
    const ende = () => { ein.setRawMode(false); ein.pause(); ein.removeListener("data", beiZeichen); process.stderr.write("\n"); };
    const beiZeichen = (z) => {
      for (const c of z) {
        if (c === "\r" || c === "\n" || c === "\u0004") { ende(); return erfuellt(text.trim()); }
        if (c === "\u0003") { ende(); return verworfen(new Aufruffehler("Abgebrochen.")); }
        if (c === "\u007f" || c === "\b") text = text.slice(0, -1); else text += c;
      }
    };
    ein.on("data", beiZeichen);
  });
}

/** Die Anfrage an den Server: nur JSON, keine Weiterleitung, mit Zeitgrenze. Gibt { status, daten } zurück. */
async function senden(f, basis, methode, pfad, rumpf, token) {
  const kopf = { accept: "application/json", origin: basis };
  if (rumpf !== undefined) kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  let antwort;
  try {
    antwort = await f(basis + pfad, { method: methode, headers: kopf, redirect: "manual", signal: AbortSignal.timeout(ZEITLIMIT),
      ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}) });
  } catch (e) {
    throw new Error(`Keine Verbindung zu ${new URL(basis).host} (${e && e.name === "TimeoutError" ? "Zeitüberschreitung" : "Netzfehler"}).`);
  }
  if (antwort.status >= 300 && antwort.status < 400) throw new Error("Der Server leitet weiter; das Werkzeug folgt keiner Weiterleitung.");
  let daten = {};
  try { const t = await antwort.text(); daten = t ? JSON.parse(t) : {}; } catch { daten = {}; }
  return { status: antwort.status, daten: daten && typeof daten === "object" ? daten : {} };
}

/** Eine kurze, sichere Fehlerzeile aus einer Absage (nur die Textfelder des Servers, begrenzt). */
const grundText = (r) => `Status ${r.status}${typeof r.daten.fehler === "string" ? ` — ${r.daten.fehler.slice(0, 120)}` : ""}${typeof r.daten.text === "string" ? ` ${r.daten.text.slice(0, 160)}` : ""}`;

const stempel = (jetzt) => jetzt.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "Z");

/** Sicherungskopie schreiben: Ordner 700, Datei 600, nie überschreiben. */
export function sicherungSchreiben(ordner, name, inhalt) {
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  try { chmodSync(ordner, 0o700); } catch { /* fremder Ordner: unten prüft die Datei */ }
  const datei = path.join(ordner, name);
  if (existsSync(datei)) throw new Error("Die Sicherungsdatei gibt es schon.");
  writeFileSync(datei, JSON.stringify(inhalt), { mode: 0o600, flag: "wx" });
  chmodSync(datei, 0o600);
  return datei;
}

/**
 * Der Lauf. Für Prüfungen sind fetch, Ausgabe, Uhr und Codequelle einsetzbar.
 * @param {{ basis: string, raum: string, ja: boolean, sicherung: string, codes: (string[]|null) }} o
 * @param {{ fetch?: typeof fetch, aus?: (z: string) => void, jetzt?: () => Date }} [h]
 * @returns {Promise<{ ausgang: number, geaendert: number, noetig: number }>}
 */
export async function laufen(o, h = {}) {
  const f = h.fetch || globalThis.fetch;
  const aus = h.aus || ((z) => console.log(z));
  const jetzt = h.jetzt || (() => new Date());
  let fehler = 0, noetigGesamt = 0, geaendertGesamt = 0, nr = 0;

  /* Zugänge: die offenen Demozugänge des Raums, oder die übergebenen Codes. */
  /** @type {{ name: string, oeffnen: () => Promise<{ token: string, name: string } | { fehler: string }> }[]} */
  const zugaenge = [];
  if (o.codes) {
    o.codes.forEach((code, i) => zugaenge.push({ name: `Code ${i + 1}`, oeffnen: async () => {
      const r = await senden(f, o.basis, "POST", "/api/anmelden", { zugangscode: code });
      if (r.status !== 200 || !r.daten.token) return { fehler: r.daten.zweifaktor ? "Der Zugang verlangt einen zweiten Faktor; das Werkzeug unterstützt ihn nicht." : `Anmeldung abgewiesen (${grundText(r)})` };
      if (r.daten.demo !== true) return { fehler: "Der Zugang ist kein Demozugang — nichts geändert." };
      return { token: r.daten.token, name: String(r.daten.name || `Code ${i + 1}`) };
    } }));
  } else {
    const l = await senden(f, o.basis, "GET", "/api/demos");
    if (l.status !== 200 || !Array.isArray(l.daten.demos)) throw new Error(`Die Demozugänge ließen sich nicht lesen (${grundText(l)}).`);
    const meine = l.daten.demos.filter((d) => d && d.bestand === o.raum && d.id && (d.rolle === "leitung" || d.rolle === "planer"));
    if (!meine.length) throw new Error(`Keine offenen Demozugänge für ${o.raum} (Demo abgeschaltet oder Zugänge zurückgezogen?). Dann: --code-datei oder --code-eingabe.`);
    for (const d of meine) zugaenge.push({ name: String(d.name || d.id), oeffnen: async () => {
      const r = await senden(f, o.basis, "POST", "/api/demo", { id: d.id });
      if (r.status !== 200 || !r.daten.token) return { fehler: `Demozugang nicht zu öffnen (${grundText(r)})` };
      return { token: r.daten.token, name: String(r.daten.name || d.name || d.id) };
    } });
  }

  aus(`${o.ja ? "SCHREIBEN" : "TROCKENLAUF (nichts wird geschrieben)"} — ${zugaenge.length} Zugang/Zugänge, Raum ${o.raum}, Server ${new URL(o.basis).host}`);
  for (const z of zugaenge) {
    nr++;
    const s = await z.oeffnen().catch((e) => ({ fehler: e.message }));
    if ("fehler" in s) { aus(`✗ ${z.name}: ${s.fehler}`); fehler++; continue; }
    const token = s.token;
    try {
      for (let versuch = 1; versuch <= 2; versuch++) {
        const g = await senden(f, o.basis, "GET", "/api/bestand", undefined, token);
        if (g.status !== 200 || !g.daten.bestand || !Array.isArray(g.daten.bestand.mandanten)) {
          aus(`✗ ${s.name}: Bestand nicht lesbar (${grundText(g)})`); fehler++; break;
        }
        if (g.daten.demo !== true) { aus(`✗ ${s.name}: Der Server meldet keinen Demozugang — nichts geändert.`); fehler++; break; }
        if (g.daten.schreiben !== "voll") { aus(`✗ ${s.name}: kein volles Schreibrecht (${String(g.daten.schreiben)}) — nichts geändert.`); fehler++; break; }
        const bestand = g.daten.bestand;
        const plaene = bestand.mandanten.map((m) => ({ m, plan: pausenPlan(m) }));
        const anzahl = plaene.reduce((n, p) => n + p.plan.aenderungen.length, 0);
        for (const { m, plan } of plaene) {
          aus(`• ${s.name} — ${String(m.name || m.id).slice(0, 60)}: ${plan.aenderungen.length ? `${plan.aenderungen.length} Dienstart(en) ohne ausreichende Pause` : "alle Pausen ausreichend"}`);
          for (const a of plan.aenderungen) aus(`    ${a.id} ${a.name.slice(0, 40)}: ${a.alt} min → ${a.neu} min`);
          for (const u of plan.uebersprungen) aus(`    ${u.id}: übersprungen (${u.grund})`);
        }
        noetigGesamt += anzahl;
        if (!anzahl || !o.ja) break;

        const datei = sicherungSchreiben(o.sicherung, `${o.raum}-${stempel(jetzt())}-zugang${nr}.json`,
          { erstellt: jetzt().toISOString(), server: new URL(o.basis).host, raum: o.raum, zugang: s.name, etag: g.daten.etag ?? null, bestand });
        aus(`  Sicherung: ${datei} (Rechte 600)`);
        const neu = { ...bestand, mandanten: plaene.map(({ m, plan }) => planAnwenden(m, plan)) };
        const p = await senden(f, o.basis, "PUT", "/api/bestand", { bestand: neu, etag: g.daten.etag }, token);
        if (p.status === 409 && versuch === 1) { aus("  Der Bestand hat sich inzwischen geändert — noch einmal von vorn."); continue; }
        if (p.status !== 200 || p.daten.ok === false) { aus(`✗ ${s.name}: Schreiben abgewiesen (${grundText(p)})`); fehler++; break; }
        const k = await senden(f, o.basis, "GET", "/api/bestand", undefined, token);
        const nochOffen = k.status === 200 && k.daten.bestand && Array.isArray(k.daten.bestand.mandanten)
          ? k.daten.bestand.mandanten.reduce((n, m) => n + pausenPlan(m).aenderungen.length, 0) : -1;
        if (nochOffen === 0) { aus(`✓ ${s.name}: ${anzahl} Pause(n) gesetzt und beim Zurücklesen bestätigt`); geaendertGesamt += anzahl; }
        else { aus(`✗ ${s.name}: geschrieben, aber nicht wie erwartet zurückgelesen (${nochOffen < 0 ? "Lesen fehlgeschlagen" : `${nochOffen} offen`})`); fehler++; }
        break;
      }
    } catch (e) {
      aus(`✗ ${s.name}: ${e && e.message ? String(e.message).slice(0, 200) : "Fehler"}`); fehler++;
    } finally {
      await senden(f, o.basis, "POST", "/api/abmelden", {}, token).catch(() => {});
    }
  }
  aus(o.ja ? `Fertig: ${geaendertGesamt} Pause(n) geschrieben, ${fehler} Fehler.`
    : `Trockenlauf beendet: ${noetigGesamt} Pause(n) wären zu setzen${noetigGesamt ? " — mit --ja schreiben" : ""}${fehler ? `, ${fehler} Fehler` : ""}.`);
  return { ausgang: fehler ? 1 : 0, geaendert: geaendertGesamt, noetig: noetigGesamt };
}

async function haupt() {
  let a;
  try { a = argumente(process.argv.slice(2)); } catch (e) {
    if (!(e instanceof Aufruffehler)) throw e;
    console.error(`Aufruf: ${e.message}\n(Siehe Kopf von werkzeug/demo-pausen-korrigieren.mjs.)`); return 2;
  }
  if (a.hilfe) { console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^[/#!*\s]*/m, "")); return 0; }
  try {
    let codes = null;
    if (a.codeDatei) codes = codesAusDatei(a.codeDatei);
    else if (a.codeEingabe) {
      codes = [];
      for (;;) {
        const c = await verdeckteEingabe(`Zugangscode ${codes.length + 1} (leer = fertig): `);
        if (!c) break;
        codes.push(c);
      }
      if (!codes.length) throw new Aufruffehler("Kein Code eingegeben.");
    }
    return (await laufen({ basis: a.basis, raum: a.raum, ja: a.ja, sicherung: a.sicherung, codes })).ausgang;
  } catch (e) {
    if (e instanceof Aufruffehler) { console.error(`Aufruf: ${e.message}`); return 2; }
    console.error(`Fehler: ${e && e.message ? String(e.message).slice(0, 300) : "unbekannt"}`); return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await haupt());
