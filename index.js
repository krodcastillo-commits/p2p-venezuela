const express = require("express");
const axios   = require("axios");
const app     = express();
const PORT    = process.env.PORT || 3000;

app.use(express.json());

// ── CORS: permite llamadas desde Google Apps Script ──────────
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

// ── Health check ─────────────────────────────────────────────
app.get("/", (req, res) => {
  res.json({ status: "ok", server: "P2P Venezuela Proxy", time: new Date().toISOString() });
});

// ── Utilidad: promedio de precios ────────────────────────────
function promediar(precios) {
  const validos = precios.filter(p => isFinite(p) && p > 0);
  if (!validos.length) return 0;
  return validos.reduce((a, b) => a + b, 0) / validos.length;
}

// ════════════════════════════════════════════════════════════
//  BINANCE P2P
// ════════════════════════════════════════════════════════════
async function fetchBinanceLado(tradeType) {
  const { data } = await axios.post(
    "https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search",
    {
      asset: "USDT", fiat: "VES",
      tradeType,               // "SELL" = tú compras | "BUY" = tú vendes
      rows: 20, page: 1,
      merchantType: "merchant",
      payTypes: ["Banesco", "Mercantil", "Pago Móvil", "Provincial"],
    },
    {
      headers: {
        "User-Agent":    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Content-Type":  "application/json",
        "X-UI-LANGUAGE": "es",
        "Referer":       "https://p2p.binance.com/",
        "Origin":        "https://p2p.binance.com",
      },
      timeout: 15000,
    }
  );
  return (data.data || [])
    .map(a => parseFloat(a?.adv?.price || 0))
    .filter(p => p > 0);
}

app.get("/binance", async (req, res) => {
  try {
    const [preciosCompra, preciosVenta] = await Promise.all([
      fetchBinanceLado("SELL"),  // anunciantes venden → tú compras al mínimo
      fetchBinanceLado("BUY"),   // anunciantes compran → tú vendes al máximo
    ]);

    if (!preciosCompra.length || !preciosVenta.length)
      return res.json({ ok: false, error: "Sin anuncios disponibles" });

    res.json({
      ok:      true,
      compra:  Math.min(...preciosCompra),   // precio más bajo para comprar
      venta:   Math.max(...preciosVenta),    // precio más alto para vender
      promCompra: promediar(preciosCompra),
      promVenta:  promediar(preciosVenta),
      muestras:   { compra: preciosCompra.length, venta: preciosVenta.length },
    });
  } catch (e) {
    console.error("Binance error:", e.message);
    res.json({ ok: false, error: e.message });
  }
});

// ════════════════════════════════════════════════════════════
//  BYBIT P2P
// ════════════════════════════════════════════════════════════
async function fetchBybitLado(side) {
  const { data } = await axios.post(
    "https://api2.bybit.com/fiat/otc/item/list",
    {
      tokenId: "USDT", currencyId: "VES",
      side,              // "1" = tú compras | "0" = tú vendes
      size: "20", page: "1",
      payment: [],
    },
    {
      headers: {
        "User-Agent":   "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "Content-Type": "application/json",
        "Referer":      "https://www.bybit.com/",
        "Origin":       "https://www.bybit.com",
      },
      timeout: 15000,
    }
  );
  const items = data?.result?.items || data?.items || [];
  return items.map(i => parseFloat(i?.price || 0)).filter(p => p > 0);
}

app.get("/bybit", async (req, res) => {
  try {
    const [preciosCompra, preciosVenta] = await Promise.all([
      fetchBybitLado("1"),   // tú compras
      fetchBybitLado("0"),   // tú vendes
    ]);

    if (!preciosCompra.length || !preciosVenta.length)
      return res.json({ ok: false, error: "Sin anuncios disponibles" });

    res.json({
      ok:      true,
      compra:  Math.min(...preciosCompra),
      venta:   Math.max(...preciosVenta),
      promCompra: promediar(preciosCompra),
      promVenta:  promediar(preciosVenta),
      muestras:   { compra: preciosCompra.length, venta: preciosVenta.length },
    });
  } catch (e) {
    console.error("Bybit error:", e.message);
    res.json({ ok: false, error: e.message });
  }
});

