#!/usr/bin/env node
/* ==========================================================================
   LÖSCHWEG-PROBE MIT WEGWERFSERVER (Betreiberauftrag 18.12.2026) — nur synthetische Daten, nur in der Isolation

     werkzeug/isoliert.sh --zeit 900 -- node werkzeug/loeschweg-demo-probe.mjs

   Spielt den Löschweg so durch, wie er in der Produktion eingeschaltet wird, gegen den echten Einstieg `node server.mjs`
   (NODE_ENV=production, Loopback, eigene Wegwerf-Ablage unter /tmp der Isolation, die es nach dem Ende nicht mehr gibt):

     1  Start mit den Schaltern der Produktion (Löschbuch an, Löschweg aus), Startprotokoll, /gesund
     2  Einschalten von CENTRIC_LOESCHWEG_KONTROLLIERT (zweiter Start), Startprotokoll, Angebot an die Leitung
     3  Sicherung (Ablage kopiert)
     4  Löschvorschau, Löschlauf je Kategorie (plan, stamm, grund), Bestätigung, Protokoll
     5  Historische Pläne: speichern, ansehen, Auskunft nach Art. 15, löschen
     6  Wiederherstellung der Ablage aus der Sicherung, Neustart: das Löschbuch wendet die Löschungen wieder an
     7  Rückweg: Löschweg aus; Auswahl wird abgewiesen, der Lauf ohne Auswahl geht wie vorher
     8  Datenschutzlauf: Standard (vorschau) löscht nichts; auf einer Kopie mit `an` zeigt sich, was er täte

   Prüft zusätzlich, dass die Kontrollräume (ein unberührter Demobetrieb, ein nicht abgelaufener Testraum) und alles
   außerhalb des Demobetriebs unverändert bleiben. Ausgabe: Zahlen und Zeilen des Startprotokolls, keine Zugangsdaten.
   Ausgang 0 = alles wie erwartet, 1 = Abweichung (Liste am Ende), 2 = Aufruf. Kein Netz, nichts außerhalb der Wegwerf-Ablage.
   ========================================================================== */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, cp, rm } from "node:fs/promises";
import { tmpdir, networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);
const PORT = 3401;
const BASIS = `http://127.0.0.1:${PORT}`;
const abweichungen = [];
const zeile = (t) => process.stdout.write(`${t}\n`);
const pruefe = (bedingung, text) => { zeile(`  ${bedingung ? "ok     " : "ABWEICHUNG"} ${text}`); if (!bedingung) abweichungen.push(text); };

/* Nur in der Isolation (werkzeug/isoliert.sh): dort gibt es nur loopback und die Dummy-Schnittstelle offline0 ohne Gegenstelle. */
const schnittstellen = Object.keys(networkInterfaces());
if (!schnittstellen.length || schnittstellen.some((n) => n !== "lo" && n !== "offline0")) {
  process.stderr.write("Nur in der Isolation starten: werkzeug/isoliert.sh --zeit 900 -- node werkzeug/loeschweg-demo-probe.mjs\n");
  process.exit(2);
}

