/** A number in the reader's locale, at most two decimals: how the sections word credits, units and knob values. */
export const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
