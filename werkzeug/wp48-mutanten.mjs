#!/usr/bin/env node
/* ==========================================================================
   WP-48.1/48.2 MUTANTEN — jede eingebaute Schwäche muss eine Prüfung rot machen

   Baut je Mutant eine gezielte Schwäche in den Quelltext ein (Textersetzung,
   jede Suchstelle muss genau einmal vorkommen), lässt die zuständigen
   Prüfdateien laufen und stellt den Originaltext danach in jedem Fall wieder
   her (auch bei Fehler oder Strg-C). Ein Mutant ist „getötet", wenn der
   Prüflauf fehlschlägt; „überlebt" ist ein Befund.

   Aufruf:
     node werkzeug/wp48-mutanten.mjs                 # alle
     node werkzeug/wp48-mutanten.mjs --nur K3,K9     # einzelne
     node werkzeug/wp48-mutanten.mjs --liste         # nur auflisten
     node werkzeug/wp48-mutanten.mjs --pruefen       # nur prüfen, ob jede Ersetzung passt

   Rückgabe: 0 = alle getötet, 1 = mindestens einer überlebt, 2 = Aufruf- oder
   Ersetzungsfehler (Suchstelle nicht genau einmal gefunden).

   Läuft lokal einzeln (schwache Maschinen: ein Prüflauf nach dem anderen,
   --bail=1, großzügige Zeitgrenzen). Schreibt nur in die genannten
   Quelldateien und stellt sie wieder her; vor dem Start und am Ende wird
   geprüft, dass der Text wieder dem Original entspricht.
   ========================================================================== */

import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KERN = ["pruefungen/wp48-speicherkern.test.js"];
const VC_AUSWAHL = ["pruefungen/varc-c1-auswahl.test.js"];
const VC_KETTE = ["pruefungen/varc-c2-kette.test.js"];
const VC_PARITAET = ["pruefungen/varc-c5-paritaet.test.js"];
const VC_WAHL = "server/lib/teilweg-auswahl.mjs";
const RUNDWEG = ["pruefungen/wp48-rundweg.test.js"];
const TEILWEG = ["pruefungen/wp48-teilweg.test.js"];
const ABSCHLUSS = ["pruefungen/wp48-7-abschluss-segmentweise.test.js"];
const AKTIV = ["pruefungen/wp48-9-aktiver-weg.test.js"];
const KONFLIKT_MODELL = ["pruefungen/wp48-konflikt-differenziert.test.js"];
const KONFLIKT_ECHT = ["pruefungen/wp48-konflikt-differenziert-echt.test.js"];
const ANZEIGE = ["pruefungen/anzeige-einstellungen-sicht.test.js"];
const MATRIX_ZEILEN = ["pruefungen/rechtematrix-zeilen.test.js"];
const WIRKUNG = ["pruefungen/persoenliche-wirkung.test.js"];
const LESECACHE_W139 = ["pruefungen/w139-abschluss-haeppchen.test.js", "-t", "Lesecache in Häppchen"];

