/* ==========================================================================
   PILOT-START — idempotente Verknüpfung nach Dublettenklärung (ID 63, BE-22..25)

   Ausgelagert aus `provisionierung.mjs`, damit Endpunkte (z. B. `daten.mjs`)
   den Pilotstart aufrufen können, ohne `provisionierung.mjs` zu importieren.
   Die Budget-Initialisierung wird ausschließlich über das optionale Callback
   `pilotBudgetInit` injiziert (keine Import-Kopplung an das KI-Modul).
   ========================================================================== */

import { bestandSchreiben, bestandLesenStreng, bestandKernLesenStreng } from "./bestand.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";
import { PILOT_FREITAGE } from "./testbetrieb.mjs";
import { pilotAktiv, pilotNachServerregel } from "./paketstand.mjs";
import { AKTUELLE_PREISVERSION, datumGueltig, pilotVertragsbeginn, pilotrabattZulaessig, preisversion } from "./preise.mjs";
import { pilotNummernDoppeltGlobal } from "./intelligence-buchung.mjs";

/**
 * Verknüpft eine erfolgreiche Unternehmensregistrierung einschließlich Einrichtung genau einmal nach
 * Dublettenklärung mit `preisgestaltung.pilot.seit` (ID 63, BE-22..25, BE-29).
 *
 * - Startet bestehende oder bereits abgeschlossene Piloten NIEMALS neu (idempotent).
 * - Prüft eine optionale Pilotnummer (1–10) fail-closed und raumübergreifend gegen Dubletten.
 * - Keine Zahlungsdatenpflicht, keine automatische Umwandlung, keine doppelte Rabattierung.
 *
 * @param {any} store
 * @param {{
 *   raum: string, mandantId: string, seit: string, von: string, grund: string,
 *   dubletteGeklaert: boolean, einrichtungAbgeschlossen: boolean,
 *   pilotNummer?: number|null, pilotTage?: number|null, versionId?: string, durch?: string,
 *   pilotBudgetInit?: ((store: any, daten: Record<string, any>) => Promise<any>)|null
 * }} opt
 * @returns {Promise<any>}
 */
