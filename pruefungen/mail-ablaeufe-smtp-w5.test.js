/* ==========================================================================
   MAIL-ABLÄUFE ÜBER SMTP — jede Mail-Art einmal echt (W5, Vorbereitung Live-Probe)

   Vorbereitung für die Live-Prüfung, sobald das SMTP-Passwort hinterlegt ist:
   Der echte server.mjs (Kindprozess, NODE_ENV=production, CENTRIC_MAIL_WEG=smtp)
   schickt über einen lokalen SMTP-Empfänger mit implizitem TLS (selbst
   signiert, über NODE_EXTRA_CA_CERTS vertraut — die Zertifikatsprüfung bleibt
   an; Muster: herunterfahren-hintergrund.test.js). Nichts verlässt den
   Rechner; Empfänger sind nur Plus-Adressen von info@centric-dienstplanung.de,
   wie sie die Live-Probe verwendet.

   Ausgelöst wird jede Mail-Art über ihren HTTP-Endpunkt:
     1. Registrierung → Bestätigungslink (/verifizieren#token=…), einmal gültig
     2. Passwort vergessen → Rücksetzlink (/zuruecksetzen#token=…), einmal gültig
     3. „Passwort geändert“ nach dem Zurücksetzen (ohne Link)
     4. Kontowiederherstellung (CENTRIC_KONTOWIEDERHERSTELLUNG=1, nur hier):
        Verlust gemeldet, Faktor ersetzt (ohne Link, ohne Code)
     5. Mailbestätigung (CENTRIC_MAILBESTAETIGUNG=angebot): Code, einmal gültig
     6. Benachrichtigung per Mail (/zustellung/senden): neutraler Hinweis

   Geprüft je Mail: Umschlag (MAIL FROM/RCPT TO) und Kopf (From „CENTRIC
   <info@centric-dienstplanung.de>“, To, Subject, Date, Message-ID, MIME),
   Links (nur https auf app.centric-dienstplanung.de, Token nur im Fragment),
   keine Personendaten außer der Empfängeradresse (keine Namen, keine
   Personalnummer, kein Zugangscode, kein gespeicherter Mitteilungstext).
   ========================================================================== */

// zeit-ok: echter Kindprozess server.mjs mit echtem TLS-SMTP-Empfänger und echter TOTP-Uhr; Mails gehen nach der Antwort hinaus (imHintergrund) und werden mit Wanduhr abgewartet — eine Testuhr erreicht den Kindprozess nicht
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import tls from "node:tls";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { veroeffentlichen } from "../server/lib/sicherungsstatus.mjs";
import { mitEinw } from "./hilfen/einwilligung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "pfeffer-w5-mailablaeufe-0123456789abcdef";
const LIMIT = 120000;
const APP = "https://app.centric-dienstplanung.de";
const ABSENDER_ADRESSE = "info@centric-dienstplanung.de";
const ABSENDER = `CENTRIC <${ABSENDER_ADRESSE}>`;
const RAUM = "w5mail";
/** Nur Plus-Adressen der eigenen Adresse — dieselben wie in der Live-Probe. */
const AN = {
  registrierung: "info+w5-registrierung@centric-dienstplanung.de",
  verlust: "info+w5-verlust@centric-dienstplanung.de",
  mailbest: "info+w5-mailbestaetigung@centric-dienstplanung.de",
  mitteilung: "info+w5-mitteilung@centric-dienstplanung.de",
};
/** Was in keiner Mail stehen darf (Namen, Personalnummern, Betriebsdaten außer dem Betriebsnamen, Mitteilungsinhalt). */
const PERSONENDATEN = ["Erika", "Mustermann", "Tamara", "Traegerin", "Lena", "Leitner", "Paul", "Planer",
  "Mia", "Mailprobe", "PN-", "Registrierprobe", "Vorname", "Diagnose", "Wohnbereich Geheim", "W5 Probebetrieb"];
const ZUGANG = { T1: "W5MA-TRAE-0001", L1: "W5MA-LEIA-0002", L2: "W5MA-LEIB-0003", P1: "W5MA-PLAN-0004",
  A1: "W5MA-MAIL-0005", A2: "W5MA-MITT-0006" };

