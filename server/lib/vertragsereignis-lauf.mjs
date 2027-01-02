import { vertragsdatenAn } from "./schalter.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { sendeMail } from "./post.mjs";
import { vertraegeAuflisten, vertragLesen } from "./vertragsstatus-ablage.mjs";
import { annahmeLesenVerankert } from "./vertragsannahme-anker.mjs";
import { offeneKuendigung } from "./vertragsannahme.mjs";
import { genehmigteExportVerlaengerungTage, kuendigungsVorgangId } from "./vertragsstatus.mjs";
import { mitnahmeTermine } from "./vertragsfristen.mjs";
import { vertragsBenachrichtigungenAbgleichen, vertragsBenachrichtigungenLesen,
  vertragsBenachrichtigungZustellen, VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV } from "./vertrags-benachrichtigung.mjs";
import {
  LOESCHBUCH_ANKER,
  LOESCHBUCH_NACHTRAG,
  eintraegeDesRaums,
  loeschbuchAn,
  loeschbuchGeprueft,
  loeschbuchLage,
} from "./loeschbuch.mjs";

function nachricht(e,plan,loeschdatum) {
  switch (e.ereignis) {
    case "kuendigung_eingang": return "Ihre Kündigung ist am " + e.faelligAm + " eingegangen.";
    case "vertragsende": return "Ihr Vertrag endet mit Wirkung zum " + plan.ende + ". Die Exportfrist endet am " + plan.exportEnde + ".";
    case "export_erinnerung_14":
    case "export_erinnerung_3": return "Bitte sichern Sie Ihre Daten. Die aktuelle Exportfrist endet am " + plan.exportEnde + ".";
    case "loeschung_vorwarnung_7": return "Die Löschung der dafür freigegebenen Daten ist für " + loeschdatum + " vorgesehen. Aufbewahrungspflichten bleiben bestehen.";
    case "loeschung_bestaetigt": return "Die Löschung wurde am " + e.faelligAm + " bestätigt. Umfang: " + e.loeschUmfang;
    default: throw Error("Unbekanntes Vertragsereignis");
  }
}

