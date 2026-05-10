const TelegramBot = require("node-telegram-bot-api");
const fetch = require("node-fetch");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || "ISI_TOKEN_BOT_KAMU_DI_SINI";
const THUMB = "https://files.catbox.moe/djot9j.png";
const CHECK_INTERVAL_MS = 60_000;

if (TOKEN === "ISI_TOKEN_BOT_KAMU_DI_SINI") {
  console.error("❌ ERROR: Isi dulu TELEGRAM_BOT_TOKEN.");
  process.exit(1);
}

const bot = new TelegramBot(TOKEN, { polling: true });
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
  "Accept": "application/json",
};

const userState = new Map();
let alertCounter = 0;

function getUser(chatId) {
  if (!userState.has(chatId)) {
    userState.set(chatId, { alerts: [], portfolio: [], watchlist: [] });
  }
  return userState.get(chatId);
}
function nextId() { return ++alertCounter; }

const COINS = [
  { symbol: "btc",   name: "Bitcoin",  emoji: "₿",  cg: "bitcoin"       },
  { symbol: "eth",   name: "Ethereum", emoji: "Ξ",  cg: "ethereum"      },
  { symbol: "sol",   name: "Solana",   emoji: "◎",  cg: "solana"        },
  { symbol: "bnb",   name: "BNB",      emoji: "🔶", cg: "binancecoin"   },
  { symbol: "xrp",   name: "XRP",      emoji: "✦",  cg: "ripple"        },
  { symbol: "doge",  name: "Dogecoin", emoji: "🐕", cg: "dogecoin"      },
  { symbol: "ada",   name: "Cardano",  emoji: "₳",  cg: "cardano"       },
  { symbol: "matic", name: "Polygon",  emoji: "🔷", cg: "matic-network" },
];

const POPULAR = COINS.slice(0, 5);

const FRACTIONS = [
  ["1", 1], ["0.5", 0.5], ["0.25", 0.25], ["0.1", 0.1],
  ["0.05", 0.05], ["0.01", 0.01], ["0.005", 0.005],
  ["0.001", 0.001], ["0.0005", 0.0005], ["0.0001", 0.0001],
];

async function fetchIndodax(symbol) {
  const res = await fetch(`https://indodax.com/api/${symbol}_idr/ticker`, { timeout: 10000, headers: HEADERS });
  const data = await res.json();
  const t = data.ticker;
  return {
    last: parseFloat(t.last), buy: parseFloat(t.buy), sell: parseFloat(t.sell),
    high: parseFloat(t.high), low: parseFloat(t.low),
  };
}

async function fetchAllIndodax() {
  return Promise.all(POPULAR.map(async (coin) => {
    try {
      const t = await fetchIndodax(coin.symbol);
      const change = ((t.last - t.low) / t.low * 100);
      return { ...coin, available: true, ...t, change };
    } catch { return { ...coin, available: false }; }
  }));
}

async function fetchFearGreed() {
  const res = await fetch("https://api.alternative.me/fng/?limit=1", { timeout: 8000 });
  const data = await res.json();
  return data.data[0];
}

async function fetchTopGainerLoser() {
  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/coins/markets?vs_currency=idr&order=percent_change_24h_desc&per_page=100&sparkline=false&price_change_percentage=24h",
      { timeout: 10000, headers: HEADERS }
    );
    const data = await res.json();
    if (!Array.isArray(data)) return { gainers: [], losers: [] };
    const sorted = data.sort((a, b) => (b.price_change_percentage_24h || 0) - (a.price_change_percentage_24h || 0));
    return { gainers: sorted.slice(0, 5), losers: sorted.slice(-5).reverse() };
  } catch { return { gainers: [], losers: [] }; }
}

async function fetchNews() {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/news?per_page=5", { timeout: 10000, headers: HEADERS });
    const data = await res.json();
    return data.data || [];
  } catch { return []; }
}

const rp   = (n) => "Rp " + Math.round(n).toLocaleString("id-ID");
const pct  = (n) => (n >= 0 ? "▲ +" : "▼ ") + Math.abs(n).toFixed(2) + "%";
const now  = () => new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Jakarta" });
const bold = (t) => `<b>${t}</b>`;
const code = (t) => `<code>${t}</code>`;
const ital = (t) => `<i>${t}</i>`;
const fgEmoji = (v) => v >= 75 ? "🤑" : v >= 55 ? "😊" : v >= 45 ? "😐" : v >= 25 ? "😨" : "😱";

//  SEND HELPERS
// ─────────────────────────────────────────
async function sendPhoto(chatId, caption, keyboard = null) {
  const opts = { parse_mode: "HTML" };
  if (keyboard) opts.reply_markup = keyboard;
  return bot.sendPhoto(chatId, THUMB, { caption, ...opts });
}

async function editCaption(chatId, msgId, caption, keyboard = null) {
  const opts = { chat_id: chatId, message_id: msgId, parse_mode: "HTML" };
  if (keyboard) opts.reply_markup = keyboard;
  return bot.editMessageCaption(caption, opts).catch(() => sendPhoto(chatId, caption, keyboard));
}