let basis, zert, smtp, s;
let nr = 0;

/* ------------------------------------------------------------ Empfänger */

const freierPort = () => new Promise((ok) => { const x = createServer(); x.listen(0, "127.0.0.1", () => { const p = x.address().port; x.close(() => ok(p)); }); });

/** SMTP-Empfänger (implizites TLS), merkt Umschlag und Daten. */
async function empfaenger() {
  const nachrichten = [];
  const [key, cert] = [await readFile(zert.key), await readFile(zert.cert)];
  const srv = tls.createServer({ key, cert }, (c) => {
    let puffer = "", daten = false, roh = "", von = null, an = [], auth = false;
    const w = (t) => c.write(t + "\r\n");
    w("220 localhost ESMTP");
    c.on("data", (b) => {
      puffer += b.toString("utf8");
      let i;
      while ((i = puffer.indexOf("\r\n")) >= 0) {
        const z = puffer.slice(0, i); puffer = puffer.slice(i + 2);
        if (daten) {
          if (z === ".") { daten = false; nachrichten.push({ von, an, auth, roh }); roh = ""; von = null; an = []; w("250 ok"); }
          else roh += z + "\r\n";
          continue;
        }
        const k = z.slice(0, 4).toUpperCase();
        if (k === "EHLO") c.write("250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
        else if (k === "AUTH") { auth = true; w("235 ok"); }
        else if (k === "MAIL") { von = (/<([^>]*)>/.exec(z) || [])[1]; w("250 ok"); }
        else if (k === "RCPT") { an.push((/<([^>]*)>/.exec(z) || [])[1]); w("250 ok"); }
        else if (k === "DATA") { daten = true; w("354 los"); }
        else if (k === "QUIT") { w("221 bye"); c.end(); }
        else w("250 ok");
      }
    });
    c.on("error", () => {});
  });
  const port = await new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv.address().port)));
  return { port, nachrichten, zu: () => new Promise((ok) => { srv.close(() => ok()); setTimeout(ok, 200); }) };
}

/** RFC 2047 (B) zurück in Text. */
const kopfText = (v) => v.replace(/\?=\s+=\?/g, "?==?")
  .replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, b) => Buffer.from(b, "base64").toString("utf8"));

/** Quoted-printable zurück in UTF-8. */
function qp(text) {
  const ohneWeich = text.replace(/=\r\n/g, "");
  const bytes = [];
  for (let i = 0; i < ohneWeich.length; i++) {
    if (ohneWeich[i] === "=" && /^[0-9A-F]{2}$/i.test(ohneWeich.slice(i + 1, i + 3))) { bytes.push(parseInt(ohneWeich.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...Buffer.from(ohneWeich[i], "utf8"));
  }
  return Buffer.from(bytes).toString("utf8").replace(/\r\n/g, "\n");
}

/** Eine empfangene Nachricht zerlegen: Kopf (entfaltet), Rumpf dekodiert (inkl. multipart/alternative), Punkte entpolstert. */
function zerlege(n) {
  const roh = n.roh.replace(/(^|\r\n)\.\./g, "$1.");
  const trenn = roh.indexOf("\r\n\r\n");
  const kopfRoh = roh.slice(0, trenn).replace(/\r\n[ \t]+/g, " ");
  /** @type {Record<string, string>} */
  const kopf = {};
  for (const z of kopfRoh.split("\r\n")) { const d = z.indexOf(":"); kopf[z.slice(0, d).toLowerCase()] = z.slice(d + 1).trim(); }
  const rumpf = roh.slice(trenn + 4).replace(/\r\n$/, "");
  const ct = kopf["content-type"] || "";
  let text = qp(rumpf);
  const bMatch = /multipart\/[^;]+;[^]*?boundary="([^"]+)"/i.exec(ct) || /multipart\/[^;]+;[^]*?boundary=([^\s;]+)/i.exec(ct);
  if (bMatch) {
    const teile = rumpf.split(`--${bMatch[1]}`);
    for (const teil of teile) {
      const tp = teil.indexOf("\r\n\r\n");
      if (tp < 0) continue;
      const tKopf = teil.slice(0, tp).replace(/\r\n[ \t]+/g, " ");
      if (/^content-type:\s*text\/plain\b/im.test(tKopf)) {
        const tRumpf = teil.slice(tp + 4).replace(/\r\n$/, "");
        text = /content-transfer-encoding:\s*base64/im.test(tKopf)
          ? Buffer.from(tRumpf.replace(/\s+/g, ""), "base64").toString("utf8").replace(/\r\n/g, "\n")
          : qp(tRumpf);
        break;
      }
    }
  }
  return { ...n, kopf, betreff: kopfText(kopf.subject || ""), text };
}

