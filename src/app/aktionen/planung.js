/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { checkSchluessel, CHECK_VORLAGEN, neuerCheckpunkt } from "../../lib/checklisten.js";
import { heute, MON, fKurz } from "../../lib/datum.js";
import { uid } from "../../lib/format.js";
import { addDays } from "../../regelwerk.js";
import { imDienst } from "../../../server/lib/fachpruefung.mjs";
import { baueMitteilung } from "../../lib/zustellung.js";
import { laufendeRunde, darfSelbstEintragen, rundeSperre, belegtDurch, ueberHoechstzahl } from "../../lib/selbstplanung.js";
import { bestaetigungVermerken, hindernisBefunde, abwesenheitTagAufheben, personTag } from "../../lib/fachlogik.js";
import { stufeRang } from "../../warnstufen.js";
import { grundKennung } from "../../../server/lib/selbstplanung.mjs";
import { neuesVorgabenBudget } from "../../../server/lib/vorgabenwirkung.mjs";
import { notrufEmpfaenger } from "../../lib/notrufe.js";
import * as SP from "../../speicher.js";
import { rundeUmleiten } from "../../lib/entwurfsweg.js";
import { WECK_STD, verfuegbarkeitsBild } from "../../lib/verfuegbarkeit.js";
import { sondereinsatzLoeschbar } from "../../lib/belastung.js";
import { behalten } from "../../lib/mitteilungsliste.js";
import { warteAufSpeicherAck } from "../../lib/nachspeichern.js";

