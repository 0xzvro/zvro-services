// Reads prices and incoming payments from public services. Nothing here can move money.

// Tether's own contract on Tron. Anything else that calls itself USDT is ignored.
const USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const BITCOIN_APIS = ["https://mempool.space/api", "https://blockstream.info/api"];
// The public ones refuse busy callers, so SOLANA_RPC_URL (a free Helius address, for example) goes first when it is set.
const SOLANA_RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const MAX_PAGES = 4;
const MAX_LOOKUPS = 12;

const BITCOIN_ADDRESS = /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
const TRON_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * step and slots make each order's amount unique: up to `slots` steps are added to the price,
 * which is at most a few cents. step also keeps amounts short enough for every wallet to send.
 */
export const COINS = {
  btc: {
    name: "Bitcoin", symbol: "BTC", network: "Bitcoin", decimals: 8, step: 1, slots: 150,
    acceptMinutes: 24 * 60, clockSlackMinutes: 60, smallest: 500,
    address: (env) => env.CRYPTO_BTC_ADDRESS, valid: BITCOIN_ADDRESS,
    link: (address, amount) => `bitcoin:${address}?amount=${amount}`,
    transactionUrl: (txid) => `https://mempool.space/tx/${txid}`,
    incoming: bitcoinPayments,
  },
  sol: {
    name: "Solana", symbol: "SOL", network: "Solana", decimals: 9, step: 1000, slots: 499,
    acceptMinutes: 90, clockSlackMinutes: 2, smallest: 1_000_000,
    address: (env) => env.CRYPTO_SOL_ADDRESS, valid: SOLANA_ADDRESS,
    link: (address, amount) => `solana:${address}?amount=${amount}&label=Zvro%20Services`,
    transactionUrl: (txid) => `https://solscan.io/tx/${txid}`,
    incoming: solanaPayments,
  },
  usdt: {
    name: "USDT", symbol: "USDT", network: "Tron (TRC-20)", decimals: 6, step: 100, slots: 499,
    acceptMinutes: 90, clockSlackMinutes: 2, smallest: 100_000,
    address: (env) => env.CRYPTO_USDT_TRON_ADDRESS, valid: TRON_ADDRESS,
    // Wallets do not agree on a payment link for Tron, so its QR code is only the address.
    link: (address) => address,
    transactionUrl: (txid) => `https://tronscan.org/#/transaction/${txid}`,
    incoming: tronPayments,
  },
};

export function coinAddress(env, coin) {
  const address = String(COINS[coin]?.address(env) || "").trim();
  return address && COINS[coin].valid.test(address) ? address : "";
}

/** The coins that have an address set, in the order customers see them. */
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

async function tronPayments(env, address, { since, known }) {
  const query = new URLSearchParams({ only_confirmed: "true", only_to: "true", limit: "200", contract_address: USDT_CONTRACT, min_timestamp: String(since) });
  const headers = env.TRONGRID_API_KEY ? { "TRON-PRO-API-KEY": env.TRONGRID_API_KEY } : {};
  const payments = new Map();
  for (let count = 0; count < MAX_PAGES; count += 1) {
    const page = await getJson(`https://api.trongrid.io/v1/accounts/${address}/transactions/trc20?${query}`, { headers });
    if (!Array.isArray(page.data)) throw new Error("TronGrid sent no list");
    for (const entry of page.data) {
      if (entry.type !== "Transfer" || entry.to !== address || entry.token_info?.address !== USDT_CONTRACT || known.has(entry.transaction_id)) continue;
      // One transaction can hold several transfers to the same address.
      const units = (payments.get(entry.transaction_id)?.units || 0) + Number(entry.value);
      payments.set(entry.transaction_id, { txid: entry.transaction_id, units, time: entry.block_timestamp, confirmed: true });
    }
    if (page.data.length < 200 || !page.meta?.fingerprint) return { payments: [...payments.values()], complete: true };
    query.set("fingerprint", page.meta.fingerprint);
  }
  return { payments: [...payments.values()], complete: false };
}