/** Wartet, bis eine Mail an `an` angekommen ist (Versand läuft nach der Antwort). */
async function mailAn(an, { nach = 0 } = {}) {
  for (let i = 0; i < 200; i++) {
    const treffer = smtp.nachrichten.slice(nach).filter((n) => n.an.includes(an));
    if (treffer.length) return zerlege(treffer[treffer.length - 1]);
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`keine Mail an ${an}\n${s.log().slice(-3000)}`);
}

/** Die gemeinsamen Anforderungen an jede Mail. */
function gemeinsam(m, an, { links = 0, idempotent = false, multipart = false } = {}) {
  expect(m.auth, "Anmeldung am SMTP-Server").toBe(true);
  expect(m.von, "Umschlag MAIL FROM").toBe(ABSENDER_ADRESSE);
  expect(m.an, "Umschlag RCPT TO: genau der Empfänger").toEqual([an]);
  expect(m.kopf.from).toBe(ABSENDER);
  expect(m.kopf.to).toBe(an);
  expect(m.kopf.date).toMatch(/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} \+0000$/);
  expect(m.kopf["message-id"]).toMatch(idempotent
    ? /^<[0-9a-f]{64}@centric-dienstplanung\.de>$/
    : /^<[0-9a-f-]{36}@centric-dienstplanung\.de>$/);
  if (multipart) expect(m.kopf["content-type"]).toMatch(/^multipart\/(?:alternative|related|mixed);\s*boundary=/i);
  else expect(m.kopf["content-type"]).toBe("text/plain; charset=UTF-8");
  expect(m.kopf["mime-version"]).toBe("1.0");
  /* Mangel W5 (Live-Vorbereitung): Ohne Kennzeichnung antworten Abwesenheitsassistenten der Empfänger auf jede
     Systemmail an info@ — das Betreiberpostfach liefe mit automatischen Antworten voll (RFC 3834, 5). */
  expect(m.kopf["auto-submitted"]).toBe("auto-generated");
  expect(Object.keys(m.kopf).filter((k) => /^(cc|bcc|reply-to)$/.test(k))).toEqual([]);
  expect(m.betreff.length).toBeGreaterThan(5);
  expect(m.betreff).not.toMatch(/[\r\n]/);
  /* Links: nur https auf die Anwendung; keine anderen Adressen im Text. */
  const urls = m.text.match(/[a-z][a-z0-9+.-]*:\/\/\S+/gi) || [];
  for (const u of urls) expect(u.startsWith(`${APP}/`) || u === APP, u).toBe(true);
  expect(m.text).not.toMatch(/http:\/\//);
  expect(urls.filter((u) => u.replace(/\/$/, "") !== APP)).toHaveLength(links);
  /* Keine Personendaten außer der Empfängeradresse im Kopf (Kryptotoken im Fragment ausblenden, um Zufallstreffer zu vermeiden). */
  const textOhneToken = m.text.replace(/#token=[A-Za-z0-9_-]+/g, "#token=<TOKEN>");
  for (const d of PERSONENDATEN) {
    expect(textOhneToken, d).not.toContain(d);
    expect(m.betreff, d).not.toContain(d);
  }
  for (const c of Object.values(ZUGANG)) expect(m.text).not.toContain(c);
  for (const a of Object.values(AN)) expect(m.text).not.toContain(a);
}

/* ------------------------------------------------------------ Server */

const person = (id, rolle, vorname, nachname, extra = {}) => ({ id, vorname, nachname, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: extra.einheit || "e1" }], ...extra });

