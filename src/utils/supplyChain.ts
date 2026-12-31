/** The supply chain of one good (meta#523) as the screens list it. */

/**
 * What ships mine or siphon. The supply chain lists an input even for these (what a market takes to produce more), and
 * its chains run in circles, so the list of inputs ends here. Neither a service nor the site names them: the ten ores
 * and minerals are automation-service's deposit goods, the others the game's ice, stones and gases.
 */
export const MINED_GOODS: ReadonlySet<string> = new Set([
  "IRON_ORE", "COPPER_ORE", "ALUMINUM_ORE", "SILVER_ORE", "GOLD_ORE", "PLATINUM_ORE", "URANITE_ORE", "MERITIUM_ORE",
  "SILICON_CRYSTALS", "QUARTZ_SAND", "ICE_WATER", "AMMONIA_ICE", "PRECIOUS_STONES", "DIAMONDS",
  "HYDROCARBON", "LIQUID_HYDROGEN", "LIQUID_NITROGEN",
]);

export const RAW_WORDS = "Raw: mined, siphoned or bought";

export interface SupplyNode {
  symbol: string;
  /** Mined or siphoned, or nothing is made into it. */
  raw: boolean;
  /** Listed higher up, so its inputs are not repeated. */
  again: boolean;
  inputs: SupplyNode[];
}

interface Good {
  symbol: string;
  madeFrom?: string[];
}

/** What a good is made directly from; `undefined` when the answer does not say. */
export function inputsOf(symbol: string, goods: readonly Good[]): string[] | undefined {
  return MINED_GOODS.has(symbol) ? [] : goods.find((g) => g.symbol === symbol)?.madeFrom;
}

/** The inputs of `root`, nested top down as the list shows them: each good's inputs once. */
export function supplyTree(root: string, goods: readonly Good[]): SupplyNode[] {
  const seen = new Set([root]);
  const node = (symbol: string): SupplyNode => {
    const from = inputsOf(symbol, goods);
    const raw = from?.length === 0;
    const again = !raw && seen.has(symbol);
    seen.add(symbol);
    return { symbol, raw, again, inputs: again ? [] : (from ?? []).map(node) };
  };
  return (inputsOf(root, goods) ?? []).map(node);
}