/** @type {Array<{id: string, was: string, datei: string, ersetzungen: Array<[string, string]>, pruefungen: string[]}>} */
export const MUTANTEN = [
  /* --- Hash-Vermerk (48.2) --- */
  { id: "K1", was: "Abdruck einer Scherbe ohne Hash (Volltext wie vor 48.2)", datei: "server/lib/scherben.mjs",
    ersetzungen: [["return praefix(abdruckText(scherbe));", "return abdruckText(scherbe);"]], pruefungen: KERN },
  { id: "K2", was: "Abdruck des Kerns ohne Hash", datei: "server/lib/scherben.mjs",
    ersetzungen: [["return praefix(JSON.stringify(kern) ?? \"undefined\");", "return JSON.stringify(kern) ?? \"undefined\";"]], pruefungen: KERN },
  { id: "K3", was: "alte Text-Vermerke nicht übersetzt", datei: "server/lib/scherben.mjs",
    ersetzungen: [["wert.startsWith(\"{\")) return praefix(wert);", "wert.startsWith(\"{\")) return wert;"]], pruefungen: KERN },
  { id: "K4", was: "unklarer Vermerkeintrag übergangen statt Vermerk verworfen (fail-open)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["    if (n === null) return null;\n    aus[id] = n;", "    if (n === null) continue;\n    aus[id] = n;"]], pruefungen: KERN },
  { id: "K5", was: "Vermerk-Aufräumen nach einem Sprung fehlt", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  if (aufraeumenVoll) {", "  if (false) {"]], pruefungen: KERN },
  /* --- Lesecache (48.2) --- */
  { id: "K6", was: "Lesecache über die Sperre hinaus (ein Gedächtnis für alle Sperren)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  const kontext = sperrKontext(raum);\n  if (!kontext || !store", "  const kontext = LESECACHE;\n  if (!kontext || !store"]], pruefungen: KERN },
  { id: "K7", was: "Lesecache ohne Prüfung der Platte (Marke)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["if (vorher && marke !== null && vorher.marke === marke)", "if (vorher)"]], pruefungen: KERN },
  { id: "K8", was: "Lesecache über das eigene Schreiben hinaus (kein Leeren, keine Prüfung)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["if (vorher && marke !== null && vorher.marke === marke)", "if (vorher)"],
      ["function lesecacheLeeren(raum) {\n  const k = sperrKontext(raum);", "function lesecacheLeeren(raum) {\n  const k = null && sperrKontext(raum);"]], pruefungen: KERN },
  { id: "K9", was: "Lesecache gibt das gemerkte Objekt selbst heraus (keine Kopie)", datei: "server/lib/bestand.mjs",
    /* W139: Die Kopien laufen in Häppchen (tiefKopieSchritte); der Mutant gibt das Objekt selbst weiter bzw. merkt es. */
    ersetzungen: [["const wert = await inHaeppchen(tiefKopieSchritte(erg));", "const wert = erg;"],
      ["const wert = await inHaeppchen(tiefKopieSchritte(vorher.wert));", "const wert = vorher.wert;"]], pruefungen: KERN },
  /* W142 (Opus zu W139): die Nachprüfungen nach der Kopie in Häppchen. */
  { id: "K9a", was: "Treffer ohne Nachprüfung nach der Kopie (gilt(vorher) und Marke entfernt)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["if (gilt(vorher) && marke === await markeJetzt()) return wert;", "return wert;"]], pruefungen: LESECACHE_W139 },
  { id: "K9b", was: "Vorratskopie ohne Nachprüfung vor jeAblage.set gemerkt", datei: "server/lib/bestand.mjs",
    ersetzungen: [["if (gilt(undefined) && marke === await markeJetzt()) jeAblage.set(store, { marke, wert });", "jeAblage.set(store, { marke, wert });"]], pruefungen: LESECACHE_W139 },
  { id: "K10m", was: "W142: Segmentschreiber ohne compare-and-set, gemessen am Teil-PUT mitten im Abschluss (Stufe b)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  if (String(erwarteterStand) !== String(stand)) return { ok: false, grund: \"konflikt\"", "  if (false) return { ok: false, grund: \"konflikt\""]],
    pruefungen: ["pruefungen/w139-abschluss-haeppchen.test.js", "-t", "W142"] },
  { id: "ST1", was: "W142: Konflikt auf dem Segmentweg des Stempels immer als echter Konflikt (fremder Monat zählt als Versuch)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (!frisch || !isDeepStrictEqual(frisch.bestand.mandanten, bestand.mandanten)) return e;", "return e;"]],
    pruefungen: ["pruefungen/w142-stempeln-schalter-an.test.js"] },
  { id: "ST2", was: "W142: mildes Lesen übergeht eine unlesbare Scherbe ohne Zählung (/gesund bleibt still)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["      ereignis(\"unlesbar\");\n      return ersatz;", "      return ersatz;"]], pruefungen: ["pruefungen/lesefehler.test.js"] },
  /* --- Segmentschreiber (48.2) --- */
  { id: "K10", was: "Segmentschreiber ohne compare-and-set", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  if (String(erwarteterStand) !== String(stand)) return { ok: false, grund: \"konflikt\"", "  if (false) return { ok: false, grund: \"konflikt\""]], pruefungen: KERN },
  { id: "K11", was: "Segmentschreiber ignoriert die Epoche", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  if (erwarteteEpoche !== epoche)\n", "  if (false)\n"]], pruefungen: KERN },
  { id: "K12", was: "Schlüssel eines fremden Monats in einer Scherbe zugelassen", datei: "server/lib/bestand.mjs",
    ersetzungen: [[
      "        if (p < 0 || k.length < p + 8\n"
      + "          || k.charCodeAt(p + 1) !== m0 || k.charCodeAt(p + 2) !== m1\n"
      + "          || k.charCodeAt(p + 3) !== m2 || k.charCodeAt(p + 4) !== m3\n"
      + "          || k.charCodeAt(p + 5) !== 45 || k.charCodeAt(p + 6) !== m5\n"
      + "          || k.charCodeAt(p + 7) !== m6)\n"
      + "          throw teileFehler(\"Schlüssel außerhalb des Monats\");",
      "        if (monatVon(k) === null)\n"
      + "          throw teileFehler(\"Schlüssel außerhalb des Monats\");",
    ]], pruefungen: KERN },
  { id: "K13", was: "Kern mit Monatsdaten zugelassen", datei: "server/lib/bestand.mjs",
    ersetzungen: [["if (kernHatDatierteSchluessel(k)) throw", "if (false) throw"]], pruefungen: KERN },
  { id: "K14", was: "unbekanntes Feld in einer Scherbe zugelassen (z. B. Freeze/Protokoll)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["Object.keys(s.felder).some((f) => !MONATSFELDER.includes(f))", "false"]], pruefungen: KERN },
  { id: "K15", was: "Segmentschreiber ohne Journal (Schritte direkt)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  await festschreiben(store, raum, schritte, neuerStand, zeit, false, kernJson !== undefined ? [kernJson] : null);\n  await einschraenkungenFesthalten(store, raum, kernRoh.data, kernNeu);\n  return { ok: true, stand: String(neuerStand), geschrieben, epoche };",
      "  await schritteAusfuehren(store, schritte);\n  await einschraenkungenFesthalten(store, raum, kernRoh.data, kernNeu);\n  return { ok: true, stand: String(neuerStand), geschrieben, epoche };"]], pruefungen: KERN },
  { id: "K16", was: "unberührte Abdrücke nicht aus dem Vermerk übernommen", datei: "server/lib/bestand.mjs",
    ersetzungen: [["const abdNeu = { ...abd, kern: kernAbd };",
      "const abdNeu = { kern: kernAbd };"]], pruefungen: KERN },
  { id: "K17", was: "leere Scherbe wird geschrieben statt entfernt", datei: "server/lib/bestand.mjs",
    ersetzungen: [["    if (leer) {\n      if (!(id in abd)) continue;", "    if (false) {\n      if (!(id in abd)) continue;"]], pruefungen: KERN },
  { id: "K18", was: "unklarer Stand der Platte (kein Vermerk) trotzdem geschrieben", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  if (!abd) return unbestimmt;", "  if (false) return unbestimmt;"]], pruefungen: KERN },
  /* --- Epoche (48.2) --- */
  { id: "K19", was: "Wiederherstellen ohne neue Epoche", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["erwarteterStand: jetztGelesen.stand, neueEpoche: true,", "erwarteterStand: jetztGelesen.stand, neueEpoche: false,"]], pruefungen: KERN },
  { id: "K20", was: "Epoche wird nicht übernommen (bei jedem Schreiben neu)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["    ? epocheKern : neueEpoche();", "    ? neueEpoche() : neueEpoche();"]], pruefungen: KERN },
  { id: "K21", was: "Wiederanlauf ohne neue Epoche", datei: "server/lib/bestand.mjs",
    ersetzungen: [["    epoche = neueEpoche();\n    wiederanlauf = true;", "    wiederanlauf = true;"]], pruefungen: KERN },
  { id: "K22", was: "Epoche nur im Kern, nicht im Zeiger", datei: "server/lib/bestand.mjs",
    ersetzungen: [["wert: { nr: neuerStand, zeit, epoche } });\n\n  const vorKernPasst = !!(opt.vorKern && opt.vorKern.kern === zerlegt.kern && opt.vorKern.json !== undefined);\n  if (vorKernPasst) VOR_ETAGS.set(schritte, [`\"${opt.vorKern.abd}\"`]);\n  schreiberMerken(raum, neuerStand, zeit);\n  await festschreiben(store, raum, schritte, neuerStand, zeit, opt.aufraeumenVoll, vorKernPasst ? [opt.vorKern.json] : null);",
      "wert: { nr: neuerStand, zeit } });\n\n  const vorKernPasst = !!(opt.vorKern && opt.vorKern.kern === zerlegt.kern && opt.vorKern.json !== undefined);\n  if (vorKernPasst) VOR_ETAGS.set(schritte, [`\"${opt.vorKern.abd}\"`]);\n  schreiberMerken(raum, neuerStand, zeit);\n  await festschreiben(store, raum, schritte, neuerStand, zeit, opt.aufraeumenVoll, vorKernPasst ? [opt.vorKern.json] : null);"]], pruefungen: KERN },
  /* --- Integration mit WP-16 und Review-Auflagen --- */
  { id: "S1", was: "Segmentschreiber speichert die Sitzung im Kern (kein Entfernen)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["const k = ohneSitzung(teile.kern);", "const k = teile.kern;"]], pruefungen: KERN },
  { id: "S2", was: "Betriebskennung locker (Umwandlung in Text, keine Formprüfung)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["const bekannt = new Set(ids.filter(betriebIdGueltig));", "const bekannt = new Set(ids.map(String));"],
      ["!betriebIdGueltig(s.mandantId) || !bekannt.has(s.mandantId)", "!bekannt.has(String(s.mandantId))"]], pruefungen: KERN },
  { id: "S3", was: "Epoche im Segmentschreiber optional", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  if (!epocheGueltig(erwarteteEpoche))\n    return Promise.reject", "  if (false)\n    return Promise.reject"],
      ["  if (erwarteteEpoche !== epoche)\n", "  if (erwarteteEpoche && erwarteteEpoche !== epoche)\n"]], pruefungen: KERN },
  { id: "S4", was: "leeres spätes Feld (istEingefroren) im Abdrucktext", datei: "server/lib/scherben.mjs",
    ersetzungen: [
      ["if (!schluessel.length && SPAETE_FELDER.has(feld)) continue;\n    puffer +=", "puffer +="],
      ["if (!schluessel.length && SPAETE_FELDER.has(feld)) continue;\n    yield", "yield"],
    ], pruefungen: KERN },
  { id: "S5", was: "Schlüssel im Abdrucktext ohne Maskierung (M4)", datei: "server/lib/scherben.mjs",
    ersetzungen: [["  if (k.length > 0 && k.charCodeAt(0) === 126) return `~${JSON.stringify(k)}`;", "  return k;\n  if (k.length > 0 && k.charCodeAt(0) === 126) return `~${JSON.stringify(k)}`;"]], pruefungen: KERN },
  { id: "S6", was: "Text zwischen WP-16 und WP-48 (leeres spätes Feld) nicht übersetzt", datei: "server/lib/scherben.mjs",
    ersetzungen: [["wert.replace(/\\|istEingefroren:0:$/, \"\")", "wert"]], pruefungen: KERN },
  { id: "S7", was: "doppelte Betriebskennung im Kern zugelassen", datei: "server/lib/bestand.mjs",
    ersetzungen: [["if (new Set(ids).size !== ids.length) throw", "if (false) throw"]], pruefungen: KERN },
  /* --- Rundweg-Invariante (48.1): das Netz fängt Rückfälle der Schreibkette --- */
  { id: "R1", was: "Planung/Leitung: verborgene Felder nicht aus dem Gespeicherten (vollRueckfuellen)", datei: "server/lib/rechte.mjs",
    ersetzungen: [["        if (!sichtbar(k)) aus[k] = alt[k];", "        if (!sichtbar(k)) continue;"]], pruefungen: RUNDWEG },
  { id: "R2", was: "Schichtverantwortung: nicht mitgeschickte Felder nicht aus dem Gespeicherten", datei: "server/lib/rechte.mjs",
    ersetzungen: [["    if (!hat(neuM, feld)) { if (hat(altM, feld)) aus[feld] = a; continue; }", "    if (!hat(neuM, feld)) { continue; }"]], pruefungen: RUNDWEG },
  { id: "R3", was: "PUT gleicht den gespeicherten Stand vor dem Zusammenführen nicht an (WP-12)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["zusammenfuehren(jetzt ? personenAngleichen(jetzt.bestand) : null, bestand, s,", "zusammenfuehren(jetzt ? jetzt.bestand : null, bestand, s,"]], pruefungen: RUNDWEG },
  /* --- Teilweg (48.3, Entwurf 4.3 „Mutanten") --- */
  { id: "T1", was: "Teilweg ohne Sicht (gespeicherter Rohstand als Grundlage des virtuellen Rumpfs)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["const sichtT = teilMandant ? bestandFuerAntwort(angeglichenT, s) : null;", "const sichtT = teilMandant ? angeglichenT : null;"]], pruefungen: TEILWEG },
  { id: "T2", was: "Erwartungswert einer Zelle nicht geprüft", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["if (!gleich(z.alt, aktuell) && !gleich(z.neu, aktuell)) {", "if (false) {"]], pruefungen: TEILWEG },
  { id: "T3", was: "Stempel (einstempeln) als Zelle zugelassen", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["if (!ZELLFELDER.includes(z.feld)) return f(\"Zelle: Feld nicht erlaubt.\");", "if (![...ZELLFELDER, \"einstempeln\"].includes(z.feld)) return f(\"Zelle: Feld nicht erlaubt.\");"]], pruefungen: TEILWEG },
  { id: "T4", was: "ungültiges Datum im Zellschlüssel zugelassen", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["if (!m || !datumGueltig(m[2], m[3], m[4]))", "if (!m)"]], pruefungen: TEILWEG },
  { id: "T5", was: "Versionen über ungefilterte Daten (Seitenkanal)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["versionen: await inHaeppchen(teileVersionenSchritte(teileSichtG, roh.id)),", "versionen: await inHaeppchen(teileVersionenSchritte(angeglichenG0, roh.id)),"]], pruefungen: TEILWEG },
  { id: "T6", was: "Epoche ignoriert", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["|| jetzt.epoche !== rumpf.epoche) {", ") {"]], pruefungen: TEILWEG },
  { id: "T7", was: "Kernfeld null als Löschung zugelassen", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["if (t.wert === undefined || t.wert === null) return", "if (t.wert === undefined) return"]], pruefungen: TEILWEG },
  { id: "T8", was: "Idempotenz doppelt angewandt (Anfragekennung nicht gemerkt)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (\"gleich\" in schon && schon.gleich) return { wiederholt: schon.antwort };", "if (false) return { wiederholt: schon.antwort };"]], pruefungen: TEILWEG },
  { id: "T9", was: "Konflikt nicht alles oder nichts (nicht streitige Teile trotzdem geschrieben)", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["  if (konfliktKern.length || konfliktZellen.length || konfliktEintraege.length)\n    return { konflikt:", "  if (false)\n    return { konflikt:"]], pruefungen: TEILWEG },
  { id: "T10", was: "Befund §7: abgeleitete Felder im gespeicherten Stand nicht entfernt", datei: "server/lib/rechte.mjs",
    ersetzungen: [["zusammenfuehrenKern(ohneBetriebsSession(abgeleiteteEntfernen(gespeichert)),", "zusammenfuehrenKern(ohneBetriebsSession(gespeichert),"]], pruefungen: TEILWEG },
  { id: "T11", was: "Kernfeld-Basisversion nicht geprüft", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["if (t.basis !== version(aktuell) && !gleich(t.wert, aktuell)) {", "if (false) {"]], pruefungen: TEILWEG },
  { id: "T13", was: "Wiederholschutz ohne Abdruck des Rumpfs (andere Änderung mit derselben Kennung still verworfen)", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["v && typeof v === \"object\" && v.abdruck === abdruck ? { gleich: true", "v && typeof v === \"object\" ? { gleich: true"]], pruefungen: TEILWEG },
  { id: "T14", was: "Wiederholschutz nicht je Sitzung", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["h(`${sitzungsKennung}|${anfrage}`, 40)", "h(`x|${anfrage}`, 40)"], ["h(`s|${sitzungsKennung}`, 32)", "h(`s|x`, 32)"]], pruefungen: TEILWEG },
  { id: "T15", was: "Tiefe des Rumpfs nicht begrenzt (Stapelüberlauf)", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["if (zuTief(r, TEILE_GRENZEN.tiefe)) return", "if (false) return"]], pruefungen: TEILWEG },
  { id: "T16", was: "Wiederholschutz nur im Arbeitsspeicher-Ersatz: Vermerk wird nicht geschrieben", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["  await store.setJSON(schluessel, { abdruck, antwort: antwortDaten });", ""]], pruefungen: TEILWEG },
  { id: "T17", was: "Wiederholvermerke ohne Grenze je Sitzung", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["  if (eigene >= TEILANFRAGE_GRENZEN.jeSitzung) return { voll: \"sitzung\" };", ""]], pruefungen: TEILWEG },
  { id: "T18", was: "Wiederholvermerke ohne Grenze je Raum", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["  if (imRaum >= TEILANFRAGE_GRENZEN.jeRaum) return { voll: \"raum\" };", ""]], pruefungen: TEILWEG },
  { id: "T12", was: "Serverfeld (Monatsabschluss) als Kernfeld zugelassen", datei: "server/lib/teilweg.mjs",
    ersetzungen: [["\"einstempeln\", \"istEingefroren\", \"monatsabschluss\", \"protokoll\",", "\"einstempeln\", \"istEingefroren\", \"protokoll\","]], pruefungen: TEILWEG },
  /* --- Monatsabschluss segmentweise (48.7 Stufe a) --- */
  { id: "A1", was: "nur der Monat gelesen statt Januar bis Monat (Stundenkonto ohne Vormonate)", datei: "server/lib/abschluss-segmentweise.mjs",
    ersetzungen: [["  return Array.from({ length: mo }, (_, i) => `${j}-${String(i + 1).padStart(2, \"0\")}`);", "  void j; void mo; return [monat];"]], pruefungen: ABSCHLUSS },
  { id: "A2", was: "Wächter gegen Änderungen außerhalb des Monats fehlt", datei: "server/lib/abschluss-segmentweise.mjs",
    ersetzungen: [["  if (aussenGeaendert(mAlt, mNeu, monat)) return null;\n", ""]], pruefungen: ABSCHLUSS },
  { id: "A3", was: "kein Rückfall auf den vollen Weg bei laufender Korrekturrevision", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["        if (teilM && teilM.bestand.mandanten.some(hatLaufendeKorrektur)) teilM = null;\n", ""]], pruefungen: ABSCHLUSS },
  { id: "A4", was: "unlesbare gewählte Scherbe übergangen statt Abbruch (fail-open)", datei: "server/lib/bestand.mjs",
    ersetzungen: [[
      "    if (mitEtag) {\n"
      + "      const r = await streng(`Scherbe ${b.key}`, () => store.getWithMetadata(b.key, GETEILT_LESEN));\n"
      + "      const s = r ? r.data : null;\n"
      + "      if (s === undefined || s === null) throw unlesbar(raum, `Scherbe ${b.key}`, \"verschwunden oder leer\");\n"
      + "      return { s, kennung, etag: typeof r.etag === \"string\" && r.etag ? r.etag : null,\n"
      + "        inhalt: typeof r.inhalt === \"string\" && r.inhalt ? r.inhalt : null };\n"
      + "    }\n"
      + "    const s = await streng(`Scherbe ${b.key}`, () => store.get(b.key, { type: \"json\" }));\n"
      + "    if (s === undefined || s === null) throw unlesbar(raum, `Scherbe ${b.key}`, \"verschwunden oder leer\");\n"
      + "    return { s, kennung, etag: null, inhalt: null };",
      "    if (mitEtag) {\n"
      + "      const r = await store.getWithMetadata(b.key, GETEILT_LESEN).catch(() => null);\n"
      + "      const s = r ? r.data : null;\n"
      + "      if (s === undefined || s === null) return null;\n"
      + "      return { s, kennung, etag: typeof r.etag === \"string\" && r.etag ? r.etag : null,\n"
      + "        inhalt: typeof r.inhalt === \"string\" && r.inhalt ? r.inhalt : null };\n"
      + "    }\n"
      + "    const s = await store.get(b.key, { type: \"json\" }).catch(() => null);\n"
      + "    if (s === undefined || s === null) return null;\n"
      + "    return { s, kennung, etag: null, inhalt: null };",
    ],
    ["    for (const { s, kennung, etag, inhalt } of rohListe) {", "    for (const { s, kennung, etag, inhalt } of rohListe.filter(Boolean)) {"],
    ["    for (const { s } of rohListe) liste.push(s);", "    for (const { s } of rohListe.filter(Boolean)) liste.push(s);"]], pruefungen: ABSCHLUSS },
  { id: "A5", was: "Scherbe des Monats nicht aus dem Ergebnis übernommen (leer geschrieben)", datei: "server/lib/abschluss-segmentweise.mjs",
    ersetzungen: [[
      "  return { kern: { ...gelesen, mandanten }, scherben: [{ mandantId: mAlt.id, monat, felder: scherbeFelder }] };",
      "  return { kern: { ...gelesen, mandanten }, scherben: [{ mandantId: mAlt.id, monat, felder: Object.fromEntries(MONATSFELDER.map((f) => [f, {}])) }] };",
    ]], pruefungen: ABSCHLUSS },
  { id: "A6", was: "Schalter immer an", datei: "server/lib/schalter.mjs",
    ersetzungen: [["export const abschlussSegmentweiseAn = () => process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE === \"true\";", "export const abschlussSegmentweiseAn = () => true;"]], pruefungen: ABSCHLUSS },
  { id: "A7", was: "Auswahl-Lesen ohne gehaltene Raumsperre erlaubt", datei: "server/lib/bestand.mjs",
    ersetzungen: [["  if (!sperreGehalten(raum)) throw new Error(\"bestandLesenAuswahlStreng: nur unter der Raumsperre\");\n", ""]], pruefungen: ABSCHLUSS },
  { id: "A8", was: "Auswahl ignoriert: alle Scherben unter der Sperre gelesen", datei: "server/lib/bestand.mjs",
    ersetzungen: [["blobs.filter((b) => wahl.has(scherbenKennung(raum, b.key)))", "blobs"]], pruefungen: ABSCHLUSS },
  { id: "A9", was: "Rückfall entfernt: abschlussTeile null schreibt den Teilbestand über den vollen Schreiber", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["        if (teilM && !(\"status\" in r) && !teileM) {", "        if (false && teilM && !(\"status\" in r) && !teileM) {"]], pruefungen: ABSCHLUSS },
  { id: "A10", was: "Eindeutigkeit nur der eigenen Betriebskennung geprüft (zwei Betriebe ohne Kennung → 500)", datei: "server/lib/abschluss-segmentweise.mjs",
    ersetzungen: [["    if (new Set(ids).size !== ids.length) return null;", "    if (ids.filter((x) => x === m.id).length !== 1) return null;"]], pruefungen: ABSCHLUSS },
  /* --- WP-48.9: aktiver Weg ohne Schalter (Voll-PUT, zusammenfuehren, Kette) --- */
  { id: "W1", was: "Voll-PUT: Stempel-Integrität nicht geprüft", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["const w = await inHaeppchen(stempelWiderspruchSchritte(altNachId.get(id) || null, gesendet,", "const w = false && await inHaeppchen(stempelWiderspruchSchritte(altNachId.get(id) || null, gesendet,"]], pruefungen: AKTIV },
  { id: "W2", was: "Voll-PUT: Monatsabschluss-Sperre nicht geprüft", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["const wa = abschlussWiderspruch(altNachId.get(id) || null, gesendet, stempelO);", "const wa = false && abschlussWiderspruch(altNachId.get(id) || null, gesendet, stempelO);"]], pruefungen: AKTIV },
  { id: "W3", was: "Voll-PUT: ohne ETag auf vorhandenem Bestand erlaubt (stilles Überschreiben)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (!etagGueltig && jetzt && jetzt.bestand) {", "if (false) {"]], pruefungen: AKTIV },
  { id: "W4", was: "Voll-PUT: doppelte Betriebskennung nicht abgewiesen", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["const kennungen = mandantenKennungenGeprueft(b.mandanten);", "const kennungen = null;"]], pruefungen: AKTIV },
  { id: "W5", was: "Kette: Abschlussprüfung überspringt jedes Feld mit gleichem Typ (a === n zu locker)", datei: "server/lib/monatsabschluss.mjs",
    ersetzungen: [["if (kurz && a === n) continue;", "if (kurz && a && n) continue;"]], pruefungen: AKTIV },
  { id: "W6", was: "Kette: Abschlussprüfung überspringt jeden Schlüssel (a[k] === n[k] zu locker)", datei: "server/lib/monatsabschluss.mjs",
    ersetzungen: [["if (kurz && a[k] === n[k]) return;", "if (kurz) return;"]], pruefungen: AKTIV },
  { id: "W7", was: "Kette: Stempel gelten als unverändert, sobald beide Objekte sind", datei: "server/lib/stempelintegritaet.mjs",
    ersetzungen: [["const stempelUnveraendert = (an, e, a) => an && e === a && objekt(a)", "const stempelUnveraendert = (an, e, a) => an && objekt(e) && objekt(a)"]], pruefungen: AKTIV },
  /* W8 (rechte.mjs: nicht ausgelieferte Betriebe bleiben bestehen) lebt für Leitung/Planung/Kunde: zweite Schutzschicht (Ersetzen am Fundort, rechte.mjs ~1826) — äquivalent, kein Mutant. */
  { id: "W9", was: "Teilweg-Schalter immer an (Vorgabe aus verletzt)", datei: "server/lib/schalter.mjs",
    ersetzungen: [["export const teilwegAn = () => process.env.CENTRIC_TEILSPEICHERUNG === \"true\";", "export const teilwegAn = () => true;"]], pruefungen: AKTIV },
  /* --- B-TW1: differenzierte Konfliktauflösung (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 10.5) --- */
  { id: "KD1", was: "keine Zusammenführung (MISCHBAR leer): Frage je Kernfeld, „meins“ überschreibt Fremdes (B-TW1)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["export const MISCHBAR = Object.freeze([\"personen\"]);", "export const MISCHBAR = Object.freeze([]);"]], pruefungen: KONFLIKT_ECHT },
  { id: "KD2", was: "Eigenschaft: eigener unveränderter Wert gewinnt gegen fremde Änderung (stilles Überschreiben)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["    else if (gleich(mv, av) && !vp) nimmMeins = false;", "    else if (gleich(mv, av) && !vp) nimmMeins = true;"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD3", was: "Eigenschaft: echter Widerspruch ohne Frage (still entschieden)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["    else {\n      fragen.push({ eintrag: id, prop: p,", "    else if (false) {\n      fragen.push({ eintrag: id, prop: p,"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD4", was: "Eintrag: Löschung gegen Änderung ohne Frage (fremde Änderung bzw. Löschung still überschrieben)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["    if (gleich(f, a) && !v) { if (m !== undefined) ergebnis.set(id, m); continue; }", "    if (!v) { if (m !== undefined) ergebnis.set(id, m); continue; }"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD5", was: "vorsichtiges Mischen nach unklarer Sendung aus (ABA)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["vorsichtig: zustand.unklar.includes(kernId(f.feld)) ? { gesendet: delta.kern[f.feld].wert } : false });", "vorsichtig: false });"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD6", was: "neuAufsetzen: offene Eintragsfrage nicht vorsichtig (wird still „meins“)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [[": true) : offeneE.size ? offeneE : false;", ": true) : false;"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD7", was: "„Fremdes übernehmen“ für eine Eintragsfrage wirkungslos", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["      neu[f.feld] = eintragFremdSetzen(neu[f.feld], f, zustand.basis[f.feld]);", "      neu[f.feld] = neu[f.feld];"]], pruefungen: KONFLIKT_ECHT },
  { id: "KD8", was: "Senden trotz vorgemerkter, nicht angewandter Zusammenführung", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["  if (Array.isArray(zustand.mischen) && zustand.mischen.length) return { gesperrt: \"mischen-offen\" };", "  if (false) return { gesperrt: \"mischen-offen\" };"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD9", was: "Zusammenführung auf dem gesendeten statt dem jüngsten lokalen Stand (Eingaben während des Sendens verloren)", datei: "src/app/teilweg-steuerung.js",
    ersetzungen: [["      const jetzt = neuester();\n      const mm = T.mischungAnwenden", "      const jetzt = bestand;\n      const mm = T.mischungAnwenden"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD10", was: "eigene Umsortierung als zusammenführbar behandelt", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["  if (gemA.length !== gemM.length || gemA.some((k, i) => k !== gemM[i])) return { unmischbar: \"reihenfolge\" };", ""]], pruefungen: KONFLIKT_MODELL },
  { id: "KD11", was: "fremd angelegte Einträge fallen beim Mischen weg", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["      if (m === undefined || !v) { if (f !== undefined) ergebnis.set(id, f); continue; }", "      if (m === undefined || !v) { if (f !== undefined && m !== undefined) ergebnis.set(id, f); continue; }"]], pruefungen: KONFLIKT_ECHT },
  /* Nachtrag nach dem unabhängigen Review (HOCH-1, MITTEL-3) */
  { id: "KD12", was: "HOCH-1: Vorsicht nicht vor „nur fremd geändert“ (Rücknahme nach unklarer Sendung still verloren)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["    else if (gleich(mv, av) && !vp) nimmMeins = false;", "    else if (gleich(mv, av)) nimmMeins = false;"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD13", was: "vollVorbereiten mischt personen nicht (Frage je Kernfeld)", datei: "src/app/teilweg-steuerung.js",
    ersetzungen: [["const r = T.MISCHBAR.includes(feld) ? T.eintraegeMischen(", "const r = false && T.MISCHBAR.includes(feld) ? T.eintraegeMischen("]], pruefungen: KONFLIKT_MODELL },
  { id: "KD14", was: "Mischen ohne Version im 409 (Basiswert und Basisversion passen nicht zusammen)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["if (MISCHBAR.includes(f.feld) && typeof f.version === \"string\"", "if (MISCHBAR.includes(f.feld)"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD15", was: "„Fremdes übernehmen“ setzt einen entfernten Eintrag an falscher Stelle ein", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["    if (k >= 0) { pos = k + 1; break; }", "    if (k >= 0) { pos = 0; break; }"]], pruefungen: KONFLIKT_MODELL },
  { id: "KD16", was: "unklar bleibt nach dem Mischen stehen (k:personen nicht erledigt)", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["    erledigt.add(kernId(x.feld));", ""]], pruefungen: KONFLIKT_MODELL },
  { id: "KD17", was: "Anlage/Anlage mit gleicher Kennung still verschmolzen", datei: "src/app/teilkonflikt.js",
    ersetzungen: [["      if (a === undefined) { frage(id, m, f); continue; }", ""]], pruefungen: KONFLIKT_MODELL },
  /* Folgearbeit Review C (NIEDRIG-7): gezielte Prüfung N7 für die Sperre des Voll-PUT in src/speicher.js */
  { id: "KD18", was: "NIEDRIG-7: Zusammenführung nach 409 (ohne ETag) hebt die Sperre des Voll-PUT auf", datei: "src/speicher.js",
    ersetzungen: [["        if (e !== undefined) { vollSperre = false; if (e !== null) etag = e; }",
      "        { vollSperre = false; if (e !== undefined && e !== null) etag = e; }"]], pruefungen: KONFLIKT_ECHT },
  { id: "KD19", was: "Nebenbefund 12.1: startansicht/wenigerBewegung nicht in SELBST_FELDER (Beschäftigte verworfen, Schichtverantwortung 403)",
    datei: "server/lib/rechte.mjs",
    ersetzungen: [["\"handbuch\", \"startansicht\", \"wenigerBewegung\",\n", "\"handbuch\",\n"]], pruefungen: KONFLIKT_ECHT },
  /* Betreiberentscheidung 2026-12-01: persönliche Einstellungen (ARCHITEKTUR 12.2 Option B, 12.4) */
  { id: "KD20", was: "weckzeit/benachrichtigung nicht in SELBST_FELDER (eigene Erinnerung verworfen bzw. 403)", datei: "server/lib/rechte.mjs",
    ersetzungen: [["  \"weckzeit\", \"benachrichtigung\",\n];", "];"]], pruefungen: ANZEIGE },
  { id: "KD21", was: "Option B zurückgenommen: persönliche Einstellungen fremder Personen wieder bei Planung/Leitung (lesen, überschreiben, Export)",
    datei: "server/lib/sicht.mjs", ersetzungen: [["  \"notfallkontakt\", \"notfall\",\n  ...EIGENE_EINSTELLUNGEN];", "  \"notfallkontakt\", \"notfall\"];"]], pruefungen: ANZEIGE },
  { id: "KD22", was: "wie KD21, gemessen an der Rechtematrix (Zelle PL/LT/VA-LT und Rundreise)", datei: "server/lib/sicht.mjs",
    ersetzungen: [["  \"notfallkontakt\", \"notfall\",\n  ...EIGENE_EINSTELLUNGEN];", "  \"notfallkontakt\", \"notfall\"];"]], pruefungen: MATRIX_ZEILEN },
  /* Pin App.jsx (2026-12-01, ARCHITEKTUR 12.5): Wirkung von Startansicht und „Bewegung reduzieren“ */
  { id: "KD23", was: "Startansicht ohne Erlaubnisprüfung (gesperrte oder veraltete Ansicht öffnet)", datei: "src/app/persoenliche-wirkung.js",
    ersetzungen: [["  try { return ansichtErlaubt(sitz, eintrag[2]) ? eintrag[0] : null; } catch { return null; }",
      "  return eintrag[0];"]], pruefungen: WIRKUNG },
  { id: "KD24", was: "Startansicht bei jedem Neuzeichnen statt einmal je Anmeldung", datei: "src/app/persoenliche-wirkung.js",
    ersetzungen: [["    if (pid === null || pid === undefined || erledigtFuer.current === pid) return;",
      "    if (pid === null || pid === undefined) return;"], ["  }, [pid, setView]);", "  });"]], pruefungen: WIRKUNG },
  /* --- Variante C (Plan §6 Nr. 4) --- */
  { id: "VC1", was: "Nachbarmonat fehlt (Umfeld 0 Tage)", datei: VC_WAHL,
    ersetzungen: [["export const RAND_TAGE = 65;", "export const RAND_TAGE = 0;"]], pruefungen: VC_KETTE },
  { id: "VC2", was: "Strukturhorizont fehlt", datei: VC_WAHL,
    ersetzungen: [["    for (const mon of monateZwischen(tagPlus(heute, -HORIZONT_VOR), tagPlus(heute, HORIZONT_NACH))) monate.add(mon);", "    monate.size;"]], pruefungen: VC_AUSWAHL },
  { id: "VC3", was: "Horizont nur bei Strukturänderung (Abwesenheitsänderung ohne Horizont)", datei: VC_WAHL,
    ersetzungen: [["if (Object.keys(kern).some((f) => !KERN_OHNE_FACHWIRKUNG.includes(f)))", "if (Object.keys(kern).some((f) => f !== \"abwesenheiten\" && !KERN_OHNE_FACHWIRKUNG.includes(f)))"]], pruefungen: VC_AUSWAHL },
  { id: "VC4", was: "leer gewordene Scherbe nicht an den Segmentschreiber übergeben", datei: VC_WAHL,
    ersetzungen: [["return { kern: z.kern, scherben: wahl.map(", "return { kern: z.kern, scherben: [...z.scherben.values()], alle: wahl.map("]], pruefungen: VC_KETTE },
  { id: "VC5", was: "Startsaldo ohne Rückfall (Personenänderung auf der Auswahl)", datei: VC_WAHL,
    ersetzungen: [["Object.keys(rumpf.kern).length)) return \"kern\";", "Object.keys(rumpf.kern).some((f) => f !== \"personen\"))) return \"kern\";"]], pruefungen: VC_KETTE },
  { id: "VC6", was: "Grenzmonat fehlt", datei: VC_WAHL,
    ersetzungen: [["new Set([...r.monate, ...grenze])", "new Set([...r.monate])"]], pruefungen: VC_AUSWAHL },
  { id: "VC7", was: "Auswahl nur auf einer Seite (I4): virtueller Rumpf aus dem ganzen Bestand", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["const angeglichenT = personenAngleichen(jetzt.bestand);", "const angeglichenT = personenAngleichen((c ? await bestandLesenStreng(store, s.bestand) : jetzt).bestand);"]], pruefungen: VC_KETTE },
  { id: "VC8", was: "Scherben des anderen Betriebs in der Auswahl (I2)", datei: VC_WAHL,
    ersetzungen: [["return monate.map((mon) => `${m.id}::${mon}`);", "return kern.mandanten.flatMap((x) => monate.map((mon) => `${x.id}::${mon}`));"]], pruefungen: VC_AUSWAHL },
  { id: "VC9", was: "F36 auf dem C-Weg ausgelassen (I6)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["const f = await plandatenFristSichern(scherbeLesen, raum, kernAlt, b);", "const f = { bestand: b, verworfen: 0 };"]], pruefungen: VC_PARITAET },
  { id: "VC10", was: "Löschbuch und Nebenspuren auf dem C-Weg ausgelassen (I6)", datei: "server/lib/bestand.mjs",
    ersetzungen: [["await nebenspurenNachSchreiben(store, raum, r, merk, {", "void ((..._a) => 0)(store, raum, r, merk, {"]], pruefungen: VC_PARITAET },
  { id: "VC11", was: "Rückfall „abgleich\" ausgelassen (Konflikt nur mit den Monaten der Auswahl)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (c && (a.fehlt || a.konflikt)) return { stufe1: \"abgleich\" };", ""]], pruefungen: VC_KETTE },
  { id: "VC12", was: "Rückfall „anheftung\" ausgelassen", datei: VC_WAHL,
    ersetzungen: [["if (anheftungAusserhalb(m, monate)) return nein(\"anheftung\");", ""]], pruefungen: VC_KETTE },
  { id: "VC13", was: "Rückfall „schrumpfung\" ausgelassen (Sicherung aus der Teilmenge)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (c) return { stufe1: \"schrumpfung\" };", ""]], pruefungen: VC_KETTE },
  { id: "VC14", was: "Rückfall „kern\" ausgelassen", datei: VC_WAHL,
    ersetzungen: [["Object.keys(rumpf.kern).length)) return \"kern\";", "false)) return \"kern\";"]], pruefungen: VC_KETTE },
  /* C5 (Rest): Rückfälle in der Kette */
  { id: "VC15", was: "Rückfall „anonym\" ausgelassen (fällige Anonymisierung beim Speichern auf der Auswahl)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (c && speicherwegAnonym(eigenerMandant(angeglichenT, s), s, heuteBerlin())) return { stufe1: \"anonym\" };", ""]], pruefungen: VC_KETTE },
  { id: "VC16", was: "Rückfall „struktur\" ausgelassen (Strukturänderung ohne Horizont)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (c) return { stufe1: \"struktur\" };", ""]], pruefungen: VC_KETTE },
  { id: "VC17", was: "Rückfall „ausserhalb\" ausgelassen (Teilbestand über bestandSchreiben)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (c && !cTeile) return { stufe1: \"ausserhalb\" };", ""]], pruefungen: VC_KETTE },
  { id: "VC18", was: "Rückfall „veraltet\" ausgelassen (konfliktAntwort mit Teilbestand)", datei: "server/funktionen/daten.mjs",
    ersetzungen: [["if (c) return { stufe1: \"veraltet\" };", ""]], pruefungen: VC_KETTE },
];