/** Datenbestand vor dem Serverstart: ein Betrieb, sechs Zugänge, ein Konto für die Trägerin, eine Mitteilung. */
async function bestandAnlegen(daten, zustand) {
  const bestand = { version: 9, mandanten: [{ id: "m1", name: "Haus Nord", status: "aktiv",
    einheiten: [{ id: "e1", name: "Wohnbereich Geheim", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 },
      { id: "e4", name: "WB 4", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("t1", "leitung", "Tamara", "Traegerin", { einheit: "e4" }), person("l1", "leitung", "Lena", "Leitner"),
      person("l2", "leitung", "Lea", "Leitner", { einheit: "e2" }), person("p1", "planer", "Paul", "Planer"),
      person("a1", "mitarbeiter", "Mia", "Mailprobe", { email: AN.mailbest }),
      person("a2", "mitarbeiter", "Erika", "Mustermann", { email: AN.mitteilung })],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], bestaetigungen: [],
    nachrichten: [{ id: "n-w5-antrag", personId: "a2", art: "antragEntschieden", erstellt: new Date().toISOString(),
      titel: "Urlaub von Erika Mustermann genehmigt", text: "Diagnose und Wohnbereich Geheim — nie in einer Mail" }] }] };
  const rollen = { T1: ["leitung", "t1"], L1: ["leitung", "l1"], L2: ["leitung", "l2"], P1: ["planer", "p1"],
    A1: ["mitarbeiter", "a1"], A2: ["mitarbeiter", "a2"] };
  const skript = `
    const { getStore } = await import(${JSON.stringify(path.join(WURZEL, "server/lib/ablage.mjs"))});
    const A = await import(${JSON.stringify(path.join(WURZEL, "server/lib/accounts.mjs"))});
    const P = await import(${JSON.stringify(path.join(WURZEL, "server/lib/passwoerter.mjs"))});
    const B = await import(${JSON.stringify(path.join(WURZEL, "server/lib/bestand.mjs"))});
    const K = await import(${JSON.stringify(path.join(WURZEL, "server/lib/konten.mjs"))});
    const C = await import(${JSON.stringify(path.join(WURZEL, "server/lib/codes.mjs"))});
    const s = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(s, ${JSON.stringify(RAUM)}, ${JSON.stringify(bestand)}, { durch: "W5" });
    const Z = ${JSON.stringify(ZUGANG)}, R = ${JSON.stringify(rollen)};
    for (const n of Object.keys(Z)) await K.kontoSchreiben(s, C.ablageSchluessel(Z[n]), { name: "Probe", bestand: ${JSON.stringify(RAUM)},
      rolle: R[n][0], person: R[n][1], betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
    const e = await A.accountAnlegen(s, { email: ${JSON.stringify(AN.verlust)} });
    await A.emailBestaetigen(s, e.account.id);
    await A.passwortSetzen(s, e.account.id, await P.passwortAblegen("Nordwind und Sonne 1846"));
    const m = await A.mitgliedschaftAnlegen(s, { accountId: e.account.id, raum: ${JSON.stringify(RAUM)}, betrieb: 0, mandantId: "m1",
      person: "t1", rolle: "leitung", status: "aktiv" });
    if (!m.ok) throw new Error("Mitgliedschaft: " + m.grund);
    /* Z10 (W27): Ablösebuch wirksam wie im Betrieb — Buch anlegen; die Kopie der letzten Buchsicherung legt bestandAnlegen daneben. */
    const KB = await import(${JSON.stringify(path.join(WURZEL, "server/lib/kontowiderrufbuch.mjs"))});
    await KB.kontobuchGeprueft(s);`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", skript], { cwd: WURZEL, encoding: "utf8",
    env: { ...process.env, CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER, NODE_OPTIONS: "" } });
  if (r.status !== 0) throw new Error(r.stderr);
  /* Z10 (W27) / W51 / Sicherungsstatus (18.12.2026): In NODE_ENV=production zählt nur eine gesiegelte Projektion
     samt beglaubigter Kopie (server/lib/sicherungsstatus.mjs) — Status von Job und Probe wie nach bestandenen Läufen. */
  const statusVerz = path.dirname(statusDatei(daten));
  const rohVerz = path.join(statusVerz, "roh");
  mkdirSync(rohVerz, { recursive: true });
  const jetzt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const jobRoh = path.join(rohVerz, "widerrufbuch-status.json");
  const probeRoh = path.join(rohVerz, "widerrufbuch-probe-status.json");
  writeFileSync(jobRoh, JSON.stringify({ art: "widerrufbuch", zeit: jetzt, ergebnis: "ok", schritt: "fertig", code: 0,
    host: "centric", letzte_erfolgreiche: jetzt, snapshot_id: "a".repeat(64), snapshots: 1, buecher: 2, eintraege_codes: 0,
    eintraege_konten: 0, fehlend: 0, nachweis: "check+liste+rueckholung+siegel", dauer_s: 1, bild: "sha256:pruefung", repo: "0123456789abcdef",
    getrennt: "repo+passwort" }));
  writeFileSync(probeRoh, JSON.stringify({
    art: "widerrufbuch-probe", zeit: jetzt, ergebnis: "ok", schritt: "fertig", code: 0, snapshots: 1, neuester: "a".repeat(64),
    vergleich: "", live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1, pruefsummen: "", dauer_s: 1, bild: "sha256:pruefung", repo: "0123456789abcdef",
    getrennt: "repo+passwort", check: "read-data" }));
  await veroeffentlichen({ art: "widerrufbuch", eingabe: jobRoh, ziel: statusVerz, kopien: zustand,
    buecher: ["konto-widerrufe.json"], pfeffer: PFEFFER });
  await veroeffentlichen({ art: "widerrufbuch-probe", eingabe: probeRoh, ziel: statusVerz, pfeffer: PFEFFER });
}
/** Z10 (W27): Statusdatei der Buchsicherung (Ordner neben der Ablage). */
const statusDatei = (daten) => path.join(path.dirname(daten), "buchsicherung", "widerrufbuch-status.json");

