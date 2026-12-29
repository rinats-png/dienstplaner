/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import * as SP from "../../speicher.js";
import { handbuchLaden, handbuchDruck } from "../../lib/handbuch.js";
import { heute, fLang } from "../../lib/datum.js";
import { uid } from "../../lib/format.js";
import { waehltEinheit, eigeneEinheitVon, vorlauf, abwArt, briefingText, tagesaufgaben, personTag } from "../../lib/fachlogik.js";
import { addDays, REGELSTAND } from "../../regelwerk.js";
import { einheitAm, planDienst, schichtfolgeOffen } from "../../../server/lib/fachpruefung.mjs";
import { lade } from "../../lib/download.js";
import { zellenSetzen, FOLGE_MEHRFACH } from "../../lib/entwurfsweg.js";

/* W5: Die Kalenderdatei (TEXT-Werte nach RFC 5545 §3.3.11 maskiert, Zeilen gefaltet) baut src/lib/kalenderdatei.js. */
import { kalenderDatei } from "../../lib/kalenderdatei.js";
import { dateiTeil } from "../../lib/dateiname.js";
import { eintragHinweis, bewusstBestaetigt, betriebJetzt } from "../../lib/veraltet.js";

/* P18-9b-3: die Zellen einer Mehrfachänderung (Personen × Tage), Reihenfolge wie im bisherigen Rumpf. */
const mehrfachZellen = (ids, von, bis, dienstId) => ids.flatMap((pid) => {
  const z = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) z.push({ person: pid, tag: d, wert: dienstId });
  return z;
});

