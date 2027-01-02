/** A bill that wasn't in dollars: what the paper said (server: cloud/bill-currency.js). `rate` is units for one dollar. */
export type ForeignBill = { currency: string; total: number; tax: number; rate: number; rateDate: string; rateTyped: boolean };

/** "1,160.00 MXN": the code, not "$", which pesos print too. */
export const foreignMoney = (amount: number, currency: string) =>
  `${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

const rateText = (rate: number) => rate.toLocaleString("en-US", { maximumSignificantDigits: 6 });

/** "20.0276 MXN = $1, the rate on Jan 1" */
export function rateLine(f: ForeignBill): string {
  const day = new Date(`${f.rateDate}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${rateText(f.rate)} ${f.currency} = $1, ${f.rateTyped ? "set by whoever paid" : `the rate on ${day}`}`;
}

/** A typed rate, or 0 when it isn't one. */
export function parseRate(text: string): number {
  const rate = Number(text.trim().replace(",", "."));
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}