export async function pilotStartVerknuepfen(store, opt) {
  const {
    raum, mandantId, seit, von, grund,
    dubletteGeklaert, einrichtungAbgeschlossen,
    pilotNummer = null, pilotTage = undefined, versionId = AKTUELLE_PREISVERSION, durch = "Pilotstart",
    pilotBudgetInit = null,
  } = opt && typeof opt === "object" ? opt : {};
  const textOk = (w, max) => typeof w === "string" && w.trim().length >= 1 && w.trim().length <= max
    && ![...w].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (typeof raum !== "string" || !raum.trim() || typeof mandantId !== "string" || !mandantId.trim()) {
    return { ok: false, grund: "betrieb" };
  }
  if (raum.startsWith("demo-")) return { ok: false, grund: "demo-kein-pilot" };
  if (dubletteGeklaert !== true) return { ok: false, grund: "dublette-ungeklaert" };
  if (einrichtungAbgeschlossen !== true) return { ok: false, grund: "einrichtung-offen" };
  if (!datumGueltig(seit)) return { ok: false, grund: "datum" };
  if (!textOk(von, 120) || !textOk(grund, 200)) return { ok: false, grund: "angaben" };
  const mitPilotTage = pilotTage !== undefined && pilotTage !== null;
  if (mitPilotTage && (!Number.isInteger(pilotTage) || pilotTage < 1 || pilotTage > 365)) {
    return { ok: false, grund: "pilot-tage-ungueltig" };
  }
  const effPilotTage = mitPilotTage ? pilotTage : PILOT_FREITAGE;
  const berechneVertragsbeginn = (startTag, tage) => {
    const standard = pilotVertragsbeginn(versionId, startTag);
    if (!standard || tage === PILOT_FREITAGE) return standard;
    const d = new Date(`${startTag}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + tage);
    return d.toISOString().slice(0, 10);
  };
  let vObj;
  try { vObj = preisversion(versionId); } catch { return { ok: false, grund: "preisversion" }; }
  const mitNummer = pilotNummer !== null && pilotNummer !== undefined;
  if (mitNummer && !pilotrabattZulaessig(pilotNummer, vObj)) {
    return { ok: false, grund: "pilotnummer-ungueltig" };
  }

  const berechnePilotEnde = (startTag, tage) => {
    const endeDatum = new Date(`${startTag}T00:00:00Z`);
    endeDatum.setUTCDate(endeDatum.getUTCDate() + Math.max(0, tage - 1));
    return endeDatum.toISOString().slice(0, 10);
  };
  /** @type {any} */
  let pilotBudgetInitDaten = null;
  let pilotBudgetEndeUngueltig = false;
  const ausfuehren = () => unterRaumsperre(raum, async () => {
    const gelesen = await bestandLesenStreng(store, raum);
    if (!gelesen || !gelesen.bestand || !Array.isArray(gelesen.bestand.mandanten)) {
      return { ok: false, grund: "bestand-nicht-lesbar" };
    }
    const idx = gelesen.bestand.mandanten.findIndex((x) => x && String(x.id) === String(mandantId));
    if (idx < 0) return { ok: false, grund: "mandant-fehlt" };
    const m = gelesen.bestand.mandanten[idx];
    if (m.demo === true) return { ok: false, grund: "demo-kein-pilot" };
    const pgAlt = m.preisgestaltung && typeof m.preisgestaltung === "object" && !Array.isArray(m.preisgestaltung)
      ? m.preisgestaltung : {};
    const histAlt = Array.isArray(pgAlt.pilotHistorie)
      ? pgAlt.pilotHistorie.filter((h) => h && typeof h === "object" && datumGueltig(h.seit))
      : [];
    if (pilotAktiv(m) || histAlt.length > 0) {
      const istAktiv = pilotAktiv(m);
      const letzterHist = istAktiv ? null : [...histAlt].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1);
      const bestehendSeit = istAktiv ? pgAlt.pilot.seit : letzterHist.seit;
      const bestehendTage = istAktiv && Number.isInteger(pgAlt.pilot.pilotTage)
        && pgAlt.pilot.pilotTage >= 1 && pgAlt.pilot.pilotTage <= 365
        ? pgAlt.pilot.pilotTage : PILOT_FREITAGE;
      const bestehendNummer = pgAlt.pilotrabatt && Number.isInteger(pgAlt.pilotrabatt.nummer) ? pgAlt.pilotrabatt.nummer : null;
      let bestehendEnde = null;
      if (istAktiv) {
        bestehendEnde = berechnePilotEnde(bestehendSeit, bestehendTage);
      } else if (letzterHist && datumGueltig(letzterHist.bis) && letzterHist.bis >= letzterHist.seit) {
        bestehendEnde = letzterHist.bis;
      } else {
        pilotBudgetEndeUngueltig = true;
      }
      if (bestehendEnde) {
        pilotBudgetInitDaten = {
          raum,
          mandantId: String(mandantId),
          unternehmensName: typeof m.name === "string" ? m.name : "",
          pilotNummer: bestehendNummer,
          pilotBeginn: bestehendSeit,
          pilotEnde: bestehendEnde,
          durch: istAktiv && typeof pgAlt.pilot.von === "string" && pgAlt.pilot.von.trim()
            ? pgAlt.pilot.von.trim()
            : (letzterHist && typeof letzterHist.von === "string" && letzterHist.von.trim() ? letzterHist.von.trim() : von.trim()),
        };
      }
      return {
        ok: true,
        bereitsGestartet: true,
        seit: bestehendSeit,
        pilotTage: bestehendTage,
        vertragsbeginn: berechneVertragsbeginn(bestehendSeit, bestehendTage),
        pilotNummer: bestehendNummer,
        zahlungsdatenPflicht: false,
        automatischeUmwandlung: false,
        doppelteRabattierung: false,
      };
    }
    if (mitNummer) {
      const raeume = [{ raum, mandanten: gelesen.bestand.mandanten }];
      try {
        const eintraege = await store.list({ prefix: "kern:" });
        for (const b of eintraege.blobs) {
          const raumP = b.key.slice("kern:".length);
          if (raumP === raum) continue;
          const gP = await bestandKernLesenStreng(store, raumP);
          if (!gP || !gP.bestand || !Array.isArray(gP.bestand.mandanten)) {
            return { ok: false, grund: "pilotnummern-nicht-pruefbar" };
          }
          raeume.push({ raum: raumP, mandanten: gP.bestand.mandanten });
        }
      } catch {
        return { ok: false, grund: "pilotnummern-nicht-pruefbar" };
      }
      const nummerBereitsVergeben = raeume.some((r) => r.mandanten.some((mm) => {
        if (r.raum === raum && mm && String(mm.id) === String(mandantId)) return false;
        const p = mm && typeof mm === "object" && mm.preisgestaltung && typeof mm.preisgestaltung === "object"
          ? mm.preisgestaltung.pilotrabatt : null;
        return Boolean(p && typeof p === "object" && Number.isInteger(p.nummer) && p.nummer === pilotNummer);
      }));
      if (nummerBereitsVergeben || pilotNummernDoppeltGlobal(raeume) !== null) {
        return { ok: false, grund: "pilotnummer-doppelt" };
      }
    }
    const vb = berechneVertragsbeginn(seit, effPilotTage);
    const pgMitPilot = pilotNachServerregel({
      ...pgAlt,
      pilot: { seit, von: von.trim(), grund: grund.trim() },
    }, pgAlt, seit);
    if (effPilotTage !== PILOT_FREITAGE && pgMitPilot.pilot && typeof pgMitPilot.pilot === "object") {
      pgMitPilot.pilot = { ...pgMitPilot.pilot, pilotTage: effPilotTage };
    }
    /* Bestehenden Pilotrabatt niemals überschreiben; keine Zahlungsdaten, keine automatische Umwandlung. */
    if (mitNummer && vb && !pgMitPilot.pilotrabatt) {
      pgMitPilot.pilotrabatt = { nummer: pilotNummer, seit: vb };
    }
    const neuMandanten = [...gelesen.bestand.mandanten];
    neuMandanten[idx] = { ...m, preisgestaltung: pgMitPilot };
    const neuBestand = { ...gelesen.bestand, mandanten: neuMandanten };
    await bestandSchreiben(store, raum, neuBestand, { durch });
    const endeStr = berechnePilotEnde(seit, effPilotTage);
    const vergebeneNr = pgMitPilot.pilotrabatt && Number.isInteger(pgMitPilot.pilotrabatt.nummer) ? pgMitPilot.pilotrabatt.nummer : null;
    pilotBudgetInitDaten = {
      raum,
      mandantId: String(mandantId),
      unternehmensName: typeof m.name === "string" ? m.name : "",
      pilotNummer: vergebeneNr,
      pilotBeginn: seit,
      pilotEnde: endeStr,
      durch: von.trim(),
    };
    return {
      ok: true,
      bereitsGestartet: false,
      seit,
      pilotTage: effPilotTage,
      vertragsbeginn: vb,
      pilotNummer: vergebeneNr,
      zahlungsdatenPflicht: false,
      automatischeUmwandlung: false,
      doppelteRabattierung: false,
    };
  });

  /** @type {any} */
  const ergebnis = await (mitNummer ? unterRaumsperre("@pilotnummern", ausfuehren) : ausfuehren());
  if (ergebnis && ergebnis.ok === true && typeof pilotBudgetInit === "function") {
    if (pilotBudgetEndeUngueltig || !pilotBudgetInitDaten) {
      return {
        ok: false,
        grund: "pilotbudget-init:pilotende-ungueltig",
        pilotStartGespeichert: true,
        pilotBudgetInitialisiert: false,
        bereitsGestartet: ergebnis.bereitsGestartet,
        seit: ergebnis.seit,
        pilotTage: ergebnis.pilotTage,
        vertragsbeginn: ergebnis.vertragsbeginn,
        pilotNummer: ergebnis.pilotNummer,
        zahlungsdatenPflicht: false,
        automatischeUmwandlung: false,
        doppelteRabattierung: false,
      };
    }
    let initErg = null;
    let initFehler = null;
    try {
      initErg = await pilotBudgetInit(store, {
        raum: pilotBudgetInitDaten.raum,
        mandantId: pilotBudgetInitDaten.mandantId,
        unternehmensName: pilotBudgetInitDaten.unternehmensName,
        pilotNummer: pilotBudgetInitDaten.pilotNummer ?? ergebnis.pilotNummer,
        pilotBeginn: pilotBudgetInitDaten.pilotBeginn ?? ergebnis.seit,
        pilotEnde: pilotBudgetInitDaten.pilotEnde,
        preisversion: versionId,
        vertragsfassung: null,
        kategorie: "pilot",
        demo: false,
        durch: pilotBudgetInitDaten.durch || von.trim(),
      });
    } catch {
      initFehler = "pilotbudget-init-fehler";
    }
    if (initFehler || !initErg || typeof initErg !== "object" || initErg.ok !== true) {
      const detail = initFehler
        || (initErg && typeof initErg.grund === "string" && initErg.grund.trim()
          ? initErg.grund.trim()
          : "pilotbudget-init-fehlgeschlagen");
      return {
        ok: false,
        grund: `pilotbudget-init:${detail}`,
        pilotStartGespeichert: true,
        pilotBudgetInitialisiert: false,
        bereitsGestartet: ergebnis.bereitsGestartet,
        seit: ergebnis.seit,
        pilotTage: ergebnis.pilotTage,
        vertragsbeginn: ergebnis.vertragsbeginn,
        pilotNummer: ergebnis.pilotNummer,
        zahlungsdatenPflicht: false,
        automatischeUmwandlung: false,
        doppelteRabattierung: false,
      };
    }
    return {
      ...ergebnis,
      pilotBudgetInitialisiert: true,
      pilotBudgetBereitsInitialisiert: initErg.bereitsInitialisiert === true,
    };
  }
  return ergebnis;
}
