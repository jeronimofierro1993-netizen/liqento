import { cg } from "./coingecko.mjs";

export const NETWORK = "solana";
export const MINTS = {
  SOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
};
const STABLES = new Set([MINTS.USDC, MINTS.USDT]);

// DEXes we are willing to route users to. Everything else is hidden from Invest.
const ALLOWED_DEXES = new Set(["orca", "raydium-clmm", "raydium", "meteora"]);
const MIN_LIQUIDITY_USD = 250_000;

// Investment categories from the product spec (section 7).
export const CATEGORIES = {
  "digital-dollar": {
    title: "Digital Dollar",
    summary: "Swap SOL for USDC in your wallet.",
    risks: ["Stablecoin depeg", "Smart contract", "Liquidity", "Issuer and protocol"],
    // USDT, not USDC: USDC's top pools are all volatile pairs.
    seedToken: MINTS.USDT,
    match: (p) => STABLES.has(p.baseMint) && STABLES.has(p.quoteMint),
  },
  "crypto-income": {
    title: "Buy SOL",
    summary: "Swap USDC for SOL in your wallet.",
    risks: ["Price volatility", "Loss of value", "Smart contract"],
    seedToken: MINTS.SOL,
    match: (p) => p.baseMint === MINTS.SOL && STABLES.has(p.quoteMint) ||
                  p.quoteMint === MINTS.SOL && STABLES.has(p.baseMint),
  },
};

const num = (v) => (v == null || v === "" ? null : Number(v));
const mintOf = (rel) => rel?.data?.id?.replace(`${NETWORK}_`, "") ?? null;

// Flatten a CoinGecko onchain pool into the shape the app consumes.
export function toPool(raw) {
  const a = raw.attributes;
  const liquidityUsd = num(a.reserve_in_usd);
  const volume24hUsd = num(a.volume_usd?.h24);
  // CoinGecko rarely fills pool_fee_percentage on Solana; some pools carry the
  // fee tier in their name instead ("USDC / USDT 0.01%").
  const feePct = num(a.pool_fee_percentage) ?? num(a.name?.match(/(\d+(?:\.\d+)?)%\s*$/)?.[1]);
  // Fee APR estimate: yesterday's fees annualised over current liquidity.
  // It is an estimate, not a promise: volume and liquidity change constantly.
  const aprPct = feePct != null && liquidityUsd > 0 && volume24hUsd != null
    ? (volume24hUsd * (feePct / 100) / liquidityUsd) * 365 * 100
    : null;
  return {
    address: a.address,
    name: a.name,
    dex: raw.relationships?.dex?.data?.id ?? null,
    baseMint: mintOf(raw.relationships?.base_token),
    quoteMint: mintOf(raw.relationships?.quote_token),
    priceUsd: num(a.base_token_price_usd),
    quotePriceUsd: num(a.quote_token_price_usd),
    liquidityUsd,
    volume24hUsd,
    feePct,
    aprPct,
    priceChange24hPct: num(a.price_change_percentage?.h24),
    createdAt: a.pool_created_at ?? null,
  };
}

export async function topPools(page = 1) {
  const data = await cg(`/onchain/networks/${NETWORK}/pools`, { page, sort: "h24_volume_usd_desc" }, 120);
  return data.data.map(toPool);
}

export async function poolsForToken(mint) {
  const data = await cg(`/onchain/networks/${NETWORK}/tokens/${mint}/pools`, { sort: "h24_volume_usd_desc" }, 120);
  return data.data.map(toPool);
}

export async function poolByAddress(address) {
  const data = await cg(`/onchain/networks/${NETWORK}/pools/${address}`, {}, 60);
  return toPool(data.data);
}

// "Why this pool": a 0-100 score built only from CoinGecko data, returned with
// its breakdown so the app can show the user exactly why a pool was suggested.
// It does not depend on the fee tier, which CoinGecko often leaves empty on Solana.
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const usd = (v) => `$${Math.round(v).toLocaleString("en-US")}`;