export async function vertragsereignisLauf(store,{heute,kontakte,inApp,alarm,loeschstand = null}) {
  if (!vertragsdatenAn() || !VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV) return;
  const opt = {mitAnker:true};
  const liste = await vertraegeAuflisten(store,opt);
  if (liste.unlesbar) await alarm({grund:"vertrag_unlesbar"});
  for (const {raum,mandantId,status} of liste.vertraege) {
    if (["entwurf","testbetrieb"].includes(status)) continue;
    const id = {raum,mandantId};
    try {
      const quelle = await vertragLesen(store,raum,mandantId,opt);
      const k = await annahmeLesenVerankert(store,raum,mandantId,opt);
      if (!quelle.ok || !quelle.vertrag || !k.ok) throw Error();
      const v = quelle.vertrag;
      const offen = offeneKuendigung(k.kette,v,v.kuendigungAm ?? heute);
      const eingangAm = offen ? (/^\d{4}-\d{2}-\d{2}$/.test(offen.am) ? offen.am : betriebstag(new Date(offen.am))) : v.kuendigungAm;
      const vorgangId = kuendigungsVorgangId(v);
      if (!vorgangId && !offen) {
        if ((v.status === "aktiv" && v.historie.some(e=>e.nach === "gekuendigt")) || k.kette.some(e=>e.art === "kuendigungZuruecknehmen")) {
          await vertragsBenachrichtigungenAbgleichen(store,{...id,heute,vertrag:v});
        }
        continue;
      }
      const empfaenger = await kontakte(v);
      if (!empfaenger?.hauptkontakt?.email || !empfaenger.vertretung?.email ||
          empfaenger.hauptkontakt.email.toLowerCase() === empfaenger.vertretung.email.toLowerCase()) {
        if (empfaenger === null && vorgangId) {
          const bestandAlt = await vertragsBenachrichtigungenLesen(store,raum,mandantId);
          const mailBestaetigt = bestandAlt.eintraege.filter(e=>
            e && e.vorgangId === vorgangId && e.ereignis === "loeschung_bestaetigt" && e.kanal === "mail"
          );
          const alleZugestellt = mailBestaetigt.some(e=>e.empfaengerRolle === "hauptkontakt" && e.status === "zugestellt")
            && mailBestaetigt.some(e=>e.empfaengerRolle === "vertretung" && e.status === "zugestellt")
            && mailBestaetigt.every(e=>e.status === "zugestellt");
          let raumGeloescht = false;
          if (alleZugestellt && loeschbuchAn()) {
            try {
              const buchAnker = await store.get(LOESCHBUCH_ANKER, {type:"json"});
              const nachtrag = await store.get(LOESCHBUCH_NACHTRAG, {type:"json"});
              if (buchAnker && typeof buchAnker === "object" && !Array.isArray(buchAnker) && typeof buchAnker.id === "string"
                && (nachtrag === null || nachtrag === undefined)) {
                const buch = await loeschbuchGeprueft(store, {lesend:true});
                const lage = loeschbuchLage();
                if (!(Array.isArray(lage.ursachen) && (lage.ursachen.includes("buch") || lage.ursachen.includes("nachtrag")))
                  && buch && Array.isArray(buch.ids) && buch.ids.includes(buchAnker.id)
                  && eintraegeDesRaums(buch, raum).some(e=>e && e.art === "raum")) {
                  raumGeloescht = true;
                }
              }
            } catch { raumGeloescht = false; }
          }
          if (alleZugestellt && raumGeloescht) continue;
        }
        await alarm({...id,grund:"vertrag_kontakte_fehlen"});
        continue;
      }
      const l = vorgangId && loeschstand ? await loeschstand(v) : null;
      const frei = l?.vorgangId === vorgangId && l?.raum === raum && l?.mandantId === mandantId
        && l?.freigegeben === true && l?.aufbewahrungGeprueft === true && l?.gesperrt === false;
      const plan = mitnahmeTermine(v,genehmigteExportVerlaengerungTage(v));
      const a = {...id,heute,vertrag:v,empfaenger,eingangAm,eingangNr:offen?.nr,
        loeschungGesperrt:!frei,zulaessigAm:frei ? l.zulaessigAm : null,loeschNachweis:frei ? l.nachweis : null};
      const r = await vertragsBenachrichtigungenAbgleichen(store,a);
      if (!r.ok) throw Error();
      const bestand = await vertragsBenachrichtigungenLesen(store,raum,mandantId);
      for (const e of bestand.eintraege) {
        if (e.vorgangId !== r.vorgangId || !e.faelligAm || e.faelligAm > heute) continue;
        if (e.status === "versand_offen") { await alarm({...id,schluessel:e.schluessel,grund:"versand_unklar"}); continue; }
        if (e.status !== "geplant") continue;
        if (e.ereignis === "vertragsende" && v.status === "gekuendigt") continue;
        if (e.ereignis.startsWith("export_") && (!plan || heute >= plan.exportEnde ||
          (e.ereignis === "export_erinnerung_14" && heute >= plan.erinnerung3))) continue;
        if (e.ereignis.startsWith("export_") && e.faelligAm < heute) {
          await alarm({...id,schluessel:e.schluessel,grund:"Termin vor Planerfassung"});
          continue;
        }
        if (e.ereignis === "loeschung_vorwarnung_7" && (!frei || heute !== e.faelligAm)) {
          await alarm({...id,schluessel:e.schluessel,grund:"Löschfrist erneut abstimmen"});
          continue;
        }
        if (e.ereignis === "loeschung_bestaetigt" && (!frei || l?.nachweis?.vollzogen !== true || e.loeschNachweisVollzogen !== true)) {
          await alarm({...id,schluessel:e.schluessel,grund:"loeschung_ohne_vollzug"});
          continue;
        }
        const text = nachricht(e,plan,a.zulaessigAm);
        const senden = async aktuell => {
          const jetzt = await vertragLesen(store,raum,mandantId,opt);
          const kette = await annahmeLesenVerankert(store,raum,mandantId,opt);
          if (!jetzt.ok || !kette.ok || jetzt.vertrag?.historie.at(-1)?.hash !== v.historie.at(-1)?.hash
            || kette.kette.at(-1)?.hash !== k.kette.at(-1)?.hash || aktuell.faelligAm !== e.faelligAm
            || aktuell.empfaengerRef !== empfaenger[e.empfaengerRolle].personId) return {ok:false,grund:"Stand geändert"};
          if (e.ereignis.startsWith("loeschung_") && (!loeschstand || JSON.stringify(await loeschstand(v)) !== JSON.stringify(l)))
            return {ok:false,grund:"Löschstand geändert"};
          if (e.kanal !== "mail") return inApp(aktuell,text);
          const paar = await kontakte(v);
          const kontakt = paar?.[e.empfaengerRolle];
          if (!kontakt || kontakt.email !== empfaenger[e.empfaengerRolle].email || kontakt.personId !== aktuell.empfaengerRef)
            return {ok:false,grund:"Kontakt geändert"};
          const versand = await sendeMail(kontakt.email,"CENTRIC · Vertragsinformation",text);
          return {ok:versand.ok === true && !versand.trocken};
        };
        await vertragsBenachrichtigungZustellen(store,{...id,heute,aktiv:true,schluessel:e.schluessel,
          mailFn:senden,inAppFn:senden,betreiberMeldenFn:alarm});
      }
    } catch { await alarm({...id,grund:"vertragsereignis_nicht_verarbeitbar"}); }
  }
}
