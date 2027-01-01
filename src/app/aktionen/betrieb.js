/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { einheitLabel as brancheEinheit } from "../../../server/lib/branchen.mjs";
import * as SP from "../../speicher.js";
/* M-UI-1: Hilfsfunktion außerhalb der Aktionsfabriken (src/app/aktionen/* exportiert nur Fabriken, wp39-app-aufbau). */
import { nachSpeichernNachladen } from "../../lib/nachspeichern.js";
import { anwenden as tarifAnwenden, tarifwerk } from "../../tarifwerke.js";
import { heute } from "../../lib/datum.js";
import { fristen as loeschFristen, fristWert, aufbewahrungSetzen } from "../../aufbewahrung.js";
import { uid } from "../../lib/format.js";
import { PALETTE } from "../../lib/fachlogik.js";
import { einheitAm, imDienst, dienstAm, eintrittFehlt } from "../../../server/lib/fachpruefung.mjs";
import { geteiltAbschaltRueckfrage } from "../../../server/lib/modul-geteilterdienst.mjs";
import { rotationVerweise } from "../../../server/lib/modul-rotation.mjs";
import { MATRIX_STD, matrixRechtFest } from "../../lib/rollen.js";
import { lohnSchalter } from "../../lib/lohn-schalter.js";
import { qualLoeschFolgen, qualLoeschText, einheitLoeschHindernis } from "../../lib/struktur-loeschen.js";
import { rueckfrageVerfuegbar, mitBestaetigung } from "../../ui/rueckfrage.jsx";