async function sendMsg(chatId, text, keyboard = null) {
  const opts = { parse_mode: "HTML" };
  if (keyboard) opts.reply_markup = keyboard;
  return bot.sendMessage(chatId, text, opts);
}

// ─────────────────────────────────────────
//  KEYBOARDS
// ─────────────────────────────────────────
const BACK_KB = { inline_keyboard: [[{ text: "⬅️ Kembali ke Menu", callback_data: "back_menu" }]] };

const MAIN_MENU_KB = {
  inline_keyboard: [
    [{ text: "📊 Harga Koin",         callback_data: "menu_harga",     style: "primary" }],
    [{ text: "🏆 Top Gainer & Loser", callback_data: "menu_topgainer", style: "primary" }],
    [
      { text: "😱 Fear & Greed",      callback_data: "menu_feargreed", style: "primary" },
      { text: "📰 News Crypto",       callback_data: "menu_news",      style: "primary" },
    ],
    [
      { text: "🟢 Alert Beli",        callback_data: "menu_setbeli",   style: "success" },
      { text: "🔴 Alert Jual",        callback_data: "menu_setjual",   style: "danger"  },
    ],
    [{ text: "📈 Alert % Naik/Turun", callback_data: "menu_alertpct",  style: "primary" }],
    [
      { text: "💼 Portfolio",         callback_data: "menu_portfolio", style: "success" },
      { text: "⭐ Watchlist",         callback_data: "menu_watchlist", style: "primary" },
    ],
    [{ text: "🧮 Kalkulator P&L",     callback_data: "menu_calc",      style: "primary" }],
    [
      { text: "📋 Alert Aktif",       callback_data: "menu_alertku",   style: "primary" },
      { text: "🗑 Hapus Alert",       callback_data: "menu_hapus",     style: "danger"  },
    ],
    [{ text: "❓ Bantuan",            callback_data: "menu_bantuan",   style: "primary" }],
  ],
};

function mainMenuText() {
  return "╔══════════════════════╗\n" +
         "║  🪙  <b>INDODAX BOT</b>  ║\n" +
         "╚══════════════════════╝\n\n" +
         "Pantau crypto, kelola portfolio &amp;\natur alert langsung dari Indodax.\n\n" +
         ital("Pilih menu di bawah:");
}

// ─────────────────────────────────────────
//  MENU: HARGA
// ─────────────────────────────────────────
async function sendHarga(chatId, msgId = null) {
  const loading = "⏳ " + ital("Mengambil data Indodax...");
  if (msgId) await editCaption(chatId, msgId, loading);
  else { const s = await sendPhoto(chatId, loading); msgId = s.message_id; }

  try {
    const coins = await fetchAllIndodax();
    for (const c of coins) {
      if (!c.available) continue;
      const chg = ((c.last - c.low) / c.low * 100);
      const lines = [
        c.emoji + " " + bold(c.name + " (" + c.symbol.toUpperCase() + ")") +
          "  " + (chg >= 0 ? "📈" : "📉") + " " + code(pct(c.change)),
        "─".repeat(26),
      ];
      for (const [label, mul] of FRACTIONS) {
        lines.push("  " + code(label.padEnd(8)) + "  ➜  " + code(rp(c.last * mul)));
      }
      lines.push("\n  🟢 Bid " + code(rp(c.buy)));
      lines.push("  🔴 Ask " + code(rp(c.sell)));
      lines.push("  📈 High " + code(rp(c.high)) + "   📉 Low " + code(rp(c.low)));
      await sendMsg(chatId, lines.join("\n"));
    }
    await sendMsg(chatId,
      ital("Data Indodax — " + now()),
      BACK_KB
    );
    await editCaption(chatId, msgId,
      "🏦 " + bold("HARGA INDODAX") + "\n🕐 " + code(now()), BACK_KB
    );
  } catch (e) {
    console.error("sendHarga:", e.message);
    await editCaption(chatId, msgId, "❌ Gagal ambil data. Coba lagi.", BACK_KB);
  }
}

// ─────────────────────────────────────────
//  MENU: TOP GAINER & LOSER
// ─────────────────────────────────────────
async function sendTopGainerLoser(chatId, msgId) {
  await editCaption(chatId, msgId, "⏳ " + ital("Mengambil data..."));
  try {
    const { gainers, losers } = await fetchTopGainerLoser();
    let text = "🏆 " + bold("TOP GAINER & LOSER") + " (24h)\n" + ital("via CoinGecko") + "\n\n";

    text += "🚀 " + bold("TOP 5 GAINER") + "\n";
    for (const c of gainers) {
      const p = (c.price_change_percentage_24h || 0);
      text += "  " + code(("▲ +" + p.toFixed(2) + "%").padEnd(12)) + " " + c.symbol.toUpperCase() + " — " + code(rp(c.current_price)) + "\n";
    }
    text += "\n💀 " + bold("TOP 5 LOSER") + "\n";
    for (const c of losers) {
      const p = (c.price_change_percentage_24h || 0);
      text += "  " + code(("▼ " + p.toFixed(2) + "%").padEnd(12)) + " " + c.symbol.toUpperCase() + " — " + code(rp(c.current_price)) + "\n";
    }
    text += "\n🕐 " + code(now());
    await editCaption(chatId, msgId, text, BACK_KB);
  } catch (e) {
    await editCaption(chatId, msgId, "❌ Gagal ambil data. Coba lagi.", BACK_KB);
  }
}