async function starten(daten, zustand, smtpPort) {
  const port = await freierPort();
  const basisUrl = `http://127.0.0.1:${port}`;
  let log = "";
  const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER, CENTRIC_ADMIN: "w5-verwalter-geheim-0815", NODE_ENV: "production",
      /* SELBSTSTART-1: Im Code ist die öffentliche Anlage zu (FREIGEGEBENER_STAND = null). Der Kindprozess öffnet sie nur über den
         Vorlauf der Prüfungen (läuft nur mit VITEST); ohne Vorlauf wäre die Registrierung hier mit Recht 404. */
      VITEST: "true", NODE_OPTIONS: `--import ${path.join(WURZEL, "pruefungen/hilfen/anlage-offen.mjs")}`,
      CENTRIC_BASIS: APP, CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus",
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1",
      CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(smtpPort), CENTRIC_SMTP_SICHER: "tls",
      CENTRIC_SMTP_ABSENDER: ABSENDER, CENTRIC_SMTP_BENUTZER: ABSENDER_ADRESSE, CENTRIC_SMTP_PASSWORT: "nur-lokal",
      NODE_EXTRA_CA_CERTS: zert.cert, RESEND_API_KEY: "", CENTRIC_ABSENDER: "",
      CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_MAILBESTAETIGUNG: "angebot",
      /* Z10 (W27): der Verlustweg öffnet nur mit wirksamem Ablösebuch. */
      CENTRIC_ABLOESEBUCH: "true", CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: statusDatei(daten),
      CENTRIC_TESTRAUM_MAIL: "", CENTRIC_PRUEFLINK: "", CENTRIC_ZWEIFAKTOR_PFLICHT: "", CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "",
      CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT: "" } });
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 300; i++) {
    if (await fetch(`${basisUrl}/gesund`).then(() => true, () => false)) break;
    if (p.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (p.exitCode !== null) throw new Error(`Server beendet:\n${log}`);
  return { p, basisUrl, log: () => log };
}

/** Eine Anfrage an den Server; jede mit eigener Herkunft (der Server vertraut 127.0.0.1 als Proxy). */
async function anfrage(pfad, { methode = "POST", rumpf, token } = {}) {
  nr += 1;
  const kopf = { origin: s.basisUrl, "x-forwarded-for": `10.55.${Math.floor(nr / 250) % 250}.${nr % 250 + 1}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await fetch(`${s.basisUrl}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(pfad === "/api/registrierung" ? mitEinw(rumpf || {}) : (rumpf || {})) }) });
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
}
const anmelden = (rumpf) => anfrage("/api/anmelden", { rumpf });

