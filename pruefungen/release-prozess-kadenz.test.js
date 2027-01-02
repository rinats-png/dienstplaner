/* ==========================================================================
   RST-1: Doku-Test für docs/acc45/RELEASE-PROZESS.md (Kadenz, Teil-Umfang, Rollen, Routine; §11 Testrelease 2026-11-29)

   Die Berichtigung (2026-11-27) darf nicht zurückfallen. `befunde(text)` liefert die verletzten Regeln; auf der echten Datei
   leer. Jede Regel wird an einer Mutation des Textes rot (Rückfall in den alten Wortlaut oder Streichung der neuen Regel).
   Keine Gate-Regel wird hier bewertet; G1 bis G10 stehen in release-pruefung.test.js.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGINAL = readFileSync(join(WURZEL, "docs/acc45/RELEASE-PROZESS.md"), "utf8").replace(/\r\n/g, "\n");

function abschnitt(text, ueberschrift) {
  const zeilen = text.split("\n");
  const i = zeilen.findIndex((z) => z === ueberschrift);
  if (i < 0) return "";
  let j = zeilen.findIndex((z, k) => k > i && /^## /.test(z));
  if (j < 0) j = zeilen.length;
  return zeilen.slice(i + 1, j).join("\n");
}

function befunde(text) {
  const b = [];
  const s2 = abschnitt(text, "## 2. Gruppierung: was in ein Release-Paket darf");
  const s3 = abschnitt(text, "## 3. Rollen");
  const s9 = abschnitt(text, "## 9. Lesende Kandidatenprüfung für REL-1");
  if (/Es gibt keinen Teil-Release\.(\s|$)/.test(text)) b.push("alter Satz 'Es gibt keinen Teil-Release.' steht wieder da");
  if (!/Teil-Umfang \(berichtigt 2026-11-27\)/.test(s2)) b.push("Teil-Umfang-Regel fehlt in §2");
  if (/^\*\*Kadenz \(Vorschlag, Entscheidung beim Betreiber\)/m.test(s2)) b.push("Kadenz steht wieder als offener Vorschlag");
  if (!/Staging \| alle 12 bis 24 h/.test(s2)) b.push("Staging-Kadenz 12 bis 24 h fehlt");
  if (!/Produktion \| 3 bis 7 Tage/.test(s2)) b.push("Produktions-Kadenz 3 bis 7 Tage fehlt");
  if (!/Mindestabstand 72 h/.test(s2)) b.push("Mindestabstand 72 h fehlt");
  if (!/Heute nicht wirksam/i.test(s2) || !/STAGING_GATE_AKTIV/.test(s2)) b.push("Staging-Kadenz nicht als 'heute nicht wirksam' gekennzeichnet");
  if (!/keine automatische Frist\.\*\* Ein Kandidat verfällt nicht nach sieben Tagen/.test(s2)) b.push("Alter: Kandidat verfällt nicht automatisch (keine 7-Tage-Frist) fehlt");
  if (/Kandidat-Lebensdauer höchstens|lebt höchstens 7 Tage|Kandidat älter als 7 Tage|Kandidat jünger als 7 Tage/.test(text)) b.push("alte 7-Tage-Lebensdauer des Kandidaten steht wieder da");
  // vier getrennte Altersbegriffe, an die Konfiguration des Werkzeugs gebunden (Doku darf nicht von den Fristen im Code abweichen)
  const cfg = readFileSync(join(WURZEL, "werkzeug/release-pruefung.mjs"), "utf8");
  if (!/Bildabfrage[^\n]*höchstens 7 Tage/.test(s2) || !/bildInfoMaxTage: 7/.test(s2) || !/bildInfoMaxTage: 7,/.test(cfg)) b.push("Alter: Bildabfrage 7 Tage nicht mit Code abgeglichen");
  if (!/Staging-Nachweis[^\n]*höchstens 7 Tage/.test(s2) || !/stagingMaxTage: 7/.test(s2) || !/stagingMaxTage: 7,/.test(cfg)) b.push("Alter: Staging-Nachweis 7 Tage nicht mit Code abgeglichen");
  if (!/weitere zeitgebundene Sicherheits- und Freigabenachweise/.test(s2)) b.push("Alter: weitere zeitgebundene Nachweise fehlen");
  if (!/Abgelaufene Nachweise werden erneuert/.test(s2)) b.push("Alter: abgelaufene Nachweise werden erneuert fehlt");
  if (!/Ein neuer Kandidat ist nur bei konkreten Gründen nötig/.test(s2) || !/Alter allein ist kein Grund/.test(s2)) b.push("Alter: neuer Kandidat nur bei konkreten Gründen fehlt");
  if (!/unverändertes, weiterhin geeignetes Bild darf mit\s+aktualisierten Nachweisen erneut bewertet werden/.test(s2)) b.push("Alter: unverändertes Bild mit aktualisierten Nachweisen erneut bewerten fehlt");
  // #600 (Versuchsmodell): beschrieben, aber nicht als gemergt behauptet; die Aussage stimmt vor und nach dem Merge
  if (!/demselben Kandidaten und Digest/.test(s2) || !/neue Versuchskennung/.test(s2) || !/eingeführt mit\s+PR #600/.test(s2) || !/Merge-Stand: siehe Git-Historie/.test(s2)) b.push("Versuchsmodell (derselbe Digest, neue Versuchskennung, eingeführt mit #600, Merge-Stand Git-Historie) fehlt");
  if (/#600[^\n]{0,80}gemergt/.test(s2)) b.push("#600 als gemergt oder nicht gemergt behauptet (Merge-Stand steht in der Git-Historie)");
  if (!/Ein Kandidat wird \*\*nie still geändert\*\*/.test(s2) || !/neuem Digest, neuer Listenzeile, neuer Freigabedatei/.test(s2)) b.push("Wechselregel (nie still, neuer Schnitt/Digest/Zeile/Freigabedatei) fehlt");
  if (!/Die Release-ID bleibt \x60v4-r1\x60/.test(s2) || !/F3/.test(s2) || !/RUNBOOK-ERSTWECHSEL-V4R1\.md/.test(s2)) b.push("Wechselregel: Release-ID bleibt v4-r1 vor T0 (F3, Runbook) fehlt");
  if (!/Wiederholungspfad[\s\S]{0,200}eingeführt mit PR #600, Merge-Stand: siehe Git-Historie/.test(s2) || !/verbrauchte Ausnahme wird nie wiederverwendet/.test(s2)) b.push("Wechselregel: Wiederholungspfad (#600, Merge-Stand, Ausnahme nie wiederverwendet) fehlt");
  // Verboten: pauschale neue Release-ID (widerspricht Runbook, F3 und releaseIds ["v4-r1"])
  if (/nur mit \*{0,2}neuer Release-ID\*{0,2}/.test(text) || /braucht neue Release-ID/.test(text) || /\(neue Release-ID, §2/.test(text)) b.push("pauschale Aussage 'neue Release-ID' (widerspricht Runbook/F3)");
  // Verbotene Gegenaussagen (Negativprüfung)
  const verboten = [[/Es gilt weiter/, "Es gilt weiter"], [/darf still/, "darf still"], [/still nachgebessert/, "still nachgebessert"],
    [/auch ohne (ausdrückliche )?Merge-Freigabe/, "auch ohne Merge-Freigabe"], [/Merge-Freigabe[^|\n]*auch ohne/, "Merge-Freigabe ... auch ohne"]];
  for (const [re, n] of verboten) if (re.test(text)) b.push("verbotener Wortlaut: " + n);
  if (!/Kadenz im formalen Releaseweg REL-1/.test(s2)) b.push("fehlende Zuordnung zu REL-1");
  if (text.includes("höchstens ein Release je Woche")) b.push("alte Kadenz erneut enthalten");
  if (!/Keine künstlichen Releases/.test(s2)) b.push("Regel 'keine künstlichen Releases' fehlt");
  if (!/Eine Hotfix-Regel gibt es nicht/.test(s2)) b.push("Hotfix-Lage nicht ehrlich benannt");
  const entwicklung = s3.split("\n").find((z) => z.startsWith("| Entwicklung und Integration |")) ?? "";
  if (!s3.includes("| Unabhängiger Prüfer | Review je PR durch eine vom Autor verschiedene Stelle,")) b.push("Unabhängiges Review je PR fehlt");
  const betreiber = s3.split("\n").find((z) => z.startsWith("| Betreiber |")) ?? "";
  if (!/Merge-Freigabe des Betreibers\*\*, §7\)/.test(entwicklung)) b.push("Rolle Entwicklung: Merge-Freigabe ohne Einschränkung");
  if (!/\x60--ausfuehren\x60 mit Push und Entwurfs-PR nur auf ausdrücklichen Auftrag/.test(entwicklung) || !/PR #601 gemergt/.test(entwicklung) || !/Trockenlauf Standard, nur lesend/.test(entwicklung)
    || !/\x60--anlegen\x60 nur lokaler Zweig/.test(entwicklung) || !/reguläre CI-Workflows auslösen/.test(entwicklung) || !/kein Veröffentlichen eines Bilds/.test(entwicklung)) b.push("Rolle Entwicklung: RST-2-Modi (Trockenlauf, --anlegen, --ausfuehren, #601 gemergt, CI-Hinweis, kein Bild) fehlen");
  if (/#601[^\n]{0,40}(in Review|nicht gemergt)/.test(text)) b.push("#601 noch als in Review/nicht gemergt dargestellt");
  const s7 = abschnitt(text, "## 7. Dauerhafte und pro-Release-Freigaben (Übersicht, Stand 2026-11-24)");
  if (!/Betreiberhinweise \(Review #601/.test(s7) || !/Mehrere \x60remote\.origin\.url\x60/.test(s7) || !/genau eine URL/.test(s7) || !/gh repo set-default/.test(s7)
    || !/Job \x60bild\x60 in \x60deploy\.yml\x60 ist technisch nicht auf \x60main\x60 beschränkt/.test(s7) || !/Branch-Schutz für \x60main\x60 muss vor dem Merge für den konkreten Stand geprüft werden\. Keine Umgehung\./.test(s7)) b.push("§7: Betreiberhinweise aus Review #601 fehlen");
  if (!/Bildbau \*\*vorbereiten\*\*/.test(entwicklung) || /Bild bauen/.test(entwicklung)) b.push("Rolle Entwicklung: Bildbau nur vorbereiten");
  if (!/nur nach ausdrücklicher Merge-Freigabe des Betreibers/.test(entwicklung)) b.push("Rolle Entwicklung: Merge nach main nur nach Merge-Freigabe");
  if (!/\*\*löst aus\*\*/.test(betreiber)) b.push("Rolle Betreiber: löst aus");
  if (!/Im Verfahren REL-1 löst nur der Betreiber ein Deployment aus\. Die Entwicklung startet keinen Deploy-Workflow\./.test(s3)) b.push("Rollentrennung beim Deployment fehlt");
  if (!/Pflichtnachweis Migration/.test(text) || !text.includes("`migrationsprobe`")) b.push("Pflichtnachweis Migration (#598) fehlt");
  const s4 = abschnitt(text, "## 4. Ablauf");
  if (!/die Release-ID richtet sich nach §2 Wechselregel, für den Erstwechsel bleibt sie \x60v4-r1\x60/.test(s4)) b.push("§4: Release-ID-Aussage nicht konsistent mit §2");
  if (!s9) b.push("§9 Routine fehlt");
  else {
    if (!/^Nur Beschreibung\./m.test(s9)) b.push("Routine: 'Nur Beschreibung.' fehlt");
    if (!/Sie aktiviert nichts/.test(s9)) b.push("Routine: 'Sie aktiviert nichts' fehlt");
    if (/(ist|wird) aktiviert|läuft täglich automatisch|läuft automatisch/.test(s9)) b.push("Routine als aktiv dargestellt");
    if (!s9.includes("keinen eigenen Zeitplan und löst keine Folgeaufträge aus")) b.push("Routine: Zeitplan oder Folgeaufträge unklar");
    if (!/entscheidet der Betreiber/.test(s9)) b.push("Routine: Aktivierung beim Betreiber fehlt");
    if (/braucht neue Release-ID|neue Release-ID und Mitteilung/.test(s9) || !/für den Erstwechsel vor T0 bleibt sie \x60v4-r1\x60/.test(s9)) b.push("Routine-Tabelle: Release-ID-Aussage nicht konsistent mit §2");
    if (!/Neuer Kandidat ja\/nein/.test(s9)) b.push("Routine: Entscheidung 'neuer Kandidat ja/nein' fehlt");
    if (!/erzwingt nie einen neuen Schnitt oder Imagebau/.test(s9)) b.push("Routine: erzwingt nie Schnitt/Imagebau fehlt");
    if (!/Weitere Eignung/.test(s9) || !/Abstand zu/.test(s9) || !/abgelaufene Nachweise/.test(s9)) b.push("Routine: Prüfung der weiteren Eignung älterer Kandidaten fehlt");
    if (/Kandidat älter als 7 Tage|erzwingt (einen )?neuen Schnitt/.test(s9)) b.push("Routine: erzwingt neuen Schnitt bei Alter");
    if (!/Sie löst nie Bildbau oder Deployment aus/.test(s9)) b.push("Routine: löst nie Bildbau/Deployment aus fehlt");
    if (!/ändert keinen Workflow/.test(s9) || !/gibt nichts frei/.test(s9)) b.push("Routine: keine Workflow-Änderung/Freigabe fehlt");
    if (!/Entscheidung „neuer Kandidat“/.test(s9)) b.push("Routine: Entscheidungstabelle fehlt");
  }
  // §11 Testrelease (Betreiberentscheidung 2026-11-29): Ausnahme nur vom 72-h-Abstand; Gates, Status und Sicherheit bleiben
  const s11 = abschnitt(text, "## 11. Testrelease (synthetischer Live-Testbetrieb, Betreiberentscheidung 2026-11-29)");
  const testZeile = s2.split("\n").find((z) => z.startsWith("| Testrelease (")) ?? "";
  const prodZeile = s2.split("\n").find((z) => z.startsWith("| Produktion |")) ?? "";
  if (!s11) b.push("§11 Testrelease fehlt");
  else {
    if (!/\*\*Kein Marktrelease\.\*\*/.test(s11)) b.push("Testrelease: 'Kein Marktrelease' fehlt");
    if (!/G1 bis G10 gelten unverändert/.test(s11) || !/keine Release-Klasse „test“ im Werkzeug und keine Übersteuerung/.test(s11)) b.push("Testrelease: Gates unverändert / keine Release-Klasse fehlt");
    if (!/Paketstatus <Status> bleibt unverändert; keine Marktfreigabe/.test(s11) || !/der Paketstatus wird dafür nicht geändert/.test(s11)) b.push("Testrelease: Grund-Wortlaut mit wahrem Paketstatus fehlt");
    if (!/\x60akzeptiertePakete\x60 und \x60akzeptierteBefunde\x60/.test(s11)) b.push("Testrelease: G8/G9 nur über die vorhandenen Betreiber-Einträge fehlt");
    if (!/nicht versteckt/.test(s11)) b.push("Testrelease: Sicherheitsbefunde nicht verstecken fehlt");
    // Review B2: nicht schwächer als §9 ("Sicherheitsbefund im Kandidaten bekannt: neuer Schnitt"); Befund blockiert, außer der Betreiber nimmt ihn einzeln an
    if (!/blockiert den Kandidaten, außer der Betreiber nimmt ihn einzeln mit Risiko und Gegenmaßnahme an/.test(s11) || /darf den Kandidaten blockieren/.test(s11)) b.push("Testrelease: Befund blockiert, außer Einzelannahme mit Risiko und Gegenmaßnahme (nicht nur 'darf blockieren') fehlt");
    if (!/Gefahr für Daten \(auch Datenschutz\), Zugänge oder Serverbetrieb/.test(s11)) b.push("Testrelease: Datenschutz als Gefahr für Daten nicht ausdrücklich genannt");
    if (!/per Betreiber-Annahme GO; die Befunde bleiben offen/.test(s11) || /werden dafür über die Betreiber-Einträge erfüllt/.test(s11)) b.push("Testrelease: G8/G9 per Betreiber-Annahme GO, Befunde bleiben offen fehlt");
    if (!/Einzelannahme der sieben Sicherheits- und Datenbefunde/.test(s11) || !/\| ID \| Risiko \(Kurzfassung aus dem SSOT-Befund\) \| Gegenmaßnahme \(laut SSOT\) \| Betreiber entscheidet \|/.test(s11)) b.push("Testrelease: Tabelle Einzelannahme der sieben Sicherheits- und Datenbefunde fehlt");
    for (const id of ["ABN-S2", "ABN-S2-b", "ABN-S2-de", "ABN-A2", "K4-P1", "WP-07b", "WP-14c"]) if (!new RegExp("^\\| " + id + " \\|", "m").test(s11)) b.push("Testrelease: Einzelannahme-Zeile fehlt: " + id);
    if (!/Mindestabstand 72 h aus §2 gilt nicht für gebündelte Testreleases/.test(s11) || !/Sicherung höchstens 26 h/.test(s11) || !/N1 bis N4/.test(s11)) b.push("Testrelease: Abstand-Ausnahme mit bleibenden Fristen fehlt");
    if (!/eine Annahme in der Freigabedatei macht kein Paket fertig/.test(s11)) b.push("Testrelease: Status bleibt wahr fehlt");
  }
  if (!/alle Gates G1 bis G10 GO/.test(testZeile) || !/§11/.test(testZeile)) b.push("Kadenz-Zeile Testrelease (alle Gates, §11) fehlt");
  if (/entfällt|gilt (hier )?nicht/.test(prodZeile)) b.push("Produktion: Mindestabstand pauschal aufgehoben");
  if (!/Diese Richtlinie genehmigt kein Deployment\. Sie ändert keinen Workflow\./.test(text)) b.push("Kopfsatz 'ändert keinen Workflow' fehlt");
  if (!/keine Gate-Regel geändert/.test(text)) b.push("Berichtigungsvermerk 'keine Gate-Regel geändert' fehlt");
  return b;
}

describe("RELEASE-PROZESS.md: Berichtigung RST-1 (Kadenz, Teil-Umfang, Rollen, Routine)", () => {
  it("die echte Datei verletzt keine Regel", () => {
    expect(befunde(ORIGINAL)).toEqual([]);
  });

  it("Gate-Tabelle und Titel unverändert vorhanden (G1 bis G10, Titel mit Datumsformat)", () => {
    const zeilen = ORIGINAL.split("\n");
    for (let n = 1; n <= 10; n++) expect(zeilen.filter((z) => z.startsWith(`| G${n} |`)), `G${n}`).toHaveLength(1);
    expect(zeilen[0]).toMatch(/^# Release-Prozess \(REL-1, Stand \d{4}-\d{2}-\d{2}\)$/);
  });

  const mutationen = [
    ["alter Satz kein Teil-Release", (t) => t.replace("**Teil-Umfang (berichtigt 2026-11-27).**", "Es gibt keinen Teil-Release.\n\n**Anderes.**"), "Es gibt keinen Teil-Release"],
    ["Kadenz wieder offener Vorschlag", (t) => t.replace("**Kadenz im formalen Releaseweg REL-1.", "**Kadenz (Vorschlag, Entscheidung beim Betreiber) ("), "Kadenz steht wieder"],
    ["Staging-Kadenz gestrichen", (t) => t.replace("| Staging | alle 12 bis 24 h |", "| Staging | wöchentlich |"), "Staging-Kadenz"],
    ["Produktions-Kadenz gestrichen", (t) => t.replace("| Produktion | 3 bis 7 Tage |", "| Produktion | je Woche |"), "Produktions-Kadenz"],
    ["Mindestabstand gestrichen", (t) => t.replace("Mindestabstand 72 h", "Abstand"), "Mindestabstand"],
    ["Staging nicht als heute-unwirksam", (t) => t.replace("**Heute nicht wirksam:**", "**Wirksam:**"), "heute nicht wirksam"],
    ["7-Tage-Lebensdauer des Kandidaten wieder eingeführt", (t) => t.replace("**keine automatische Frist.** Ein Kandidat verfällt nicht nach sieben Tagen", "Ein Kandidat (Schnitt S) lebt höchstens 7 Tage"), "7-Tage"],
    ["Bildabfrage-Frist geändert", (t) => t.replace("| Bildabfrage (\x60--bild-info\x60, §4) | höchstens 7 Tage |", "| Bildabfrage (\x60--bild-info\x60, §4) | höchstens 14 Tage |"), "Bildabfrage"],
    ["Staging-Frist gestrichen", (t) => t.replace("| Staging-Nachweis (E6, §8) | höchstens 7 Tage |", "| Staging-Nachweis (E6, §8) | ohne Frist |"), "Staging-Nachweis"],
    ["Erneuerung abgelaufener Nachweise gestrichen", (t) => t.replace("**Abgelaufene Nachweise werden erneuert**", "Abgelaufene Nachweise gelten weiter"), "abgelaufene Nachweise werden erneuert"],
    ["Alter allein als Grund für neuen Kandidaten", (t) => t.replace("Alter allein ist kein Grund.", "Auch das Alter allein ist ein Grund."), "konkreten Gründen"],
    ["Versuchsmodell gestrichen", (t) => t.replace("demselben Kandidaten und Digest", "einem neuen Kandidaten"), "Versuchsmodell"],
    ["Routine erzwingt neuen Schnitt", (t) => t.replace("**die Routine erzwingt nie einen neuen Schnitt oder Imagebau**", "die Routine erzwingt neuen Schnitt bei Alter"), "erzwingt"],
    ["Routine prüft Eignung nicht", (t) => t.replace("**Weitere Eignung** des (älteren) Kandidaten prüfen", "Kandidat ansehen"), "weiteren Eignung"],
    ["Wechselregel gestrichen", (t) => t.replace("**nie still geändert**", "ggf. geändert"), "Wechselregel"],
    ["Hotfix-Lage verschwiegen", (t) => t.replace("Eine Hotfix-Regel gibt es nicht", "Ein Hotfix ist möglich"), "Hotfix"],
    ["Selbstprüfung", (t) => t.replace("eine vom Autor verschiedene Stelle", "den Autor"), "Unabhängiges Review"],
    ["Verwechslung von Rollen", (t) => t.replace("Die Entwicklung startet keinen Deploy-Workflow.", "Die Entwicklung startet den Deploy-Workflow."), "Rollentrennung"],
    ["Eigenständiger Folgeauftrag", (t) => t.replace("löst keine Folgeaufträge aus", "löst Folgeaufträge aus"), "Folgeaufträge"],
    ["Rolle Entwicklung baut Bild", (t) => t.replace("Bildbau **vorbereiten**", "Bild bauen"), "Bildbau nur vorbereiten"],
    ["Merge ohne Freigabe", (t) => t.replace("**nur nach ausdrücklicher Merge-Freigabe des Betreibers**", "selbständig"), "Merge nach main"],
    ["Betreiber löst nicht aus", (t) => t.replace("**löst aus**", "nimmt zur Kenntnis"), "Rolle Betreiber"],
    ["Pflichtnachweis Migration gestrichen", (t) => t.replace("**Pflichtnachweis Migration", "**Hinweis"), "Pflichtnachweis Migration"],
    ["Routine gestrichen", (t) => t.replace("## 9. Lesende Kandidatenprüfung für REL-1", "## 9. Sonstiges"), "§9 Routine fehlt"],
    ["Routine löst Deployment aus", (t) => t.replace("Sie löst nie Bildbau oder Deployment aus (§3).", "Sie darf ausliefern."), "löst nie Bildbau"],
    ["Routine aktiviert (Nur Beschreibung ersetzt)", (t) => t.replace("Nur Beschreibung. Sie aktiviert nichts, ändert keinen Workflow, genehmigt keinen Schnitt und kein Deployment und legt keine Statusdatei an.", "Die Routine ist aktiviert und läuft täglich automatisch."), "Routine"],
    ["Wechsel pauschal nur mit neuer Release-ID (§2)", (t) => t.replace("Ein\n  Wechsel ist nur mit **neuem Schnitt S, neuem Digest, neuer Listenzeile, neuer Freigabedatei**", "Ein\n  Wechsel ist nur mit **neuer Release-ID** zulässig: neuem Digest, neuer Listenzeile, neuer Freigabedatei"), "neue Release-ID"],
    ["Wechsel pauschal neue ID (§4)", (t) => t.replace("(neuer Schnitt und Digest; die Release-ID richtet sich nach §2 Wechselregel, für den Erstwechsel bleibt sie `v4-r1`)", "(neue Release-ID, §2 Wechselregel)"), "§4"],
    ["Wechsel pauschal neue ID (§9)", (t) => t.replace("ein neuer Schnitt braucht neuen Digest, neue Listenzeile, neue Freigabedatei und Mitteilung; die Release-ID folgt §2, für den Erstwechsel vor T0 bleibt sie `v4-r1`)", "ein neuer Schnitt braucht neue Release-ID und Mitteilung, §2)"), "Routine-Tabelle"],
    ["Release-ID bleibt v4-r1 gestrichen", (t) => t.replace("Die Release-ID bleibt `v4-r1`", "Die Release-ID wechselt"), "Release-ID bleibt v4-r1"],
    ["#600 als gemergt", (t) => t.replaceAll("eingeführt mit PR #600, Merge-Stand: siehe Git-Historie", "mit PR #600 gemergt"), "#600"],
    ["#600 als noch nicht gemergt", (t) => t.replace("PR #600 (Merge-Stand: siehe Git-Historie)", "PR #600 (noch nicht gemergt)"), "#600"],
    ["Wiederverwendung der Ausnahme nicht ausgeschlossen", (t) => t.replace("Die verbrauchte Ausnahme wird nie wiederverwendet.", "Die Ausnahme darf erneut genutzt werden."), "Ausnahme nie wiederverwendet"],
    ["CI-Hinweis RST-2 gestrichen", (t) => t.replace("; Push und PR können reguläre CI-Workflows auslösen", ""), "CI-Hinweis"],
    ["RST-2 veröffentlicht Bild", (t) => t.replace("; kein Veröffentlichen eines Bilds", "; Bild wird veröffentlicht"), "kein Bild"],
    ["Betreiberhinweis remote.origin.url gestrichen", (t) => t.replace("genau eine URL einstellen", "beliebig viele URLs"), "Review #601"],
    ["Betreiberhinweis Branch-Schutz gestrichen", (t) => t.replace("Der Branch-Schutz für \x60main\x60 muss vor dem Merge für den konkreten Stand geprüft werden. Keine Umgehung.", "Der Branch-Schutz ist eingerichtet"), "Review #601"],
    ["M1 alte Kadenz gilt weiter", (t) => t.replace("**Kadenz im formalen Releaseweg REL-1.", "Es gilt weiter: höchstens ein Release je Woche.\n\n**Kadenz im formalen Releaseweg REL-1."), "Es gilt weiter"],
    ["M6 Merge auch ohne Freigabe bei Sicherheitskorrektur", (t) => t.replace("**nur nach ausdrücklicher Merge-Freigabe des Betreibers**, §7)", "**nur nach ausdrücklicher Merge-Freigabe des Betreibers, bei Sicherheitskorrekturen auch ohne**, §7)"), "Merge-Freigabe"],
    ["M7 Kandidat darf still nachgebessert werden", (t) => t.replace("**nie still geändert** (kein Nachbessern", "**nie still geändert** (außer: er darf still nachgebessert werden; kein Nachbessern"), "still"],
    ["RST-2 #601 wieder in Review", (t) => t.replace("Ausführungsmodus mit PR #601 gemergt, c9a1f8d1", "Ausführungsmodus PR #601 noch in Review"), "#601"],
    ["Routine gibt frei", (t) => t.replace("gibt nichts frei.", "gibt frei."), "keine Workflow-Änderung/Freigabe"],
    ["Entscheidung neuer Kandidat gestrichen", (t) => t.replace("**Neuer Kandidat ja/nein**", "Einschätzung"), "ja/nein"],
    ["T1 §11 gestrichen", (t) => t.replace("## 11. Testrelease (synthetischer Live-Testbetrieb, Betreiberentscheidung 2026-11-29)", "## 11. Sonstiges"), "§11 Testrelease fehlt"],
    ["T2 Testrelease als Marktrelease", (t) => t.replace("**Kein Marktrelease.**", "**Zugleich Marktrelease.**"), "Kein Marktrelease"],
    ["T3 Gates für Testrelease gelockert", (t) => t.replace("G1 bis G10 gelten unverändert", "G1 bis G10 gelten teilweise"), "Gates unverändert"],
    ["T4 Paketstatus beschönigt", (t) => t.replace("der Paketstatus wird dafür nicht geändert", "der Paketstatus wird dafür auf DONE gesetzt"), "wahrem Paketstatus"],
    ["T5 Sicherheitsbefunde versteckt", (t) => t.replace("werden nicht versteckt", "werden weggelassen"), "nicht verstecken"],
    ["T6 Fristen mit aufgehoben", (t) => t.replace("Sicherung höchstens 26 h, Restore-Probe und Widerrufbuch-Probe höchstens 35 Tage (G6)", "keine weiteren Fristen"), "bleibenden Fristen"],
    ["T7 Annahme macht Paket fertig", (t) => t.replace("eine Annahme in der Freigabedatei macht kein Paket fertig", "eine Annahme gilt als Abschluss"), "Status bleibt wahr"],
    ["T8 Testrelease-Zeile ohne Gates", (t) => t.replace("alle Gates G1 bis G10 GO wie bei Produktion", "ohne Gates"), "Kadenz-Zeile Testrelease"],
    ["T10 Sicherheitsbefund darf nur blockieren statt blockiert", (t) => t.replace("blockiert den Kandidaten, außer der Betreiber nimmt ihn einzeln mit Risiko und Gegenmaßnahme an", "darf den Kandidaten blockieren"), "nicht nur 'darf blockieren'"],
    ["T10b Ausnahme der Einzelannahme gestrichen", (t) => t.replace("blockiert den Kandidaten, außer der Betreiber nimmt ihn einzeln mit Risiko und Gegenmaßnahme an", "blockiert den Kandidaten"), "nicht nur 'darf blockieren'"],
    ["T11 G8/G9 als erfüllt statt Annahme", (t) => t.replace("sind dafür per Betreiber-Annahme GO; die Befunde bleiben offen", "werden dafür über die Betreiber-Einträge erfüllt"), "Befunde bleiben offen"],
    ["T12 Datenschutz nicht genannt", (t) => t.replace("Gefahr für Daten (auch Datenschutz), Zugänge", "Gefahr für Daten, Zugänge"), "Datenschutz"],
    ["T13 Einzelannahme-Tabelle gestrichen", (t) => t.replace("**Einzelannahme der sieben Sicherheits- und Datenbefunde", "**Weitere Hinweise"), "Tabelle Einzelannahme"],
    ["T14 Zeile K4-P1 gestrichen", (t) => t.replace(/^\| K4-P1 \|.*\n/m, ""), "Einzelannahme-Zeile fehlt: K4-P1"],
    ["T9 Mindestabstand für Produktion aufgehoben", (t) => t.replace("Mindestabstand 72 h zwischen zwei Releases bleibt", "Mindestabstand 72 h zwischen zwei Releases entfällt"), "pauschal aufgehoben"],
  ];
  for (const [name, mut, erwartet] of mutationen) {
    it(`Mutation „${name}“ wird erkannt`, () => {
      const m = mut(ORIGINAL);
      expect(m, "Mutation hat nichts geändert").not.toBe(ORIGINAL);
      const b = befunde(m);
      expect(b.length).toBeGreaterThan(0);
      expect(b.join(" | ").toLowerCase()).toContain(erwartet.toLowerCase());
    });
  }
});

/* --------------------------------------------------------------------------
   Entwurf der Freigabedatei v4-r1 (Review B1/C3): Liegeort, ID-Mengen, Statusangabe im Grund, Einzelannahme der sieben Sicherheitsbefunde
   -------------------------------------------------------------------------- */
const ENTWURF_PFAD = "docs/acc45/vorlagen/v4-r1.freigabe.ENTWURF.json";
const ENTWURF_ORIGINAL = JSON.parse(readFileSync(join(WURZEL, ENTWURF_PFAD), "utf8"));
/* Final Release 19.12.2026 (R8 Option B2): WP-07b ist jetzt INTEGRATED und nicht mehr in der offenen G9-Vorschau der SSOT. */
const SIEBEN = ["ABN-S2", "ABN-S2-b", "ABN-S2-de", "ABN-A2", "K4-P1", "WP-14c"];
const STANDARD_GRUND = /^Synthetischer Live-Testbetrieb \(Betreiberentscheidung 2026-11-29\); Paketstatus (\S+) bleibt unverändert; keine Marktfreigabe$/;

/** Verletzte Regeln des Entwurfs (leer = in Ordnung). ssotStatus: id -> Status; g9Ids: IDs der G9-Vorschau aus der SSOT. */
function entwurfBefunde(e, pfad, ssotStatus, g9Ids) {
  const b = [];
  if (/(^|\/)releases\//.test(pfad)) b.push("Entwurf liegt unter releases/ (dort wertet das Werkzeug jede Fassung aus, E15)");
  const befunde = Array.isArray(e.akzeptierteBefunde) ? e.akzeptierteBefunde : [];
  const pakete = Array.isArray(e.akzeptiertePakete) ? e.akzeptiertePakete : [];
  const idsB = befunde.map((x) => x.id).sort();
  if (JSON.stringify(idsB) !== JSON.stringify([...g9Ids].sort())) b.push("ID-Menge akzeptierteBefunde weicht von der G9-Vorschau der SSOT ab: " + idsB.join(",") + " <> " + [...g9Ids].sort().join(","));
  for (const [liste, eintraege] of [["akzeptiertePakete", pakete], ["akzeptierteBefunde", befunde]]) {
    for (const x of eintraege) {
      if (SIEBEN.includes(x.id)) {
        if (x.grund !== null) b.push(liste + " " + x.id + ": grund muss null sein (Einzelannahme, kein Standardgrund)");
        continue;
      }
      const m = typeof x.grund === "string" ? STANDARD_GRUND.exec(x.grund) : null;
      if (!m) { b.push(liste + " " + x.id + ": grund weicht vom Standardwortlaut ab"); continue; }
      if (m[1] !== ssotStatus[x.id]) b.push(liste + " " + x.id + ": Status " + m[1] + " im grund, SSOT " + ssotStatus[x.id]);
    }
  }
  for (const id of SIEBEN) if (!befunde.some((x) => x.id === id)) b.push("akzeptierteBefunde: " + id + " fehlt");
  return b;
}

describe("Entwurf v4-r1.freigabe.ENTWURF.json: Einzelannahme und Bindung an die SSOT", () => {
  let ssotStatus; let g9Ids; let schemaFehler;
  beforeAll(async () => {
    const m = await import("../werkzeug/release-pruefung.mjs");
    const ssot = JSON.parse(readFileSync(join(WURZEL, "docs/acc45/work-packages.json"), "utf8"));
    ssotStatus = Object.fromEntries(ssot.pakete.map((p) => [p.id, p.status]));
    g9Ids = m.g9Befunde(ssot, null, m.KONFIG_STANDARD).gruende.map((g) => g.split(" (")[0]);
    schemaFehler = m.freigabeSchema;
  });

  it("der echte Entwurf verletzt keine Regel", () => {
    expect(entwurfBefunde(ENTWURF_ORIGINAL, ENTWURF_PFAD, ssotStatus, g9Ids)).toEqual([]);
  });

  it("Schema (G10) lehnt die null-Gründe fail-closed ab, bis der Betreiber begründet", () => {
    const fe = schemaFehler(ENTWURF_ORIGINAL).filter((x) => /akzeptiert/.test(x));
    expect(fe.join(" | ")).toContain("akzeptierteBefunde");
    const gefuellt = structuredClone(ENTWURF_ORIGINAL);
    for (const l of ["akzeptiertePakete", "akzeptierteBefunde"]) for (const x of gefuellt[l]) if (x.grund === null) x.grund = "Betreiber: Risiko bewertet, Gegenmaßnahme benannt";
    expect(schemaFehler(gefuellt).filter((x) => /akzeptiert/.test(x))).toEqual([]);
  });

  const mutationen = [
    ["Standardgrund bei ABN-S2 wieder vorbefüllt", (e) => { e.akzeptierteBefunde.find((x) => x.id === "ABN-S2").grund = "Synthetischer Live-Testbetrieb (Betreiberentscheidung 2026-11-29); Paketstatus BLOCKED bleibt unverändert; keine Marktfreigabe"; }, "grund muss null sein"],
    ["Standardgrund bei K4-P1 wieder vorbefüllt", (e) => { e.akzeptierteBefunde.find((x) => x.id === "K4-P1").grund = "irgendein Grund"; }, "grund muss null sein"],
    ["Standardgrund bei WP-14c in akzeptiertePakete vorbefüllt", (e) => { e.akzeptiertePakete.find((x) => x.id === "WP-14c").grund = "irgendein Grund"; }, "akzeptiertePakete WP-14c"],
    ["Befund aus der Liste entfernt (ID-Menge)", (e) => { e.akzeptierteBefunde = e.akzeptierteBefunde.filter((x) => x.id !== "RST-3"); }, "ID-Menge"],
    ["unbekannter Befund hinzugefügt (ID-Menge)", (e) => { e.akzeptierteBefunde.push({ id: "WP-99x", grund: "x" }); }, "ID-Menge"],
    ["falscher Status im Grund", (e) => { const x = e.akzeptierteBefunde.find((y) => y.id === "RST-3"); x.grund = x.grund.replace(/Paketstatus \S+ bleibt/, "Paketstatus DONE bleibt"); }, "Status DONE"],
    ["Standardgrund eines übrigen Eintrags verändert", (e) => { e.akzeptiertePakete.find((x) => x.id === "WP-16").grund = "egal"; }, "Standardwortlaut"],
    ["Befund einer der offenen Sicherheitsbefunde fehlt", (e) => { e.akzeptierteBefunde = e.akzeptierteBefunde.filter((x) => x.id !== "WP-14c"); }, "WP-14c fehlt"],
  ];
  for (const [name, mut, erwartet] of mutationen) {
    it(`Mutation „${name}“ wird erkannt`, () => {
      const e = structuredClone(ENTWURF_ORIGINAL);
      mut(e);
      expect(JSON.stringify(e)).not.toBe(JSON.stringify(ENTWURF_ORIGINAL));
      const b = entwurfBefunde(e, ENTWURF_PFAD, ssotStatus, g9Ids);
      expect(b.length).toBeGreaterThan(0);
      expect(b.join(" | ")).toContain(erwartet);
    });
  }

  it("Mutation „Entwurf unter releases/“ wird erkannt", () => {
    const b = entwurfBefunde(ENTWURF_ORIGINAL, "docs/acc45/releases/v4-r1.freigabe.ENTWURF.json", ssotStatus, g9Ids);
    expect(b.join(" | ")).toContain("releases/");
  });
});