// ─────────────────────────────────────────
//  MENU: FEAR & GREED
// ─────────────────────────────────────────
async function sendFearGreed(chatId, msgId) {
  await editCaption(chatId, msgId, "⏳ " + ital("Mengambil Fear & Greed Index..."));
  try {
    const fg = await fetchFearGreed();
    const val = parseInt(fg.value);
    const bar = "█".repeat(Math.round(val / 10)) + "░".repeat(10 - Math.round(val / 10));
    const text =
      "😱 " + bold("FEAR & GREED INDEX") + "\n\n" +
      fgEmoji(val) + " " + bold(fg.value_classification) + "\n" +
      code(bar) + " " + bold(val + "/100") + "\n\n" +
      "📊 Interpretasi:\n" +
      "  0–24   😱 " + code("Extreme Fear") + "\n" +
      "  25–44  😨 " + code("Fear") + "\n" +
      "  45–55  😐 " + code("Neutral") + "\n" +
      "  56–74  😊 " + code("Greed") + "\n" +
      "  75–100 🤑 " + code("Extreme Greed") + "\n\n" +
      ital("Update: " + now());
    await editCaption(chatId, msgId, text, BACK_KB);
  } catch (e) {
    await editCaption(chatId, msgId, "❌ Gagal ambil Fear & Greed. Coba lagi.", BACK_KB);
  }
}

// ─────────────────────────────────────────
//  MENU: NEWS
// ─────────────────────────────────────────
async function sendNews(chatId, msgId) {
  await editCaption(chatId, msgId, "⏳ " + ital("Mengambil berita terbaru..."));
  try {
    const news = await fetchNews();
    let text = "📰 " + bold("NEWS CRYPTO TERBARU") + "\n" + ital("via CoinGecko") + "\n\n";
    if (!news.length) {
      text += ital("Tidak ada berita tersedia saat ini.");
    } else {
      news.slice(0, 5).forEach((n, i) => {
        text += (i + 1) + ". " + bold(n.title || "No title") + "\n";
        text += "   " + ital((n.description || "").substring(0, 80) + "...") + "\n\n";
      });
    }
    text += "🕐 " + code(now());
    await editCaption(chatId, msgId, text, BACK_KB);
  } catch (e) {
    await editCaption(chatId, msgId, "❌ Gagal ambil berita. Coba lagi.", BACK_KB);
  }
}

// ─────────────────────────────────────────
//  MENU: KALKULATOR P&L
// ─────────────────────────────────────────
async function sendCalc(chatId, msgId) {
  const text =
    "🧮 " + bold("KALKULATOR PROFIT/LOSS") + "\n\n" +
    "Hitung untung/rugi kamu secara realtime.\n\n" +
    bold("Cara pakai:") + "\n" +
    code("/calc btc 1500000000 500000") + "\n\n" +
    ital("Format: /calc [koin] [harga beli] [modal IDR]\n") +
    ital("Contoh: beli BTC di Rp 1.5M dengan modal Rp 500rb");
  await editCaption(chatId, msgId, text, BACK_KB);
}

async function runCalc(chatId, symbol, buyPrice, modalIDR) {
  try {
    const coin = COINS.find(c => c.symbol === symbol.toLowerCase());
    if (!coin) return sendMsg(chatId, "❌ Koin tidak ditemukan. Gunakan: btc, eth, sol, bnb, xrp, doge, ada, matic");

    const t = await fetchIndodax(coin.symbol);
    const currentPrice = t.last;
    const btcAmount = modalIDR / buyPrice;
    const currentValue = btcAmount * currentPrice;
    const pnl = currentValue - modalIDR;
    const pnlPct = (pnl / modalIDR) * 100;
    const isProfit = pnl >= 0;

    const text =
      "🧮 " + bold("HASIL KALKULATOR P&L") + "\n\n" +
      "🪙 Koin: " + bold(coin.emoji + " " + coin.name) + "\n" +
      "💵 Harga beli: " + code(rp(buyPrice)) + "\n" +
      "💰 Modal: " + code(rp(modalIDR)) + "\n" +
      "📦 Jumlah: " + code(btcAmount.toFixed(8) + " " + coin.symbol.toUpperCase()) + "\n\n" +
      "📍 Harga sekarang: " + code(rp(currentPrice)) + "\n" +
      "💼 Nilai sekarang: " + code(rp(currentValue)) + "\n\n" +
      (isProfit ? "✅ " : "❌ ") + bold(isProfit ? "PROFIT" : "LOSS") + "\n" +
      code((isProfit ? "+" : "") + rp(pnl)) + " (" + code((isProfit ? "+" : "") + pnlPct.toFixed(2) + "%") + ")\n\n" +
      ital("🕐 " + now());

    await sendMsg(chatId, text, BACK_KB);
  } catch (e) {
    await sendMsg(chatId, "❌ Gagal ambil harga. Pastikan nama koin benar.", BACK_KB);
  }
}