export function aktionenPlanung(k) {
  const { mUpd, melde, ref, sitz, upd, wer } = k;
  return {
      /* --- Checklisten --- */
      hakeAb: (personId, datum, dienstId, punktId, notiz) => mUpd((m) => {
        const k = checkSchluessel(personId, datum, dienstId);
        const bisher = (m.checks || {})[k] || {};
        if (bisher[punktId]) {
          /* Bereits abgehakt: Erledigungen sind unveränderlich. Wer sich
             vertan hat, meldet das der Leitung — ein stiller Rückzieher
             würde die Dokumentation wertlos machen. */
          melde("Bereits erledigt. Einträge lassen sich nicht zurücknehmen.");
          return m;
        }
        /* Nachträglich heißt: nach Ablauf des Diensttages */
        const nachtraeglich = datum < heute();
        return { ...m, checks: { ...(m.checks || {}), [k]: { ...bisher,
          [punktId]: { zeit: new Date().toISOString(), nachtraeglich,
            notiz: notiz || "", durch: personId } } } };
      }, "Punkt abgehakt"),

      setzeCheckliste: (dienstId, liste) => mUpd((m) => ({ ...m,
        dienstarten: m.dienstarten.map((d) => d.id === dienstId
          ? { ...d, checkliste: liste } : d) }), "Checkliste geändert"),

      uebernimmCheckVorlage: (dienstId) => mUpd((m) => {
        const branche = (m.pakete || []).find((p) => CHECK_VORLAGEN[p]) || "sicherheit";
        const vorlage = CHECK_VORLAGEN[branche] || [];
        if (!vorlage.length) { melde("Für diese Branche gibt es keine Vorlage."); return m; }
        melde(`${vorlage.length} Punkte übernommen — jetzt anpassen.`);
        return { ...m, dienstarten: m.dienstarten.map((d) => d.id === dienstId
          ? { ...d, checkliste: vorlage.map((c) => ({ ...neuerCheckpunkt(), ...c })) } : d) };
      }, "Vorlage übernommen"),

      /* --- Sondereinsätze --- */
      sondereinsatzAnlegen: (daten) => {
        const bez = String((daten && daten.bezeichnung) || "").trim();
        if (!bez) {
          const fehler = "Bitte eine Bezeichnung eingeben.";
          melde(fehler);
          return Promise.resolve({ ok: false, fehler });
        }
        const datumRoh = daten && daten.datum;
        const datumOk = typeof datumRoh === "string" && /^\d{4}-\d{2}-\d{2}$/.test(datumRoh)
          && !Number.isNaN(Date.parse(`${datumRoh}T00:00:00Z`))
          && new Date(`${datumRoh}T00:00:00Z`).toISOString().slice(0, 10) === datumRoh;
        if (datumRoh !== undefined && datumRoh !== "" && !datumOk) {
          const fehler = "Bitte ein gültiges Datum eingeben.";
          melde(fehler);
          return Promise.resolve({ ok: false, fehler });
        }
        const zeitOk = (z) => typeof z === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(z);
        if ((daten && daten.start !== undefined && daten.start !== "" && !zeitOk(daten.start))
          || (daten && daten.ende !== undefined && daten.ende !== "" && !zeitOk(daten.ende))) {
          const fehler = "Bitte gültige Uhrzeiten (HH:MM) eingeben.";
          melde(fehler);
          return Promise.resolve({ ok: false, fehler });
        }
        const id = uid("se");
        const mid = sitz && sitz.mandant ? sitz.mandant.id : null;
        mUpd((m) => ({ ...m,
          sondereinsaetze: [{ id, ...daten, bezeichnung: bez, pause: 0, zugeteilt: [],
            angelegt: new Date().toISOString() }, ...(m.sondereinsaetze || [])].slice(0, 300) }),
          "Sondereinsatz angelegt");
        if (!mid) return Promise.resolve({ ok: true, id });
        return warteAufSpeicherAck(
          (b) => (b.mandanten || []).some((x) => x.id === mid && (x.sondereinsaetze || []).some((s) => s && s.id === id)),
          { fehlerText: "Der Sondereinsatz ließ sich nicht speichern.", onFehler: melde }
        ).then((r) => (r.ok ? { ...r, id } : r));
      },
      sondereinsatzZuteilen: (id, personId) => {
        if (!id || !personId) {
          const fehler = "Einsatz und Person werden benötigt.";
          melde(fehler);
          return Promise.resolve({ ok: false, fehler });
        }
        const mid = sitz && sitz.mandant ? sitz.mandant.id : null;
        const dbStand = ref && ref.current;
        const aktM = (dbStand && Array.isArray(dbStand.mandanten) && mid
          ? dbStand.mandanten.find((x) => x.id === mid) : null) || (sitz && sitz.mandant) || null;
        const einsatz = aktM ? (aktM.sondereinsaetze || []).find((s) => s && s.id === id) : null;
        if (aktM && !einsatz) {
          const fehler = "Der Sondereinsatz wurde nicht gefunden.";
          melde(fehler);
          return Promise.resolve({ ok: false, fehler });
        }
        const aktuell = einsatz ? (einsatz.zugeteilt || []) : [];
        const sollEnthalten = !aktuell.includes(personId);
        if (aktM && sollEnthalten && Array.isArray(aktM.personen)
          && !aktM.personen.some((p) => p && p.id === personId)) {
          const fehler = "Die gewählte Person wurde nicht gefunden.";
          melde(fehler);
          return Promise.resolve({ ok: false, fehler });
        }
        mUpd((m) => {
          const s = (m.sondereinsaetze || []).find((x) => x.id === id);
          if (!s) return m;
          const liste = s.zugeteilt || [];
          const enthalten = liste.includes(personId);
          if (!enthalten && Array.isArray(m.personen) && !m.personen.some((p) => p && p.id === personId)) return m;
          return { ...m, sondereinsaetze: (m.sondereinsaetze || []).map((x) => x.id !== id ? x
            : { ...x, zugeteilt: enthalten ? liste.filter((p) => p !== personId) : [...liste, personId] }) };
        }, "Zuteilung geändert");
        if (!mid) return Promise.resolve({ ok: true });
        return warteAufSpeicherAck(
          (b) => (b.mandanten || []).some((x) => x.id === mid
            && (x.sondereinsaetze || []).some((s) => s && s.id === id
              && (s.zugeteilt || []).includes(personId) === sollEnthalten)),
          { fehlerText: "Die Zuteilung ließ sich nicht speichern.", onFehler: melde }
        );
      },
      /* Befund 7 (W1-Livelauf 2026-12-03): löschen, wer anlegen darf; vergangen mit Zuteilung bleibt (belastung.js). */
      sondereinsatzLoeschen: (id) => mUpd((m) => {
        const s = (m.sondereinsaetze || []).find((x) => x.id === id);
        if (!s) return m;
        const l = sondereinsatzLoeschbar(s, heute());
        if (!l.ok) { melde(l.grund); return m; }
        return { ...m, sondereinsaetze: (m.sondereinsaetze || []).filter((x) => x.id !== id) };
      }, "Sondereinsatz gelöscht"),

      /* --- Reihenfolge --- */
      setzeReihenfolge: (art) => mUpd((m) => ({ ...m,
        einstellungen: { ...m.einstellungen, reihenfolge: art } }),
        "Reihenfolge geändert"),

      /* --- Selbstplanung --- */
      rundeOeffnen: (monat, tage) => mUpd((m) => {
        if ((m.selbstplanung || []).some((r) => r.status === "offen")) {
          melde("Es läuft bereits eine Runde."); return m; }
        const sperre = rundeSperre(m, monat);                 // W9-B5: keine zweite Runde für denselben Monat
        if (sperre) { melde(sperre); return m; }
        const r = { id: uid("sp"), monat, status: "offen", deckelung: true,
          geoeffnet: new Date().toISOString(),
          schliesst: addDays(heute(), tage || 7), eintraege: [] };
        /* Nur unterrichten, wer im Schichtdienst ist — die Planung selbst
           trägt sich nicht ein. */
        const nachr = m.personen.filter((p) => imDienst(p, heute())
          && p.imSchichtdienst !== false)
          .map((p) => baueMitteilung(m, p.id, "offeneSchicht",
            `Selbstplanung für ${MON[Number(monat.slice(5)) - 1]} ist offen`,
            `Trag dich bis zum ${fKurz(r.schliesst)} für deine Wunschdienste ein.`,
            "selbstplan")).filter(Boolean);
        melde(`Runde offen · ${nachr.length} Personen unterrichtet.`);
        return { ...m, selbstplanung: [r, ...(m.selbstplanung || [])].slice(0, 24),
          nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
      }, "Selbstplanung geöffnet"),

      selbstEintragen: (datum, dienstId) => mUpd((m) => {
        const r = laufendeRunde(m);
        const pid = sitz.person ? sitz.person.id : null;   // die Sitzung liegt über dem Betrieb, nicht in ihm
        if (!r || !pid) return m;
        const pruef = darfSelbstEintragen(m, r, pid, datum, dienstId);
        if (!pruef.darf) { melde(`Nicht möglich: ${pruef.grund}.`); return m; }
        /* Mit Hinweis eintragen ist erlaubt (E-19). Der Eintrag trägt den
           Hinweis, die Planung entscheidet bei der Übernahme. */
        if ((pruef.hinweise || []).length) {
          /* „Eingetragen“ erst, wenn der Server den Stand mit dem Eintrag angenommen hat. */
          const mid = m.id;
          SP.bestaetigungErwarten((b) => (b.mandanten || []).some((x) => x.id === mid && (x.selbstplanung || []).some((y) => y.id === r.id
              && (y.eintraege || []).some((e) => e.personId === pid && e.datum === datum && e.dienstId === dienstId))),
            () => melde(`Eingetragen, mit Hinweis: ${pruef.hinweise[0]}. Die Planung entscheidet.`), () => {});
        }
        return { ...m, selbstplanung: m.selbstplanung.map((x) => x.id !== r.id ? x
          : { ...x, eintraege: [...(x.eintraege || []),
              { personId: pid, datum, dienstId, zeit: new Date().toISOString(),
                ...((pruef.hinweise || []).length ? { hinweise: pruef.hinweise } : {}) }] }) };
      }, "Selbst eingetragen"),

      selbstAustragen: (datum) => mUpd((m) => {
        const r = laufendeRunde(m);
        const pid = sitz.person ? sitz.person.id : null;   // die Sitzung liegt über dem Betrieb, nicht in ihm
        if (!r || !pid) return m;
        return { ...m, selbstplanung: m.selbstplanung.map((x) => x.id !== r.id ? x
          : { ...x, eintraege: (x.eintraege || []).filter((e) =>
              !(e.personId === pid && e.datum === datum)) }) };
      }, "Eintrag zurückgenommen"),

      rundeSchliessen: (id) => mUpd((m) => ({ ...m,
        selbstplanung: (m.selbstplanung || []).map((r) => r.id === id
          ? { ...r, status: "geschlossen", geschlossen: new Date().toISOString() } : r) }),
        "Selbstplanung geschlossen"),

      rundeUebernehmen: (id, best) => rundeUmleiten(k, id, (umleiten) => mUpd((m0) => {
        let m = m0;
        const r = (m.selbstplanung || []).find((x) => x.id === id);
        if (!r) return m;
        if (r.status === "uebernommen") { melde("Die Runde ist bereits übernommen. Nichts geändert."); return m; }
        /* Jeder Eintrag wird zur Abweichung. Vor dem Übernehmen wird noch
           einmal geprüft — zwischen Eintragung und Übernahme können Tage
           liegen. Nichts wird mehr still verworfen: Was die Planung im
           Warndialog nicht ausgewählt hat, steht mit Grund an der Runde.
           Ohne Auswahl (best fehlt) gilt die alte Vorauswahl: alles
           Regelkonforme. */
        const gewaehlt = best && Array.isArray(best.indizes) ? new Set(best.indizes) : null;
        const neu = { ...m.abweichungen };
        let uebernommen = 0;
        const nicht = [];
        /* Der Grund ist eine Kennung, nie der Befundtext (Review K1): Der
           Rundenkopf geht an Beschäftigte und Schichtverantwortung; ein
           Wortlaut wie „MuSchG § 5“ oder „abwesend (Krank)“ verriete Dritten
           Gesundheitsangaben (server/lib/selbstplanung.mjs). */
        const nichtEintrag = (e, grund) => ({ personId: e.personId, datum: e.datum, dienstId: e.dienstId, grund });
        /* WP-I5: ein Budget für die ganze Übernahme; ohne ausdrückliche Auswahl gilt fail-closed (ungeprüfte Muss-Vorgabe: nicht übernommen). */
        const vorgabenBudget = neuesVorgabenBudget();
        /* Entscheidung 3 (Koordinator): Bestätigungen der Sofortweg-Zellen gehen nur mit dem Sofortweg (eine je Befund und Zelle). */
        const imSofortweg = new Set();
        const ueber = ueberHoechstzahl(m, r.eintraege || []);
        (r.eintraege || []).forEach((e, i) => {
          const p = m.personen.find((x) => x.id === e.personId);
          const da = m.dienstarten.find((x) => x.id === e.dienstId);
          if (!p || !da) { nicht.push(nichtEintrag(e, "fehlt")); return; }
          /* Seit dem Eintrag ausdrücklich anders eingeteilt (Einspringen, Tausch, Planung): nicht überschreiben. */
          if (belegtDurch(m, e)) { nicht.push(nichtEintrag(e, "belegt")); return; }
          const bef = hindernisBefunde(m, p, e.datum, da, { vorgabenBudget, vorgabenAutomatisch: !gewaehlt });
          const ernst = bef.filter((b) => stufeRang(b.stufe) >= 2);
          const sperre = bef.find((b) => b.sperrt);
          if (sperre) { nicht.push(nichtEintrag(e, grundKennung(sperre))); return; }
          const nehmen = gewaehlt ? gewaehlt.has(i) : ernst.length === 0 && !ueber[i];
          if (!nehmen) { nicht.push(nichtEintrag(e, ernst.length ? grundKennung(ernst[0]) : "auswahl")); return; }
          if (bef.some((b) => b.art === "abwesend") && best && best.abwesenheitAufheben)
            m = { ...m, abwesenheiten: abwesenheitTagAufheben(m, e.personId, e.datum).abwesenheiten };
          /* P18-9b-4: im aktivierten Betrieb gehen Einträge ab gestern in Monaten mit Version nach dem Speichern in Entwurf
             oder Sofortweg (entwurfsweg.js rundeUmleiten) — übernommen sind sie trotzdem. */
          const weg = umleiten ? umleiten(e.personId, e.datum, e.dienstId) : false;
          if (weg) { if (weg === "sofort") imSofortweg.add(`${e.personId}|${e.datum}`); uebernommen++; return; }
          neu[`${e.personId}|${e.datum}`] = e.dienstId;
          uebernommen++;
        });
        m = bestaetigungVermerken(m, best && imSofortweg.size && Array.isArray(best.eintraege)
          ? { ...best, eintraege: best.eintraege.filter((e) => !(e && imSofortweg.has(`${e.personId}|${e.datum}`))) } : best, wer(), "selbstplanung");
        melde(`${uebernommen} übernommen${nicht.length ? `, ${nicht.length} nicht übernommen` : ""}.`);
        return { ...m, abweichungen: neu,
          selbstplanung: m.selbstplanung.map((x) => x.id === id
            ? { ...x, status: "uebernommen", uebernommenAm: new Date().toISOString(),
                uebernommen, verworfen: nicht.length, nichtUebernommen: nicht } : x) };
      }, "Selbstplanung übernommen"), best),

      /* --- Notruf --- */
      notrufSenden: (art, notiz) => mUpd((m) => {
        const pid = sitz.person ? sitz.person.id : null;   // die Sitzung liegt über dem Betrieb, nicht in ihm
        const p = m.personen.find((x) => x.id === pid);
        if (!p) return m;
        const empf = notrufEmpfaenger(m, pid, heute());
        const t = personTag(m, p, heute());
        const da = t && t.dienstId ? m.dienstarten.find((x) => x.id === t.dienstId) : null;
        const n = { id: uid("nr"), personId: pid, art, notiz: notiz || "",
          zeit: new Date().toISOString(), datum: heute(),
          dienst: da ? da.name : null, ort: da ? da.ort : null,
          empfaenger: empf.map((x) => x.id), bestaetigt: null };
        /* Die Mitteilungen an die Empfänger erzeugt und verschickt der Server
           beim Speichern (Commit 4) — auch für Beschäftigte, deren Notruf
           vorher ohne E-Mail und Push blieb. */
        melde("Hilferuf erfasst. Er ist für die zuständigen Rollen in CENTRIC sichtbar.");
        /* S-9 Block 3: Die bisherige 200er-Grenze darf offene, unbestätigte oder
           gesperrte Notrufmeldungen niemals verdrängen (nur abgeschlossene Einträge kürzen). */
        const alleNotrufe = [n, ...(m.notrufe || [])];
        const offenOderGeschuetzt = (x) => !x || !x.bestaetigt || x.loeschsperre === true || x.beweissicherung === true;
        const geschuetzt = alleNotrufe.filter(offenOderGeschuetzt);
        const abgeschlossen = alleNotrufe.filter((x) => !offenOderGeschuetzt(x));
        const maxAbgeschlossen = Math.max(0, 200 - geschuetzt.length);
        const behaltenSet = new Set([...geschuetzt, ...abgeschlossen.slice(0, maxAbgeschlossen)]);
        return { ...m, notrufe: alleNotrufe.filter((x) => behaltenSet.has(x)) };
      }, "Notruf abgesetzt"),

      notrufBestaetigen: (id) => mUpd((m) => ({ ...m,
        notrufe: (m.notrufe || []).map((n) => n.id === id
          ? { ...n, bestaetigt: new Date().toISOString(),
              durch: `${sitz.person.vorname} ${sitz.person.nachname}` } : n) }),
        "Notruf bestätigt"),

      /* --- Kalender, Weckzeit, Verfügbarkeit --- */
      kalenderEinrichten: async () => {
        const mm = ref.current.mandanten.find((x) => x.id === (ref.current.session || {}).mandantId);
        const pid = (ref.current.session || {}).personId;
        if (!mm || !pid) return false;
        const pp = mm.personen.find((x) => x.id === pid);
        try {
          const d = await SP.kalenderEinrichten(pid, pp && pp.kalenderGeheim);
          /* WP-24: Der Feed rechnet der Server bei jedem Abruf live aus dem Bestand
             (server/lib/kalenderfeed.mjs) — das Gerät schickt keine Termine mehr. */
          mUpd((m) => ({ ...m, personen: m.personen.map((x) => x.id === pid
            ? { ...x, kalenderVerweis: d.verweis, kalenderGeheim: d.geheim,
                kalenderStand: new Date().toISOString() } : x) }), null);
          return true;                  // Erfolg meldet die Ansicht nur dann
        } catch (e) { melde(e.message); return false; }
      },
      kalenderLoeschen: async () => {
        const pid = (ref.current.session || {}).personId;
        const mm = ref.current.mandanten.find((x) => x.id === (ref.current.session || {}).mandantId);
        const pp = mm && mm.personen.find((x) => x.id === pid);
        /* Ohne Bestätigung des Servers bleibt der Verweis gültig — dann bleibt er sichtbar, „Entfernen“ lässt sich wiederholen.
           Auch ohne lokal gespeichertes `kalenderGeheim` (z. B. Mitarbeiter nach Neuladen oder Altfeed über `feedperson:`)
           muss der Server-Widerruf zwingend ausgelöst werden. */
        try { await SP.kalenderLoeschen((pp && pp.kalenderGeheim) || null); }
        catch (e) {
          const grund = e && typeof e.message === "string" && e.message.trim() ? e.message.trim() : "";
          melde(grund
            ? `Der Kalender ist noch nicht abgeschaltet, der Verweis bleibt gültig. ${grund}`
            : "Der Kalender ist noch nicht abgeschaltet, der Verweis bleibt gültig. Bitte erneut versuchen.");
          return false;
        }
        mUpd((m) => ({ ...m, personen: m.personen.map((x) => x.id === pid
          ? { ...x, kalenderVerweis: null, kalenderGeheim: null } : x) }), null);
        return true;
      },
      setzeWeckzeit: (teil) => mUpd((m) => ({ ...m, personen: m.personen.map((x) =>
        x.id === sitz.person.id
          ? { ...x, weckzeit: { ...WECK_STD, ...(x.weckzeit || {}), ...teil } } : x) }), null),
      verfuegbarkeitTeilen: async (tage) => {
        const mm = ref.current.mandanten.find((x) => x.id === (ref.current.session || {}).mandantId);
        const pid = (ref.current.session || {}).personId;
        if (!mm || !pid) return;
        const bild = verfuegbarkeitsBild(mm, pid, tage || 14);
        const zeilen = bild.map((t) => `${fKurz(t.datum)}  ${t.frei ? "frei" : t.lage}`);
        const text = ["Wann ich Zeit habe:", "", ...zeilen, "",
          "Erstellt mit CENTRIC · zeigt nur frei oder belegt"].join("\n");
        try {
          await navigator.clipboard.writeText(text);
          melde("Übersicht in die Zwischenablage kopiert.");
        } catch {
          k.setAusgabe({ titel: "Verfügbarkeit", inhalt: text });
          melde("Kopieren nicht möglich — die Übersicht steht im Fenster.");
        }
      },

      /* --- Betreiber: Mandanten --- */
      /* Vermerk zu „Neuer Mandant“ (eigener Datenraum): im Protokoll des Betreibers, weil der Server nur seine Felder übernimmt
         und ausliefert (rechte.mjs/sicht.mjs). Ein eigenes Feld ging beim Speichern verloren. Anzeige: betreibermandanten.jsx. */
      mandantVermerken: (eintrag) => upd((d) => ({ ...d,
        protokoll: [{ id: uid("l"), zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
          text: `Mandant „${eintrag.name}" in eigenem Datenraum ${eintrag.raum} angelegt`, datenraum: eintrag },
        ...(d.protokoll || [])].slice(0, 300) })),

  };
}
