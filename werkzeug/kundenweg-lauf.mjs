#!/usr/bin/env node
/* Manueller Kundeneinrichtungsweg gegen einen Wegwerfserver (Loopback, eigene Daten, lokale Mail-Attrappe):
     Betreiber (Verwaltungsschlüssel) → Betrieb anlegen → Erstanmeldecode der Leitung → erste Anmeldung → Beschäftigte anlegen →
     Einzeleinladung → Einlösen → Stapeleinladung (Mail) → Registrierung/Passwort/Rücksetzen (Demo-Stand).
   Nur unter werkzeug/isoliert.sh:  werkzeug/isoliert.sh --zeit 300 -- node werkzeug/kundenweg-lauf.mjs
   Gibt je Schritt ok/FEHLER aus, nie einen Code, ein Token oder ein Passwort. Exitcode 0 nur, wenn alles gelang. */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { postfachStarten, mailsAn, tokenAusMail } from "../e2e/registrierung-postfach.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { DEMO_STAND, DEMO_RECHTSTEXTE_PFLICHT } from "../server/lib/einwilligung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (process.env.NODE_ENV === "production") { console.error("Nicht unter NODE_ENV=production."); process.exit(2); }
const PORT = Number(process.env.E2E_PORT || 3347);
const BASIS = `http://127.0.0.1:${PORT}`;
const ADMIN = "lauf-admin-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
const PW = "lange wortfolge fuer den lauf";
let xff = 0;
let fehler = 0;
const schritt = (name, ok, info = "") => { if (!ok) fehler++; console.log(`${ok ? "ok    " : "FEHLER"} ${name}${info ? " — " + info : ""}`); return ok; };

const j = async (p, body, { token, methode, kopf } = {}) => {
  const a = await fetch(BASIS + p, { method: methode || (body ? "POST" : "GET"),
    headers: { "content-type": "application/json", origin: BASIS, "x-forwarded-for": `10.77.${(xff >> 8) & 255}.${++xff & 255}`,
      ...(token ? { authorization: "Bearer " + token } : {}), ...(kopf || {}) },
    body: body ? JSON.stringify(body) : undefined });
  const t = await a.text();
  let d = {}; try { d = JSON.parse(t); } catch { /* kein JSON */ }
  return { s: a.status, d, h: a.headers };
};
/* Zweiter Faktor (CENTRIC_LAUF_ROLLENPFLICHT=1): jeder Zeitschritt wird nur einmal angenommen, also vor jedem Gebrauch auf den nächsten warten. */
let geheimnis = null, letzterSchritt = -1;
const faktorCode = async () => {
  while (schrittZu(Date.now()) <= letzterSchritt) await new Promise((r) => setTimeout(r, 1000));
  letzterSchritt = schrittZu(Date.now());
  return hotp(base32Dekodieren(geheimnis.replace(/\s+/g, "")), letzterSchritt);
};
const grund = (r) => `HTTP ${r.s} ${String(r.d.text || r.d.fehler || r.d.grund || "").slice(0, 160)}`;

const p = await postfachStarten();
const daten = await mkdtemp(path.join(tmpdir(), "kundenweg-"));
const srv = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: "ignore", env: { ...process.env,
  CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: daten + "-zustand", CENTRIC_ABLAGE: "dateien",
  CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: "lauf-pfeffer-" + Math.random().toString(36).slice(2), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
  NODE_ENV: "development", CENTRIC_BASIS: BASIS, CENTRIC_STATIK: path.join(WURZEL, "dist"),
  CENTRIC_EINLADUNG_STAPEL: "true", ...(process.env.CENTRIC_LAUF_ROLLENPFLICHT === "1" ? { CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" } : {}), CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_DEMO_REGISTRIERUNG: "true",
  CENTRIC_MAILBESTAETIGUNG: process.env.CENTRIC_LAUF_MAILBESTAETIGUNG || "aus", CENTRIC_TESTRAUM_MAIL: "ja", CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost",
  CENTRIC_SMTP_PORT: String(p.port), CENTRIC_SMTP_SICHER: "tls", CENTRIC_SMTP_ABSENDER: "CENTRIC <info@centric-dienstplanung.de>",
  CENTRIC_SMTP_BENUTZER: "info@centric-dienstplanung.de", CENTRIC_SMTP_PASSWORT: "nur-lokal", NODE_EXTRA_CA_CERTS: p.cert, RESEND_API_KEY: "" } });
