// Reads prices and incoming payments from public services. Nothing here can move money.

// Tether's own contract on Ethereum. Anything else that calls itself USDT is ignored.
const USDT_CONTRACT = "0xdac17f958d2ee523a2206206994597c13d831ec7";
const BITCOIN_APIS = ["https://mempool.space/api", "https://blockstream.info/api"];
// The public ones refuse busy callers, so SOLANA_RPC_URL (a free Helius address, for example) goes first when it is set.
const SOLANA_RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const MAX_PAGES = 4;
const MAX_LOOKUPS = 12;
// About 15 blocks. A younger Ethereum payment is shown to the customer but not counted yet.
const ETHEREUM_SETTLED = 3 * 60_000;

const BITCOIN_ADDRESS = /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
const ETHEREUM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * step and slots make each order's amount unique: up to `slots` steps are added to the price,
 * which is usually less than 20 cents. step also keeps amounts short enough for every wallet to send.
 */
export const COINS = {
  btc: {
    name: "Bitcoin", symbol: "BTC", network: "Bitcoin", decimals: 8, step: 1, slots: 150,
    acceptMinutes: 24 * 60, clockSlackMinutes: 60, smallest: 500, checkSeconds: 10,
    address: (env) => env.CRYPTO_BTC_ADDRESS, valid: BITCOIN_ADDRESS,
    link: (address, amount) => `bitcoin:${address}?amount=${amount}`,
    transactionUrl: (txid) => `https://mempool.space/tx/${txid}`,
    incoming: bitcoinPayments,
  },
  sol: {
    name: "Solana", symbol: "SOL", network: "Solana", decimals: 9, step: 1000, slots: 499,
    acceptMinutes: 90, clockSlackMinutes: 2, smallest: 1_000_000, checkSeconds: 10,
    address: (env) => env.CRYPTO_SOL_ADDRESS, valid: SOLANA_ADDRESS,
    link: (address, amount) => `solana:${address}?amount=${amount}&label=Zvro%20Services`,
    transactionUrl: (txid) => `https://solscan.io/tx/${txid}`,
    incoming: solanaPayments,
  },
  eth: {
    name: "Ethereum", symbol: "ETH", network: "Ethereum", decimals: 9, step: 100, slots: 299,
    acceptMinutes: 90, clockSlackMinutes: 5, smallest: 100_000, checkSeconds: 20,
    address: (env) => env.BLOCKSCOUT_API_KEY && env.CRYPTO_ETH_ADDRESS, valid: ETHEREUM_ADDRESS,
    // Exchanges do not agree on a payment link for Ethereum, so its QR code is only the address.
    link: (address) => address,
    transactionUrl: (txid) => `https://etherscan.io/tx/${txid}`,
    incoming: etherPayments,
  },
  usdt: {
    name: "USDT", symbol: "USDT", network: "Ethereum (ERC-20)", decimals: 6, step: 100, slots: 499,
    acceptMinutes: 90, clockSlackMinutes: 5, smallest: 100_000, checkSeconds: 20,
    address: (env) => env.BLOCKSCOUT_API_KEY && env.CRYPTO_USDT_ETH_ADDRESS, valid: ETHEREUM_ADDRESS,
    link: (address) => address,
    transactionUrl: (txid) => `https://etherscan.io/tx/${txid}`,
    incoming: usdtPayments,
  },
};

export function coinAddress(env, coin) {
  const address = String(COINS[coin]?.address(env) || "").trim();
  return address && COINS[coin].valid.test(address) ? address : "";
}

/** The coins that can be paid with now, in the order customers see them. */
export const coinsOnSale = (env) => Object.keys(COINS).filter((coin) => coinAddress(env, coin));

/** Whole units as a plain decimal, without rounding or trailing zeros: 1050000 at 6 decimals is "1.05". */
export function formatUnits(units, decimals) {
  const digits = String(units).padStart(decimals + 1, "0");
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return digits.slice(0, -decimals) + (fraction && `.${fraction}`);
}

async function getJson(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  return response.json();
}

async function firstWorking(attempts) {
  let problem;
  for (const attempt of attempts) {
    try { return await attempt(); } catch (cause) { problem = cause; }
  }
  throw problem;
}

/** Dollars for one coin. USDT is always counted as one dollar. */
export async function dollarPrice(coin) {
  if (coin === "usdt") return 1;
  const { symbol } = COINS[coin];
  const checked = (value) => {
    const price = Number(value);
    if (!Number.isFinite(price) || price <= 0) throw new Error(`No price for ${symbol}`);
    return price;
  };
  return firstWorking([
    async () => checked((await getJson(`https://api.coinbase.com/v2/exchange-rates?currency=${symbol}`)).data.rates.USD),
    async () => {
      const { result } = await getJson(`https://api.kraken.com/0/public/Ticker?pair=${coin === "btc" ? "XBT" : symbol}USD`);
      return checked(Object.values(result)[0].c[0]);
    },
  ]);
}

/*
 * The incoming functions return { payments, complete }. payments are the ones not in `known`, as
 * { txid, units, time, confirmed }; time is in milliseconds, or null while a payment is unconfirmed.
 * complete is false when there was more to read than one check allows, back to `since`.
 */