export function aktionenBegleitung(k) {
  const { mUpd, melde, ref, setAntragVon, setAusgabe, setEinf, setKmd, setMehrfach, setNotizDlg, setWunschDlg, sitz } = k;
  return {
      /* --- Handbuch --- */
      handbuchHaken: (schluessel) => mUpd((m) => ({ ...m, personen: m.personen.map((p) =>
        p.id === sitz.person.id ? { ...p, handbuch: (p.handbuch || []).includes(schluessel)
          ? (p.handbuch || []).filter((x) => x !== schluessel)
          : [...(p.handbuch || []), schluessel] } : p) }), null),
      druckeHandbuch: async () => {
        /* Das Fenster zuerst öffnen: Ein window.open nach einem await gilt
           dem Browser nicht mehr als Folge des Klicks und wird geblockt. */
        const w = window.open("", "_blank");
        if (!w) return melde("Der Druck wurde vom Browser blockiert.");
        try {
          const alle = await handbuchLaden();
          w.document.write(handbuchDruck(sitz.mandant, alle));
          w.document.close();
          setTimeout(() => { try { w.print(); } catch (e) { /* still */ } }, 400);
        } catch {
          w.close();
          melde("Der Handbuchinhalt ließ sich nicht laden. Bitte erneut versuchen.");
        }
      },

      /* --- Einführung --- */
      starteEinfuehrung: () => setEinf(true),
      einfuehrungSchritt: (n) => mUpd((m) => ({ ...m, personen: m.personen.map((p) =>
        p.id === sitz.person.id ? { ...p, einfuehrung: { ...(p.einfuehrung || {}), schritt: n } } : p) }), null),
      einfuehrungFertig: () => mUpd((m) => ({ ...m, personen: m.personen.map((p) =>
        p.id === sitz.person.id ? { ...p, einfuehrung: { erledigt: true, schritt: 0 } } : p) }), null),
      oeffneAntrag: (d) => setAntragVon({ von: d || heute(), bis: d || heute() }),
      tauschAusPlan: (d) => ((sitz.mandant.anfragen || []).some((x) => x.personId === sitz.person.id && x.typ === "tausch"
        && x.status === "offen" && x.von === d) ? melde("Für diesen Tag liegt dein Tauschgesuch bereits offen vor.") : mUpd((m) => {
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const id = uid("r");
        /* Erfolg erst, wenn der Server den Stand mit dem Gesuch angenommen hat; sonst meldet die Leiste „Nicht gespeichert“. */
        SP.bestaetigungErwarten((bestand) => (bestand.mandanten || []).some((x) => x.id === m.id && (x.anfragen || []).some((y) => y.id === id)),
          () => melde("Tauschgesuch eingestellt. Alle im Betrieb sehen es."), () => {});
        return { ...m, anfragen: [{ id, personId: sitz.person.id, typ: "tausch", status: "offen",
          partnerId: null, interessenten: [], von: d, bis: d, text: "", erstellt: jetzt,
          /* der angebotene Dienst: ändert er sich, wird nicht mehr getauscht (lib/veraltet.js) */
          dienstId: ((ich) => (ich ? personTag(m, ich, d).dienstId : null))(m.personen.find((x) => x.id === sitz.person.id)) }, ...m.anfragen] };
      }, "Tauschgesuch eingestellt")),
      oeffneKommando: () => setKmd(true),
      oeffneWunsch: (pid) => setWunschDlg(pid || sitz.person.id),
      oeffneNotizen: (k, t2) => setNotizDlg({ k, t: t2 }),
      oeffneMehrfach: () => setMehrfach(true),

      /* --- Wunschdienste: einmal möchte, zweimal lieber nicht, dreimal löschen --- */
      /* Ohne `art` wechselt der Wunsch reihum (keiner, gern, lieber nicht, keiner). Mit `art` (Telefon) setzt ein Tipp genau diese
         Art, ein zweiter Tipp auf dieselbe nimmt den Wunsch zurück — „Lieber nicht arbeiten“ legt so keinen Arbeitswunsch an. */
      setzeWunsch: (pid, d, art) => mUpd((m) => {
        const liste = m.wuensche || [];
        const vorh = liste.find((w) => w.personId === pid && w.datum === d);
        if (art) {
          if (vorh && vorh.art === art) return { ...m, wuensche: liste.filter((w) => w !== vorh) };
          if (vorh) return { ...m, wuensche: liste.map((w) => (w === vorh ? { ...w, art } : w)) };
          return { ...m, wuensche: [...liste, { id: uid("w"), personId: pid, datum: d, art }] };
        }
        if (!vorh) return { ...m, wuensche: [...liste, { id: uid("w"), personId: pid, datum: d, art: "moechte" }] };
        if (vorh.art === "moechte") return { ...m, wuensche: liste.map((w) =>
          w === vorh ? { ...w, art: "lieber_nicht" } : w) };
        return { ...m, wuensche: liste.filter((w) => w !== vorh) };
      }, null),

      /* --- Notizen --- */
      neueNotiz: (k, text, einheitId = null) => mUpd((m) => ({ ...m, notizen: { ...(m.notizen || {}),
        [k]: [{ id: uid("nz"), text, von: `${sitz.person.vorname} ${sitz.person.nachname}`, vonId: sitz.person.id,
          zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
          einheitId: waehltEinheit(sitz) ? einheitId : eigeneEinheitVon(sitz) }, ...((m.notizen || {})[k] || [])] } }), "Notiz gespeichert"),
      loescheNotiz: (k, id) => mUpd((m) => {
        const notizen = { ...(m.notizen || {}) };
        const rest = (Object.hasOwn(notizen, k) && Array.isArray(notizen[k]) ? notizen[k] : []).filter((x) => x.id !== id);
        if (rest.length) notizen[k] = rest;
        else delete notizen[k];
        return { ...m, notizen };
      }, null),

      /* --- Einarbeitung --- */
      neueEinarbeitung: (f) => mUpd((m) => {
        if (!f || !f.personId || !f.mentorId || f.personId === f.mentorId || !f.von || !f.bis || f.bis < f.von) return m;
        const liste = m.einarbeitung || [];
        if (liste.some((x) => x && x.personId === f.personId && x.von === f.von)) {
          melde("Für diese Person und dieses Startdatum gibt es bereits eine Einarbeitung."); return m;
        }
        return { ...m, einarbeitung: [...liste,
          { personId: f.personId, mentorId: f.mentorId, von: f.von, bis: f.bis, ziel: f.ziel }] };
      }, "Einarbeitung angelegt"),
      loescheEinarbeitung: (pid, von) => mUpd((m) => ({ ...m,
        einarbeitung: (m.einarbeitung || []).filter((x) => !(x.personId === pid && x.von === von)) }), "Einarbeitung beendet"),

      /* --- Mehrfachbearbeitung --- */
      mehrfachDienst: (ids, von, bis, dienstId) => zellenSetzen(k, mehrfachZellen(ids, von, bis, dienstId), (nur) => mUpd((m) => {
        const ab = { ...m.abweichungen };
        const aend = []; const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        for (const pid of ids) {
          const p = m.personen.find((x) => x.id === pid); if (!p) continue;
          for (let d = von; d <= bis; d = addDays(d, 1)) {
            if (nur && !nur.has(`${pid}|${d}`)) continue;   // P18-9b-3: nur die Zellen dieses Wegs
            const eid = einheitAm(p, d);
            const plan = planDienst(m, p, d, eid);   // L-22 (Koordinator): der Plan der Person — Springer, Schichtdienst, Teilzeit
            const k = `${pid}|${d}`;
            const vorher = ab[k] !== undefined ? ab[k] : plan;
            if (!schichtfolgeOffen(p, d) && ((dienstId === "-" && !plan) || dienstId === plan)) delete ab[k]; else ab[k] = dienstId;   // offen: Server entscheidet
            const nachher = ab[k] !== undefined ? ab[k] : plan;
            if ((vorher || "-") !== (nachher || "-"))
              aend.push({ id: uid("c"), personId: pid, datum: d, von: vorher || "-", nach: nachher || "-",
                zeit: jetzt, regelstand: REGELSTAND.version, vorlauf: vorlauf(d) });
          }
        }
        melde(`${aend.length} Einträge geändert.`);
        return { ...m, abweichungen: ab, aenderungen: [...aend, ...(m.aenderungen || [])].slice(0, 1200) };
      }, "Mehrere Tage geändert"), FOLGE_MEHRFACH),
      /* false = bei Doppelabwesenheit nicht bestätigt, nichts eingetragen (der Dialog bleibt offen). */
      mehrfachAbwesenheit: (ids, von, bis, art) => {
        const hinweis = eintragHinweis(betriebJetzt(k), ids, art, von, bis);
        if (hinweis && !bewusstBestaetigt(hinweis)) { melde("Nichts eingetragen."); return false; }
        mUpd((m) => {
          const neu = ids.map((pid) => ({ id: uid("a"), personId: pid, art, von, bis, notiz: "Sammeleintrag" }));
          melde(`${neu.length}× ${abwArt(art).label} eingetragen.`);
          return { ...m, abwesenheiten: [...m.abwesenheiten, ...neu] };
        }, "Abwesenheit für mehrere eingetragen");
        return true;
      },

      /* --- Kalenderabo --- */
      kalenderAbo: (pid) => {
        const s2 = ref.current; const m = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const p = m.personen.find((x) => x.id === pid); if (!p) return;
        /* W5 (Exportwege): eine Fassung mit „Kalender abonnieren“ am Telefon (src/lib/kalenderdatei.js) — maskiert,
           DTSTAMP, Zeilen nach RFC 5545 gefaltet. */
        const tage = Array.from({ length: 395 }, (_, i) => addDays(heute(), i - 30));
        const inhalt = kalenderDatei(m, p, tage);
        if (lade(`dienstplan_${dateiTeil(p.nachname)}.ics`, inhalt, "text/calendar;charset=utf-8"))
          melde("Kalenderdatei erstellt. Für laufende Aktualisierung braucht es einen Server.");
        else setAusgabe({ titel: "Kalender", inhalt });
      },

      /* --- Briefing --- */
      briefingZeigen: () => setAusgabe({ titel: `Tagesbriefing · ${fLang(heute())}`, inhalt: briefingText(sitz) }),
      briefingPush: async () => {
        try {
          if (!("Notification" in window)) { melde("Dieser Browser unterstützt keine Benachrichtigungen."); return; }
          let erl = Notification.permission;
          if (erl === "default") erl = await Notification.requestPermission();
          if (erl !== "granted") { melde("Benachrichtigungen sind nicht freigegeben."); return; }
          const auf = tagesaufgaben(sitz);
          new Notification(`CENTRIC · ${auf.length ? `${auf.length} Vorgänge` : "nichts zu tun"}`,
            { body: auf.length ? auf.slice(0, 3).map((a) => a.titel).join("\n") : "Es liegt nichts an." });
          melde("Benachrichtigung gesendet.");
        } catch (e) { melde("Benachrichtigung nicht möglich."); }
      },
  };
}