// ─────────────────────────────────────────
//  MENU: PORTFOLIO
// ─────────────────────────────────────────
async function sendPortfolio(chatId, msgId) {
  const user = getUser(chatId);
  const portfolio = user.portfolio;

  const instrText =
    "💼 " + bold("SIMULASI PORTFOLIO") + "\n\n" +
    bold("Tambah posisi:") + "\n" +
    code("/beli btc 1500000000 1000000") + "\n" +
    ital("Format: /beli [koin] [harga beli] [modal IDR]") + "\n\n" +
    bold("Hapus semua:") + "\n" +
    code("/resetportfolio") + "\n\n";

  if (!portfolio.length) {
    await editCaption(chatId, msgId, instrText + ital("Portfolio masih kosong."), BACK_KB);
    return;
  }

  await editCaption(chatId, msgId, "⏳ " + ital("Menghitung portfolio..."));

  let totalModal = 0, totalNow = 0;
  let text = "💼 " + bold("PORTFOLIO KAMU") + "\n" + ital("Realtime via Indodax") + "\n\n";

  for (const p of portfolio) {
    try {
      const t = await fetchIndodax(p.symbol);
      const amount = p.modalIDR / p.buyPrice;
      const nowVal = amount * t.last;
      const pnl = nowVal - p.modalIDR;
      const pnlPct = (pnl / p.modalIDR) * 100;
      const isProfit = pnl >= 0;
      const pnlAbs = Math.abs(pnl) < 1 ? 0 : pnl;
      const pnlPctAbs = Math.abs(pnlPct) < 0.01 ? 0 : pnlPct;
      totalModal += p.modalIDR;
      totalNow += nowVal;
      text += p.emoji + " " + bold(p.name) + "\n";
      text += "  Beli: " + code(rp(p.buyPrice)) + "  Modal: " + code(rp(p.modalIDR)) + "\n";
      text += "  Skrg: " + code(rp(t.last)) + "  Nilai: " + code(rp(nowVal)) + "\n";
      text += "  " + (isProfit ? "✅ +" : "❌ ") + code(rp(pnl)) + " (" + (isProfit ? "+" : "") + pnlPct.toFixed(2) + "%)\n\n";
    } catch {
      text += bold(p.name) + " — " + ital("gagal ambil harga") + "\n\n";
    }
  }

  const totalPnl = totalNow - totalModal;
  const totalPct = (totalPnl / totalModal) * 100;
  text += "─".repeat(28) + "\n";
  text += bold("TOTAL MODAL: ") + code(rp(totalModal)) + "\n";
  text += bold("TOTAL NILAI: ") + code(rp(totalNow)) + "\n";
  text += bold("TOTAL P&L:   ") + code((totalPnl >= 0 ? "+" : "") + rp(totalPnl)) +
          " (" + (totalPct >= 0 ? "+" : "") + totalPct.toFixed(2) + "%)\n\n";
  text += ital("🕐 " + now());

  await editCaption(chatId, msgId, text, BACK_KB);
}

// ─────────────────────────────────────────
//  MENU: WATCHLIST
// ─────────────────────────────────────────
async function sendWatchlist(chatId, msgId) {
  const user = getUser(chatId);
  const wl = user.watchlist;

  const instrText =
    "⭐ " + bold("WATCHLIST") + "\n\n" +
    "Tambah: " + code("/watch btc") + "\n" +
    "Hapus:  " + code("/unwatch btc") + "\n\n";

  if (!wl.length) {
    await editCaption(chatId, msgId, instrText + ital("Watchlist masih kosong."), BACK_KB);
    return;
  }

  await editCaption(chatId, msgId, "⏳ " + ital("Mengambil harga watchlist..."));

  let text = "⭐ " + bold("WATCHLIST KAMU") + "\n🕐 " + code(now()) + "\n\n";
  for (const sym of wl) {
    const coin = COINS.find(c => c.symbol === sym);
    if (!coin) continue;
    try {
      const t = await fetchIndodax(sym);
      const chg = ((t.last - t.low) / t.low * 100);
      text += coin.emoji + " " + bold(coin.name) + "  " + (chg >= 0 ? "📈" : "📉") + "\n";
      text += "  " + code(rp(t.last)) + "  🟢 " + code(rp(t.buy)) + "  🔴 " + code(rp(t.sell)) + "\n\n";
    } catch {
      text += bold(coin.name) + " — " + ital("gagal") + "\n\n";
    }
  }
  await editCaption(chatId, msgId, text, BACK_KB);
}

// ─────────────────────────────────────────
//  MENU: ALERT HARGA
// ─────────────────────────────────────────
function sendSetBeli(chatId, msgId) {
  const text =
    "🟢 " + bold("SET ALERT BELI") + "\n\n" +
    "Notif saat harga turun ke target.\n\n" +
    bold("Format:") + "\n" +
    code("/setbeli btc 1400000000") + "\n" +
    ital("Koin: btc, eth, sol, bnb, xrp, doge, ada, matic");
  editCaption(chatId, msgId, text, BACK_KB);
}