export function scorePool(p, now = Date.now()) {
  const liquidity = p.liquidityUsd ?? 0;
  const turnover = liquidity > 0 ? (p.volume24hUsd ?? 0) / liquidity : 0;
  const change = Math.abs(p.priceChange24hPct ?? 0);
  const ageDays = p.createdAt ? (now - Date.parse(p.createdAt)) / 86_400_000 : 0;
  const factors = [
    // $250k scores 0, $25M or more scores 100.
    { id: "depth", label: "Deep liquidity", weight: 30, value: clamp01(Math.log10(Math.max(liquidity, 1) / MIN_LIQUIDITY_USD) / 2), detail: `${usd(liquidity)} in the pool` },
    { id: "activity", label: "Trading activity", weight: 30, value: clamp01(turnover), detail: `${usd(p.volume24hUsd ?? 0)} traded in 24h` },
    { id: "stability", label: "Price stability", weight: 25, value: 1 / (1 + change / 10), detail: `${change.toFixed(1)}% price move in 24h` },
    { id: "age", label: "Track record", weight: 15, value: clamp01(ageDays / 180), detail: `${Math.floor(ageDays)} days old` },
  ];
  const score = Math.round(factors.reduce((sum, f) => sum + f.value * f.weight, 0));
  return { score, factors: factors.map((f) => ({ ...f, value: Math.round(f.value * 100) })) };
}

export async function strategies(categoryId) {
  const category = CATEGORIES[categoryId];
  if (!category) return null;
  const pools = (await poolsForToken(category.seedToken))
    .filter((p) => category.match(p) && ALLOWED_DEXES.has(p.dex) && p.liquidityUsd >= MIN_LIQUIDITY_USD)
    .map((p) => ({ ...p, ...scorePool(p) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const { match, seedToken, ...info } = category;
  return { id: categoryId, ...info, pools };
}

// Scored pools for any token, used by Tokenized Markets and Advanced Mode.
export async function scoredPoolsForToken(mint) {
  return (await poolsForToken(mint))
    .filter((p) => (p.liquidityUsd ?? 0) >= 50_000)
    .map((p) => ({ ...p, ...scorePool(p) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

// Tokenized stocks that really exist on Solana: we only list assets for which
// CoinGecko reports a Solana mint address, and always name the issuer.
const TOKENIZED_CATEGORY = "xstocks-ecosystem";
const TOKENIZED_ISSUER = "Backed (xStocks)";

export async function tokenizedAssets(limit = 8) {
  const coins = await cg("/coins/markets", { vs_currency: "usd", category: TOKENIZED_CATEGORY, order: "market_cap_desc", per_page: limit }, 120);
  const detailParams = { localization: false, tickers: false, market_data: false, community_data: false, developer_data: false };
  const assets = await Promise.all(coins.map(async (c) => {
    // Mint addresses do not change, so cache them for a day.
    const detail = await cg(`/coins/${c.id}`, detailParams, 86_400).catch(() => null);
    const mint = detail?.platforms?.solana;
    if (!mint) return null;
    return {
      id: c.id,
      symbol: c.symbol.toUpperCase(),
      name: c.name,
      image: c.image,
      priceUsd: c.current_price,
      change24hPct: c.price_change_percentage_24h,
      marketCapUsd: c.market_cap,
      mint,
      issuer: TOKENIZED_ISSUER,
    };
  }));
  return assets.filter(Boolean);
}

// Guardian: rule-based alerts over CoinGecko data for the pools a user holds.
export function alertsFor(p) {
  const alerts = [];
  const add = (level, code, message) => alerts.push({ pool: p.address, level, code, message });
  for (const [mint, price] of [[p.baseMint, p.priceUsd], [p.quoteMint, p.quotePriceUsd]]) {
    if (STABLES.has(mint) && price != null && Math.abs(price - 1) > 0.005) {
      add("critical", "depeg", `A stablecoin in ${p.name} is trading at $${price.toFixed(4)}, away from $1.`);
    }
  }
  if (p.liquidityUsd != null && p.liquidityUsd < MIN_LIQUIDITY_USD) {
    add("warning", "low-liquidity", `${p.name} liquidity dropped below $${MIN_LIQUIDITY_USD.toLocaleString("en-US")}.`);
  }
  if (Math.abs(p.priceChange24hPct ?? 0) >= 10) {
    add("warning", "volatility", `${p.name} moved ${p.priceChange24hPct.toFixed(1)}% in 24h. Your position may be out of range.`);
  }
  return alerts;
}