// ════════════════════════════════════════════════════════════
//  BITGET P2P
// ════════════════════════════════════════════════════════════
async function fetchBitgetLado(side) {
  const { data } = await axios.post(
    "https://www.bitget.com/v1/p2p/pub/adList",
    {
      coinId: "USDT", currencyId: "VES",
      side,              // "buy" = anunciante vende, tú compras | "sell" = tú vendes
      pageSize: "20", pageNo: "1",
    },
    {
      headers: {
        "User-Agent":   "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "Content-Type": "application/json",
        "Referer":      "https://www.bitget.com/",
        "Origin":       "https://www.bitget.com",
      },
      timeout: 15000,
    }
  );
  const ads = data?.data?.list || data?.data || data?.result || [];
  return ads.map(a => parseFloat(a?.price || a?.unitPrice || 0)).filter(p => p > 0);
}

app.get("/bitget", async (req, res) => {
  try {
    const [preciosCompra, preciosVenta] = await Promise.all([
      fetchBitgetLado("buy"),    // tú compras
      fetchBitgetLado("sell"),   // tú vendes
    ]);

    if (!preciosCompra.length || !preciosVenta.length)
      return res.json({ ok: false, error: "Sin anuncios disponibles" });

    res.json({
      ok:      true,
      compra:  Math.min(...preciosCompra),
      venta:   Math.max(...preciosVenta),
      promCompra: promediar(preciosCompra),
      promVenta:  promediar(preciosVenta),
      muestras:   { compra: preciosCompra.length, venta: preciosVenta.length },
    });
  } catch (e) {
    console.error("Bitget error:", e.message);
    res.json({ ok: false, error: e.message });
  }
});

// ════════════════════════════════════════════════════════════
//  ENDPOINT COMBINADO — un solo request para Google Sheets
// ════════════════════════════════════════════════════════════
app.get("/todos", async (req, res) => {
  const [binance, bybit, bitget] = await Promise.allSettled([
    fetchBinanceLado("SELL").then(c => ({ c, tipo: "compra" }))
      .catch(() => ({ c: [], tipo: "compra" })),
    fetchBinanceLado("BUY").then(v => ({ v, tipo: "venta" }))
      .catch(() => ({ v: [], tipo: "venta" })),
    fetchBybitLado("1").catch(() => []),
    fetchBybitLado("0").catch(() => []),
    fetchBitgetLado("buy").catch(() => []),
    fetchBitgetLado("sell").catch(() => []),
  ]);

  // Re-ejecutar en paralelo de forma más clara
  let bCompra = [], bVenta = [], yCompra = [], yVenta = [], gCompra = [], gVenta = [];

  try {
    [bCompra, bVenta, yCompra, yVenta, gCompra, gVenta] = await Promise.all([
      fetchBinanceLado("SELL").catch(() => []),
      fetchBinanceLado("BUY").catch(() => []),
      fetchBybitLado("1").catch(() => []),
      fetchBybitLado("0").catch(() => []),
      fetchBitgetLado("buy").catch(() => []),
      fetchBitgetLado("sell").catch(() => []),
    ]);
  } catch (e) {
    console.error("Error en /todos:", e.message);
  }

  res.json({
    timestamp: new Date().toISOString(),
    binance: bCompra.length && bVenta.length ? {
      ok: true,
      compra: Math.min(...bCompra),
      venta:  Math.max(...bVenta),
    } : { ok: false, error: "Sin datos" },
    bybit: yCompra.length && yVenta.length ? {
      ok: true,
      compra: Math.min(...yCompra),
      venta:  Math.max(...yVenta),
    } : { ok: false, error: "Sin datos" },
    bitget: gCompra.length && gVenta.length ? {
      ok: true,
      compra: Math.min(...gCompra),
      venta:  Math.max(...gVenta),
    } : { ok: false, error: "Sin datos" },
  });
});

app.listen(PORT, () => console.log("🚀 Servidor P2P Venezuela corriendo en puerto " + PORT));