export function aktionenBetrieb(k) {
  const { mUpd, melde, ref, sitz, serverstandNachladen } = k;
  /* W71 S6 (Schalter CENTRIC_LOHNARTEN_EDITOR): Zuschlagsregeln über den Server; übernommen wird, was er gespeichert hat
     (samt Verlauf). Rückgabe: die Antwort oder null. */
  const zuschlagsregelnSpeichern = async (entwurf) => {
    try {
      const erg = await SP.zuschlagsregelnSetzen(entwurf);
      const neu = (s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
        : { ...m, zuschlaege: erg.zuschlaege, zuschlaegeVerlauf: erg.zuschlaegeVerlauf }) });
      if (typeof serverstandNachladen === "function") await serverstandNachladen(neu);
      melde(`Zuschlagsregeln gespeichert (${erg.geaendert.length} geändert).`);
      return erg;
    } catch (e) {
      melde(e.message || "Die Zuschlagsregeln ließen sich nicht speichern.");
      return null;
    }
  };
  return {
      /* Variante C: Vier-Augen-Prinzip (Server entscheidet; Ansicht kommt frisch vom Server) und Sprung in eine Ansicht. */
      vierAugenLaden: () => SP.vierAugenLaden(),
      vierAugenSetzen: async (rumpf) => {
        const erg = await SP.vierAugenSetzen(rumpf);
        if (typeof serverstandNachladen === "function") { try { await serverstandNachladen(); } catch { /* Anzeige folgt beim nächsten Laden */ } }
        return erg;
      },
      ansichtOeffnen: (id) => { if (typeof k.setView === "function") k.setView(id); },
      /* W9-Lohn 2 (Schalter CENTRIC_LOHNARTEN_EDITOR): Lohnarten über den Server; übernommen wird, was er gespeichert hat
         (samt Verlauf). Rückgabe: die Antwort oder null. */
      lohnartenSpeichern: async (entwurf) => {
        try {
          const erg = await SP.lohnartenSetzen(entwurf);
          const neu = (s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, lohnarten: erg.lohnarten }) });
          if (typeof serverstandNachladen === "function") await serverstandNachladen(neu);
          melde(`Lohnarten gespeichert (${erg.geaendert.length} geändert).`);
          return erg;
        } catch (e) {
          melde(e.message || "Die Lohnarten ließen sich nicht speichern.");
          return null;
        }
      },
      zuschlagsregelnSpeichern,
      zuschlagsbasisSpeichern: async (entwurf) => {
        try {
          const erg = await SP.zuschlagsbasisSetzen(entwurf);
          const neu = (s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, zuschlagsbasis: erg.zuschlagsbasis }) });
          if (typeof serverstandNachladen === "function") await serverstandNachladen(neu);
          melde(`Zuschlagsbasis gespeichert (${erg.geaendert.length} geändert).`);
          return erg;
        } catch (e) {
          melde(e.message || "Die Zuschlagsbasis ließ sich nicht speichern.");
          return null;
        }
      },
      /* --- Betrieb --- */
      setzeFeld: (k, v) => mUpd((m) => ({ ...m, [k]: v }), null),
      setzeBranche: (b) => mUpd((m) => ({ ...m, branche: b, einheitLabel: brancheEinheit(b) }),
        "Branche gewechselt"),
      /* FB3-12: Bei „regelwerte“ nach dem Speichern den Serverstand übernehmen (geprueftAm/-Von, geaendertAm/-Von setzt nur der Server). */
      setzeEinstellung: (k, v) => {
        mUpd((m) => ({ ...m, einstellungen: { ...m.einstellungen, [k]: v } }), null);
        if (k === "regelwerte" && typeof serverstandNachladen === "function") nachSpeichernNachladen(serverstandNachladen).catch(() => {});
      },
      /* E7.1 (05.01, R-6): Dokumentierte Tarifbindung — nur reguläre Leitung außerhalb von Demo/Support/Sonderzugängen.
         `null` entfernt das Feld vollständig aus `einstellungen`. */
      setzeTarifbindung: (wert) => {
        const z = typeof SP.zugangsdaten === "function" ? SP.zugangsdaten() : null;
        const rolleEff = typeof SP.angemeldet === "function" && SP.angemeldet() ? (z && z.rolle) : (sitz && (sitz.rolle || (sitz.person && sitz.person.rolle)));
        const gesperrt = !!(sitz && (sitz.demo === true || sitz.support === true || sitz.nurSicherung === true || sitz.intelligence === true || sitz.platzhalter === true))
          || !!(z && (z.demo === true || z.support === true || z.nurSicherung === true || z.intelligence === true || z.platzhalter === true));
        if (rolleEff !== "leitung" || gesperrt) {
          melde("Die Tarifbindung darf nur die Leitung außerhalb von Demo-, Support- und Sonderzugängen ändern.");
          return;
        }
        mUpd((m) => {
          const neuE = { ...(m.einstellungen || {}) };
          if (wert === null || wert === undefined) delete neuE.tarifbindung;
          else neuE.tarifbindung = wert;
          return { ...m, einstellungen: neuE };
        }, wert === null || wert === undefined ? "Tarifbindung entfernt" : "Tarifbindung gespeichert");
      },
      /* M-UI-1 (Pin kern.jsx, Betreiberentscheidung 2026-11-30): Schalter der Branchenmodule wie setzeEinstellung, danach den Serverstand
         übernehmen — Zeitpunkte setzt nur der Server (bestaetigtAm der Mitbestimmung, eingeschaltetAm, geaendertAm). Ohne das stand bis
         zum Neuladen „ohne Bestätigung der Mitbestimmung — wirkt nicht“, obwohl der Server das Modul wirken ließ. */
      branchenmoduleSetzen: (v) => {
        /* W13 M-1 (b): Abschalten der geteilten Dienste — gespeicherte zweite Abschnitte zählen weiter, Ruhezeit und Spanne
           prüft dann niemand. Die Rückfrage nennt die Zahl der betroffenen künftigen Dienste. */
        const s0 = ref && ref.current;
        const m0 = s0 && Array.isArray(s0.mandanten) && s0.session ? s0.mandanten.find((x) => x.id === s0.session.mandantId) : null;
        const frage = m0 ? geteiltAbschaltRueckfrage(m0, v, heute(), (p, d) => dienstAm(m0, p, d)) : null;
        const ausfuehren = () => {
          mUpd((m) => ({ ...m, einstellungen: { ...m.einstellungen, branchenmodule: v } }), null);
          if (typeof serverstandNachladen === "function") nachSpeichernNachladen(serverstandNachladen).catch(() => {});
        };
        if (!frage) return ausfuehren();
        return mitBestaetigung(frage,
          { titel: "Branchenmodul abschalten?", jaText: "Trotzdem abschalten", neinText: "Abbrechen", gefahr: true },
          ausfuehren);
      },
      /* WP-19.0: Ausnahmeweg Art. 16/17/18 — Änderung lokal, die Angabe einmalig beim Speichern (speicher.js). */
      moduldatenAusnahme: (angabe, aendern, erkennt) => { if (!sitz || !sitz.mandant) return; SP.ausnahmeMitschicken(sitz.mandant.id, angabe, erkennt); mUpd(aendern, null); },
      /* W81 F9 (CENTRIC_BERICHTIGUNG_NACHTRAG): Berichtigung nach Art. 16 als Nachtrag über den Server; danach den Serverstand übernehmen
         (Nachtrag und berichtigter Wert kommen vom Server). Rückgabe: { ok, fehler? }. */
      modulBerichtigen: async (rumpf) => {
        if (!sitz || !sitz.mandant) return { ok: false, fehler: "Kein Betrieb." };
        const r = await SP.modulBerichtigung({ mandantId: sitz.mandant.id, ...rumpf });
        if (r.ok && typeof serverstandNachladen === "function") nachSpeichernNachladen(serverstandNachladen).catch(() => {});
        return r;
      },
      /* Aufbewahrungsfristen liegen je Betrieb, nicht in den Einstellungen —
         sie gehören zum Löschkonzept, nicht zum Regelwerk. */
      /* Direkt in ein Kapitel springen — die Tour öffnet sich dort. */
      tourAbKapitel: (index) => mUpd((m) => ({ ...m,
        personen: m.personen.map((p) => (p.id === sitz.person.id
          ? { ...p, tour: { ...(p.tour || {}), offen: true, schritt: index, fertig: false } }
          : p)) }), null),
      tarifwerkAnwenden: (id) => {
        const s2 = ref.current;
        const m0 = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const vor = tarifAnwenden(m0, id, heute());
        if (!vor.geaendert.length) return melde("Es ändert sich nichts.");
        const frage = `${vor.geaendert.length} Werte im Regelwerk werden gesetzt. `
          + "Personal, Dienstarten und Einheiten bleiben unberührt.\n\n"
          + "Bereits gerechnete Stunden ändern sich rückwirkend, weil Nachtfenster "
          + "und Wochenarbeitszeit in jede Auswertung eingehen.";
        const ausfuehren = () => {
          /* W71 S6: Mit CENTRIC_LOHNARTEN_EDITOR gehen die Zuschlagsregeln nur über den Serverweg (mit Verlauf); Quelle ist
             die des Tarifwerks. Der allgemeine Schreibweg trägt dann nur das übrige Regelwerk. */
          if (lohnSchalter("lohnartenEditor")) {
            const t = tarifwerk(id) || {};
            const regeln = tarifAnwenden(m0, id, heute()).mandant.zuschlaege.map((z) => ({ ...z,
              quelle: [t.name, t.stand, t.quelle].filter(Boolean).join(", ").slice(0, 200) }));
            mUpd((m) => ({ ...tarifAnwenden(m, id, heute()).mandant, zuschlaege: m.zuschlaege }),
              `Tarifwerk angewendet: ${t.name || id}`);
            void zuschlagsregelnSpeichern(regeln);
            return;
          }
          mUpd((m) => tarifAnwenden(m, id, heute()).mandant,
            `Tarifwerk angewendet: ${(tarifwerk(id) || {}).name || id}`);
          melde(`${(tarifwerk(id) || {}).name || id} angewendet.`);
        };
        return mitBestaetigung(frage,
          { titel: "Tarifwerk anwenden?", jaText: "Tarifwerk anwenden", neinText: "Abbrechen" },
          ausfuehren);
      },
      /* W9-Lohn 1: lohnunterlagenMonate über aufbewahrungSetzen — darf leer sein („nicht festgelegt“); die übrigen wie bisher. */
      setzeAufbewahrung: (k, v) => mUpd((m) => (k === "lohnunterlagenMonate" || k === "planhistorieMonate" ? aufbewahrungSetzen(m, k, v) : { ...m,
        aufbewahrung: { ...loeschFristen(m), [k]: fristWert(v) } }), null),
      setzeEinheit: (id, k, v) => mUpd((m) => ({ ...m, einheiten: m.einheiten.map((e) => e.id === id ? { ...e, [k]: v } : e) }), null),
      neueEinheit: () => mUpd((m) => ({ ...m, einheiten: [...m.einheiten, { id: uid("e"),
        name: `${m.einheitLabel} ${m.einheiten.length + 1}`, versatz: m.einheiten.length % ((m.zyklus && m.zyklus.wochen) || 1),
        ...(Array.isArray(m.standorte) && m.standorte[0] && m.standorte[0].id ? { standortId: m.standorte[0].id } : {}),
        farbe: PALETTE[m.einheiten.length % PALETTE.length] }] }), "Einheit angelegt"),
      loescheEinheit: (id) => mUpd((m) => {
        /* Mindestens eine Einheit; kein Objekt und kein Posten darf auf sie zeigen (wie der Server: Löschschutz der Einheiten). */
        const hindernis = einheitLoeschHindernis(m, id);
        if (hindernis) { melde(hindernis); return m; }
        /* Auch wer erst später eintritt, noch keinen Eintritt hat oder später hierher wechselt: Sonst zeigte die Zuordnung ins Leere. */
        const d0 = heute();
        const n = m.personen.filter((p) => !(p.austritt && p.austritt < d0)
          && ((einheitAm(p, d0) === id && (imDienst(p, d0) || eintrittFehlt(p))) || (p.eintritt > d0 && einheitAm(p, p.eintritt) === id)
            || (p.zugehoerigkeit || []).some((z) => z.einheitId === id && z.ab > d0))).length;
        if (n) { melde(n === 1 ? "Der Einheit ist noch eine Person zugeordnet (heute oder künftig)."
          : `Der Einheit sind noch ${n} Personen zugeordnet (heute oder künftig).`); return m; }
        /* Löschschutz wie am Server (rotationEinheitenSchutz): keine Einheit, auf die noch Rotationen verweisen. Nur die Zahl. */
        const r = rotationVerweise(m.rotationen, id);
        if (r) { melde(`Auf die Einheit verweisen noch ${r === 1 ? "ein Rotationseintrag" : `${r} Rotationseinträge`}. Erst die Rotationen lösen.`); return m; }
        return { ...m, einheiten: m.einheiten.filter((e) => e.id !== id) };
      }, "Einheit gelöscht"),
      neueQual: () => mUpd((m) => ({ ...m, qualifikationen: [...m.qualifikationen,
        { id: uid("q"), name: "Neue Qualifikation", kurz: "NEU", farbe: PALETTE[m.qualifikationen.length % PALETTE.length] }] }), "Qualifikation angelegt"),
      setzeQual: (id, k, v) => mUpd((m) => ({ ...m, qualifikationen: m.qualifikationen.map((q) => q.id === id ? { ...q, [k]: v } : q) }), null),
      /* Mit Rückfrage und den Folgen (Personen, Dienstarten, § 34a) — nie still. Ohne Browserfenster (Prüfung) entfällt die Frage. */
      loescheQual: (id) => {
        const folgen = qualLoeschFolgen(sitz && sitz.mandant, id);
        const ausfuehren = () => {
          mUpd((m) => ({
            ...m,
            qualifikationen: m.qualifikationen.filter((q) => q.id !== id),
            personen: m.personen.map((p) => ({ ...p, qualifikationen: p.qualifikationen.filter((x) => x !== id) })),
            dienstarten: m.dienstarten.map((d) => { const mq = { ...d.mindestQual }; delete mq[id]; return { ...d, mindestQual: mq }; }),
            ...(Array.isArray(m.aufgaben)
              ? { aufgaben: m.aufgaben.map((a) => (a && a.qualifikationId !== null && a.qualifikationId !== undefined && String(a.qualifikationId) === String(id) ? { ...a, qualifikationId: null } : a)) }
              : {}),
          }), "Qualifikation gelöscht");
          melde(folgen ? `Die Qualifikation „${folgen.name}" wurde entfernt${folgen.personen ? ` (bei ${folgen.personen} ${folgen.personen === 1 ? "Person" : "Personen"})` : ""}${folgen.aufgaben ? ` (aus ${folgen.aufgaben} ${folgen.aufgaben === 1 ? "Aufgabe" : "Aufgaben"} gelöst)` : ""}.` : "Die Qualifikation wurde entfernt.");
        };
        if (folgen && rueckfrageVerfuegbar()) {
          return mitBestaetigung(qualLoeschText(folgen),
            { titel: "Qualifikation entfernen?", jaText: "Entfernen", neinText: "Abbrechen", gefahr: true },
            ausfuehren,
            undefined,
            () => melde(`Die Qualifikation „${folgen.name}" wurde nicht entfernt.`));
        }
        ausfuehren();
      },
      /* RB-1 und W13B: keine Scheinänderung an festen Rechten speichern. */
      toggleRecht: (r, recht) => {
        if (matrixRechtFest(r, recht)) {
          melde("Dieses Recht ist für die Rolle festgelegt. Die Rechtematrix bleibt unverändert.");
          return;
        }
        return mUpd((m) => {
          /* Ohne eigene Matrix gilt die Vorgabe — der erste Klick macht sie
             zur betrieblichen Matrix, statt auf undefined zu greifen. */
          const basis = m.matrix || JSON.parse(JSON.stringify(MATRIX_STD));
          const cur = basis[r] || [];
          return { ...m, matrix: { ...basis, [r]: cur.includes(recht) ? cur.filter((x) => x !== recht) : [...cur, recht] } };
        }, "Rechtematrix geändert");
      },
      matrixZuruecksetzen: () => mUpd((m) => ({ ...m, matrix: JSON.parse(JSON.stringify(MATRIX_STD)) }), "Rechtematrix zurückgesetzt"),

      /* --------------------- Eigene Rollenbezeichnungen ----------------
         Nur die Anzeige. Ein leerer Name setzt auf die Vorgabe zurück,
         statt eine leere Marke im Plan stehen zu lassen.                 */
      setzeRollenname: (id, name) => mUpd((m) => {
        const roh = String(name || "");
        if (roh.length > 40) { melde("Höchstens vierzig Zeichen."); return m; }
        const alt = { ...(m.rollennamen || {}) };
        if (roh.trim()) alt[id] = roh; else delete alt[id];
        return { ...m, rollennamen: alt };
      }, "Rollenbezeichnung geändert"),
      rollennamenZuruecksetzen: () => mUpd((m) => {
        /* Leer statt gelöscht: Ein fehlendes Feld lässt der Server beim Speichern auf dem alten Stand (Zusammenführung). */
        return { ...m, rollennamen: {} };
      }, "Rollenbezeichnungen auf Vorgabe zurückgesetzt"),

  };
}
