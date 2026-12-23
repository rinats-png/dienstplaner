/* Positiv-Fixture: Schichtfarben über semantische Token-Schlüssel */
import { V4_FARBEN, V4_TOKENS_VERSION } from "../../../../src/v4/tokens.js";

export function schichtStil(art, thema = "hell") {
  const palette = V4_FARBEN[thema] || V4_FARBEN.hell;
  const zuordnung = {
    frueh: { text: palette.frueh, flaeche: palette.fruehFlaeche },
    spaet: { text: palette.spaet, flaeche: palette.spaetFlaeche },
    nacht: { text: palette.nacht, flaeche: palette.nachtFlaeche },
  };
  return { version: V4_TOKENS_VERSION, ...(zuordnung[art] || zuordnung.frueh) };
}
