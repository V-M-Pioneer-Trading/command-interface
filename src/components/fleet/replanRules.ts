import type { PinKind } from "../../api/automationService";

/** The kinds the backend takes for a pin. Trade is not one of them. */
export const PIN_KINDS: readonly PinKind[] = ["mining", "contract", "scout"];
/** The evaluation read takes at most this many ships. */
export const MAX_EVALUATED = 100;