async function bitcoinPayments(env, address, { since, known }) {
  return firstWorking(BITCOIN_APIS.map((api) => async () => {
    const payments = [];
    let page = await getJson(`${api}/address/${address}/txs`);
    for (let count = 1; ; count += 1) {
      for (const { txid, vout, status } of page) {
        if (known.has(txid)) continue;
        const units = vout.reduce((sum, output) => sum + (output.scriptpubkey_address === address ? output.value : 0), 0);
        payments.push({ txid, units, time: status.confirmed ? status.block_time * 1000 : null, confirmed: status.confirmed });
      }
      const confirmed = page.filter((transaction) => transaction.status.confirmed);
      const oldest = confirmed.at(-1);
      if (confirmed.length < 25 || known.has(oldest.txid) || oldest.status.block_time * 1000 < since) return { payments, complete: true };
      if (count === MAX_PAGES) return { payments, complete: false };
      page = await getJson(`${api}/address/${address}/txs/chain/${oldest.txid}`);
    }
  }));
}

async function solanaRpc(url, method, params) {
  const answer = await getJson(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (answer.error) throw new Error(`Solana answered: ${answer.error.message}`);
  return answer.result;
}

function solReceived({ meta, transaction }, address) {
  const index = transaction.message.accountKeys.findIndex((key) => (key.pubkey || key) === address);
  return index < 0 ? 0 : meta.postBalances[index] - meta.preBalances[index];
}

/** Only finalized transactions are read, so a Solana payment is confirmed the first time it is seen. */
async function solanaPayments(env, address, { since, known }) {
  const commitment = "finalized";
  const urls = [env.SOLANA_RPC_URL, ...SOLANA_RPCS].filter(Boolean);
  return firstWorking(urls.map((url) => async () => {
    const signatures = [];
    let complete = false;
    let before;
    for (let count = 0; count < MAX_PAGES && !complete; count += 1) {
      const page = await solanaRpc(url, "getSignaturesForAddress", [address, { limit: 200, commitment, ...(before && { before }) }]);
      signatures.push(...page.filter((entry) => !entry.err && !known.has(entry.signature) && entry.blockTime * 1000 >= since));
      before = page.at(-1)?.signature;
      complete = page.length < 200 || page.at(-1).blockTime * 1000 < since;
    }
    // Oldest first, a few at a time. Whatever is left is read on the next check.
    const next = signatures.reverse().slice(0, MAX_LOOKUPS);
    const found = await Promise.all(next.map(async ({ signature, blockTime }) => {
      const transaction = await solanaRpc(url, "getTransaction", [signature, { encoding: "jsonParsed", commitment, maxSupportedTransactionVersion: 0 }]);
      return transaction?.meta && { txid: signature, time: blockTime * 1000, confirmed: true, units: Math.max(0, solReceived(transaction, address)) };
    }));
    const payments = found.filter(Boolean);
    return { payments, complete: complete && payments.length === signatures.length };
  }));
}

/** Reads one of Blockscout's lists for an address, newest first, back to `since`. */
async function blockscoutList(env, address, list, since) {
  const items = [];
  let query = new URLSearchParams();
  for (let count = 0; count < MAX_PAGES; count += 1) {
    query.set("filter", "to");
    if (list === "token-transfers") { query.set("type", "ERC-20"); query.set("token", USDT_CONTRACT); }
    query.set("apikey", env.BLOCKSCOUT_API_KEY);
    const page = await getJson(`https://api.blockscout.com/1/api/v2/addresses/${address}/${list}?${query}`);
    if (!Array.isArray(page.items)) throw new Error("Blockscout sent no list");
    items.push(...page.items);
    const oldest = page.items.at(-1);
    if (!page.next_page_params || !oldest || (oldest.timestamp && Date.parse(oldest.timestamp) < since)) return { items, complete: true };
    query = new URLSearchParams(Object.entries(page.next_page_params).filter(([, value]) => value !== null).map(([key, value]) => [key, String(value)]));
  }
  return { items, complete: false };
}

const sameAddress = (party, address) => party?.hash?.toLowerCase() === address.toLowerCase();

function ethereumPayment(txid, units, timestamp) {
  const time = timestamp ? Date.parse(timestamp) : null;
  const confirmed = time !== null && time < Date.now() - ETHEREUM_SETTLED;
  return { txid, units, time: confirmed ? time : null, confirmed };
}

async function etherPayments(env, address, { since, known }) {
  // Ether sent by a contract, as some exchanges and wallets do, is only in the internal list.
  const [direct, internal] = await Promise.all([
    blockscoutList(env, address, "transactions", since),
    blockscoutList(env, address, "internal-transactions", since),
  ]);
  const found = new Map();
  const gwei = (value) => Number(BigInt(value) / 1_000_000_000n);
  for (const item of internal.items) {
    if (!item.success || !sameAddress(item.to, address)) continue;
    const units = (found.get(item.transaction_hash)?.units || 0) + gwei(item.value);
    found.set(item.transaction_hash, ethereumPayment(item.transaction_hash, units, item.timestamp));
  }
  for (const item of direct.items) {
    const failed = item.timestamp && item.status !== "ok";
    if (!failed && sameAddress(item.to, address)) found.set(item.hash, ethereumPayment(item.hash, gwei(item.value), item.timestamp));
  }
  return { payments: [...found.values()].filter((payment) => !known.has(payment.txid)), complete: direct.complete && internal.complete };
}

async function usdtPayments(env, address, { since, known }) {
  const { items, complete } = await blockscoutList(env, address, "token-transfers", since);
  const found = new Map();
  for (const item of items) {
    const contract = item.token?.address_hash || item.token?.address || "";
    if (contract.toLowerCase() !== USDT_CONTRACT || !sameAddress(item.to, address)) continue;
    const txid = item.transaction_hash || item.tx_hash;
    // One transaction can hold several transfers to the same address.
    const units = (found.get(txid)?.units || 0) + Number(item.total.value);
    found.set(txid, ethereumPayment(txid, units, item.timestamp));
  }
  return { payments: [...found.values()].filter((payment) => !known.has(payment.txid)), complete };
}
