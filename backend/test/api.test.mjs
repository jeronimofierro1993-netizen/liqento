import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.COINGECKO_API_KEY = "test-key";

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

// Same shape CoinGecko onchain returns for a pool.
const rawPool = ({ address, name, dex, base, quote, liquidity, volume, fee = null, change = "0.5", price = "150", quotePrice = "1.0" }) => ({
  attributes: {
    address, name,
    base_token_price_usd: price,
    quote_token_price_usd: quotePrice,
    reserve_in_usd: String(liquidity),
    volume_usd: { h24: String(volume) },
    price_change_percentage: { h24: change },
    pool_fee_percentage: fee,
    pool_created_at: "2024-01-01T00:00:00Z",
  },
  relationships: {
    dex: { data: { id: dex } },
    base_token: { data: { id: `solana_${base}` } },
    quote_token: { data: { id: `solana_${quote}` } },
  },
});

const SOL_POOLS = [
  rawPool({ address: "PoolOrca1111111111111111111111111111111111", name: "SOL / USDC", dex: "orca", base: SOL, quote: USDC, liquidity: 14_000_000, volume: 90_000_000, fee: "0.04" }),
  rawPool({ address: "PoolRay11111111111111111111111111111111111", name: "SOL / USDC", dex: "raydium-clmm", base: SOL, quote: USDC, liquidity: 5_000_000, volume: 10_000_000, fee: "0.04" }),
  rawPool({ address: "PoolMeme1111111111111111111111111111111111", name: "MEME / SOL", dex: "pumpswap", base: "MemeMint11111111111111111111111111111111111", quote: SOL, liquidity: 4_000_000, volume: 500_000_000 }),
  rawPool({ address: "PoolTiny1111111111111111111111111111111111", name: "SOL / USDC", dex: "orca", base: SOL, quote: USDC, liquidity: 1_000, volume: 50_000, fee: "0.3" }),
  rawPool({ address: "PoolShady111111111111111111111111111111111", name: "SOL / USDC", dex: "unknown-dex", base: SOL, quote: USDC, liquidity: 9_000_000, volume: 900_000_000, fee: "1" }),
];

let calls = [];
let respond;
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), headers: init?.headers ?? {} });
  return respond(String(url));
};
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

const { handler } = await import("../src/handler.mjs");
const { toPool, alertsFor } = await import("../src/pools.mjs");

const get = async (path) => {
  const [rawPath, qs] = path.split("?");
  const res = await handler({
    rawPath,
    queryStringParameters: Object.fromEntries(new URLSearchParams(qs ?? "")),
    requestContext: { http: { method: "GET" } },
  });
  return { status: res.statusCode, body: JSON.parse(res.body) };
};

beforeEach(() => { calls = []; });

test("fee APR is annualised from 24h volume, fee tier and liquidity", () => {
  const p = toPool(SOL_POOLS[0]);
  // 90M * 0.04% = 36k fees/day over 14M liquidity -> ~93.9% a year
  assert.ok(Math.abs(p.aprPct - 93.857) < 0.01, `got ${p.aprPct}`);
  assert.equal(p.baseMint, SOL);
  assert.equal(p.quoteMint, USDC);
});

test("APR is null, not zero, when CoinGecko gives no fee tier", () => {
  assert.equal(toPool(SOL_POOLS[2]).aprPct, null);
});

test("crypto-income only offers deep SOL/stable pools on allowed DEXes", async () => {
  respond = () => ok({ data: SOL_POOLS });
  const { status, body } = await get("/strategies/crypto-income");
  assert.equal(status, 200);
  assert.match(body.strategy.summary, /Swap USDC for SOL/);
  assert.ok(!body.strategy.risks.includes("Impermanent loss"));
  const addresses = body.strategy.pools.map((p) => p.address);
  assert.deepEqual(addresses, ["PoolOrca1111111111111111111111111111111111", "PoolRay11111111111111111111111111111111111"]);
  assert.equal(body.attribution.source, "CoinGecko");
  assert.equal(body.strategy.match, undefined);
});

