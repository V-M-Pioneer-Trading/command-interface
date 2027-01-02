import type { Routine, RoutineStepData } from "../api/automationService";

const act = (name: string, action: string, place: string | null, then: string): RoutineStepData => ({ name, action, place, then });
const ask = (name: string, ...cases: [string | null, string][]): RoutineStepData => ({
  name,
  cases: cases.map(([condition, then]) => ({ condition, then })),
});

/** The example answer of automation-service#169 (meta#628): the three built-in routines. */
export const ROUTINES: Routine[] = [
  {
    kind: "mining",
    steps: [
      act("TRAVEL_TO_ASTEROID", "goTo", "assignedField", "SURVEY"),
      act("SURVEY", "survey", null, "EXTRACT"),
      act("EXTRACT", "extract", null, "filling"),
      ask("filling", ["cargoFull", "TRAVEL_TO_MARKET"], [null, "SURVEY"]),
      act("TRAVEL_TO_MARKET", "goTo", "bestMarket", "SELL"),
      act("SELL", "sellHold", null, "emptying"),
      ask("emptying", ["holdEmpty", "end"], [null, "TRAVEL_TO_MARKET"]),
    ],
  },
  {
    kind: "contract",
    steps: [
      act("CONTRACT_TRAVEL_TO_SELL", "goTo", "contractBuyer", "CONTRACT_SELL"),
      act("CONTRACT_SELL", "sellOthers", null, "selling"),
      ask("selling", ["noOtherGoods", "CONTRACT_TRAVEL_TO_MARKET"], [null, "CONTRACT_TRAVEL_TO_SELL"]),
      act("CONTRACT_TRAVEL_TO_MARKET", "goTo", "contractMarket", "CONTRACT_PURCHASE"),
      act("CONTRACT_PURCHASE", "buyOwed", null, "CONTRACT_TRAVEL_TO_DESTINATION"),
      act("CONTRACT_TRAVEL_TO_DESTINATION", "goTo", "contractDestination", "CONTRACT_DELIVER"),
      act("CONTRACT_DELIVER", "deliver", null, "moreOwed"),
      ask("moreOwed", ["contractDelivered", "CONTRACT_FULFILL"], [null, "CONTRACT_TRAVEL_TO_MARKET"]),
      act("CONTRACT_FULFILL", "fulfil", null, "end"),
    ],
  },
  {
    kind: "scout",
    steps: [
      act("SCOUT_TRAVEL", "goTo", "assignedMarket", "SCOUT_REFRESH"),
      act("SCOUT_REFRESH", "readMarket", "assignedMarket", "end"),
    ],
  },
];

/** The siphon and construction routines as the live read answered them on 2027-01-02. */
export const LIVE_SITE_ROUTINES: Routine[] = [
  {
    kind: "siphon",
    steps: [
      act("SIPHON_TRAVEL", "goTo", "assignedField", "SIPHON_EXTRACT"),
      act("SIPHON_EXTRACT", "siphon", null, "SIPHON_TRAVEL_TO_MARKET"),
      act("SIPHON_TRAVEL_TO_MARKET", "goTo", "bestMarket", "SIPHON_SELL"),
      act("SIPHON_SELL", "sellHold", null, "emptying"),
      ask("emptying", ["holdEmpty", "end"], [null, "SIPHON_TRAVEL_TO_MARKET"]),
    ],
  },
  {
    kind: "construction",
    steps: [
      act("CONSTRUCTION_TRAVEL_TO_MARKET", "goTo", "constructionSeller", "CONSTRUCTION_BUY"),
      act("CONSTRUCTION_BUY", "buyMaterial", null, "CONSTRUCTION_TRAVEL_TO_SITE"),
      act("CONSTRUCTION_TRAVEL_TO_SITE", "goTo", "constructionSite", "CONSTRUCTION_SUPPLY"),
      act("CONSTRUCTION_SUPPLY", "supplySite", null, "end"),
    ],
  },
];