function argWert(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
}

function anwenden(text, ersetzungen, id) {
  let aus = text;
  for (const [alt, neu] of ersetzungen) {
    const n = aus.split(alt).length - 1;
    if (n !== 1) throw new Error(`${id}: Suchstelle ${n}× statt 1× gefunden: ${alt.slice(0, 80)}`);
    aus = aus.replace(alt, () => neu);
  }
  return aus;
}

async function main() {
  const nur = argWert("--nur");
  const auswahl = nur ? MUTANTEN.filter((m) => nur.split(",").includes(m.id)) : MUTANTEN;
  if (process.argv.includes("--liste")) {
    for (const m of auswahl) console.log(`${m.id}\t${m.datei}\t${m.was}`);
    return 0;
  }
  if (!auswahl.length) { console.error("Keine Mutanten ausgewählt."); return 2; }

  /* Vorab: Jede Ersetzung muss passen und gültiges ECMAScript ergeben — sonst nichts anfassen. */
  const original = new Map();
  for (const m of auswahl) {
    const datei = path.join(WURZEL, m.datei);
    if (!original.has(datei)) original.set(datei, readFileSync(datei, "utf8"));
    const mutiert = anwenden(original.get(datei), m.ersetzungen, m.id);
    const syn = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: mutiert, encoding: "utf8" });
    if (syn.status !== 0) {
      throw new Error(`${m.id} (${m.datei}): Syntaxfehler im Mutanten:\n${(syn.stderr || "").trim()}`);
    }
  }
  if (process.argv.includes("--pruefen")) { console.log(`${auswahl.length} Mutanten anwendbar.`); return 0; }
  const wiederherstellen = () => { for (const [d, t] of original) writeFileSync(d, t); };
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { wiederherstellen(); process.exit(130); });

  const ergebnis = [];
  try {
    for (const m of auswahl) {
      const datei = path.join(WURZEL, m.datei);
      writeFileSync(datei, anwenden(original.get(datei), m.ersetzungen, m.id));
      const a = Date.now();
      const r = spawnSync(process.execPath, [path.join(WURZEL, "node_modules", "vitest", "vitest.mjs"), "run", ...m.pruefungen,
        "--bail=1", "--maxWorkers=1", "--testTimeout=180000", "--hookTimeout=120000"], { cwd: WURZEL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      writeFileSync(datei, original.get(datei));
      const rot = r.status !== 0;
      const zeile = (`${r.stdout || ""}\n${r.stderr || ""}`).split("\n").find((z) => /^\s*×/.test(z)) || "";
      ergebnis.push({ id: m.id, was: m.was, getoetet: rot, durch: zeile.trim().replace(/^×\s*/, "").slice(0, 110), s: Math.round((Date.now() - a) / 1000) });
      console.log(`${rot ? "getötet " : "ÜBERLEBT"}  ${m.id}  ${m.was}  (${Math.round((Date.now() - a) / 1000)} s)${zeile ? `\n          rot: ${zeile.trim().slice(0, 140)}` : ""}`);
    }
  } finally {
    wiederherstellen();
  }
  for (const [d, t] of original) if (readFileSync(d, "utf8") !== t) { console.error(`Nicht wiederhergestellt: ${d}`); return 2; }
  const ueber = ergebnis.filter((e) => !e.getoetet);
  console.log(`\n${ergebnis.length - ueber.length} von ${ergebnis.length} Mutanten getötet.`);
  if (process.argv.includes("--json")) console.log(JSON.stringify(ergebnis));
  return ueber.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((c) => process.exit(c), (e) => { console.error(String(e && e.message || e)); process.exit(2); });
}
