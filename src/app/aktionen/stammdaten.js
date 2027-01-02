/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { uid } from "../../lib/format.js";
import { RADIUS_VORGABE, EINSATZORT_RADIUS_VORGABE, einsatzortAmVerwendet } from "../../../server/lib/geo.mjs";
import { waehltEinheit, eigeneEinheitVon, uebergabeAm, besetzung, uebergabenVon, tabelleCSV, vollExport, lohnWarnung, planAnteilHinweis, lohnZwischenstandHinweis, monatUnvollendet, ungepruefteIstZeiten, lohnBegleitdatei, UNGEPRUEFT_RUECKFRAGE, datevCSV, datevSaetze, lohnexportStand, EXPORT_STAND, lohnausgabeDateiname, lohnausgabeText, importGegenBestand, importOrgAufloesen, betriebMitKonten } from "../../lib/fachlogik.js";
import { einheitAm } from "../../../server/lib/fachpruefung.mjs";
import { lade } from "../../lib/download.js";
import { dateiTeil } from "../../lib/dateiname.js";
import { darf } from "../../lib/berechtigung.js";
import { stammdatenAenderbar, stammdatenPruefen } from "../../lib/stammdaten-person.js";
import { exportWarnung } from "../../istdaten.js";
import { ZUSCHLAGSBASIS_HINWEIS } from "../../../server/lib/monatsabschluss.mjs";
import { folgeDienst } from "../../komponenten/uebersichten-daten.js";
import { lohnDateiPruefung, lohnLayoutDatei, fehlerZeilen, layoutVon } from "../../lib/lohn-layouts.js";
import * as SP from "../../speicher.js";