function sendSetJual(chatId, msgId) {
  const text =
    "🔴 " + bold("SET ALERT JUAL") + "\n\n" +
    "Notif saat harga naik ke target.\n\n" +
    bold("Format:") + "\n" +
    code("/setjual btc 1600000000") + "\n" +
    ital("Koin: btc, eth, sol, bnb, xrp, doge, ada, matic");
  editCaption(chatId, msgId, text, BACK_KB);
}

function sendAlertPct(chatId, msgId) {
  const text =
    "📈 " + bold("ALERT PERSENTASE") + "\n\n" +
    "Notif saat koin naik/turun sekian %.\n\n" +
    bold("Format:") + "\n" +
    code("/alertnaik btc 5") + " → notif kalau BTC naik 5%\n" +
    code("/alertturun eth 10") + " → notif kalau ETH turun 10%\n\n" +
    ital("Persentase dihitung dari harga saat alert dibuat.");
  editCaption(chatId, msgId, text, BACK_KB);
}

function sendAlertku(chatId, msgId) {
  const alerts = getUser(chatId).alerts;
  if (!alerts.length) {
    return editCaption(chatId, msgId,
      "📋 " + bold("ALERT AKTIF") + "\n\n" + ital("Belum ada alert."), BACK_KB);
  }
  let text = "📋 " + bold("ALERT AKTIF") + " (" + alerts.length + ")\n\n";
  for (const a of alerts) {
    if (a.type === "price") {
      const icon = a.direction === "down" ? "🟢" : "🔴";
      const aksi = a.direction === "down" ? "BELI ≤" : "JUAL ≥";
      text += icon + " ID " + code(a.id) + " — " + a.coin.toUpperCase() + " " + aksi + " " + code(rp(a.value)) + "\n";
    } else {
      const icon = a.direction === "up" ? "📈" : "📉";
      text += icon + " ID " + code(a.id) + " — " + a.coin.toUpperCase() +
              (a.direction === "up" ? " naik " : " turun ") + bold(a.value + "%") +
              " (base: " + code(rp(a.basePrice)) + ")\n";
    }
  }
  text += "\n" + ital("Hapus: /hapus [ID]");
  editCaption(chatId, msgId, text, BACK_KB);
}

function sendHapusInfo(chatId, msgId) {
  const alerts = getUser(chatId).alerts;
  if (!alerts.length) {
    return editCaption(chatId, msgId, "🗑 " + bold("HAPUS ALERT") + "\n\n" + ital("Tidak ada alert."), BACK_KB);
  }
  let text = "🗑 " + bold("HAPUS ALERT") + "\n\nKetik perintah berikut:\n\n";
  for (const a of alerts) {
    text += code("/hapus " + a.id) + " — " + a.coin.toUpperCase() + "\n";
  }
  editCaption(chatId, msgId, text, BACK_KB);
}

function sendBantuan(chatId, msgId) {
  const text =
    "❓ " + bold("BANTUAN") + "\n\n" +
    bold("Harga & Market:") + "\n" +
    "/harga — Harga 5 koin populer\n" +
    "/topgainer — Top gainer &amp; loser\n" +
    "/feargreed — Fear &amp; Greed Index\n" +
    "/news — Berita crypto terbaru\n\n" +
    bold("Alert:") + "\n" +
    "/setbeli [koin] [harga] — Alert beli\n" +
    "/setjual [koin] [harga] — Alert jual\n" +
    "/alertnaik [koin] [%] — Alert naik %\n" +
    "/alertturun [koin] [%] — Alert turun %\n" +
    "/alertku — Lihat semua alert\n" +
    "/hapus [id] — Hapus alert\n\n" +
    bold("Portfolio:") + "\n" +
    "/beli [koin] [harga] [modal] — Tambah\n" +
    "/portfolio — Lihat portfolio\n" +
    "/resetportfolio — Reset portfolio\n\n" +
    bold("Watchlist:") + "\n" +
    "/watch [koin] — Tambah watchlist\n" +
    "/unwatch [koin] — Hapus watchlist\n" +
    "/watchlist — Lihat watchlist\n\n" +
    bold("Kalkulator:") + "\n" +
    "/calc [koin] [harga beli] [modal]\n\n" +
    ital("Bot cek harga tiap 60 detik.");
  editCaption(chatId, msgId, text, BACK_KB);
}

// ─────────────────────────────────────────
//  /start & /menu
// ─────────────────────────────────────────
bot.onText(/^\/start(@\w+)?$|^\/menu(@\w+)?$/, async (msg) => {
  getUser(msg.chat.id);
  await sendPhoto(msg.chat.id, mainMenuText(), MAIN_MENU_KB);
});