/* ---------------------------------------------------------------- Daten */
const person = (id, rolle, mehr = {}) => ({ id, vorname: "Testperson", nachname: `N${id}`, rolle, bereich: rolle === "leitung" ? "ALLE" : "e1", status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], telefon: "0", email: `${id}@example.invalid`, ...mehr });
const betrieb = (name, tag, { fällig }) => ({ id: "m1", name, branche: "pflege", bundesland: "BE", status: "aktiv",
  einheiten: [{ id: "e1", name: "Bereich 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {}, einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [person("a1", "mitarbeiter", { personalnummer: "PN-1" }), person("l1", "leitung"), ...(fällig ? [person("a2", "mitarbeiter", { austritt: tag(-3000) })] : [])],
  abweichungen: { [`a1|${tag(20)}`]: "F", ...(fällig ? { [`a1|${tag(-1000)}`]: "F", [`a1|${tag(-900)}`]: "F" } : { [`a1|${tag(-30)}`]: "F" }) },
  erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [], nachrichten: [],
  abwesenheiten: fällig ? [{ id: "ab1", personId: "a1", von: tag(-400), bis: tag(-398), art: "krank", grund: "Synthetischer Grund" }] : [],
  aufbewahrung: {}, aenderungen: [], freigaben: {}, bestaetigungen: [], protokoll: [] });

/* ---------------------------------------------------------------- Server */
const geheim = () => randomBytes(24).toString("hex");
const ADMIN = geheim(), PFEFFER = geheim();
/** Schalter der Produktion (Stand 17./18.12.2026, ohne Betreiber- und Mailwege) — die neuen kommen je Schritt dazu. */
const PRODUKTION = { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true", CENTRIC_IMPORT_AKTIV: "true", CENTRIC_IMPORT_PLANMUSTER: "true",
  CENTRIC_SCHICHTMODELL_PFLEGE: "true", CENTRIC_PLAN_NACHTRAG: "true", CENTRIC_LOESCHBUCH: "true" };
function umgebung(daten, extra) {
  return { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG || "C.UTF-8", TZ: process.env.TZ || "Europe/Berlin",
    CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_STATIK: path.join(WURZEL, "dist"), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: `${daten}-zustand`,
    CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: PFEFFER, CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "production",
    CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus", ...extra };
}
async function starten(daten, extra) {
  const log = [];
  const kind = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env: umgebung(daten, extra), stdio: ["ignore", "pipe", "pipe"] });
  const sammeln = (d) => { for (const z of String(d).split("\n")) if (z.trim()) log.push(z.trim()); };
  kind.stdout.on("data", sammeln); kind.stderr.on("data", sammeln);
  for (let i = 0; i < 300; i++) {
    if (kind.exitCode !== null) throw new Error(`Server beendet (${kind.exitCode}): ${log.slice(-3).join(" | ").slice(0, 300)}`);
    try { if ((await fetch(`${BASIS}/gesund`)).ok) break; } catch { /* noch nicht da */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 1500));            // die Startschritte nach dem Lauschen (Löschbuch, Bücher) abwarten
  return { kind, log, stoppen: () => new Promise((r) => { if (kind.exitCode !== null) return r(); kind.once("exit", () => r()); kind.kill("SIGTERM"); setTimeout(() => kind.kill("SIGKILL"), 8000); }) };
}
let nr = 0;
async function api(token, pfad, { methode = "GET", rumpf, roh } = {}) {
  nr += 1;
  const kopf = { origin: BASIS, "x-forwarded-for": `10.88.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(rumpf !== undefined || roh ? { "content-type": roh ? "application/octet-stream" : "application/json" } : {}), ...(roh ? { "x-dateiname": "probe.xlsx" } : {}) };
  const a = await fetch(`${BASIS}${pfad}`, { method: methode, headers: kopf, ...(roh ? { body: roh } : rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}) });
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { ...d, status: a.status };
}
/** Der Betrieb aus der Antwort von GET /api/bestand. */
const betriebAus = (r) => ((r && r.bestand) || r).mandanten[0];
const startzeilen = (log) => log.filter((z) => /^(Löschbuch|Datenschutzlauf|WARNUNG Löschbuch|FEHLER Löschbuch)/.test(z)).map((z) => z.replace(/Datenschutzlauf \(.*?\): /, "$&").slice(0, 170));

/* ---------------------------------------------------------------- Ablage lesen (nur bei gestopptem Server) */
async function ablage(daten) {
  process.env.CENTRIC_DATEN = daten; process.env.CENTRIC_ZUSTAND = `${daten}-zustand`; process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await imp("server/lib/ablage.mjs");
  return getStore({ name: "centric", consistency: "strong" });
}
/** Abdruck aller Schlüssel außerhalb des Demobetriebs (Schlüssel → Hash); flüchtige Vermerke des Servers getrennt. */
async function abdruckAusserhalb(store, ausnahmeRaum) {
  const aus = {};
  const liste = (await store.list({})).blobs.map((b) => b.key).sort();
  for (const k of liste) {
    if (k.includes(ausnahmeRaum)) continue;
    const w = await store.get(k, { type: "text" }).catch(() => null);
    aus[k] = createHash("sha256").update(String(w)).digest("hex").slice(0, 16);
  }
  return aus;
}
const FLUECHTIG = /^(datenschutzlauf:letzter|aufraeumen:letzter|spurfrist|sitzungsaufraeumen|loeschbuch:|kontakt|b3|erinnerung|tagesverlauf|zaehler|sperre|lock|vermerk)/;
function unterschied(vorher, nachher) {
  const d = [];
  for (const k of new Set([...Object.keys(vorher), ...Object.keys(nachher)])) if (vorher[k] !== nachher[k]) d.push(k);
  return d;
}

/* ---------------------------------------------------------------- Ablauf */
async function main() {
  const Z = await imp("server/lib/zeiterfassung.mjs");
  const HEUTE = Z.heuteBerlin();                                       // zeit-ok: Seed relativ zum Tag der Probe (Wegwerf-Ablage)
  const tag = (n) => Z.tagePlus(HEUTE, n);
  const wurzel = await mkdtemp(path.join(tmpdir(), "centric-loeschweg-probe-"));
  const daten = path.join(wurzel, "daten");
  zeile(`Wegwerf-Ablage: ${wurzel} (Tag der Probe ${HEUTE})`);

  /* Seed: Demobetrieb mit Fälligem, unberührter Demobetrieb, nicht abgelaufener Testraum; je ein Zugang der Leitung. */
  const store0 = await ablage(daten);
  const B = await imp("server/lib/bestand.mjs");
  const G = await imp("server/lib/gestalt.mjs");
  const { sitzungAnlegen } = await imp("server/lib/sitzungen.mjs");
  const RAEUME = { "demo-a": { name: "Demo Löschlauf", faellig: true }, "demo-b": { name: "Demo Kontrolle", faellig: false }, "t-probe": { name: "Testraum Kontrolle", faellig: false } };
  const token = {};
  for (const [raum, o] of Object.entries(RAEUME)) {
    const m = betrieb(o.name, tag, { fällig: o.faellig });
    if (raum.startsWith("t-")) Object.assign(m, { status: "test", selbstAngelegt: true, laeuftAb: tag(20) });
    await B.bestandSchreiben(store0, raum, G.personenAngleichen(G.uebergabenAngleichen({ version: 9, stand: 1, mandanten: [m] })), { durch: "Probe (synthetisch)" });
    token[raum] = (await sitzungAnlegen({ bestand: raum, name: "Testperson Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 8 * 3600 * 1000)).token;
  }
  const ablageLesen = async (daten2, raum) => (await B.bestandLesenStreng(await ablage(daten2), raum)).bestand.mandanten[0];
  const hashRaum = async (daten2, raum) => createHash("sha256").update(JSON.stringify(await ablageLesen(daten2, raum))).digest("hex").slice(0, 16);

  /* 1 — Produktionsschalter, Löschweg aus. */
  zeile("\n[1] Start mit den Schaltern der Produktion (Löschbuch an, Löschweg aus)");
  let s = await starten(daten, PRODUKTION);
  for (const z of startzeilen(s.log)) zeile(`    Startprotokoll: ${z}`);
  pruefe(s.log.some((z) => /^Löschbuch: 3 Räume geprüft, 0 Löschungen/.test(z)), "Startprotokoll „Löschbuch: 3 Räume geprüft, 0 Löschungen …“");
  pruefe(!s.log.some((z) => /FEHLER Löschbuch/.test(z)), "kein „FEHLER Löschbuch“");
  const g1 = await api(null, "/gesund?detail=1");
  pruefe(g1.status === 200, `/gesund antwortet 200 (${g1.status})`);
  const lb = JSON.stringify(g1).match(/"loeschbuch"[^}]*?"stufe":"(\w+)"/);
  zeile(`    /gesund Prüfung loeschbuch: ${lb ? lb[1] : "(nicht im Detail)"}`);
  const b0 = await api(token["demo-a"], "/api/bestand");
  pruefe(b0.status === 200 && b0.loeschlaufKategorien === undefined, "Löschweg aus: die Leitung bekommt kein Angebot „je Kategorie“");
  const v0 = await api(token["demo-a"], "/api/loeschlauf", { methode: "POST", rumpf: { vorschau: true, kategorien: ["plan"] } });
  pruefe(v0.status === 422, `Auswahl ohne Schalter wird abgewiesen (${v0.status})`);
  await s.stoppen();

  /* 2 — Löschweg einschalten. */
  zeile("\n[2] Löschweg einschalten (CENTRIC_LOESCHWEG_KONTROLLIERT=true), zweiter Start");
  const NEU = { ...PRODUKTION, CENTRIC_LOESCHWEG_KONTROLLIERT: "true" };
  s = await starten(daten, NEU);
  for (const z of startzeilen(s.log)) zeile(`    Startprotokoll: ${z}`);
  pruefe(s.log.some((z) => /^Löschbuch: 3 Räume geprüft, 0 Löschungen/.test(z)), "Startprotokoll unverändert „Löschbuch: 3 Räume geprüft, 0 Löschungen …“ (zweiter Start ohne Wirkung)");
  const b1 = await api(token["demo-a"], "/api/bestand");
  pruefe(b1.loeschlaufKategorien === true, "die Leitung bekommt das Angebot „je Kategorie“");
  await s.stoppen();

  /* 3 — Sicherung (Server gestoppt). */
  const sicherung = path.join(wurzel, "sicherung");
  await cp(daten, path.join(sicherung, "daten"), { recursive: true });
  await cp(`${daten}-zustand`, path.join(sicherung, "zustand"), { recursive: true });
  zeile("\n[3] Sicherung der Ablage angelegt (vor jeder Löschung)");
  const storeB = await ablage(daten);
  const aussenVorher = await abdruckAusserhalb(storeB, "demo-a");
  const hashB = await hashRaum(daten, "demo-b"), hashT = await hashRaum(daten, "t-probe");

  /* 4 — Löschvorschau und Läufe je Kategorie. */
  zeile("\n[4] Löschvorschau, Löschlauf je Kategorie, Bestätigung, Protokoll");
  s = await starten(daten, NEU);
  const T = token["demo-a"];
  const lauf = (rumpf) => api(T, "/api/loeschlauf", { methode: "POST", rumpf });
  const alle = await lauf({ vorschau: true });
  zeile(`    Vorschau (alles): ${alle.bericht}`);
  pruefe(alle.status === 200 && alle.faellig === true && alle.ausgefuehrt === false, "Vorschau ohne Auswahl: fällig, nichts gelöscht");
  for (const [k, erwartet] of [["plan", { planSumme: 2, personen: 0, gruende: 0 }], ["stamm", { planSumme: 0, personen: 1, gruende: 0 }], ["grund", { planSumme: 0, personen: 0, gruende: 1 }]]) {
    const v = await lauf({ vorschau: true, kategorien: [k] });
    const z = v.zahlen || {};
    pruefe(v.status === 200 && z.planSumme === erwartet.planSumme && z.personen === erwartet.personen && z.gruende === erwartet.gruende, `Vorschau nur „${k}“ zählt nur diese Kategorie (${JSON.stringify({ planSumme: z.planSumme, personen: z.personen, gruende: z.gruende })})`);
  }
  /* Die Bremse „loeschlauf“ (10 Anfragen je Minute) gilt auch hier: nach den Vorschauen eine Minute Ruhe, damit die Läufe nicht gedrosselt werden. */
  await new Promise((r) => setTimeout(r, 62000));
  const wbHash = async () => {
    const st = await ablage(daten);
    const k = (await st.list({ prefix: "widerrufbuch" })).blobs.map((b) => b.key)[0];
    return createHash("sha256").update(String(k ? await st.get(k, { type: "text" }).catch(() => "") : "")).digest("hex");
  };
  const wbVorLaeufen = await wbHash();
  const bevor = await api(T, "/api/bestand");
  pruefe(Object.keys(betriebAus(bevor).abweichungen).length === 3, "nach den Vorschauen ist nichts gelöscht (3 Planzellen)");
  for (const k of ["plan", "stamm", "grund"]) {
    const v = await lauf({ vorschau: true, kategorien: [k] });
    const a = await lauf({ bestaetigt: v.kennung, kategorien: [k] });
    pruefe(a.status === 200 && a.ausgefuehrt === true && JSON.stringify(a.gewaehlt) === JSON.stringify([k]), `Löschlauf nur „${k}“ ausgeführt: ${String(a.bericht || a.fehler).slice(0, 110)}`);
    const nach = await api(T, "/api/bestand");
    const m = betriebAus(nach);
    zeile(`    danach: Planzellen ${Object.keys(m.abweichungen).length}, a2 anonym ${(m.personen.find((p) => p.id === "a2") || {}).anonym === true}, Grund ${m.abwesenheiten[0] && (m.abwesenheiten[0].grund || m.abwesenheiten[0].notiz) ? "vorhanden" : "entfernt"}`);
  }
  const fertig = await api(T, "/api/bestand");
  const mf = betriebAus(fertig);
  pruefe(Object.keys(mf.abweichungen).length === 1 && (mf.personen.find((p) => p.id === "a2") || {}).anonym === true
    && !(mf.abwesenheiten[0] && (mf.abwesenheiten[0].grund || mf.abwesenheiten[0].notiz)), "alle drei Kategorien ausgeführt: nur die künftige Planzelle bleibt, a2 anonymisiert, Grund entfernt");
  pruefe(mf.protokoll.filter((e) => String(e.text).startsWith("Löschlauf")).length === 3, "Betriebsprotokoll: drei Einträge „Löschlauf: …“ (Löschprotokoll der Ansicht)");
  pruefe((await lauf({ vorschau: true })).faellig === false, "danach ist nichts mehr fällig");
  pruefe((await wbHash()) === wbVorLaeufen, "die Löschläufe lassen das Widerrufbuch (Konten, Zugangscodes) unberührt");
  const planGeloescht = JSON.stringify({ a: mf.abweichungen, p: mf.personen.map((p) => [p.id, p.anonym === true]) });

  /* 5 — historische Pläne, Auskunft. */
  zeile("\n[5] Historische Pläne: speichern, ansehen, Auskunft, löschen");
  const { mappe } = await imp("pruefungen/import-parser-hilfen.mjs");
  const zeilen = [["Personalnummer", "Datum", "Dienst"], ["PN-1", tag(-400), "F"], ["PN-1", tag(-399), "-"], ["PN-1", tag(-398), "F"]];
  const up = await api(T, "/api/import/upload?art=planhistorie", { methode: "POST", roh: mappe({ H: zeilen }) });
  pruefe(up.status === 200 || up.status === 201, `Import-Upload (${up.status})`);
  const an = await api(T, "/api/import/analyse", { methode: "POST", rumpf: { vorgang: up.vorgang } });
  pruefe(an.status === 200, `Analyse (${an.status})`);
  const sp = await api(T, "/api/planhistorie", { methode: "POST", rumpf: { aktion: "speichern", vorgang: up.vorgang, von: tag(-420), bis: tag(-380) } });
  pruefe(sp.status === 201 && sp.zaehler && sp.zaehler.tage === 3, `Speichern (${sp.status}): ${JSON.stringify(sp.zaehler)}`);
  const li = await api(T, "/api/planhistorie");
  pruefe(li.status === 200 && li.eintraege.length === 1 && li.aufbewahrung.monate === 24 && li.aufbewahrung.automatischeLoeschung === false, "Ansicht: ein Eintrag, Prüffrist 24 Monate (vorläufig), keine automatische Löschung");
  const ausk = await api(token["demo-a"], "/api/auskunft?person=a1");
  pruefe(ausk.status === 200 && Array.isArray(ausk.historischeDienstplaene) && ausk.historischeDienstplaene.length === 1, `Auskunft nach Art. 15 enthält die historischen Pläne (${ausk.status})`);
  const lo = await api(T, "/api/planhistorie", { methode: "POST", rumpf: { aktion: "loeschen", id: li.eintraege[0].id } });
  pruefe(lo.status === 200 && lo.entfernt === 3, `Löschen des Eintrags (${lo.entfernt} Tage)`);
  const sp2 = await api(T, "/api/planhistorie", { methode: "POST", rumpf: { aktion: "speichern", vorgang: up.vorgang, von: tag(-420), bis: tag(-380) } });
  pruefe(sp2.status === 201, "erneutes Speichern nach dem Löschen (für die Wiederherstellungsprobe)");
  await s.stoppen();

  /* 6 — Wiederherstellung. */
  zeile("\n[6] Wiederherstellung der Ablage (daten/) aus der Sicherung; Zustand (Löschbuch) bleibt");
  await rm(daten, { recursive: true, force: true });
  await cp(path.join(sicherung, "daten"), daten, { recursive: true });
  s = await starten(daten, NEU);
  for (const z of startzeilen(s.log)) zeile(`    Startprotokoll: ${z}`);
  pruefe(s.log.some((z) => /^Löschbuch: 3 Räume geprüft, [1-9]\d* Löschungen nach Wiederherstellung angewandt/.test(z)), "Startprotokoll: Löschbuch wendet die Löschungen nach der Wiederherstellung an");
  pruefe(!s.log.some((z) => /FEHLER Löschbuch/.test(z)), "kein „FEHLER Löschbuch“");
  const wie = betriebAus(await api(T, "/api/bestand"));
  pruefe(JSON.stringify({ a: wie.abweichungen, p: wie.personen.map((p) => [p.id, p.anonym === true]) }) === planGeloescht, "nach der Wiederherstellung steht der Stand wie nach den Löschläufen (nichts kommt zurück)");
  const gW = await api(null, "/gesund?detail=1");
  pruefe(gW.status === 200, `/gesund nach der Wiederherstellung (${gW.status})`);
  await s.stoppen();

  /* 7 — Rückweg: Löschweg aus (Löschbuch bleibt an). */
  zeile("\n[7] Rückweg: CENTRIC_LOESCHWEG_KONTROLLIERT entfernen, Neustart");
  s = await starten(daten, PRODUKTION);
  for (const z of startzeilen(s.log)) zeile(`    Startprotokoll: ${z}`);
  pruefe(!s.log.some((z) => /FEHLER Löschbuch/.test(z)), "kein „FEHLER Löschbuch“ (Buch mit Sperrmengen bleibt lesbar)");
  pruefe((await api(T, "/api/bestand")).loeschlaufKategorien === undefined, "Angebot „je Kategorie“ verschwindet");
  pruefe((await api(T, "/api/loeschlauf", { methode: "POST", rumpf: { vorschau: true, kategorien: ["plan"] } })).status === 422, "Auswahl wird wieder abgewiesen");
  pruefe((await api(T, "/api/loeschlauf", { methode: "POST", rumpf: { vorschau: true } })).status === 200, "Löschlauf ohne Auswahl geht wie vorher");
  await s.stoppen();

  /* 8 — Kontrollräume und alles außerhalb unverändert. */
  zeile("\n[8] Kontrollräume und Bestand außerhalb des Demobetriebs");
  const nachB = await hashRaum(daten, "demo-b"), nachT = await hashRaum(daten, "t-probe");
  pruefe(nachB === hashB, "Kontrollraum demo-b unverändert");
  pruefe(nachT === hashT, "nicht abgelaufener Testraum t-probe unverändert (und noch vorhanden)");
  const storeN = await ablage(daten);
  const aussenNachher = await abdruckAusserhalb(storeN, "demo-a");
  /* Das Widerrufbuch schreiben die Anmeldungen nach den Neustarts; dass die Löschläufe es nicht berühren, prüft Schritt [4]. */
  const geaendert = unterschied(aussenVorher, aussenNachher).filter((k) => !FLUECHTIG.test(k) && !k.startsWith("widerrufbuch"));
  pruefe(geaendert.length === 0, `Schlüssel außerhalb des Demobetriebs unverändert${geaendert.length ? ` (geändert: ${geaendert.map((k) => k.split(":")[0]).join(", ")})` : ""}`);
  /* 9 — Datenschutzlauf: Standard vorschau löscht nichts; `an` auf einer Kopie der Sicherung zeigt die Wirkung. */
  zeile("\n[9] Datenschutzlauf (täglich, 60 s nach dem Start): Standard „vorschau“ auf der Sicherung");
  const kopie = path.join(wurzel, "kopie");
  await cp(path.join(sicherung, "daten"), kopie, { recursive: true });
  await cp(path.join(sicherung, "zustand"), `${kopie}-zustand`, { recursive: true });
  const hashA0 = await hashRaum(kopie, "demo-a");
  s = await starten(kopie, NEU);                                          // CENTRIC_DATENSCHUTZLAUF nicht gesetzt: Vorgabe vorschau
  for (let i = 0; i < 90 && !s.log.some((z) => /^Datenschutzlauf \(/.test(z)); i++) await new Promise((r) => setTimeout(r, 1000));
  const dl = s.log.find((z) => /^Datenschutzlauf \(/.test(z)) || "";
  zeile(`    Startprotokoll: ${dl.slice(0, 200)}`);
  pruefe(/^Datenschutzlauf \(vorschau\)/.test(dl), "ohne Einstellung läuft der Datenschutzlauf im Modus vorschau");
  await s.stoppen();
  pruefe(await hashRaum(kopie, "demo-a") === hashA0, "Modus vorschau: der Demobetrieb ist unverändert");
  zeile("    Zum Vergleich: dieselbe Kopie mit CENTRIC_DATENSCHUTZLAUF=an (nur hier, nie in der Produktion ohne Entscheidung)");
  s = await starten(kopie, { ...NEU, CENTRIC_DATENSCHUTZLAUF: "an" });
  for (let i = 0; i < 90 && !s.log.some((z) => /^Datenschutzlauf \(an\)/.test(z)); i++) await new Promise((r) => setTimeout(r, 1000));
  const da = s.log.find((z) => /^Datenschutzlauf \(an\)/.test(z)) || "";
  zeile(`    Startprotokoll: ${da.slice(0, 200)}`);
  await s.stoppen();
  pruefe(/^Datenschutzlauf \(an\): 3 Räume, 1 Betriebe bereinigt/.test(da), "Modus an: genau ein Betrieb (der Demobetrieb mit Fälligem) wird bereinigt");
  pruefe(await hashRaum(kopie, "demo-b") === hashB && await hashRaum(kopie, "t-probe") === hashT, "Modus an: Kontrollräume demo-b und t-probe unverändert (nichts fällig)");
  const ma = await ablageLesen(kopie, "demo-a");
  pruefe(Object.keys(ma.abweichungen).length === 1 && (ma.personen.find((p) => p.id === "a2") || {}).anonym === true, "Modus an: dieselbe Wirkung wie die drei Löschläufe der Leitung");

  await rm(wurzel, { recursive: true, force: true });
  zeile(`\n${abweichungen.length ? `ABWEICHUNGEN (${abweichungen.length}):\n- ${abweichungen.join("\n- ")}` : "Alles wie erwartet."}`);
  process.exit(abweichungen.length ? 1 : 0);
}
main().catch((x) => { process.stderr.write(`Probe abgebrochen: ${String(x && x.stack ? x.stack : x).slice(0, 600)}\n`); process.exit(1); });