/** Wartet (höchstens 10 s), bis der Fall in der Ablage die Zustellung trägt (G-3). */
async function zustellungVermerkt(fall) {
  const ende = Date.now() + 10000;   // zeit-ok: echte Wartezeit auf den Kindprozess
  while (Date.now() < ende) {   // zeit-ok: echte Wartezeit auf den Kindprozess
    for (const e of await readdir(path.join(basis, "daten"), { recursive: true, withFileTypes: true }).catch(() => [])) {
      if (!e.isFile()) continue;
      const t = await readFile(path.join(e.parentPath ?? e.path, e.name), "utf8").catch(() => "");
      if (t.includes(`"fall":"${fall}"`) && t.includes('"zugestellt":["mail"]')) return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Zustellung nicht vermerkt");
}
const tokenAus = (m, pfad) => { const t = new RegExp(`${APP.replace(/[.]/g, "\\.")}${pfad}#token=([A-Za-z0-9_-]+)`).exec(m.text); return t && t[1]; };

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-w5-mail-"));
  zert = { key: path.join(basis, "key.pem"), cert: path.join(basis, "cert.pem") };
  const o = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", zert.key, "-out", zert.cert,
    "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { encoding: "utf8" });
  if (o.status !== 0) throw new Error(`openssl fehlt oder scheitert: ${o.stderr || o.error}`);
  const daten = path.join(basis, "daten"), zustand = path.join(basis, "zustand");
  await bestandAnlegen(daten, zustand);
  smtp = await empfaenger();
  s = await starten(daten, zustand, smtp.port);
}, LIMIT);
afterAll(async () => {
  if (s && s.p.exitCode === null) s.p.kill("SIGKILL");
  if (smtp) await smtp.zu();
  await rm(basis, { recursive: true, force: true });
});

/* ------------------------------------------------------------ Abläufe */