// ─────────────────────────────────────────
//  CALLBACK QUERY
// ─────────────────────────────────────────
bot.on("callback_query", async (query) => {
  const chatId = query.message.chat.id;
  const msgId  = query.message.message_id;
  const data   = query.data;
  await bot.answerCallbackQuery(query.id).catch(() => {});

  switch (data) {
    case "menu_harga":      await sendHarga(chatId, msgId); break;
    case "menu_topgainer":  await sendTopGainerLoser(chatId, msgId); break;
    case "menu_feargreed":  await sendFearGreed(chatId, msgId); break;
    case "menu_news":       await sendNews(chatId, msgId); break;
    case "menu_calc":       await sendCalc(chatId, msgId); break;
    case "menu_portfolio":  await sendPortfolio(chatId, msgId); break;
    case "menu_watchlist":  await sendWatchlist(chatId, msgId); break;
    case "menu_setbeli":    sendSetBeli(chatId, msgId); break;
    case "menu_setjual":    sendSetJual(chatId, msgId); break;
    case "menu_alertpct":   sendAlertPct(chatId, msgId); break;
    case "menu_alertku":    sendAlertku(chatId, msgId); break;
    case "menu_hapus":      sendHapusInfo(chatId, msgId); break;
    case "menu_bantuan":    sendBantuan(chatId, msgId); break;
    case "back_menu":       await editCaption(chatId, msgId, mainMenuText(), MAIN_MENU_KB); break;
  }
});

// ─────────────────────────────────────────
//  COMMANDS
// ─────────────────────────────────────────
bot.onText(/^\/harga(@\w+)?$/, async (msg) => { await sendHarga(msg.chat.id); });
bot.onText(/^\/topgainer(@\w+)?$/, async (msg) => {
  const s = await sendPhoto(msg.chat.id, "⏳ " + ital("Mengambil data..."));
  await sendTopGainerLoser(msg.chat.id, s.message_id);
});
bot.onText(/^\/feargreed(@\w+)?$/, async (msg) => {
  const s = await sendPhoto(msg.chat.id, "⏳ " + ital("Mengambil Fear & Greed..."));
  await sendFearGreed(msg.chat.id, s.message_id);
});
bot.onText(/^\/news(@\w+)?$/, async (msg) => {
  const s = await sendPhoto(msg.chat.id, "⏳ " + ital("Mengambil berita..."));
  await sendNews(msg.chat.id, s.message_id);
});
bot.onText(/^\/portfolio(@\w+)?$/, async (msg) => {
  const s = await sendPhoto(msg.chat.id, "⏳ " + ital("Menghitung portfolio..."));
  await sendPortfolio(msg.chat.id, s.message_id);
});
bot.onText(/^\/watchlist(@\w+)?$/, async (msg) => {
  const s = await sendPhoto(msg.chat.id, "⏳ " + ital("Mengambil watchlist..."));
  await sendWatchlist(msg.chat.id, s.message_id);
});

// /setbeli [coin] [price]
bot.onText(/^\/setbeli(?:\s+(\w+))?\s*(\d+)?/, (msg, match) => {
  const chatId = msg.chat.id;
  const coin = (match[1] || "").toLowerCase();
  const value = parseFloat((match[2] || "").replace(/[.,]/g, ""));
  if (!coin || !COINS.find(c => c.symbol === coin) || isNaN(value) || value <= 0) {
    return sendMsg(chatId, "⚠️ Format: " + code("/setbeli btc 1400000000"), BACK_KB);
  }
  const id = nextId();
  getUser(chatId).alerts.push({ id, type: "price", coin, direction: "down", value });
  sendMsg(chatId,
    "✅ " + bold("Alert Beli Tersimpan!") + "\n\n" +
    "🟢 Notif BELI " + coin.toUpperCase() + " saat ≤ " + code(rp(value)) + "\n" +
    "🔖 ID: " + code(id),
    BACK_KB
  );
});

// /setjual [coin] [price]
bot.onText(/^\/setjual(?:\s+(\w+))?\s*(\d+)?/, (msg, match) => {
  const chatId = msg.chat.id;
  const coin = (match[1] || "").toLowerCase();
  const value = parseFloat((match[2] || "").replace(/[.,]/g, ""));
  if (!coin || !COINS.find(c => c.symbol === coin) || isNaN(value) || value <= 0) {
    return sendMsg(chatId, "⚠️ Format: " + code("/setjual btc 1600000000"), BACK_KB);
  }
  const id = nextId();
  getUser(chatId).alerts.push({ id, type: "price", coin, direction: "up", value });
  sendMsg(chatId,
    "✅ " + bold("Alert Jual Tersimpan!") + "\n\n" +
    "🔴 Notif JUAL " + coin.toUpperCase() + " saat ≥ " + code(rp(value)) + "\n" +
    "🔖 ID: " + code(id),
    BACK_KB
  );
});

// /alertnaik [coin] [pct]
bot.onText(/^\/alertnaik(?:\s+(\w+))?\s*([\d.]+)?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const coin = (match[1] || "").toLowerCase();
  const pctVal = parseFloat(match[2] || "");
  if (!coin || !COINS.find(c => c.symbol === coin) || isNaN(pctVal) || pctVal <= 0) {
    return sendMsg(chatId, "⚠️ Format: " + code("/alertnaik btc 5"), BACK_KB);
  }
  try {
    const t = await fetchIndodax(coin);
    const id = nextId();
    getUser(chatId).alerts.push({ id, type: "percent", coin, direction: "up", value: pctVal, basePrice: t.last });
    sendMsg(chatId,
      "✅ " + bold("Alert % Naik Tersimpan!") + "\n\n" +
      "📈 Notif saat " + coin.toUpperCase() + " naik " + bold(pctVal + "%") + "\n" +
      "📍 Base price: " + code(rp(t.last)) + "\n" +
      "🎯 Target: " + code(rp(t.last * (1 + pctVal / 100))) + "\n" +
      "🔖 ID: " + code(id),
      BACK_KB
    );
  } catch {
    sendMsg(chatId, "❌ Gagal ambil harga " + coin.toUpperCase(), BACK_KB);
  }
});