export function aktionenStammdaten(k) {
  const { mUpd, melde, serverstandNachladen, setAusgabe, setImp, sitz } = k;
  return {
      /* --- Beschäftigungsform, Standorte, Import, Dienstbuch --- */
      setzePerson: (pid, k, v) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => p.id === pid ? { ...p, [k]: v } : p) }), null),
      setzeBeschaeftigung: (pid, modus) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => {
        if (p.id !== pid) return p;
        if (modus === "springer") return { ...p, springer: true, teilzeit: null };
        if (modus === "voll") return { ...p, springer: false, teilzeit: null };
        return { ...p, springer: false, teilzeit: { aktiv: true, modus,
          wochentage: (p.teilzeit && p.teilzeit.wochentage) || [0, 1, 2, 3, 4] } };
      }) }), "Beschäftigungsform geändert"),
      /* Stammdaten (Vorname, Nachname, Funktion, Personalnummer) in einem Speichervorgang. Geprüft wird hier noch einmal gegen den
         Bestand im Speicher (Rolle, Rang, Form, Eindeutigkeit der Nummer); verbindlich bleibt der Server (staff.edit, Rang einer
         Leitung, Eindeutigkeit der Personalnummer mit Verlauf). Rückgabe: true oder { fehler }. */
      setzeStammdaten: (pid, roh) => {
        const p = ((sitz && sitz.mandant && sitz.mandant.personen) || []).find((x) => String(x.id) === String(pid));
        if (!p) { melde("Die Person wurde nicht gefunden."); return { fehler: "Die Person wurde nicht gefunden." }; }
        if (!stammdatenAenderbar(sitz, p)) {
          const fehler = "Die Stammdaten dieser Person ändert nur, wer dafür berechtigt ist.";
          melde(fehler); return { fehler };
        }
        const r = stammdatenPruefen(sitz.mandant, p, roh);
        if (!r.ok) { melde(r.fehler); return { fehler: r.fehler }; }
        if (!r.geaendert) { melde("Es gab nichts zu ändern."); return true; }
        const name = `${r.felder.vorname || p.vorname} ${r.felder.nachname || p.nachname}`.trim();
        mUpd((m) => ({ ...m, personen: m.personen.map((x) => (String(x.id) === String(pid) ? { ...x, ...r.felder } : x)) }),
          "Stammdaten geändert");
        melde(`Stammdaten von ${name} gespeichert.`);
        return true;
      },
      toggleWochentag: (pid, i) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => {
        if (p.id !== pid || !p.teilzeit) return p;
        const w = p.teilzeit.wochentage || [];
        return { ...p, teilzeit: { ...p.teilzeit, wochentage: w.includes(i) ? w.filter((x) => x !== i) : [...w, i].sort() } };
      }) }), null),
      /* ------------------------------ Standorte ------------------------
         Anlegen ist ein Verwaltungsvorgang, keine Vertragsänderung mehr —
         ein neuer Standort ist leer und kostet nichts. Was zählt, ist,
         ob er später über die Schwelle in standorte.js hinauswächst;
         das zeigt die Standorte-Seite an, ohne etwas zu blockieren. */
      standortAnlegen: (name, bundesland) => mUpd((m) => ({
        ...m,
        standorte: [...(m.standorte || []),
          { id: uid("st"), name: String(name).trim(), bundesland: bundesland || m.bundesland, radius: RADIUS_VORGABE }],
      }), `Standort „${String(name).trim()}" angelegt`),
      setzeStandort: (id, k, v) => mUpd((m) => ({ ...m, standorte: (m.standorte || []).map((s2) => s2.id === id ? { ...s2, [k]: v } : s2) }), null),
      /* Mehrere Felder in einem Speichervorgang — etwa beide Koordinaten aus
         „Aktuelle Position übernehmen". */
      setzeStandortFelder: (id, felder) => mUpd((m) => ({ ...m, standorte: (m.standorte || []).map((s2) => s2.id === id ? { ...s2, ...felder } : s2) }), null),
      /* Geo-Prüfung beim Stempeln: schalten darf nur die Leitung; wann und von
         wem eingeschaltet wurde, setzt der Server. */
      /* Einschalten nur mit der Bestätigung der betrieblichen Prüfung; der
         Server verlangt das Merkmal in derselben Anfrage und speichert es nie. */
      setzeGeoPruefung: (an) => mUpd((m) => {
        const e = { ...(m.einstellungen || {}), geoPruefung: !!an };
        if (an) e.geoPruefungBestaetigt = true; else delete e.geoPruefungBestaetigt;
        return { ...m, einstellungen: e };
      }, an ? "Standortprüfung beim Stempeln eingeschaltet" : "Standortprüfung beim Stempeln ausgeschaltet"),
      /* Resturlaub-Hinweise (E-14): nur org.edit; wann und von wem, setzt der Server. */
      setzeResturlaubModus: (modus) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), resturlaubHinweise: modus } }),
        `Resturlaub-Hinweise: ${modus === "aus" ? "ausgeschaltet" : modus === "automatisch" ? "automatisch" : "nach Bestätigung"}`),
      /* Urlaubskonto und Fristen: eigener Serverweg, danach den gespeicherten Stand nachladen. */
      urlaubskonto: async (aktion, angaben) => {
        /* Erst das eigene Speichern abschließen: sonst liefe es danach mit dem alten ETag in einen Konflikt. */
        await SP.schreibenAbschliessen();
        if (SP.schreibenAusstehend()) return { fehler: "Es sind noch nicht alle Änderungen gespeichert. Bitte kurz warten und erneut versuchen." };
        try { await SP.urlaubskontoSenden(aktion, angaben); }
        catch (e) { return { fehler: e.message }; }
        return { ok: true, neu: await serverstandNachladen(null) };
      },
      /* Wiedereintritt: eigener Serverweg, danach den gespeicherten Stand nachladen. */
      wiedereintritt: async (angaben) => {
        try { await SP.schreibenAbschliessen(); }
        catch (e) { return { fehler: (e && e.message) || "Es sind noch nicht alle Änderungen gespeichert. Bitte kurz warten und erneut versuchen." }; }
        if (SP.schreibenAusstehend()) return { fehler: "Es sind noch nicht alle Änderungen gespeichert. Bitte kurz warten und erneut versuchen." };
        try { await SP.wiedereintrittSenden(angaben); }
        catch (e) { return { fehler: (e && e.message) || "Der Wiedereintritt ließ sich nicht eintragen." }; }
        return { ok: true, neu: await serverstandNachladen(null).catch(() => null) };
      },
      /* Offline-Stempel vertrauen (WP-07): nur org.edit; wann und von wem, setzt der Server. */
      setzeOfflineVertrauen: (an) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), offlineStempelVertrauen: !!an } }),
        an ? "Stempeln ohne Netz: Prüfung gelockert" : "Stempeln ohne Netz: wieder streng geprüft"),
      /* Kontobeginn der Stundenkonten (ANW-T01-1): nur org.edit, nach dem letzten Abschluss; wann und von wem, setzt der Server. */
      setzeKontobeginn: (tag) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), kontobeginn: tag } }),
        `Stundenkonten beginnen am ${String(tag).split("-").reverse().join(".")}`),
      /* Startsaldo je Person (E-KONTO-2 B): Stunden zum Kontobeginn oder null (entfernen). Nur org.edit, nur mit Kontobeginn, nicht
         mehr nach einem Abschluss ab dem Kontobeginn; wann und von wem, setzt der Server (rechte.mjs startsaldoZusammen). */
      setzeStartsaldo: (personId, stunden, name) => mUpd((m) => {
        const kb = m.einstellungen && typeof m.einstellungen.kontobeginn === "string" ? m.einstellungen.kontobeginn : null;
        return { ...m, personen: (m.personen || []).map((p) => {
          if (String(p.id) !== String(personId)) return p;
          /* Entfernen: ausdrücklich null senden — ein fehlendes Feld liest der Server als „unverändert“ (Review B2). */
          if (stunden === null) return { ...p, startsaldo: null };
          return { ...p, startsaldo: { ab: kb, stunden } };
        }) };
      }, stunden === null ? `Startsaldo von ${name || "der Person"} entfernt` : `Startsaldo von ${name || "der Person"}: ${String(stunden).replace(".", ",")} h`),
      /* Buchung im Stundenkonto von Hand (Nr. 97): Korrektur oder Auszahlung anhängen. Nur org.edit, nur nach dem letzten
         Abschluss; Gespeichertes bleibt, wann und von wem setzt der Server (rechte.mjs kontobuchungenZusammen). */
      bucheStundenkonto: (personId, buchung, name) => {
        const eintrag = { id: uid("kb"), ...buchung };
        mUpd((m) => ({ ...m, personen: (m.personen || []).map((p) => (String(p.id) !== String(personId) ? p
          : { ...p, kontobuchungen: [...(Array.isArray(p.kontobuchungen) ? p.kontobuchungen : []), eintrag] })) }),
        `${buchung.art === "auszahlung" ? "Auszahlung" : "Korrektur"} im Stundenkonto von ${name || "der Person"}: ${String(buchung.stunden).replace(".", ",")} h`);
      },
      /* Jahreswechsel der Stundenkonten (E-KONTO-3 A): Regel je Jahr oder null (eigene Regel entfernen). Nur org.edit, nur
         Jahre ohne Abschluss; wann und von wem, setzt der Server (rechte.mjs uebertragZusammen). */
      setzeKontoUebertrag: (jahr, regel) => mUpd((m) => {
        const e = { ...(m.einstellungen || {}) };
        const r = { ...(e.stundenkontoUebertrag && typeof e.stundenkontoUebertrag === "object" ? e.stundenkontoUebertrag : {}) };
        if (regel) r[String(jahr)] = regel; else delete r[String(jahr)];
        e.stundenkontoUebertrag = r;
        return { ...m, einstellungen: e };
      }, `Jahreswechsel ${jahr}: ${!regel ? "keine eigene Regel (voller Übertrag)" : regel.art === "voll" ? "voller Übertrag"
        : regel.art === "neustart" ? "Neustart bei 0" : "Übertrag begrenzt"}`),
      /* Prüfmodus der Standortprüfung (WP-20): nur die Leitung; „pflicht" mit Bestätigung in derselben
         Anfrage (Mitbestimmung), Wann/Wer setzt der Server. */
      setzeGeoModus: (modus) => mUpd((m) => {
        const e = { ...(m.einstellungen || {}), geoModus: modus };
        if (modus === "pflicht") e.geoPruefungBestaetigt = true; else delete e.geoPruefungBestaetigt;
        return { ...m, einstellungen: e };
      }, modus === "pflicht" ? "Standortprüfung verpflichtend gestellt" : "Standortprüfung auf Hinweis gestellt"),
      /* Einsatzorte (WP-20): getrennt von den Standorten. */
      einsatzortAnlegen: (name) => mUpd((m) => ({ ...m,
        einsatzorte: [...(m.einsatzorte || []), { id: uid("eo"), name, art: "sonstiger", aktiv: true, radius: EINSATZORT_RADIUS_VORGABE }] }), `Einsatzort „${name}“ angelegt`),
      setzeEinsatzort: (id, felder) => mUpd((m) => ({ ...m,
        einsatzorte: (m.einsatzorte || []).map((o) => o.id === id ? { ...o, ...felder } : o) }), null),
      loescheEinsatzort: (id) => mUpd((m) => {
        const n = (m.dienstarten || []).filter((d) => d.ortModus === "einsatzort" && d.einsatzortId === id).length;
        if (n) { melde(`Der Einsatzort wird noch von ${n} Dienstart(en) verwendet.`); return m; }
        const t = einsatzortAmVerwendet(m, id);
        if (t) { melde(`Der Einsatzort wird noch in ${t} Tageszuordnung(en) verwendet.`); return m; }
        return { ...m, einsatzorte: (m.einsatzorte || []).filter((o) => o.id !== id) };
      }, "Einsatzort gelöscht"),
      /* Tageszuordnung eines Einsatzorts (Geo P2, ISSUE:12): null entfernt den Eintrag (Fallback auf Dienstart). */
      setzeEinsatzortAm: (personId, datum, eintrag) => mUpd((m) => {
        const key = `${personId}|${datum}`;
        const next = { ...(m.einsatzortAm && typeof m.einsatzortAm === "object" && !Array.isArray(m.einsatzortAm) ? m.einsatzortAm : {}) };
        if (!eintrag) {
          delete next[key];
          return { ...m, einsatzortAm: next };
        }
        next[key] = {
          ortModus: eintrag.ortModus,
          ...(eintrag.ortModus === "einsatzort" ? { einsatzortId: eintrag.einsatzortId } : {}),
          ...(eintrag.dienstId ? { dienstId: eintrag.dienstId } : {}),
        };
        return { ...m, einsatzortAm: next };
      }, "Einsatzort für den Tag aktualisiert"),
      /* Planfreigabe als Pflicht (WP-23): nur org.edit und plan.publish (Leitung); wann und von wem, setzt der Server. */
      setzePlanFreigabePflicht: (an) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), planFreigabePflicht: !!an } }),
        an ? "Planfreigabe aktiviert" : "Planfreigabe ausgeschaltet"),
      /* Entwürfe vor dem Betriebsrat verbergen (WP-23 Option C, FB1-13): nur org.edit und plan.publish (Leitung); nur boolean. */
      setzeBrEntwurfVerbergen: (an) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), brEntwurfVerbergen: !!an } }),
        an ? "Entwurfsschutz für den Betriebsrat aktiviert" : "Entwurfsschutz für den Betriebsrat ausgeschaltet"),
      /* Jugendarbeitsschutz „mehrschichtig" (Nachprüfung WP-11, N-08 b): nur org.edit (Leitung);
         wann und von wem, setzt der Server. */
      setzeJugendMehrschichtig: (an) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), jugendschutz: { mehrschichtig: !!an } } }),
        an ? "Als mehrschichtiger Betrieb hinterlegt" : "Nicht mehr als mehrschichtiger Betrieb hinterlegt"),
      /* § 5 Abs. 2 ArbZG: { bereich, frist, nachweis } oder null (zurücknehmen). Nur org.edit; wann und von wem, setzt der Server. */
      setzeRuhezeitAbs2: (wert) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), ruhezeitAusnahmeAbs2: wert } }),
        wert ? "Ausnahme nach § 5 Abs. 2 ArbZG eingetragen" : "Ausnahme nach § 5 Abs. 2 ArbZG zurückgenommen"),
      /* W214 (N-09): Art der Vertretung — nur org.edit (Leitung) und nur mit Schalter; Wann/Wer setzt der Server. null entfernt. */
      setzeVertretungArt: (art) => mUpd((m) => ({ ...m,
        einstellungen: { ...(m.einstellungen || {}), vertretungArt: art ? { art } : null } }),
        art ? "Art der Vertretung festgelegt" : "Art der Vertretung entfernt"),
      loescheStandort: (id) => mUpd((m) => {
        const standorte = Array.isArray(m.standorte) ? m.standorte : [];
        if (!standorte.some((s2) => s2 && s2.id === id)) return m;
        if (standorte.length <= 1) { melde("Der Betrieb braucht mindestens einen Standort."); return m; }
        const erster = standorte[0].id;
        const n = (m.einheiten || []).filter((e) => e && (e.standortId || erster) === id).length;
        if (n) { melde(`Dem Standort sind noch ${n} Einheiten zugeordnet.`); return m; }
        return { ...m, standorte: standorte.filter((s2) => s2.id !== id) };
      }, "Standort gelöscht"),
      oeffneImport: () => setImp(true),
      importieren: (zeilen, anlegen) => mUpd((m) => {
        /* IMP-1 Review: nur übernehmbare Zeilen (ok true) werden angelegt; zielId wird hier nie gelesen —
           eine Dublette (ok false) führt zu keinem Schreibpfad, auch nicht zu einer Aktualisierung.
           Eintritt leer (null): zugehoerigkeit.ab und rolleSeit bleiben bewusst null; die Leser
           (einheitAm, rolleAm, zugehoerigkeitsAbschnitte) lesen leeres ab als „von Anfang an“. */
        /* Datenreview PR #130 (3): vor dem Anlegen gegen den aktuellen Bestand (m.personen) — eine vorhandene
           Personalnummer wird nie angelegt, die Zeile mit Fehler übersprungen. */
        const gegen = importGegenBestand(m.personen, zeilen.filter((z) => z.ok === true));
        /* B-I1: Fehlende Einheiten/Qualifikationen nur mit Haken UND org.edit (Leitung) anlegen, sonst Zeile überspringen
           (importOrgAufloesen in src/lib/fachlogik.js, Regel wie im Dateiimport IMP-5). */
        const org = importOrgAufloesen(m, gegen.uebernehmen, anlegen === true && darf(sitz, "org.edit"));
        const uebersprungen = [...gegen.uebersprungen, ...org.uebersprungen];
        const neue = org.uebernehmen.map(({ zeile: z, einheitId: eid, qualifikationen }) => {
          return { id: uid("p"), vorname: z.vorname, nachname: z.nachname, funktion: z.funktion,
            email: z.email || "", personalnummer: z.personalnummer || "",
            zugehoerigkeit: [{ ab: z.eintritt || null, einheitId: eid }], eintritt: z.eintritt || null, austritt: null,
            wochenstunden: z.wochenstunden, urlaubsanspruch: z.urlaubsanspruch, urlaubsuebertrag: 0, stundenuebertrag: 0,
            qualifikationen, einschraenkungen: {}, teilzeit: z.teilzeit, springer: false,
            rolle: z.rolle, bereich: ["leitung", "planer", "betriebsrat"].includes(z.rolle) ? "ALLE" : eid,
            rolleSeit: z.eintritt || null, status: "aktiv" };
        });
        const neuE = org.neueEinheiten.length, neuQ = org.neueQualifikationen.length;
        melde(`${neue.length} Personen übernommen.`
          + (neuE || neuQ ? ` Neu angelegt: ${neuE} Einheiten, ${neuQ} Qualifikationen.` : "")
          + (uebersprungen.length ? ` Übersprungen: ${uebersprungen.map((u) => u.fehler).join("; ")}.` : ""));
        return neue.length || neuE || neuQ ? { ...org.mandant, personen: [...m.personen, ...neue] } : m;
      }, "Personal importiert"),
      /* M-8: bezug = Kennung des berichtigten Eintrags (Art „berichtigung“); Wer und Wann setzt der Server. */
      dienstbuchEintrag: (datum, art, text, einheitId = null, bezug = null) => mUpd((m) => ({ ...m, dienstbuch: [
        { id: uid("db"), datum, art, text, zeit: new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }),
          durch: sitz.person ? `${sitz.person.vorname} ${sitz.person.nachname}` : "", vonId: sitz.person ? sitz.person.id : null,
          einheitId: waehltEinheit(sitz) ? einheitId : eigeneEinheitVon(sitz), ...(bezug ? { bezug: String(bezug) } : {}) }, ...(m.dienstbuch || [])] }), "Dienstbucheintrag"),

      melden: melde,
      /* --- Schichtübergabe --- */
      uebergabeSpeichern: (datum, dienstId, f, einheitWahl = null) => mUpd((m) => {
        if (!String((f && f.lage) || "").trim()) return m;
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const einheitId = waehltEinheit(sitz) ? einheitWahl : (sitz && sitz.person ? eigeneEinheitVon(sitz) : null);
        if (uebergabeAm(m, datum, dienstId, einheitId)) { melde("Für diese Schicht und Einheit gibt es schon eine Übergabe."); return m; }
        const b = besetzung(m, datum)[dienstId];
        if (!b || !Array.isArray(b.personen)) return m;
        const beteiligt = einheitId ? b.personen.filter((p) => einheitAm(p, datum) === einheitId) : b.personen;
        const folge = folgeDienst(m, dienstId);   // E-11: die tatsächlich folgende Schicht (der Server setzt sie ebenso)
        const von = sitz.person ? `${sitz.person.vorname || ""} ${sitz.person.nachname || ""}`.trim() : "";
        melde("Übergabe abgeschlossen. Sie ist ab jetzt unveränderlich.");
        return { ...m, uebergaben: [{ id: uid("u"), datum, dienstId, einheitId,
          lage: f.lage, offen: f.offen || "", vorkommnis: f.vorkommnis || "", material: f.material || "",
          von,
          an: folge ? folge.name : null, zeit: jetzt, personen: beteiligt.map((p) => p.id),
          ergaenzungen: [] }, ...uebergabenVon(m)] };
      }, "Übergabe erfasst"),
      uebergabeErgaenzen: (datum, dienstId, text, einheitWahl = null) => mUpd((m) => {
        if (!String(text || "").trim()) return m;
        const ziel = uebergabeAm(m, datum, dienstId, waehltEinheit(sitz) ? einheitWahl : (sitz && sitz.person ? eigeneEinheitVon(sitz) : null));
        if (!ziel) return m;
        const von = sitz.person ? `${sitz.person.vorname || ""} ${sitz.person.nachname || ""}`.trim() : "";
        return { ...m,
          uebergaben: uebergabenVon(m).map((u) => u === ziel
            ? { ...u, ergaenzungen: [...(u.ergaenzungen || []),
                { zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
                  von, text }] }
            : u) };
      }, "Ergänzung angehängt"),

      /* --- Gespeicherte Ansichten --- */
      speichereAnsicht: (bereich, name, zustand) => mUpd((m) => ({ ...m,
        ansichten: [...(m.ansichten || []), { id: uid("v"), personId: sitz.person.id,
          bereich, name: name.trim(), zustand }] }), null),
      loescheAnsicht: (id) => mUpd((m) => ({ ...m,
        ansichten: (m.ansichten || []).filter((a) => a.id !== id) }), null),

      /* --- Datenmitnahme --- */
      exportTabelle: (name, zeilen) => {
        const inhalt = tabelleCSV(zeilen);
        /* W5 (Exportwege): Dateiname mit Umlauten (dateiTeil), Zeichensatz ausdrücklich. */
        const datei = `${dateiTeil(sitz.mandant.name)}_${dateiTeil(name)}.csv`;
        if (lade(datei, inhalt, "text/csv;charset=utf-8")) {
          const tabelle = ["personen", "dienstplan", "abwesenheiten", "erfassung", "anfragen", "qualifikationen", "protokoll"].includes(name) ? name : "sonstige";
          void SP.csvExportAudit({ art: "datenmitnahme-tabelle", tabelle, zeilen: zeilen.length });
          melde(`${zeilen.length} Zeilen ausgegeben.`);
        } else setAusgabe({ titel: name, inhalt });
      },
      exportAlles: () => {
        const t = vollExport(sitz.mandant);
        let n = 0, zeilenGesamt = 0, fehlgeschlagen = 0;
        for (const [k, zeilen] of Object.entries(t)) {
          if (!zeilen.length) continue;
          if (!lade(`${dateiTeil(sitz.mandant.name)}_${k}.csv`, tabelleCSV(zeilen), "text/csv;charset=utf-8")) {
            fehlgeschlagen++;
            continue;
          }
          zeilenGesamt += zeilen.length;
          n++;
        }
        if (n > 0) void SP.csvExportAudit({ art: "datenmitnahme-alles", dateien: n, zeilen: zeilenGesamt });
        if (fehlgeschlagen) {
          melde(`${n} von ${n + fehlgeschlagen} Downloads gestartet. Bitte die fehlenden Tabellen einzeln über „CSV“ öffnen.`);
          return;
        }
        if (!n) { melde("Keine Tabellen mit Daten vorhanden."); return; }
        melde(`${n} Dateien ausgegeben. Sie enthalten nicht alle gespeicherten Daten; mehr enthält die Vollausgabe unter „Sicherung außer Haus“.`);
      },

      /* --- DATEV --- */
      /* `wahl.mitPlan`: die ausdrücklich vorläufige Ausgabe mit Planzeit; ohne sie nie künftige Planzeiten. */
      exportDATEV: (ym, wahl) => {
        /* Dateiformat (src/lib/lohn-layouts.js): ohne Wahl oder mit „standard“ unverändert; die anderen Anordnungen setzen das Recht
           auf die Abrechnungsdaten voraus (account.view.all, wie der Menüpunkt) — verbindlich bleibt der Server, der den Bestand
           der Sicht ohnehin nur im Umfang der Rolle liefert. */
        const layout = layoutVon(wahl && wahl.layout).id;
        if (layout !== "standard" && !darf(sitz, "account.view.all")) { melde("Dieses Dateiformat steht dir nicht zur Verfügung. Es wurde keine Datei erstellt."); return; }
        /* Ist-Zeiten zur Prüfung (WP-17, W1): Die Datei rechnet dort vorläufig
           mit der Planzeit — vor dem Download ausdrücklich sagen. */
        /* Sichtumfang der Ausgabe (K3-30): Alle personenbezogenen Teile der Rückfrage (Prüffälle, Lücken, Zahlen) rechnen über
           dieselben Personen wie die Datei und die Begleitdatei, nicht über den ganzen Betrieb. */
        const m = betriebMitKonten(sitz, sitz.mandant);
        const roh = lohnWarnung(m, ym, exportWarnung(m, ym));
        /* Der Hinweis „Zuschlagsbasis vorläufig“ steht nicht in der CSV-Datei (Spalten und Dateiname bleiben unverändert):
           deshalb immer in der Rückfrage vor dem Download und in der Ersatzanzeige. */
        const mitPlan = !!(wahl && wahl.mitPlan) && monatUnvollendet(sitz.mandant, ym);
        const hinweis = mitPlan
          ? `VORLÄUFIGE AUSGABE, nicht zur Abrechnung: ${planAnteilHinweis(sitz.mandant, ym)}`
          : lohnZwischenstandHinweis(sitz.mandant, ym);
        const plan = hinweis ? hinweis + "\n\n" : "";
        /* Ungeprüfte Ist-Zeiten (Entscheidung 14.12.2026 Nr. 6): vor der Datei genannt; die CSV trägt keine Kennzeichnung,
           die Tage stehen in der Begleitdatei. */
        const ug = ungepruefteIstZeiten(m, ym);
        const ungeprueft = ug ? `${ug.text} ${UNGEPRUEFT_RUECKFRAGE}\n\n` : "";
        /* Formatprüfung der gewählten Anordnung (auch Standard): Die Fehler stehen vor der Frage (gesperrt wird nichts). */
        const formatFehler = fehlerZeilen(lohnDateiPruefung(m, ym, layout, { mitPlan }).befunde);
        const format = formatFehler.length ? `Formatprüfung (${layoutVon(layout).name}):\n${formatFehler.join("\n")}\n\n` : "";
        const warnung = `${ZUSCHLAGSBASIS_HINWEIS} Dieser Hinweis steht nicht in der CSV-Datei.\n\n${ungeprueft}${plan}${format}${roh || "Jetzt ausgeben?"}`;
        if (!window.confirm(warnung)) return;
        const andere = layout === "standard" ? null : lohnLayoutDatei(m, ym, layout, { mitPlan });
        const inhalt = andere ? andere.text : datevCSV(m, ym, { mitPlan });
        const saetze = datevSaetze(m, ym, { mitPlan });
        const z = saetze.length;
        /* Den Stand der ausgegebenen Datei merken (WP-16, Nachtrag dritter Review H-2): Bestätigt wird genau er. */
        const stand = lohnexportStand(sitz.mandant, ym);
        if (stand) EXPORT_STAND.set(`${sitz.mandant.id}|${ym}`, stand); else EXPORT_STAND.delete(`${sitz.mandant.id}|${ym}`);
        const name = andere ? andere.dateiname : lohnausgabeDateiname(sitz.mandant, ym, "csv", { mitPlan });
        /* Begleitdatei zuerst: Lässt der Browser nur eine Datei durch, fehlt die Lohndatei, nicht der Hinweis. */
        const b = lohnBegleitdatei(m, ym, name, saetze);
        const bFehlt = !!b && !lade(b.name, b.inhalt, "text/plain;charset=utf-8");
        if (lade(name, andere && andere.bytes ? andere.bytes : inhalt, andere ? andere.typ : "text/csv;charset=utf-8")) {
          void SP.csvExportAudit({ art: "lohnausgabe", zeitraum: ym, layout, zeilen: z, vorlaeufig: mitPlan });
          melde(`${z} Lohnartensätze ausgegeben. ${ZUSCHLAGSBASIS_HINWEIS}${b && !bFehlt ? ` Begleitdatei: ${b.name}.` : ""}`);
          if (bFehlt) setAusgabe({ titel: "Begleitdatei: nicht geprüfte Ist-Zeiten", inhalt: b.inhalt });
        } else setAusgabe({ titel: `Lohnausgabe — ${ZUSCHLAGSBASIS_HINWEIS}`, inhalt, begleit: b ? b.inhalt : undefined });
      },
      exportLohnBlatt: (ym) => {
        const inhalt = lohnausgabeText(betriebMitKonten(sitz, sitz.mandant), ym);
        if (lade(lohnausgabeDateiname(sitz.mandant, ym, "txt"),
          inhalt, "text/plain;charset=utf-8")) melde("Blatt zum Gegenlesen heruntergeladen.");
        else setAusgabe({ titel: "Lohnausgabe zum Gegenlesen", inhalt });
      },
  };
}
