export const COIN_NAMES = { btc: "Bitcoin", sol: "Solana", eth: "Ethereum", usdt: "USDT" };

/** The ways to pay that are on, as words: "Bitcoin, Solana or Ethereum". */
export function paymentNames({ card = false, crypto = [] } = {}) {
  const names = [...(card ? ["card"] : []), ...crypto.map((coin) => COIN_NAMES[coin] || coin.toUpperCase())];
  return new Intl.ListFormat("en-GB", { type: "disjunction" }).format(names);
}
