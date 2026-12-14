/* S1: Wer einen beendeten Zugang neu vergeben kann, je Rolle und Zugangsart. Spiegelt den Server: Eingeladen werden nur
   Rollen unterhalb der eigenen (server/lib/rollenvergabe.mjs), für bestehende Betriebe legt auch der Betreiber keine
   Codes an (server/lib/kundenraumschutz.mjs), und eine entzogene Konto-Mitgliedschaft erneuert keine Handlung. */
export const NEU_VERGEBEN_LEITUNG = "Den Zugang einer Leitung kann in der Anwendung niemand neu vergeben.";

export const neuVergebenText = (rolle) => rolle === "leitung" ? NEU_VERGEBEN_LEITUNG
  : "Neu vergeben kann die Leitung einen Zugangscode unter Personal, „Zugang einladen“. "
    + "Eine Zuordnung über ein E-Mail-Konto lässt sich nicht erneuern.";
