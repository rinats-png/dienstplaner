/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { REGELSTAND, addDays } from "../../regelwerk.js";
import { freigabeStand, vorlauf, schutzSperre, bestaetigungVermerken, personTag, istFreigegeben, befundeFuerEinteilung, abwesenheitAm, abwesenheitTagAufheben, tauschEintraege } from "../../lib/fachlogik.js";
import { fKurz, heute, fDatum } from "../../lib/datum.js";
import { einheitAm } from "../../../server/lib/fachpruefung.mjs";
import { uid, zweiterZeiten } from "../../lib/format.js";
import { baueMitteilung } from "../../lib/zustellung.js";
import { aushangHtml } from "../../lib/aushang.js";
import { stufeRang } from "../../warnstufen.js";
import { sofortOderKlassisch, eigenesSpeichernAbschliessen } from "../../lib/sofortweg.js";
import * as SP from "../../speicher.js";
import { zuteilungVeraltet, wunschBestaetigt, betriebJetzt } from "../../lib/veraltet.js";
import { imDienst, imDienstZeitraum } from "../../../server/lib/fachpruefung.mjs";
import { monatAbgeschlossen } from "../../../server/lib/monatsabschluss-stand.mjs";
import { einteilungenImZeitraum, mitFreigabeSchreiben, vorGestern } from "../../lib/abwesenheit-einteilungen.js";
import { behalten } from "../../lib/mitteilungsliste.js";
import { warteAufSpeicherAck } from "../../lib/nachspeichern.js";

/* Lagen, in denen der Server geantwortet und nichts geschrieben hat: Die Einrichtung geht dann nicht in den Stand. */
const EINRICHTUNG_ABGEWIESEN = ["regel", "keinRecht", "abgewiesen", "kalendertag", "schichtmodell", "ruhezeit", "modulAus", "eintragFest", "zuGross"];
const EINRICHTUNG_EIGENES_OFFEN = "Eine frühere Änderung ist noch nicht gespeichert. Bitte zuerst die Speicherlage klären, dann erneut abschließen.";