const ende = async () => { srv.kill(); p.schliessen(); await rm(daten, { recursive: true, force: true }).catch(() => {}); };

try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASIS + "/gesund")).ok) break; } catch { /* noch nicht */ } await new Promise((r) => setTimeout(r, 200)); }

  /* ---- Betreiber ---- */
  const bz = await j("/einrichten", { verwaltung: ADMIN, name: "Betreiber", bestand: "zentrale", rolle: "betreiber", person: null, betrieb: 0 });
  if (!schritt("1 Betreiberzugang mit Verwaltungsschlüssel (POST /einrichten)", !!bz.d.zugangscode, grund(bz))) throw new Error("Abbruch");
  const bt = (await j("/api/anmelden", { zugangscode: bz.d.zugangscode })).d.token;
  if (!schritt("2 Betreiber-Anmeldung", !!bt)) throw new Error("Abbruch");

  /* ---- Betrieb anlegen (wie Betreiberkonsole > Neuer Mandant) ---- */
  const ba = await j("/api/bestand-anlegen", { neu: true, vorlage: "leer", name: "Prüfhaus Pflege", branche: "pflege", vorgang: "a".repeat(32) }, { token: bt });
  if (!schritt("3 Betrieb anlegen (POST /api/bestand-anlegen, Vorlage leer)", ba.d.ok === true && !!ba.d.bestand, grund(ba))) throw new Error("Abbruch");
  const raum = ba.d.bestand;
  const zg = await j("/api/zugaenge", { bestand: raum, eintraege: [{ rolle: "leitung", personId: null, name: "Prüfhaus Pflege" }], vorgang: "b".repeat(32) }, { token: bt });
  if (!schritt("4 Erstanmeldecode der Leitung (POST /api/zugaenge)", Array.isArray(zg.d.zugaenge) && zg.d.zugaenge.length === 1, grund(zg))) throw new Error("Abbruch");
  const codeLeitung = zg.d.zugaenge[0].code;

  /* ---- Leitung ---- */
  const ROLLENPFLICHT = process.env.CENTRIC_LAUF_ROLLENPFLICHT === "1";
  let la;
  if (ROLLENPFLICHT) {
    const be = await j("/api/anmelden", { zugangscode: codeLeitung, zweifaktorAktion: "beginnen" });
    geheimnis = be.d.geheimnis || be.d.secret || be.d.schluessel || null;
    schritt("5a Zweiter Faktor beginnen (zweifaktorAktion beginnen)", !!geheimnis, grund(be) + " keys=" + Object.keys(be.d).join(","));
    if (!geheimnis) throw new Error("Abbruch");
    const bs = await j("/api/anmelden", { zugangscode: codeLeitung, zweifaktorAktion: "bestaetigen", zweifaktor: await faktorCode() });
    schritt("5b Zweiter Faktor bestätigen", bs.s === 200, grund(bs) + " keys=" + Object.keys(bs.d).join(","));
    la = await j("/api/anmelden", { zugangscode: codeLeitung, zweifaktor: await faktorCode() });
  } else la = await j("/api/anmelden", { zugangscode: codeLeitung });
  if (!schritt("5 Erste Anmeldung der Leitung mit Zugangscode", !!la.d.token, grund(la) + " keys=" + Object.keys(la.d).join(","))) throw new Error("Abbruch");
  const lt = la.d.token;
  const lesen = async () => { const r = await j("/api/bestand", null, { token: lt }); return { b: r.d.bestand, etag: r.d.etag, s: r.s }; };
  let { b, etag } = await lesen();
  schritt("6 Bestand der Leitung lesbar", !!b && Array.isArray(b.mandanten) && b.mandanten[0].personen.length >= 1, `etag ${etag ? "da" : "fehlt"}`);

  /* Beschäftigte anlegen (die Maske „Team > Personal“ schreibt über PUT /api/bestand) */
  const mm = b.mandanten[0];
  const vorlage = { ...mm.personen.find((x) => x.rolle === "leitung"), rolle: "mitarbeiter", funktion: "Beschäftigte", imSchichtdienst: true, bereich: (mm.einheiten[0] || {}).id };
  const neue = ["Erika", "Hans", "Lena"].map((v, i) => ({ ...JSON.parse(JSON.stringify(vorlage)), id: `p-lauf-${i}`, vorname: v, nachname: `Beispiel${i}`,
    email: `beschaeftigte${i}@example.org`, neuerZugang: true }));
  mm.personen.push(...neue);
  const put = await j("/api/bestand", { bestand: b, etag, durch: "lauf" }, { token: lt, methode: "PUT" });
  schritt("7 Beschäftigte anlegen (PUT /api/bestand)", put.s === 200, grund(put));
  ({ b, etag } = await lesen());

  /* ---- Einzeleinladung ---- */
  const ei = await j("/api/einladung", { personId: neue[0].id, rolle: "mitarbeiter", bestaetigung: ROLLENPFLICHT ? { zweifaktor: await faktorCode() } : { zugangscode: codeLeitung } }, { token: lt });
  schritt("8 Einzeleinladung (POST /api/einladung)", ei.s === 200 && !!ei.d.einladung, grund(ei));
  if (ei.d.einladung) {
    const an = await j("/api/einladung/annehmen", { einladung: ei.d.einladung });
    schritt("9 Einladung einlösen → Zugangscode für die Person", an.s === 200 && !!an.d.zugangscode, grund(an));
    const ma = an.d.zugangscode ? await j("/api/anmelden", { zugangscode: an.d.zugangscode }) : { d: {} };
    schritt("10 Anmeldung der Beschäftigten", !!ma.d.token, grund(ma));
    /* Verlust des Zugangscodes: neue Einladung, wenn die Person schon einen Zugang hat, erst den alten sperren. */
    const erneut = await j("/api/einladung", { personId: neue[0].id, rolle: "mitarbeiter", bestaetigung: ROLLENPFLICHT ? { zweifaktor: await faktorCode() } : { zugangscode: codeLeitung } }, { token: lt });
    schritt("10b Zweite Einladung für Person mit Zugang wird abgewiesen", erneut.s >= 400, grund(erneut));
    const sp = an.d.zugangscode ? await j("/api/zugang-sperren", { code: an.d.zugangscode }, { token: lt }) : { s: 0, d: {} };
    schritt("10c Leitung sperrt den verlorenen Zugangscode (POST /api/zugang-sperren)", sp.s === 200, grund(sp));
    const ne = await j("/api/einladung", { personId: neue[0].id, rolle: "mitarbeiter", bestaetigung: ROLLENPFLICHT ? { zweifaktor: await faktorCode() } : { zugangscode: codeLeitung } }, { token: lt });
    schritt("10d Neue Einladung nach Sperre", ne.s === 200 && !!ne.d.einladung, grund(ne));
    const zw = await j("/api/einladung/annehmen", { einladung: ei.d.einladung });
    schritt("11 Einladung ist einmalig (zweites Einlösen abgewiesen)", zw.s >= 400, `HTTP ${zw.s}`);
  }

  /* ---- Stapeleinladung ---- */
  const vor = await j("/api/einladung/stapel", { aktion: "vorschau" }, { token: lt });
  schritt("12 Stapel: Vorschau", vor.s === 200 && Array.isArray(vor.d.personen), grund(vor));
  const st = await j("/api/einladung/stapel", { aktion: "start", personIds: [neue[1].id, neue[2].id], bestaetigung: ROLLENPFLICHT ? { zweifaktor: await faktorCode() } : { zugangscode: codeLeitung } }, { token: lt });
  schritt("13 Stapel: Start", st.s === 200 && st.d.ok === true, grund(st));
  let stand = null;
  for (let i = 0; i < 60; i++) {
    stand = (await j("/api/einladung/stapel", { aktion: "status" }, { token: lt })).d.stapel;
    if (stand && ["fertig", "beendet", "abgeschlossen"].includes(stand.status)) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  /* Der Link geht nur an eine von der Person selbst bestätigte Adresse (Person ohne Zugang kann das noch nicht): erwartet wird
     „Fehler adresse-unbestaetigt“ und KEINE Mail. */
  const gruende = (stand && stand.posten || stand && stand.fehler || []).map((x) => x.grund);
  schritt("14 Stapel: Abschluss, unbestätigte Adressen werden nicht beschickt", !!stand && /fertig|beendet|abgeschlossen/.test(stand.status)
    && gruende.length === 2 && gruende.every((g) => g === "adresse-unbestaetigt"), stand ? `Status ${stand.status} ${JSON.stringify(stand.zaehler || {})} ${gruende.join(",")}` : "kein Stand");
  for (const x of neue.slice(1)) {
    const mail = (await mailsAn(p.postfach, x.email).catch(() => [])).length;
    schritt(`15 Stapel: keine Mail an unbestätigte Adresse ${x.email}`, mail === 0, `${mail} Mail(s)`);
  }

  /* ---- Selbstregistrierung (Demo-Stand), Passwort, Rücksetzen ---- */
  const adr = "kunde-lauf@example.org";
  const ang = await j("/api/registrierung/angebot");
  schritt("16b Angebot: Demo-Stand, Mailweg, Zeitmarke", ang.d.demo === true && ang.d.mailweg === true && !!ang.d.marke, `HTTP ${ang.s} demo=${ang.d.demo} mailweg=${ang.d.mailweg}`);
  await new Promise((r) => setTimeout(r, 4000));
  const reg = await j("/api/registrierung", { marke: ang.d.marke, email: adr, vorname: "Jörg", nachname: "Weiß", betriebsname: "Lauf GmbH",
    einwilligung: { stand: DEMO_STAND, texte: [...DEMO_RECHTSTEXTE_PFLICHT] } });
  schritt("17 Registrierung (Demo-Stand)", reg.s === 200, grund(reg));
  const vt = await tokenAusMail(p.postfach, adr, "/verifizieren").catch(() => null);
  schritt("18 Bestätigungsmail mit Link", !!vt);
  if (vt) {
    const ve = await j("/api/registrierung/verifizieren", { token: vt });
    schritt("18b Link einlösen (Adresse bestätigt)", ve.s === 200 && !!ve.d.fortsetzung, grund(ve));
    const pw = await j("/api/registrierung/passwort", { fortsetzung: ve.d.fortsetzung, passwort: PW });
    schritt("19 Adresse bestätigen und Passwort setzen", pw.s === 200, grund(pw));
    const an = await j("/api/account/anmelden", { email: adr, passwort: PW });
    schritt("20 Konto-Anmeldung mit E-Mail und Passwort", an.s === 200 && !!an.d, grund(an));
    const pv = await j("/api/account/passwort-vergessen", { email: adr });
    schritt("21 Passwort vergessen", pv.s === 200, grund(pv));
    const rt = await tokenAusMail(p.postfach, adr, "/zuruecksetzen", 2).catch(() => null);
    const alle = await mailsAn(p.postfach, adr);
    schritt("22 Rücksetzmail mit Link", !!rt, `${alle.length} Mail(s) an die Adresse: ${alle.map((x) => /^Subject: (.*)$/m.exec(x)?.[1] || "?").join(" | ").slice(0, 150)}`);
    if (rt) {
      const neu = PW + " neu";
      const zr = await j("/api/account/passwort-zuruecksetzen", { token: rt, passwort: neu });
      schritt("23 Passwort zurücksetzen", zr.s === 200, grund(zr));
      const a2 = await j("/api/account/anmelden", { email: adr, passwort: neu });
      schritt("24 Anmeldung mit neuem Passwort", a2.s === 200, grund(a2));
      const a3 = await j("/api/account/anmelden", { email: adr, passwort: PW });
      schritt("25 altes Passwort abgewiesen", a3.s >= 400, `HTTP ${a3.s}`);
    }
  }
} catch (e) {
  if (e.message !== "Abbruch") schritt("Unerwartet", false, String(e && e.message).slice(0, 200));
} finally {
  await ende();
}
console.log(fehler ? `${fehler} Fehler` : "alles ok");
process.exit(fehler ? 1 : 0);