describe("Registrierung, Passwort vergessen, Passwort geändert", () => {
  it("Registrierung: Bestätigungslink an die Adresse, Token im Fragment, nur einmal gültig", async () => {
    const r = await anfrage("/api/registrierung", { rumpf: { email: AN.registrierung, vorname: "Registrierprobe",
      nachname: "Mustermann", betriebsname: "W5 Probebetrieb" } });
    expect(r.status, r.roh).toBe(200);
    const m = await mailAn(AN.registrierung);
    gemeinsam(m, AN.registrierung, { links: 1, multipart: true });
    expect(m.betreff).toBe("CENTRIC: Bitte bestätigen Sie Ihre E-Mail-Adresse");
    const token = tokenAus(m, "/verifizieren");
    expect(token, m.text).toBeTruthy();
    const v = await anfrage("/api/registrierung/verifizieren", { rumpf: { token } });
    expect(v.status, v.roh).toBe(200);
    expect(v.fortsetzung).toBeTruthy();
    const nochmal = await anfrage("/api/registrierung/verifizieren", { rumpf: { token } });
    expect(nochmal.status, nochmal.roh).toBe(400);
    const pw = await anfrage("/api/registrierung/passwort", { rumpf: { fortsetzung: v.fortsetzung, passwort: "Morgenrot über der Heide 2026" } });
    expect(pw.status, pw.roh).toBe(200);
  }, LIMIT);

  it("Passwort vergessen: Rücksetzlink einmal gültig, danach „Passwort geändert“ ohne Link", async () => {
    const vorher = smtp.nachrichten.length;
    const r = await anfrage("/api/account/passwort-vergessen", { rumpf: { email: AN.registrierung } });
    expect(r.status, r.roh).toBe(200);
    const m = await mailAn(AN.registrierung, { nach: vorher });
    gemeinsam(m, AN.registrierung, { links: 1, multipart: true });
    expect(m.betreff).toBe("CENTRIC: Passwort zurücksetzen");
    const token = tokenAus(m, "/zuruecksetzen");
    expect(token, m.text).toBeTruthy();
    const bisher = smtp.nachrichten.length;
    const z = await anfrage("/api/account/passwort-zuruecksetzen", { rumpf: { token, passwort: "Abendstern im Nebel 4711" } });
    expect(z.status, z.roh).toBe(200);
    const nochmal = await anfrage("/api/account/passwort-zuruecksetzen", { rumpf: { token, passwort: "Ganz anderes Passwort 0815" } });
    expect(nochmal.status, nochmal.roh).toBeGreaterThanOrEqual(400);
    const g = await mailAn(AN.registrierung, { nach: bisher });
    gemeinsam(g, AN.registrierung, { links: 0, multipart: true });
    expect(g.betreff).toBe("CENTRIC: Ihr Passwort wurde geändert");
    expect(g.text).not.toMatch(/token|#/i);
    /* Das neue Passwort gilt, das alte nicht. */
    const neu = await anfrage("/api/account/anmelden", { rumpf: { email: AN.registrierung, passwort: "Abendstern im Nebel 4711" } });
    expect(neu.status, neu.roh).toBe(200);
  }, LIMIT);
});

describe("Kontowiederherstellung (Verlustfall, nur lokal eingeschaltet)", () => {
  it("Verlust gemeldet und Faktor ersetzt: Mail an die Kontoadresse, ohne Link, ohne Code", async () => {
    const F = {};
    const letzterSchritt = {};
    for (const n of ["T1", "L1", "L2"]) {
      const b = await anmelden({ zugangscode: ZUGANG[n], zweifaktorAktion: "beginnen" });
      expect(b.status, b.roh).toBe(200);
      const s = schrittZu(Date.now()); // zeit-ok: Live-TOTP gegen Serveruhr, pro Faktor monoton geführt
      const f = await anmelden({ zugangscode: ZUGANG[n], zweifaktorAktion: "bestaetigen", zweifaktor: hotp(base32Dekodieren(b.geheimnis), s) });
      expect(f.status, f.roh).toBe(200);
      F[n] = b.geheimnis;
      letzterSchritt[n] = s;
    }
    await new Promise((r) => setTimeout(r, 20));      // H1: Faktor strikt vor der Eröffnung aktiviert
    const vorher = smtp.nachrichten.length;
    const fall = await anmelden({ zugangscode: ZUGANG.T1, zweifaktorAktion: "verlust-melden" });
    expect(fall.status, fall.roh).toBe(200);
    const m = await mailAn(AN.verlust, { nach: vorher });
    gemeinsam(m, AN.verlust, { links: 0, multipart: true });
    expect(m.betreff).toBe("CENTRIC: Verlust des zweiten Faktors gemeldet");
    expect(m.text).toContain(fall.fall);
    for (const g of [F.T1, ZUGANG.T1, "otpauth"]) expect(m.text).not.toContain(g);
    /* G-3 (2026-12-03): Benachrichtigt ist der Träger erst, wenn der Server die Zustellung im Fall vermerkt hat — das
       geschieht nach der Antwort des SMTP-Servers. Darauf warten (Ablage des Kindprozesses), nicht raten. */
    await zustellungVermerkt(fall.fall);

    /* Zwei Freigaben (nächster unbenutzter Zeitschritt innerhalb ±1), dann Einlösen. */
    const frei = async (n) => {
      const s = Math.max(letzterSchritt[n] + 1, schrittZu(Date.now())); // zeit-ok: verhindert Randtakt-Sprung auf +2
      letzterSchritt[n] = s;
      return anmelden({ zugangscode: ZUGANG[n], zweifaktorAktion: "verlust-freigeben", zweifaktor: hotp(base32Dekodieren(F[n]), s),
        fall: fall.fall, verfahren: "persoenlich", personalnummer: "PN-t1" });
    };
    const a = await frei("L1");
    expect(a.status, a.roh).toBe(200);
    expect(a.traegerBenachrichtigt).toBe(true);
    const b = await frei("L2");
    expect(b.stand, b.roh).toBe("freigegeben");
    const bisher = smtp.nachrichten.length;
    const e = await anmelden({ zugangscode: ZUGANG.T1, zweifaktorAktion: "verlust-einloesen", freigabe: b.freigabe });
    expect(e.status, e.roh).toBe(200);
    const m2 = await mailAn(AN.verlust, { nach: bisher });
    gemeinsam(m2, AN.verlust, { links: 0, multipart: true });
    expect(m2.betreff).toBe("CENTRIC: Zweiter Faktor Ihres Zugangs wurde ersetzt");
    for (const g of [e.geheimnis, b.freigabe, ZUGANG.T1, "otpauth"]) expect(m2.text).not.toContain(g);
  }, LIMIT);
});

describe("Mailbestätigung und Benachrichtigung", () => {
  it("Mailbestätigung: Code an die gespeicherte Adresse, nur einmal einlösbar", async () => {
    const a = await anmelden({ zugangscode: ZUGANG.A1 });
    expect(a.token, a.roh).toBeTruthy();
    const vorher = smtp.nachrichten.length;
    const r = await anfrage("/zustellung/mailbestaetigung/anfordern", { token: a.token });
    expect(r.status, r.roh).toBe(200);
    expect(r.roh).not.toMatch(/\d{3}-?\d{3}/);          // der Code steht nie in der Antwort
    const m = await mailAn(AN.mailbest, { nach: vorher });
    gemeinsam(m, AN.mailbest, { links: 0, idempotent: true, multipart: true });
    expect(m.betreff).toMatch(/E-Mail-Adresse bestätigen/);
    const code = (/Bestätigungscode: ([A-Z0-9-]+)/.exec(m.text) || [])[1];
    expect(code, m.text).toBeTruthy();
    const ok = await anfrage("/zustellung/mailbestaetigung/bestaetigen", { token: a.token, rumpf: { code } });
    expect(ok.status, ok.roh).toBe(200);
    const nochmal = await anfrage("/zustellung/mailbestaetigung/bestaetigen", { token: a.token, rumpf: { code } });
    expect(nochmal.status, nochmal.roh).toBe(400);
    const st = await anfrage("/zustellung/mailbestaetigung", { methode: "GET", token: a.token });
    expect(st.status, st.roh).toBe(200);
    expect(st.roh).toMatch(/bestaetigt/);
  }, LIMIT);

  it("Benachrichtigung per Mail: neutraler Hinweis mit Verweis auf die Anwendung, nie der gespeicherte Text", async () => {
    const p = await anmelden({ zugangscode: ZUGANG.P1 });
    expect(p.token, p.roh).toBeTruthy();
    const vorher = smtp.nachrichten.length;
    const r = await anfrage("/zustellung/senden", { token: p.token, rumpf: { nachrichten: ["n-w5-antrag"] } });
    expect(r.status, r.roh).toBe(200);
    const m = await mailAn(AN.mitteilung, { nach: vorher });
    gemeinsam(m, AN.mitteilung, { links: 0, idempotent: true, multipart: true });
    expect(m.betreff).toBe("Antrag entschieden — Haus Nord");
    expect(m.text).toContain(`öffnen: ${APP}`);
    /* Ein zweiter Anstoß derselben Mitteilung schickt nichts mehr. */
    const bisher = smtp.nachrichten.length;
    expect((await anfrage("/zustellung/senden", { token: p.token, rumpf: { nachrichten: ["n-w5-antrag"] } })).status).toBe(200);
    await new Promise((x) => setTimeout(x, 300));
    expect(smtp.nachrichten.length).toBe(bisher);
  }, LIMIT);

  it("insgesamt: jede Mail ging an eine Plus-Adresse von info@, keine an eine fremde Adresse", () => {
    const alle = smtp.nachrichten.flatMap((n) => n.an);
    expect(alle.length).toBeGreaterThanOrEqual(7);
    for (const a of alle) expect(a).toMatch(/^info\+w5-[a-z-]+@centric-dienstplanung\.de$/);
  });
});