// /alertturun [coin] [pct]
bot.onText(/^\/alertturun(?:\s+(\w+))?\s*([\d.]+)?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const coin = (match[1] || "").toLowerCase();
  const pctVal = parseFloat(match[2] || "");
  if (!coin || !COINS.find(c => c.symbol === coin) || isNaN(pctVal) || pctVal <= 0) {
    return sendMsg(chatId, "⚠️ Format: " + code("/alertturun eth 10"), BACK_KB);
  }
  try {
    const t = await fetchIndodax(coin);
    const id = nextId();
    getUser(chatId).alerts.push({ id, type: "percent", coin, direction: "down", value: pctVal, basePrice: t.last });
    sendMsg(chatId,
      "✅ " + bold("Alert % Turun Tersimpan!") + "\n\n" +
      "📉 Notif saat " + coin.toUpperCase() + " turun " + bold(pctVal + "%") + "\n" +
      "📍 Base price: " + code(rp(t.last)) + "\n" +
      "🎯 Target: " + code(rp(t.last * (1 - pctVal / 100))) + "\n" +
      "🔖 ID: " + code(id),
      BACK_KB
    );
  } catch {
    sendMsg(chatId, "❌ Gagal ambil harga " + coin.toUpperCase(), BACK_KB);
  }
});

// /hapus [id]
bot.onText(/^\/hapus(?:\s+(\d+))?/, (msg, match) => {
  const chatId = msg.chat.id;
  const id = parseInt(match[1]);
  if (isNaN(id)) return sendMsg(chatId, "⚠️ Contoh: " + code("/hapus 1"), BACK_KB);
  const user = getUser(chatId);
  const before = user.alerts.length;
  user.alerts = user.alerts.filter(a => a.id !== id);
  if (user.alerts.length === before) return sendMsg(chatId, "❌ Alert ID " + code(id) + " tidak ditemukan.", BACK_KB);
  sendMsg(chatId, "🗑 Alert ID " + code(id) + " dihapus.", BACK_KB);
});

// /alertku
bot.onText(/^\/alertku(@\w+)?$/, (msg) => {
  const s = sendPhoto(msg.chat.id, "⏳ loading...");
  s.then(sent => sendAlertku(msg.chat.id, sent.message_id));
});

// /calc [coin] [buyprice] [modal]
bot.onText(/^\/calc(?:\s+(\w+))?\s*(\d+)?\s*(\d+)?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const coin = (match[1] || "").toLowerCase();
  const buyPrice = parseFloat(match[2] || "");
  const modalIDR = parseFloat(match[3] || "");
  if (!coin || isNaN(buyPrice) || isNaN(modalIDR) || buyPrice <= 0 || modalIDR <= 0) {
    return sendMsg(chatId,
      "⚠️ Format: " + code("/calc btc 1500000000 500000") + "\n" +
      ital("koin | harga beli | modal IDR"), BACK_KB);
  }
  await runCalc(chatId, coin, buyPrice, modalIDR);
});

// /beli [coin] [modal] — harga beli otomatis dari harga sekarang
bot.onText(/^\/beli(?:\s+(\w+))?\s*([\d.]+)?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const sym = (match[1] || "").toLowerCase();
  const modalIDR = parseFloat((match[2] || "").replace(/\./g, ""));
  const coin = COINS.find(c => c.symbol === sym);
  if (!coin || isNaN(modalIDR) || modalIDR <= 0) {
    return sendMsg(chatId,
      "⚠️ Format: " + code("/beli btc 100.000") + "\n" +
      ital("Koin + modal IDR, boleh pakai titik ribuan"), BACK_KB);
  }
  try {
    const t = await fetchIndodax(sym);
    const buyPrice = t.last;
    const amount = modalIDR / buyPrice;
    getUser(chatId).portfolio.push({ ...coin, buyPrice, modalIDR });
    sendMsg(chatId,
      "✅ " + bold("Ditambahkan ke Portfolio!") + "\n\n" +
      coin.emoji + " " + bold(coin.name) + "\n" +
      "💵 Harga beli: " + code(rp(buyPrice)) + "\n" +
      "💰 Modal: " + code(rp(modalIDR)) + "\n" +
      "📦 Dapat: " + code(amount.toFixed(8) + " " + sym.toUpperCase()) + "\n\n" +
      ital("Ketik /portfolio untuk lihat semua."),
      BACK_KB
    );
  } catch {
    sendMsg(chatId, "❌ Gagal ambil harga " + sym.toUpperCase() + ". Coba lagi.", BACK_KB);
  }
});