export function aktionenAssistenz(k) {
  const { mUpd, melde, ref, setAssist, setAusgabe, setAusgl, setEskal, setSchnell, setView, setWarnung, setWizard, sitz, wer } = k;
  const stand = () => betriebJetzt(k) || (sitz && sitz.mandant) || null;
  const erstFragen = (f) => {
    if (typeof k.setEinteilungsfragen !== "function") return false;
    const m = stand();
    if (!m) return false;
    const zellen = einteilungenImZeitraum(sitz, m, f.pid, f.von, f.bis);
    if (!zellen.length) return false;
    const frage = { ...f, zellen, mandantId: m.id, schluessel: f.wunschId || f.antragId || `${f.pid}|${f.art}|${f.von}|${f.bis}` };
    k.setEinteilungsfragen((q) => (q.some((x) => x.schluessel === frage.schluessel) ? q : [...q, frage]));
    return true;
  };
  return {
      /* --- Aushangplan als PDF im Kalenderlook --- */
      aushangPDF: (ym2, einheitId) => {
        const s2 = ref.current; const m = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const e = m.einheiten.find((x) => x.id === einheitId);
        const html = aushangHtml({ m, e, ym2, einheitId, fg: freigabeStand(m, ym2) });
        const w = window.open("", "_blank");
        if (w) { w.opener = null; w.document.write(html); w.document.close(); setTimeout(() => { try { w.print(); } catch { /* still */ } }, 400); melde("Aushangplan erstellt."); }
        else { melde("Der Browser hat das Druckfenster blockiert. Bitte Pop-ups erlauben und erneut drucken."); setAusgabe({ titel: "Aushangplan (Druckfenster blockiert)", inhalt: html }); }
      },

      oeffneSchnellbesetzung: (d, dienstId) => setSchnell({ datum: d, dienstId }),
      oeffneWizard: () => setWizard(true),
      zuDenNachweisen: () => { setWizard(false); setView("nachweise"); },
      anfrageVermerken: (d, dienstId, weg) => mUpd((m) => ({ ...m,
        aenderungen: [{ id: uid("c"), personId: null, datum: d, von: "-", nach: `Anfrage ${weg}`,
          zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), regelstand: REGELSTAND.version, vorlauf: vorlauf(d) }, ...(m.aenderungen || [])].slice(0, 800) }),
        `Dienstanfrage für ${fKurz(d)} versandt`),

      /* --- Tauschbörse --- */
      tauschMelden: (id) => mUpd((m) => {
        const a = m.anfragen.find((x) => x.id === id);
        if (!a || a.typ !== "tausch" || a.status !== "offen" || a.partnerId) return m;
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        /* „eingegangen“ erst, wenn der Server den Stand mit der Meldung angenommen hat. */
        const mid = m.id, ich = sitz.person.id;
        SP.bestaetigungErwarten((b) => (b.mandanten || []).some((x) => x.id === mid && (x.anfragen || []).some((y) => y.id === id
          && (y.interessenten || []).includes(ich))), () => melde("Meldung eingegangen. Die Planung entscheidet."), () => {});
        /* Die Mitteilung an die Person des Gesuchs erzeugt der Server (Commit 4). */
        return { ...m,
          anfragen: m.anfragen.map((x) => x.id === id
            ? { ...x, interessenten: [...new Set([...(x.interessenten || []), sitz.person.id])] } : x) };
      }, "Meldung auf Tauschgesuch"),
      tauschAbmelden: (id) => mUpd((m) => {
        const a = m.anfragen.find((x) => x.id === id);
        if (!a || a.typ !== "tausch" || a.status !== "offen" || a.partnerId) return m;
        return { ...m, anfragen: m.anfragen.map((x) => x.id === id
          ? { ...x, interessenten: (x.interessenten || []).filter((p) => p !== sitz.person.id) } : x) };
      }, null),
      /* P18-9a: im aktivierten Betrieb über den Sofortweg (src/lib/sofortweg.js); sonst unverändert. */
      tauschZuteilen: (id, interessentId, best) => sofortOderKlassisch(k, "tausch", { id, interessentId, best }, () => mUpd((m0) => {
        const veraltet = zuteilungVeraltet(m0, id, interessentId, best);
        if (veraltet) { melde(veraltet); return m0; }
        const a0 = m0.anfragen.find((x) => x.id === id);
        /* Harte Schutzbefunde sperren auch beim Tausch (Kette B), in beide Richtungen. */
        const pA = m0.personen.find((x) => x.id === a0.personId), pI = m0.personen.find((x) => x.id === interessentId);
        const daVon = (p) => p ? m0.dienstarten.find((x) => x.id === personTag(m0, p, a0.von).dienstId) : null;
        const sperre = schutzSperre(m0, pI, a0.von, daVon(pA)) || schutzSperre(m0, pA, a0.von, daVon(pI));
        if (sperre) { melde(`Nicht möglich: ${sperre.text}.`); return m0; }
        let m = bestaetigungVermerken(m0, best, wer(), "tausch");
        if (abwesenheitAm(m, interessentId, a0.von))
          m = { ...m, abwesenheiten: abwesenheitTagAufheben(m, interessentId, a0.von).abwesenheiten };
        const a = m.anfragen.find((x) => x.id === id); if (!a) return m0;
        const t1 = personTag(m, m.personen.find((x) => x.id === a.personId), a.von);
        const t2 = personTag(m, m.personen.find((x) => x.id === interessentId), a.von);
        const ab = { ...m.abweichungen };
        ab[`${a.personId}|${a.von}`] = t2.dienstId || "-";
        ab[`${interessentId}|${a.von}`] = t1.dienstId || "-";
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const durch = (sitz && sitz.person && (sitz.person.vorname || sitz.person.nachname))
          ? [sitz.person.vorname, sitz.person.nachname].filter(Boolean).join(" ")
          : ((w) => (typeof w === "string" ? w : (w && w.name) || ""))(typeof wer === "function" ? wer() : null);
        const namen = (x) => { const p = m.personen.find((y) => y.id === x); return p ? `${p.vorname} ${p.nachname}` : "?"; };
        melde(`Tausch bestätigt: ${namen(a.personId)} und ${namen(interessentId)}.`);
        return { ...m, abweichungen: ab,
          aenderungen: [...tauschEintraege(a.von, [[a.personId, t1.dienstId || "-", t2.dienstId || "-"], [interessentId, t2.dienstId || "-", t1.dienstId || "-"]]),
            ...(m.aenderungen || [])].slice(0, 800),
          anfragen: m.anfragen.map((x) => x.id === id
            ? { ...x, status: "genehmigt", partnerId: interessentId, antwort: `getauscht mit ${namen(interessentId)}`, entschieden: jetzt, durch } : x),
          nachrichten: [
            baueMitteilung(m, a.personId, "antragEntschieden", `Tausch am ${fKurz(a.von)} bestätigt`, `Getauscht mit ${namen(interessentId)}.`, "meine"),
            baueMitteilung(m, interessentId, "planGeaendert", `Tausch am ${fKurz(a.von)} bestätigt`, `Du übernimmst den Dienst von ${namen(a.personId)}.`, "meine", a.von),
            ...(m.nachrichten || [])].filter(behalten) };
      }, "Tausch zugeteilt")),

      /* --- Einrichtungsassistent --- */
      /* Erst wenn der Server angenommen hat, ist übernommen. Bei einer Absage: Stand davor, Grund zurück an den Assistenten. */
      assistentUebernehmen: async (e) => {
        if (!(await eigenesSpeichernAbschliessen())) return { abgewiesen: EINRICHTUNG_EIGENES_OFFEN };
        const vorher = ref.current;
        let bericht = "";
        mUpd((m) => {
        const einheiten = e.gruppen.map((g) => ({ id: g.id, name: g.name, versatz: Math.round(g.versatzTage / 7),
          versatzTage: g.versatzTage, farbe: g.farbe, pool: false, standortId: (m.standorte[0] || {}).id }));
        const pool = m.einheiten.find((x) => x.pool);
        if (pool) einheiten.push(pool);
        const dienstarten = e.dienstarten.map((d) => ({ id: d.id, name: d.name, kurz: d.kurz, start: d.start,
          ende: d.ende, pause: d.pause || 0, farbe: d.farbe, ort: d.ort || "", posten: false, quelle: null,
          faktor: 1, ruhezeitNeutral: false, rufbereitschaft: false, mindest: d.mindest, mindestQual: d.mindestQual || {} }))
          /* Die §-34a-Einordnung derselben Dienstart (Kennung und Name) bleibt: Sonst gilt sie nach dem Assistenten wieder als
             Bewachungsaufgabe, und der Server weist die ganze Einrichtung ab, obwohl die Leitung sie vorher eingeordnet hat. */
          .map((d) => {
            const alt = m.dienstarten.find((x) => x.id === d.id && x.name === d.name);
            return alt && alt.s34a ? { ...d, s34a: alt.s34a } : d;
          });
        // Personen den neuen Gruppen zuordnen; unbekannte Gruppe fällt auf die erste
        const zuordnung = (name) => (einheiten.find((x) => x.name.toLowerCase() === String(name).toLowerCase()) || einheiten[0]).id;
        const bestand = m.personen.map((p) => {
          const alt = einheitAm(p, heute());
          const treffer = einheiten.find((x) => x.id === alt) || einheiten[0];
          /* Die Zugehörigkeit beginnt nicht erst am Zyklusbeginn: Wer schon früher im Betrieb war, stünde davor ohne Gruppe
             und damit ohne Dienste (Stunden des laufenden Monats fehlten). Ein leeres `ab` heißt „von Anfang an“. */
          const erst = (p.zugehoerigkeit || [])[0];
          const ab = erst && (!erst.ab || erst.ab < e.anker) ? erst.ab : e.anker;
          return { ...p, zugehoerigkeit: [{ ab, einheitId: treffer.id }] };
        });
        const neue = (e.personen || []).map((z) => ({
          id: uid("p"), vorname: z.vorname, nachname: z.nachname, funktion: "Fachkraft",
          email: "", zugehoerigkeit: [{ ab: e.anker, einheitId: zuordnung(z.gruppe) }],
          eintritt: e.anker, austritt: null, wochenstunden: z.wochenstunden,
          urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0, qualifikationen: [],
          teilzeit: z.wochenstunden < (m.einstellungen.sollWochenstunden || 40)
            ? { aktiv: true, modus: "quote", wochentage: [0, 1, 2, 3, 4] } : null,
          springer: false, einschraenkungen: {}, rolle: "mitarbeiter", rolleSeit: e.anker,
          bereich: zuordnung(z.gruppe), status: "aktiv", imSchichtdienst: true }));
        bericht = `Einrichtung übernommen: ${einheiten.filter((x) => !x.pool).length} Gruppen, ${dienstarten.length} Dienstarten${neue.length ? `, ${neue.length} Personen` : ""}.`;
        return { ...m, einheitLabel: e.einheitLabel, branche: e.branche, anker: e.anker,
          zyklus: { wochen: Math.ceil(e.tage.length / 7), tage: e.tage, vorlage: null },
          einheiten, dienstarten, personen: [...bestand, ...neue], abweichungen: {} };
        }, "Schichtplanung neu eingerichtet");
        /* Der Speicher-Effekt übergibt den Auftrag erst nach dem Zeichnen (höchstens ~2 s), dann sofort senden. */
        for (let i = 0; i < 40 && !SP.schreibenAusstehend() && !SP.ausstehend(); i++) await new Promise((ok) => setTimeout(ok, 50));
        await SP.schreibenAbschliessen();
        const lage = SP.ausstehend();
        if (!lage) { melde(bericht, vorher); return { ok: true }; }
        if (EINRICHTUNG_ABGEWIESEN.includes(lage.art) && !SP.teilwegGenutzt()) {
          k.standZuruecknehmen(vorher);
          return { abgewiesen: String(lage.grund || lage.text || "Ohne Begründung abgewiesen.") };
        }
        return { ok: false };   // Netz, Konflikt, Bestätigung: die Speicherlage führt weiter, die Eingaben bleiben gemerkt
      },

      /* --- Planungsassistent --- */
      oeffneAssistent: () => setAssist(true),
      uebernehmeVorschlag: (erg) => {
        const mid = sitz && sitz.mandant ? sitz.mandant.id : null;
        const dbStand = ref && ref.current;
        const aktM = (dbStand && Array.isArray(dbStand.mandanten) && mid
          ? dbStand.mandanten.find((x) => x.id === mid) : null) || (sitz && sitz.mandant) || null;
        const erwartete = aktM && erg && erg.abweichungen
          ? Object.keys(erg.abweichungen).filter((key) => (aktM.abweichungen || {})[key] !== erg.abweichungen[key])
            .map((key) => [key, erg.abweichungen[key]])
          : [];
        const erfolgText = `${erwartete.length} Einteilungen übernommen.`;
        mUpd((m) => {
          const abw = m.abweichungen || {};
          const neue = Object.keys(erg.abweichungen).filter((key) => abw[key] !== erg.abweichungen[key]);
          const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
          const aend = neue.map((key) => { const [pid, d] = key.split("|");
            return { id: uid("c"), personId: pid, datum: d, von: "-", nach: erg.abweichungen[key], zeit: jetzt, vorlauf: vorlauf(d) }; });
          const nachr = istFreigegeben(m, erg.ym) ? neue.map((key) => { const [pid, d] = key.split("|");
            const da = m.dienstarten.find((x) => x.id === erg.abweichungen[key]);
            return baueMitteilung(m, pid, "planGeaendert", `Zusätzlicher Dienst am ${fKurz(d)}`,
              `${da ? da.name : ""} · durch die Planung ergänzt`, "meine"); }).filter(Boolean) : [];
          if (!mid || !SP.angemeldet()) melde(`${neue.length} Einteilungen übernommen.`);
          return { ...m, abweichungen: erg.abweichungen,
            aenderungen: [...aend, ...(m.aenderungen || [])].slice(0, 800),
            nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
        }, "Planungsvorschlag übernommen");
        if (!mid || !SP.angemeldet()) return Promise.resolve({ ok: true });
        if (!erwartete.length) { melde("Keine neuen Einteilungen zu übernehmen."); return Promise.resolve({ ok: true }); }
        return warteAufSpeicherAck(
          (b) => (b.mandanten || []).some((x) => x.id === mid && erwartete.every(([key, val]) => (x.abweichungen || {})[key] === val)),
          {
            fehlerText: "Der Planungsvorschlag ließ sich nicht speichern.",
            onErfolg: () => melde(erfolgText),
            onFehler: melde,
          }
        );
      },

      /* --- Warnen statt sperren (E-19) ---
         Prüft die Einträge eines Vorgangs. Ohne ernsten Befund läuft die
         Aktion sofort, sonst öffnet der Warndialog. Gesperrt wird nie. */
      mitWarnung: (m, vorgang) => {
        const geprueft = (vorgang.eintraege || []).map((e) => ({ ...e,
          ...befundeFuerEinteilung(m, e.personId, e.datum, e.dienstId) }));
        const ernst = geprueft.some((e) => e.technisch || e.befunde.some((b) => stufeRang(b.stufe) >= 2));
        if (!ernst && !vorgang.immerZeigen) {
          vorgang.ausfuehren({ eintraege: geprueft.map((e) => ({ personId: e.personId, datum: e.datum,
            dienstId: e.dienstId, idx: e.idx, befunde: e.befunde })),
          indizes: geprueft.map((e) => e.idx).filter((x) => x !== undefined), gelesen: false, grundArt: null });
          return;
        }
        setWarnung({ ...vorgang, geprueft });
      },

      /* --- Eskalation --- */
      oeffneEskalation: (d, dienstId) => setEskal({ datum: d, dienstId }),
      einsatzanfrage: (d, dienstId, ids) => mUpd((m) => {
        const da = m.dienstarten.find((x) => x.id === dienstId);
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const nachr = ids.map((pid) => baueMitteilung(m, pid, "einspringen",
          `Einsatzanfrage für ${fKurz(d)}`,
          `${da ? da.name : dienstId} · ${da ? `${da.start}–${da.ende}${zweiterZeiten(da)}` : ""} — bitte in „Meine Schichten" zusagen oder absagen.`,
          "meine")).filter(Boolean);
        const anf = ids.map((pid) => ({ id: uid("r"), personId: pid, typ: "einsatz", status: "offen",
          erstellt: jetzt, antwort: "", von: d, bis: d, dienstId, text: "Einsatzanfrage der Planung" }));
        melde(`Anfrage an ${ids.length} Personen versandt.`);
        return { ...m, anfragen: [...anf, ...m.anfragen], nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
      }, "Einsatzanfrage versandt"),
      dokumentiereUnterschreitung: (d, dienstId, grund) => mUpd((m) => {
        melde("Unterschreitung dokumentiert.");
        return { ...m, unterschreitungen: [{ id: uid("u"), datum: d, dienstId, grund,
          durch: `${sitz.person.vorname} ${sitz.person.nachname}`, zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) },
          ...(m.unterschreitungen || [])] };
      }, "Unterschreitung dokumentiert"),

      /* --- Freizeitausgleich --- */
      oeffneAusgleich: (pid) => setAusgl(pid),
      planeFreischicht: (pid, d) => {
        if (!pid || !d) return;
        return mUpd((m) => {
          if (monatAbgeschlossen(m, d)) {
            melde("Dieser Monat ist abgeschlossen. Es wurde keine Freischicht eingetragen.");
            return m;
          }
          const p = (m.personen || []).find((x) => x && x.id === pid);
          if (!p || !imDienst(p, d)) {
            melde("Die Person ist an diesem Tag nicht beschäftigt. Es wurde keine Freischicht eingetragen.");
            return m;
          }
          if ((m.abwesenheiten || []).some((a) => a && a.personId === pid && a.art === "ausgleich" && a.von <= d && a.bis >= d)) {
            melde("Für diesen Tag ist bereits eine Freischicht eingetragen.");
            return m;
          }
          if ((m.abwesenheiten || []).some((a) => a && a.personId === pid && a.von <= d && a.bis >= d)) {
            melde("Für diesen Tag ist bereits eine Abwesenheit eingetragen.");
            return m;
          }
          melde("Freischicht eingetragen, das Konto sinkt entsprechend.");
          return { ...m, abwesenheiten: [...(m.abwesenheiten || []),
            { id: uid("a"), personId: pid, art: "ausgleich", von: d, bis: d, notiz: "Freizeitausgleich" }] };
        }, "Freischicht geplant");
      },

      /* --- Zuschläge --- */
      setzeZuschlag: (id, k, v) => {
        if (k === "prozent" && v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) return;
        return mUpd((m) => ({ ...m, zuschlaege: (m.zuschlaege || []).map((z) => z.id === id ? { ...z, [k]: v } : z) }), null);
      },
      neueZuschlagsregel: () => mUpd((m) => ({ ...m, zuschlaege: [...(m.zuschlaege || []),
        { id: uid("z"), name: "Neue Regel", art: "nacht", prozent: 0, aktiv: false }] }), "Zuschlagsregel angelegt"),
      loescheZuschlag: (id) => mUpd((m) => ({ ...m, zuschlaege: (m.zuschlaege || []).filter((z) => z.id !== id) }), "Zuschlagsregel gelöscht"),

      /* --- Jahresurlaubsrunde --- */
      /* Liegt der 31.10. des Vorjahres schon zurück, hat die Runde keine Frist — keine bereits abgelaufene anzeigen. */
      eroeffneRunde: (jahr) => mUpd((m) => ({ ...m, urlaubsrunde: { jahr, phase: "offen",
        frist: heute() <= `${jahr - 1}-10-31` ? `${jahr - 1}-10-31` : null, kontingent: {}, wuensche: [], vorjahrZurueck: [] } }), "Urlaubsrunde eröffnet"),
      schliesseRunde: () => mUpd((m) => ({ ...m, urlaubsrunde: { ...m.urlaubsrunde, phase: "geschlossen" } }), "Wunschphase geschlossen"),
      oeffneRunde: () => mUpd((m) => ({ ...m, urlaubsrunde: { ...m.urlaubsrunde, phase: "offen" } }), "Wunschphase geöffnet"),
      wunschEintragen: (w) => mUpd((m) => {
        if (!m.urlaubsrunde || m.urlaubsrunde.phase !== "offen") return m;
        const r = m.urlaubsrunde;
        const von = w && typeof w.von === "string" ? w.von.trim() : "";
        const bis = w && typeof w.bis === "string" ? w.bis.trim() : "";
        const istTag = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s)
          && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
          && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
        if (!istTag(von) || !istTag(bis) || bis < von) {
          melde("Bitte einen gültigen Zeitraum (Beginn und Ende) angeben. Nichts eingetragen.");
          return m;
        }
        if (r.jahr !== undefined && r.jahr !== null && r.jahr !== "") {
          const jahr = String(r.jahr);
          if (!/^\d{4}$/.test(jahr) || von.slice(0, 4) !== jahr || bis.slice(0, 4) !== jahr) {
            melde(`Der Urlaubswunsch muss im Urlaubsjahr ${/^\d{4}$/.test(jahr) ? jahr : "der laufenden Runde"} liegen. Nichts eingetragen.`);
            return m;
          }
        }
        const pid = sitz && sitz.person ? sitz.person.id : null;
        const p = pid !== null && pid !== undefined && Array.isArray(m.personen)
          ? m.personen.find((x) => x && x.id === pid) || null
          : null;
        let beschaeftigt = !!(p && imDienstZeitraum(p, von, bis) && imDienst(p, von) && imDienst(p, bis));
        if (beschaeftigt && von.slice(0, 4) === bis.slice(0, 4)) {
          for (let d = von; d <= bis; d = addDays(d, 1)) {
            if (!imDienst(p, d)) { beschaeftigt = false; break; }
          }
        }
        if (!beschaeftigt) {
          melde("Die Person ist in diesem Zeitraum nicht durchgehend beschäftigt. Nichts eingetragen.");
          return m;
        }
        return { ...m, urlaubsrunde: { ...r,
          wuensche: [...(r.wuensche || []), { id: uid("w"), personId: p.id, von, bis,
            prio: w.prio, status: "offen", erstellt: new Date().toISOString() }] } };
      }, "Urlaubswunsch eingetragen"),
      wunschLoeschen: (id) => mUpd((m) => {
        if (!m.urlaubsrunde || m.urlaubsrunde.phase !== "offen") return m;
        return { ...m, urlaubsrunde: { ...m.urlaubsrunde,
          wuensche: (m.urlaubsrunde.wuensche || []).filter((x) => !(x.id === id && x.status === "offen" && (!sitz.person || x.personId === sitz.person.id))) } };
      }, null),
      wunschEntscheiden: (id, ja, wahl) => {
        const m0 = stand();
        if (!m0 || !m0.urlaubsrunde || !Array.isArray(m0.urlaubsrunde.wuensche)) return;
        const w0 = m0.urlaubsrunde.wuensche.find((x) => x.id === id);
        if (!w0 || w0.status !== "offen") {
          melde("Der Wunsch ist inzwischen entschieden oder zurückgezogen. Nichts geändert.");
          return;
        }
        const p0 = (m0.personen || []).find((x) => x.id === w0.personId);
        if (ja && !(p0 && imDienstZeitraum(p0, w0.von, w0.bis))) {
          melde("Die Person ist in diesem Zeitraum nicht beschäftigt. Nichts geändert.");
          return;
        }
        if (ja && !wahl) {
          if (!wunschBestaetigt(k, id, ja)) return;
          if (erstFragen({ wunschId: id, pid: w0.personId, art: "urlaub", von: w0.von, bis: w0.bis })) return;
        }
        const gewaehlt = ((wahl && wahl.freigeben) || []).filter((z) => !vorGestern(z.tag));
        return mitFreigabeSchreiben(k, (m) => {
          if (!m.urlaubsrunde || !Array.isArray(m.urlaubsrunde.wuensche)) return m;
          const w = m.urlaubsrunde.wuensche.find((x) => x.id === id);
          if (!w || w.status !== "offen") { melde("Der Wunsch ist inzwischen entschieden oder zurückgezogen. Nichts geändert."); return m; }
          const p = (m.personen || []).find((x) => x.id === w.personId);
          if (ja && !(p && imDienstZeitraum(p, w.von, w.bis))) { melde("Die Person ist in diesem Zeitraum nicht beschäftigt. Nichts geändert."); return m; }
          const wer = p ? p.nachname : "Unbekannt";
          let next = { ...m, urlaubsrunde: { ...m.urlaubsrunde,
            wuensche: m.urlaubsrunde.wuensche.map((x) => x.id === id ? { ...x, status: ja ? "genehmigt" : "abgelehnt" } : x),
            vorjahrZurueck: ja ? (m.urlaubsrunde.vorjahrZurueck || []).filter((x) => x !== w.personId)
              : [...new Set([...(m.urlaubsrunde.vorjahrZurueck || []), w.personId])] },
            nachrichten: [baueMitteilung(m, w.personId, "antragEntschieden", `Urlaubswunsch ${ja ? "zugesagt" : "abgesagt"}`,
              `${fDatum(w.von)} bis ${fDatum(w.bis)}${ja ? "" : " · du hast bei der nächsten Runde Vorrang"}`, "antraege"),
              ...(m.nachrichten || [])].filter(behalten) };
          if (ja) next = { ...next, abwesenheiten: [...(next.abwesenheiten || []),
            { id: uid("a"), personId: w.personId, art: "urlaub", von: w.von, bis: w.bis, notiz: "aus der Jahresrunde" }] };
          melde(ja ? `Zugesagt und eingetragen: ${wer}.` : `Abgesagt — ${wer} erhält Vorrang bei der nächsten Runde.`);
          return next;
        }, gewaehlt, "Urlaubswunsch entschieden");
      },

  };
}