test("every suggested pool explains its score with a breakdown that adds up", async () => {
  respond = () => ok({ data: SOL_POOLS });
  const { body } = await get("/strategies/crypto-income");
  for (const p of body.strategy.pools) {
    assert.ok(p.score >= 0 && p.score <= 100);
    assert.deepEqual(p.factors.map((f) => f.id), ["depth", "activity", "stability", "age"]);
    const fromFactors = p.factors.reduce((s, f) => s + (f.value / 100) * f.weight, 0);
    assert.ok(Math.abs(fromFactors - p.score) <= 1, `${fromFactors} vs ${p.score}`);
  }
  assert.ok(body.strategy.pools[0].score > body.strategy.pools[1].score);
});

test("digital-dollar only offers stable/stable pools", async () => {
  respond = () => ok({ data: [
    rawPool({ address: "PoolStable11111111111111111111111111111111", name: "USDC / USDT", dex: "orca", base: USDC, quote: USDT, liquidity: 8_000_000, volume: 20_000_000, fee: "0.01", price: "1.0" }),
    rawPool({ address: "PoolSolUsdc1111111111111111111111111111111", name: "SOL / USDC", dex: "orca", base: SOL, quote: USDC, liquidity: 8_000_000, volume: 20_000_000, fee: "0.04" }),
  ] });
  const { body } = await get("/strategies/digital-dollar");
  assert.match(body.strategy.summary, /Swap SOL for USDC/);
  assert.deepEqual(body.strategy.pools.map((p) => p.name), ["USDC / USDT"]);
});

test("API key goes to CoinGecko in a header and never comes back to the client", async () => {
  respond = () => ok({ data: SOL_POOLS });
  const { body } = await get("/pools?page=2");
  assert.equal(calls[0].headers["x-cg-demo-api-key"], "test-key");
  assert.ok(!calls[0].url.includes("test-key"));
  assert.ok(!JSON.stringify(body).includes("test-key"));
});

test("responses are cached, so repeated requests do not hit CoinGecko again", async () => {
  respond = () => ok({ data: SOL_POOLS });
  await get("/pools?page=7");
  await get("/pools?page=7");
  assert.equal(calls.length, 1);
});

test("CoinGecko rate limit surfaces as 429, other upstream failures as 502", async () => {
  respond = () => ({ ok: false, status: 429, json: async () => ({}) });
  assert.equal((await get("/pools?page=8")).status, 429);
  respond = () => ({ ok: false, status: 500, json: async () => ({}) });
  assert.equal((await get("/pools?page=9")).status, 502);
});

test("guardian flags depeg, low liquidity and volatility", () => {
  const depeg = alertsFor(toPool(rawPool({ address: "A", name: "USDC / USDT", dex: "orca", base: USDC, quote: USDT, liquidity: 8_000_000, volume: 1, price: "0.98" })));
  assert.deepEqual(depeg.map((a) => a.code), ["depeg"]);
  assert.equal(depeg[0].level, "critical");

  const rough = alertsFor(toPool(rawPool({ address: "B", name: "SOL / USDC", dex: "orca", base: SOL, quote: USDC, liquidity: 10_000, volume: 1, change: "-14.2" })));
  assert.deepEqual(rough.map((a) => a.code), ["low-liquidity", "volatility"]);

  const healthy = alertsFor(toPool(SOL_POOLS[0]));
  assert.deepEqual(healthy, []);
});

test("bad input is rejected before reaching CoinGecko", async () => {
  respond = () => ok({ data: [] });
  assert.equal((await get("/pools/not-a-valid-address!")).status, 404);
  assert.equal((await get("/strategies/does-not-exist")).status, 404);
  assert.equal((await get("/markets/../../etc/chart")).status, 404);
  assert.equal(calls.length, 0);
});