// /resetportfolio
bot.onText(/^\/resetportfolio(@\w+)?$/, (msg) => {
  getUser(msg.chat.id).portfolio = [];
  sendMsg(msg.chat.id, "✅ Portfolio direset.", BACK_KB);
});

// /watch [coin]
bot.onText(/^\/watch(?:\s+(\w+))?/, (msg, match) => {
  const chatId = msg.chat.id;
  const sym = (match[1] || "").toLowerCase();
  const coin = COINS.find(c => c.symbol === sym);
  if (!coin) return sendMsg(chatId, "⚠️ Format: " + code("/watch btc"), BACK_KB);
  const wl = getUser(chatId).watchlist;
  if (wl.includes(sym)) return sendMsg(chatId, ital(coin.name + " sudah ada di watchlist."), BACK_KB);
  wl.push(sym);
  sendMsg(chatId, "⭐ " + bold(coin.emoji + " " + coin.name) + " ditambahkan ke watchlist.", BACK_KB);
});

// /unwatch [coin]
bot.onText(/^\/unwatch(?:\s+(\w+))?/, (msg, match) => {
  const chatId = msg.chat.id;
  const sym = (match[1] || "").toLowerCase();
  const user = getUser(chatId);
  const before = user.watchlist.length;
  user.watchlist = user.watchlist.filter(s => s !== sym);
  if (user.watchlist.length === before) return sendMsg(chatId, "❌ Koin tidak ada di watchlist.", BACK_KB);
  sendMsg(chatId, "🗑 " + sym.toUpperCase() + " dihapus dari watchlist.", BACK_KB);
});

// ─────────────────────────────────────────
//  BACKGROUND: CEK ALERT
// ─────────────────────────────────────────
async function checkAlerts() {
  for (const [chatId, user] of userState.entries()) {
    const { alerts } = user;
    if (!alerts.length) continue;

    const coins = [...new Set(alerts.map(a => a.coin))];
    const prices = {};
    for (const sym of coins) {
      try { prices[sym] = await fetchIndodax(sym); } catch {}
    }

    for (const alert of alerts) {
      const t = prices[alert.coin];
      if (!t) continue;

      if (alert.type === "price") {
        const triggered =
          (alert.direction === "down" && t.sell <= alert.value) ||
          (alert.direction === "up"   && t.buy  >= alert.value);
        if (triggered) {
          const icon = alert.direction === "down" ? "🟢" : "🔴";
          const aksi = alert.direction === "down" ? "BELI" : "JUAL";
          sendMsg(chatId,
            "🚨 " + bold("SINYAL " + aksi + "!") + " " + icon + "\n\n" +
            "🪙 " + bold(alert.coin.toUpperCase()) + "\n" +
            "💰 Harga sekarang: " + code(rp(alert.direction === "down" ? t.sell : t.buy)) + "\n" +
            "🎯 Target kamu: " + code(rp(alert.value)) + "\n\n" +
            "💡 Pertimbangkan untuk " + bold(aksi) + " sekarang!\n" +
            ital("🕐 " + now()) + "\n\n" +
            ital("Hapus: /hapus " + alert.id)
          );
        }
      } else if (alert.type === "percent") {
        const currentPrice = t.last;
        const actualPct = ((currentPrice - alert.basePrice) / alert.basePrice) * 100;
        const triggered =
          (alert.direction === "up"   && actualPct >= alert.value) ||
          (alert.direction === "down" && actualPct <= -alert.value);
        if (triggered) {
          const icon = alert.direction === "up" ? "📈" : "📉";
          sendMsg(chatId,
            "🚨 " + bold("ALERT " + (alert.direction === "up" ? "NAIK" : "TURUN") + "!") + " " + icon + "\n\n" +
            "🪙 " + bold(alert.coin.toUpperCase()) + "\n" +
            "📍 Base: " + code(rp(alert.basePrice)) + "\n" +
            "💰 Sekarang: " + code(rp(currentPrice)) + "\n" +
            "📊 Perubahan: " + code((actualPct >= 0 ? "+" : "") + actualPct.toFixed(2) + "%") + "\n" +
            "🎯 Target: " + bold((alert.direction === "up" ? "+" : "-") + alert.value + "%") + "\n\n" +
            ital("🕐 " + now()) + "\n\n" +
            ital("Hapus: /hapus " + alert.id)
          );
        }
      }
    }
  }
}

// Auto log harga BTC tiap interval
async function logBtcPrice() {
  try {
    const t = await fetchIndodax("btc");
    console.log("[" + now() + "] BTC — Bid: " + rp(t.buy) + " | Ask: " + rp(t.sell));
  } catch (e) {
    console.error("[" + now() + "] Gagal fetch BTC:", e.message);
  }
}

setInterval(async () => {
  await logBtcPrice();
  await checkAlerts();
}, CHECK_INTERVAL_MS);

bot.on("polling_error", (err) => console.error("Polling error:", err.message));
console.log("🤖 Indodax Crypto Bot berjalan... tekan Ctrl+C untuk berhenti.");
logBtcPrice();
