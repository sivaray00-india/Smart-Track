/* =========================================================
   MY BUDGET — v2.1 (cleaned up & improved)
   All data stays in this phone/browser (localStorage).
   Same storage keys as v2, so old data loads automatically.
   ========================================================= */

// ---------------------------------------------------------
// 1. HELPERS
// ---------------------------------------------------------
const $ = (id) => document.getElementById(id);

// Local date (NOT UTC) — old code used toISOString(), which gave
// yesterday's date before 5:30 AM in India.
function localDateStr(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}
const todayStr = () => localDateStr();
const currentMonthStr = () => localDateStr().slice(0, 7);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function monthLabel(ym) {
    const [y, m] = ym.split("-");
    return MONTHS[Number(m) - 1] + " " + y;
}
function prettyDate(ds) {
    if (!ds) return "-";
    const [y, m, d] = ds.split("-");
    return Number(d) + " " + MONTHS[Number(m) - 1] + " " + y;
}
function shiftMonth(ym, offset) {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(y, m - 1 + offset, 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

// ₹ Indian number format: 1,23,456
function fmt(n) {
    return Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}
// "-₹280" instead of "₹-280"
function money(n) {
    return (n < 0 ? "-₹" : "₹") + fmt(Math.abs(n));
}

// Escape user text before putting it into HTML
function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function load(key, fallback) {
    try {
        const v = localStorage.getItem(key);
        return v === null ? fallback : JSON.parse(v);
    } catch (e) {
        return fallback;
    }
}
function store(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
}

let toastTimer = null;
// toast("Saved") or toast("Deleted", false, { label: "Undo", fn: () => ... })
function toast(msg, isError = false, action = null) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.toggle("error", isError);
    t.classList.toggle("has-action", !!action);
    if (action) {
        const b = document.createElement("button");
        b.className = "toast-action";
        b.textContent = action.label;
        b.onclick = () => { t.classList.remove("show"); action.fn(); };
        t.appendChild(b);
    }
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), action ? 5000 : 2600);
}

const sameText = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

// ---------------------------------------------------------
// 📷 BILL PHOTOS — kept in IndexedDB (much bigger than localStorage)
// ---------------------------------------------------------
const PhotoDB = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
        const r = indexedDB.open("my_budget_photos", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("photos");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
    }));
    const run = async (mode, fn) => {
        const db = await open();
        return new Promise((res, rej) => {
            const tx = db.transaction("photos", mode);
            const req = fn(tx.objectStore("photos"));
            tx.oncomplete = () => res(req ? req.result : undefined);
            tx.onerror = () => rej(tx.error);
        });
    };
    return {
        put: (id, data) => run("readwrite", (s) => s.put(data, id)),
        get: (id) => run("readonly", (s) => s.get(id)),
        del: (id) => run("readwrite", (s) => s.delete(id)),
        keys: () => run("readonly", (s) => s.getAllKeys())
    };
})();

// Shrink a camera photo (often 3–5 MB) to ~100–200 KB, still readable
function compressImage(file, maxSide = 1280, quality = 0.7) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => {
            const img = new Image();
            img.onerror = reject;
            img.onload = () => {
                const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                const c = document.createElement("canvas");
                c.width = Math.round(img.width * scale);
                c.height = Math.round(img.height * scale);
                const ctx = c.getContext("2d");
                ctx.fillStyle = "#fff";
                ctx.fillRect(0, 0, c.width, c.height);
                ctx.drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL("image/jpeg", quality));
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

let pendingExpPhoto = null;
function setExpPhoto(dataUrl) {
    pendingExpPhoto = dataUrl;
    $("exp-photo-preview").innerHTML = dataUrl
        ? `<div style="display:flex; align-items:center; gap:8px; margin-top:6px;">
             <img src="${dataUrl}" class="photo-thumb" onclick="openPhotoViewer(this.src)" alt="Bill">
             <button type="button" class="mini-btn" style="background:#fee2e2; color:#b91c1c;" onclick="setExpPhoto(null)">✕ Remove</button>
           </div>`
        : "";
}
$("exp-photo-input").addEventListener("change", async function () {
    const f = this.files[0];
    this.value = "";
    if (!f) return;
    try { setExpPhoto(await compressImage(f)); toast("📷 Photo added"); }
    catch (e) { toast("Could not read photo", true); }
});

function openPhotoViewer(src) {
    $("photo-modal-img").src = src;
    $("photo-modal").style.display = "flex";
}
async function viewPhoto(id) {
    try {
        const src = await PhotoDB.get(id);
        if (!src) return toast("Photo not found on this phone", true);
        openPhotoViewer(src);
    } catch (e) { toast("Could not open photo", true); }
}
$("photo-modal-close").addEventListener("click", () => ($("photo-modal").style.display = "none"));
$("photo-modal").addEventListener("click", (e) => { if (e.target.id === "photo-modal") $("photo-modal").style.display = "none"; });

// Remove photos whose entry was deleted (runs once at start-up)
async function cleanupPhotos() {
    try {
        const used = new Set(allEntries.map((e) => e.photoId).filter(Boolean));
        for (const k of await PhotoDB.keys()) if (!used.has(k)) await PhotoDB.del(k);
    } catch (e) {}
}

// ---------------------------------------------------------
// 2. STATE (loaded from phone memory)
// ---------------------------------------------------------
let selectedAppMonth = currentMonthStr();
let allEntries = load("budget_entries", []);
let categoryLimits = load("budget_limits", {});
let bankList = load("budget_banks", ["SBI", "CUB", "HDFC", "Cash"]);
let reminders = load("budget_reminders", []);
let incomeSources = load("custom_inc_list", ["SIVA", "GOMATHY", "Cell phone"]);
let investSchemes = load("custom_inv_list", ["RD", "Gold Chit", "Bond", "Interest", "Funds"]);
let expenseCats = load("custom_exp_cats", ["Grocery", "Milk", "Non veg", "petrol", "bills", "silambam"]);
let fixedBills = load("fixed_bills_list", [
    { title: "Milk", amount: 1500, category: "Milk" },
    { title: "Silambam Fees", amount: 1000, category: "silambam" }
]);
let savingsGoal = load("savings_goal", null);
let importantDates = load("important_dates", []);
let monthlyTicks = load("monthly_checklist_ticks", {});
let dailyLimit = Number(localStorage.getItem("daily_exp_limit")) || 0;
let monthlyBudget = Number(localStorage.getItem("monthly_budget_total")) || 0;
let loans = load("loans_list", []);
let chits = load("chits_list", []);          // Chit / RD / Gold chit schemes

let currentFilter = "all";
let currentEntryType = "expense";
let editingIndex = -1;
let linkedFileHandle = null;

// Clean up any bad old records (string amounts, missing dates)
allEntries = (Array.isArray(allEntries) ? allEntries : [])
    .filter((e) => e && e.type)
    .map((e) => ({ ...e, amount: Number(e.amount) || 0, date: e.date || todayStr(), title: e.title || "" }));

function saveToDatabase() {
    store("budget_entries", allEntries);
    store("budget_limits", categoryLimits);
    autoWriteToPhoneFile();
}

// ---------------------------------------------------------
// 3. CALCULATIONS
// ---------------------------------------------------------
function monthTotals(ym) {
    const t = { income: 0, expense: 0, invest: 0 };
    for (const e of allEntries) {
        if (e.date.startsWith(ym) && t[e.type] !== undefined) t[e.type] += e.amount;
    }
    return t;
}

// All-time balance for each bank (transfers now counted correctly)
function bankBalances() {
    const res = {};
    bankList.forEach((b) => (res[b] = { inc: 0, exp: 0, inv: 0, tin: 0, tout: 0, bal: 0 }));
    for (const e of allEntries) {
        if (e.type === "transfer") {
            if (res[e.fromAccount]) res[e.fromAccount].tout += e.amount;
            if (res[e.toAccount]) res[e.toAccount].tin += e.amount;
        } else if (res[e.account]) {
            if (e.type === "income") res[e.account].inc += e.amount;
            if (e.type === "expense") res[e.account].exp += e.amount;
            if (e.type === "invest") res[e.account].inv += e.amount;
        }
    }
    for (const b in res) {
        const r = res[b];
        r.bal = r.inc - r.exp - r.inv + r.tin - r.tout;
    }
    return res;
}

function spentInCategory(cat, ym) {
    let s = 0;
    for (const e of allEntries) {
        if (e.type === "expense" && e.category === cat && e.date.startsWith(ym)) s += e.amount;
    }
    return s;
}

function getCategoryIcon(text) {
    const name = (text || "").toLowerCase();
    if (name.includes("grocery")) return "🛒";
    if (name.includes("milk")) return "🥛";
    if (name.includes("non veg") || name.includes("meat") || name.includes("fish") || name.includes("chicken")) return "🍗";
    if (name.includes("petrol") || name.includes("fuel")) return "⛽";
    if (name.includes("bill") || name.includes("eb") || name.includes("recharge")) return "🧾";
    if (name.includes("silambam") || name.includes("class") || name.includes("school")) return "🥋";
    if (name.includes("medical") || name.includes("hospital")) return "💊";
    if (name.includes("snack") || name.includes("food") || name.includes("hotel")) return "🍽️";
    if (name.includes("gold") || name.includes("chit")) return "🪙";
    if (name.includes("bond")) return "📜";
    if (name.includes("rd") || name.includes("fund") || name.includes("stock")) return "📈";
    if (name.includes("siva") || name.includes("gomathy") || name.includes("salary")) return "💼";
    return "💰";
}

// ---------------------------------------------------------
// 4. NAVIGATION
// ---------------------------------------------------------
const SCREENS = ["login-screen", "home-screen", "entry-screen", "budget-screen", "analysis-screen", "charts-screen", "profile-screen"];
const NAV_MAP = { "home-screen": "home-btn", "budget-screen": "budget-btn", "analysis-screen": "analysis-btn", "charts-screen": "charts-btn", "profile-screen": "profile-btn" };

function showScreen(screenId) {
    SCREENS.forEach((id) => ($(id).style.display = id === screenId ? "block" : "none"));
    document.querySelectorAll(".nav-tab").forEach((t) => t.classList.remove("active-tab"));
    if (NAV_MAP[screenId]) $(NAV_MAP[screenId]).classList.add("active-tab");

    if (screenId === "home-screen") renderHome();
    if (screenId === "budget-screen") renderFilteredEntries();
    if (screenId === "analysis-screen") renderAnalysis();
    if (screenId === "charts-screen") updateAllCharts();
    window.scrollTo(0, 0);
}

$("home-btn").addEventListener("click", () => showScreen("home-screen"));
$("budget-btn").addEventListener("click", () => showScreen("budget-screen"));
$("analysis-btn").addEventListener("click", () => showScreen("analysis-screen"));
$("charts-btn").addEventListener("click", () => showScreen("charts-screen"));
$("profile-btn").addEventListener("click", () => showScreen("profile-screen"));

$("my-budget-card").addEventListener("click", function () {
    const s = $("month-summary");
    s.style.display = s.style.display === "none" ? "grid" : "none";
});

function refreshAll() {
    renderHome();
    renderFilteredEntries();
    renderAnalysis();
    if ($("charts-screen").style.display === "block") updateAllCharts();
}

// One month controller for every screen (◀ Dec 2026 ▶)
function shiftGlobalMonth(offset) {
    selectedAppMonth = shiftMonth(selectedAppMonth, offset);
    updateCalendarLabels();
    refreshAll();
    updateAllCharts();
}
function updateCalendarLabels() {
    const label = monthLabel(selectedAppMonth);
    document.querySelectorAll(".global-month-text").forEach((el) => {
        el.textContent = label;
        el.title = "Tap to jump to current month";
    });
}
// Tap the month label to come back to this month
document.querySelectorAll(".global-month-text").forEach((el) =>
    el.addEventListener("click", () => {
        selectedAppMonth = currentMonthStr();
        updateCalendarLabels();
        refreshAll();
        updateAllCharts();
    })
);

// ---------------------------------------------------------
// 5. HOME SCREEN
// ---------------------------------------------------------
function entryRowHTML(item, index, withActions) {
    let bg = "#fef9c3", color = "#a16207", sign = "-", icon = "★";
    if (item.type === "income") { bg = "#dcfce7"; color = "#15803d"; sign = "+"; icon = "↓"; }
    else if (item.type === "expense") { bg = "#fee2e2"; color = "#b91c1c"; sign = "-"; icon = getCategoryIcon(item.category); }
    else if (item.type === "transfer") { bg = "#e0f2fe"; color = "#0369a1"; sign = ""; icon = "🔄"; }

    const sub = item.type === "expense"
        ? `${esc(item.category || "-")} • ${esc(item.account || "-")}`
        : esc(item.account || "-");

    const actions = withActions
        ? `<button class="trash-btn" style="background:#dbeafe !important; color:#1d4ed8 !important;" onclick="editEntry(${index})" title="Edit">✏️</button>
           <button class="trash-btn" onclick="deleteEntry(${index})" title="Delete">
             <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
           </button>`
        : "";

    return `<li>
        <div style="display:flex; align-items:center; gap:10px; text-align:left; min-width:0;">
            <div style="width:36px; height:36px; border-radius:10px; background:${bg}; color:${color}; display:flex; align-items:center; justify-content:center; font-weight:bold; font-size:16px; flex-shrink:0;">${icon}</div>
            <div style="min-width:0;">
                <strong class="entry-title">${item.photoId ? `<span class="clip" onclick="event.stopPropagation(); viewPhoto('${esc(item.photoId)}')" title="View bill photo">📎</span> ` : ""}${esc(item.title || item.category || item.type)}</strong>
                <small style="color:#64748b; font-size:11px;">${withActions ? "" : prettyDate(item.date) + " • "}${sub}</small>
            </div>
        </div>
        <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
            <strong style="color:${color}; font-size:14px; white-space:nowrap;">${sign}₹${fmt(item.amount)}</strong>
            ${actions}
        </div>
    </li>`;
}

function renderHome() {
    const t = monthTotals(selectedAppMonth);
    $("sum-income").textContent = fmt(t.income);
    $("sum-expense").textContent = fmt(t.expense);
    $("sum-invest").textContent = fmt(t.invest);
    const bal = t.income - t.expense - t.invest;
    $("balance-display").textContent = fmt(bal);
    $("balance-display").parentElement.style.color = bal < 0 ? "#fca5a5" : "#ffffff";

    const bb = bankBalances();
    const totalBank = Object.values(bb).reduce((s, r) => s + r.bal, 0);
    const bankLine = $("bank-total-line");
    if (bankLine) bankLine.textContent = "🏦 All accounts total: " + money(totalBank);

    // Today's expenses
    const today = todayStr();
    const list = $("today-expense-list");
    list.innerHTML = "";
    let todayTotal = 0;
    allEntries.forEach((e) => {
        if (e.type === "expense" && e.date === today) {
            todayTotal += e.amount;
            const li = document.createElement("li");
            li.textContent = `${getCategoryIcon(e.category)} ${e.title || e.category} - ₹${fmt(e.amount)}`;
            list.appendChild(li);
        }
    });
    if (!list.children.length) {
        list.innerHTML = `<li style="color:#94a3b8;">No expenses today 👍</li>`;
    } else {
        list.innerHTML += `<li style="font-weight:700; color:#0f172a; margin-top:4px;">Total: ₹${fmt(todayTotal)}</li>`;
    }
    updateDailyGuard();
    renderInsights(t);


    showReminders();
    renderImportantDates();
}

// Overall monthly spending budget (all categories together)
function setMonthlyBudget() {
    const val = prompt("Total monthly expense budget (₹). Enter 0 to remove:", monthlyBudget || "");
    if (val === null || isNaN(Number(val)) || Number(val) < 0) return;
    monthlyBudget = Number(val);
    localStorage.setItem("monthly_budget_total", monthlyBudget);
    renderHome();
    toast(monthlyBudget ? "🎯 Monthly budget: ₹" + fmt(monthlyBudget) : "Monthly budget removed");
}

function renderMonthlyBudget(t, daysInMonth, dayNum, isCurrent) {
    const box = $("month-budget-box");
    const badge = $("month-budget-badge");
    if (!monthlyBudget) {
        box.innerHTML = "";
        badge.textContent = "🎯 Set Budget";
        return;
    }
    badge.textContent = "✏️ ₹" + fmt(monthlyBudget);
    const raw = Math.round((t.expense / monthlyBudget) * 100);
    const color = raw >= 100 ? "#ef4444" : raw >= 80 ? "#f59e0b" : "#10b981";
    const left = monthlyBudget - t.expense;
    const daysLeft = isCurrent ? daysInMonth - dayNum + 1 : 0;
    let tip = "";
    if (left < 0) tip = `<span style="color:#b91c1c;">Over budget by ₹${fmt(-left)} 🚨</span>`;
    else if (isCurrent && daysLeft > 0) tip = `You can spend <b>₹${fmt(Math.floor(left / daysLeft))}/day</b> for the next ${daysLeft} days`;
    else tip = `₹${fmt(left)} left`;
    box.innerHTML = `
        <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px;">
            <span>Spent <b>₹${fmt(t.expense)}</b> of ₹${fmt(monthlyBudget)}</span><b style="color:${color};">${raw}%</b>
        </div>
        <div style="width:100%; height:8px; background:#e2e8f0; border-radius:8px; overflow:hidden; margin-bottom:5px;">
            <div style="width:${Math.min(raw, 100)}%; height:100%; background:${color};"></div>
        </div>
        <div style="font-size:12px; color:#475569; margin-bottom:10px;">${tip}</div>`;
}

function renderInsights(t) {
    const box = $("insight-body");
    const [y, m] = selectedAppMonth.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const isCurrent = selectedAppMonth === currentMonthStr();
    const dayNum = isCurrent ? new Date().getDate() : daysInMonth;
    renderMonthlyBudget(t, daysInMonth, dayNum, isCurrent);

    if (t.income === 0 && t.expense === 0 && t.invest === 0) {
        box.innerHTML = `<span style="color:#94a3b8;">No data for ${monthLabel(selectedAppMonth)} yet.</span>`;
        return;
    }

    const avg = t.expense / dayNum;
    const projected = isCurrent ? avg * daysInMonth : t.expense;
    const saveRate = t.income > 0 ? Math.round(((t.income - t.expense) / t.income) * 100) : null;

    // Top category
    const cats = {};
    allEntries.forEach((e) => {
        if (e.type === "expense" && e.date.startsWith(selectedAppMonth)) cats[e.category || "Other"] = (cats[e.category || "Other"] || 0) + e.amount;
    });
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];

    // Compared with last month
    const prev = monthTotals(shiftMonth(selectedAppMonth, -1));
    let cmp = "";
    if (prev.expense > 0) {
        const diff = Math.round(((t.expense - prev.expense) / prev.expense) * 100);
        cmp = diff > 0
            ? `<span style="color:#b91c1c;">▲ ${diff}% more</span> than last month`
            : `<span style="color:#15803d;">▼ ${Math.abs(diff)}% less</span> than last month`;
    }

    const row = (label, val) => `<div style="display:flex; justify-content:space-between; padding:4px 0; border-bottom:1px solid #f1f5f9;"><span>${label}</span><strong>${val}</strong></div>`;
    box.innerHTML =
        row("📆 Avg spend / day", "₹" + fmt(Math.round(avg))) +
        (isCurrent ? row("🔮 Month-end estimate", "₹" + fmt(Math.round(projected))) : "") +
        (top ? row("🏷️ Top category", `${getCategoryIcon(top[0])} ${esc(top[0])} (₹${fmt(top[1])})`) : "") +
        (saveRate !== null ? row("💰 Saved from income", `<span style="color:${saveRate >= 0 ? "#15803d" : "#b91c1c"}">${saveRate}%</span>`) : "") +
        (cmp ? `<div style="padding-top:6px; font-size:12px;">Expense: ${cmp}</div>` : "");
}

// ---------------------------------------------------------
// 📤 SHARE MONTH REPORT (WhatsApp or any app)
// ---------------------------------------------------------
function buildMonthReport(ym) {
    const t = monthTotals(ym);
    const bal = t.income - t.expense - t.invest;
    const cats = {};
    allEntries.forEach((e) => {
        if (e.type === "expense" && e.date.startsWith(ym)) cats[e.category || "Other"] = (cats[e.category || "Other"] || 0) + e.amount;
    });
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const prev = monthTotals(shiftMonth(ym, -1));
    const lines = [
        `📊 *My Budget — ${monthLabel(ym)}*`,
        ``,
        `↓ Income:  ₹${fmt(t.income)}`,
        `↑ Expense: ₹${fmt(t.expense)}`,
        `★ Invest:  ₹${fmt(t.invest)}`,
        `💰 *Balance: ${money(bal)}*`
    ];
    if (t.income > 0) lines.push(`📈 Saved: ${Math.round(((t.income - t.expense) / t.income) * 100)}% of income`);
    if (monthlyBudget) lines.push(`🎯 Budget used: ${Math.round((t.expense / monthlyBudget) * 100)}% of ₹${fmt(monthlyBudget)}`);
    if (prev.expense > 0) {
        const diff = Math.round(((t.expense - prev.expense) / prev.expense) * 100);
        lines.push(`${diff > 0 ? "🔺" : "🔻"} Expense ${Math.abs(diff)}% ${diff > 0 ? "more" : "less"} than last month`);
    }
    if (top.length) {
        lines.push(``, `*Top expenses:*`);
        top.forEach(([c, v]) => lines.push(`${getCategoryIcon(c)} ${c}: ₹${fmt(v)}`));
    }
    const pendingLoans = loans.filter((l) => loanLeft(l) > 0);
    if (pendingLoans.length) {
        const get = pendingLoans.filter((l) => l.type === "given").reduce((s, l) => s + loanLeft(l), 0);
        const pay = pendingLoans.filter((l) => l.type === "taken").reduce((s, l) => s + loanLeft(l), 0);
        lines.push(``, `🤝 To get back: ₹${fmt(get)} • To pay: ₹${fmt(pay)}`);
    }
    lines.push(``, `_Sent from My Budget app_`);
    return lines.join("\n");
}

async function shareMonthReport() {
    const text = buildMonthReport(selectedAppMonth);
    if (navigator.share) {
        try { await navigator.share({ title: "My Budget — " + monthLabel(selectedAppMonth), text }); return; }
        catch (e) { if (e.name === "AbortError") return; }
    }
    // Fallback: copy, so it can be pasted into WhatsApp
    try {
        await navigator.clipboard.writeText(text);
        toast("📋 Report copied — open WhatsApp and paste");
    } catch (e) {
        prompt("Copy this report:", text);
    }
}
$("share-month-btn").addEventListener("click", shareMonthReport);
$("share-month-btn-2").addEventListener("click", shareMonthReport);

// ---------------------------------------------------------
// 6. DAILY SPENDING CAP
// ---------------------------------------------------------
function setDailyLimit() {
    const val = prompt("Enter Daily Expense Limit (₹). Enter 0 to remove:", dailyLimit || 500);
    if (val === null || isNaN(Number(val)) || Number(val) < 0) return;
    dailyLimit = Number(val);
    localStorage.setItem("daily_exp_limit", dailyLimit);
    updateDailyGuard();
    toast(dailyLimit ? "🎯 Daily cap set: ₹" + fmt(dailyLimit) : "Daily cap removed");
}

function updateDailyGuard() {
    const badge = $("daily-guard-badge");
    const today = todayStr();
    let spent = 0;
    allEntries.forEach((e) => { if (e.type === "expense" && e.date === today) spent += e.amount; });

    if (dailyLimit <= 0) {
        badge.textContent = "🎯 Set Daily Cap";
        badge.style.background = "#e0f2fe"; badge.style.color = "#0369a1";
    } else if (spent > dailyLimit) {
        badge.textContent = `🚨 Over Cap: ₹${fmt(spent)} / ₹${fmt(dailyLimit)}`;
        badge.style.background = "#fee2e2"; badge.style.color = "#b91c1c";
    } else {
        badge.textContent = `✅ ₹${fmt(spent)} / ₹${fmt(dailyLimit)}`;
        badge.style.background = "#dcfce7"; badge.style.color = "#15803d";
    }
}

// ---------------------------------------------------------
// 7. NEW ENTRY SCREEN
// ---------------------------------------------------------
function setTodayDates() {
    const today = todayStr();
    ["inc-date", "exp-date", "invest-date", "trf-date", "loan-date"].forEach((id) => ($(id).value = today));
}

// type = null → no form shown (user must pick Expense / Income / Invest / Transfer first)
function selectEntryType(type) {
    currentEntryType = type;
    $("entry-type-select").value = type || " ";
    document.querySelectorAll(".type-pill").forEach((p) => p.classList.toggle("active-type", p.dataset.type === type));
    ["income", "expense", "invest", "transfer"].forEach((t) => {
        const f = $(t === "invest" ? "invest-form" : t + "-form");
        f.style.display = t === type ? "block" : "none";
    });
    $("entry-type-hint").style.display = type ? "none" : "block";
    const focusId = { income: "inc-amount", expense: "exp-amount", invest: "invest-amount", transfer: "trf-amount" }[type];
    if (focusId) setTimeout(() => $(focusId).focus(), 50);
}

document.querySelectorAll(".type-pill").forEach((p) => p.addEventListener("click", () => selectEntryType(p.dataset.type)));
$("entry-type-select").addEventListener("change", function () { selectEntryType(this.value); });

$("new-entry-btn").addEventListener("click", function () {
    showScreen("entry-screen");
    $("status-msg").textContent = "";
    $("exp-desc").value = "";
    $("invest-desc").value = "";
    setTodayDates();
    selectEntryType(null);
});
$("entry-back-btn").addEventListener("click", () => showScreen("home-screen"));

// ---------- Amount calculator: "60+45+120" → 225, "3x40" → 120, "500-50" → 450 ----------
// Small safe parser (no eval). Returns NaN if the text is not a valid sum.
function evalAmount(text) {
    const s = String(text ?? "").replace(/[₹,\s]/g, "").replace(/[x×]/gi, "*").replace(/÷/g, "/");
    if (!s) return NaN;
    if (!/^[\d+\-*/.()]+$/.test(s)) return NaN;
    let pos = 0;
    const peek = () => s[pos];
    function num() {
        if (peek() === "(") { pos++; const v = expr(); if (peek() !== ")") throw 0; pos++; return v; }
        if (peek() === "-") { pos++; return -num(); }
        const m = s.slice(pos).match(/^\d*\.?\d+/);
        if (!m) throw 0;
        pos += m[0].length;
        return Number(m[0]);
    }
    function term() {
        let v = num();
        while (peek() === "*" || peek() === "/") {
            const op = s[pos++]; const r = num();
            v = op === "*" ? v * r : v / r;
        }
        return v;
    }
    function expr() {
        let v = term();
        while (peek() === "+" || peek() === "-") {
            const op = s[pos++]; const r = term();
            v = op === "+" ? v + r : v - r;
        }
        return v;
    }
    try {
        const v = expr();
        if (pos !== s.length || !isFinite(v)) return NaN;
        return Math.round(v * 100) / 100;
    } catch (e) {
        return NaN;
    }
}

// Adds a "＋" key and a live "= ₹225" hint to every amount box
function setupCalcInputs() {
    document.querySelectorAll(".calc-amount").forEach((inp) => {
        if (inp.dataset.calcReady) return;
        inp.dataset.calcReady = "1";
        const wrap = document.createElement("div");
        wrap.className = "calc-wrap";
        wrap.style.marginBottom = getComputedStyle(inp).marginBottom;
        inp.parentNode.insertBefore(wrap, inp);
        wrap.appendChild(inp);
        inp.style.marginBottom = "0";
        const plus = document.createElement("button");
        plus.type = "button";
        plus.className = "calc-plus";
        plus.textContent = "+";
        plus.title = "Add another amount";
        // mousedown + preventDefault keeps the keyboard open
        plus.addEventListener("mousedown", (e) => e.preventDefault());
        plus.addEventListener("click", () => {
            if (inp.value && !/[+\-*/]$/.test(inp.value)) inp.value += "+";
            inp.focus();
            inp.dispatchEvent(new Event("input"));
        });
        wrap.appendChild(plus);
        const hint = document.createElement("small");
        hint.className = "calc-hint";
        wrap.appendChild(hint);
        const update = () => {
            const v = inp.value.trim();
            if (/[+\-*/x×]/i.test(v.replace(/^-/, ""))) {
                const r = evalAmount(v);
                hint.textContent = isNaN(r) ? "…" : "= ₹" + fmt(r);
                hint.style.display = "block";
            } else hint.style.display = "none";
        };
        inp.addEventListener("input", update);
        inp.addEventListener("blur", () => {
            const r = evalAmount(inp.value);
            if (!isNaN(r) && /[+\-*/x×]/i.test(inp.value.replace(/^-/, ""))) { inp.value = r; update(); }
        });
    });
}

function readAmount(id) {
    const v = evalAmount($(id).value);
    if (!v || v <= 0) {
        toast("Please enter a valid amount!", true);
        $(id).focus();
        return null;
    }
    return v;
}
function readDate(id) {
    const v = $(id).value;
    if (!v) { toast("Please select a date!", true); return null; }
    return v;
}

// If the entry's date is in another month, switch Home to THAT month —
// otherwise the new entry looks "missing".
function afterSave(message, entryDate) {
    saveToDatabase();
    if (entryDate && !entryDate.startsWith(selectedAppMonth)) {
        selectedAppMonth = entryDate.slice(0, 7);
        updateCalendarLabels();
        message += ` — showing ${monthLabel(selectedAppMonth)}`;
    }
    refreshAll();
    toast(message);
    showScreen("home-screen");
}

// Save Income
$("save-income-btn").addEventListener("click", function () {
    const amount = readAmount("inc-amount"); if (amount === null) return;
    const date = readDate("inc-date"); if (!date) return;
    const title = $("inc-type").value;
    allEntries.push({ type: "income", title, amount, date, account: $("inc-account").value });
    $("inc-amount").value = "";
    afterSave("✅ Income ₹" + fmt(amount) + " saved", date);
});

// Save Expense (+ category limit warning)
$("save-expense-btn").addEventListener("click", function () {
    const amount = readAmount("exp-amount"); if (amount === null) return;
    const date = readDate("exp-date"); if (!date) return;
    const category = $("exp-catagory").value;
    const desc = $("exp-desc").value.trim() || category;
    const entry = { type: "expense", title: desc, amount, date, category, account: $("exp-account").value };
    if (pendingExpPhoto) {
        entry.photoId = "p" + Date.now();
        PhotoDB.put(entry.photoId, pendingExpPhoto).catch(() => toast("Photo could not be saved", true));
        setExpPhoto(null);
    }
    allEntries.push(entry);
    $("exp-amount").value = "";
    $("exp-desc").value = "";

    let msg = "✅ Expense ₹" + fmt(amount) + " saved";
    const limit = categoryLimits[category];
    if (limit) {
        const spent = spentInCategory(category, date.slice(0, 7));
        if (spent > limit) msg = `⚠️ Saved — but ${category} is over limit (₹${fmt(spent)} / ₹${fmt(limit)})`;
        else if (spent >= limit * 0.9) msg = `⚠️ Saved — ${category} at ${Math.round((spent / limit) * 100)}% of limit`;
    }
    afterSave(msg, date);
});

// Save Invest
$("save-invest-btn").addEventListener("click", function () {
    const amount = readAmount("invest-amount"); if (amount === null) return;
    const date = readDate("invest-date"); if (!date) return;
    const type = $("invest-type").value;
    const desc = $("invest-desc").value.trim();
    const title = desc ? type + " (" + desc + ")" : type;
    allEntries.push({ type: "invest", title, amount, date, account: $("invest-account").value });
    $("invest-amount").value = "";
    $("invest-desc").value = "";
    afterSave("✅ Investment ₹" + fmt(amount) + " saved", date);
});

// Save Self Transfer
$("save-transfer-btn").addEventListener("click", function () {
    const from = $("trf-from").value;
    const to = $("trf-to").value;
    if (from === to) return toast("Select two different accounts!", true);
    const amount = readAmount("trf-amount"); if (amount === null) return;
    const date = readDate("trf-date"); if (!date) return;
    allEntries.push({ type: "transfer", title: from + " ➔ " + to, amount, date, fromAccount: from, toAccount: to, account: from + " to " + to });
    $("trf-amount").value = "";
    afterSave("🔄 Transfer recorded", date);
});

// Press Enter in an amount box = Save
[["inc-amount", "save-income-btn"], ["exp-amount", "save-expense-btn"], ["exp-desc", "save-expense-btn"],
 ["invest-amount", "save-invest-btn"], ["trf-amount", "save-transfer-btn"]].forEach(([inp, btn]) =>
    $(inp).addEventListener("keydown", (e) => { if (e.key === "Enter") $(btn).click(); })
);

// =========================================================
// WHATSAPP PASTE → EXPENSES
// Understands: "Milk 60, Grocery 450", "Petrol - ₹200", "₹60 milk",
// "Rice Rs.1,250/-", WhatsApp copied lines "[24/12, 9:15 pm] Siva: Milk 60",
// exported chats "24/12/26, 9:15 pm - Siva: Milk 60",
// bank / UPI SMS "Rs.250 debited ... to SWIGGY", "yesterday", Tamil words.
// =========================================================

// Remembers what category YOU chose for a word last time
let waLearned = load("wa_learned_cats", {});
const learnKey = (t) => t.toLowerCase().replace(/[^a-z஀-௿ ]/g, "").trim();

// Tamil / Tanglish words → English keywords used for category matching
const WORD_HINTS = [
    [/பால்|paal|\bpal\b|milk/i, "milk"],
    [/காய்கறி|மளிகை|அரிசி|தக்காளி|வெங்காயம்|எண்ணெய்|kaikari|kaykari|kaai|maligai|malligai|arisi|thakkali|takkali|vengayam|ennai|ennei|sakkarai|paruppu|maavu|atta|rice|vegetable|veg\b|dal|oil|sugar|tomato|onion|grocery|provision/i, "grocery"],
    [/பெட்ரோல்|டீசல்|petrol|diesel|fuel/i, "petrol"],
    [/கறி|மீன்|கோழி|மட்டன்|chicken|mutton|fish|meen|kozhi|koli|kari\b|egg|muttai|முட்டை/i, "non veg"],
    [/மருந்து|மருத்துவ|hospital|medical|medicine|tablet|doctor|marunthu|maruthu|mathirai|maathirai/i, "medical"],
    [/கரண்ட்|மின்|eb\b|current|karent|recharge|bill|internet|wifi|gas|cylinder|rent|vaadagai|vadagai|வாடகை/i, "bill"],
    [/டீ|காபி|சாப்பாடு|hotel|tea\b|tee\b|coffee|kaapi|kapi|saapadu|sapadu|tiffin|snack|food|biriyani|briyani|parotta|porotta|swiggy|zomato/i, "food"],
    [/school|fees|class|tuition|silambam|பள்ளி|கட்டணம்/i, "school"]
];

function guessCategory(text) {
    const learned = waLearned[learnKey(text)];
    if (learned && expenseCats.includes(learned)) return learned;
    const t = text.toLowerCase();
    const direct = expenseCats.find((c) => t.includes(c.toLowerCase()) || (t.length >= 3 && c.toLowerCase().includes(t)));
    if (direct) return direct;
    for (const [re, word] of WORD_HINTS) {
        if (re.test(text)) {
            const icon = getCategoryIcon(word);
            const m = expenseCats.find((c) => c.toLowerCase().includes(word) || getCategoryIcon(c) === icon);
            if (m) return m;
        }
    }
    const icon = getCategoryIcon(t);
    const byIcon = expenseCats.find((c) => getCategoryIcon(c) === icon && icon !== "💰");
    return byIcon || expenseCats[0] || "Other";
}

// "24/12" or "24/12/26" → "2026-12-24" (no year = this year, or last year if in future)
function waDate(d, m, y) {
    d = Number(d); m = Number(m);
    if (!d || !m || m > 12 || d > 31) return null;
    const now = new Date();
    let year = y ? Number(y) : now.getFullYear();
    if (y && year < 100) year += 2000;
    let dt = new Date(year, m - 1, d);
    if (!y && dt > now) dt = new Date(year - 1, m - 1, d);
    return localDateStr(dt);
}

// One piece of text → { title, amount } or null
function parseSegment(seg) {
    let s = seg.trim();
    if (!s) return null;
    if (/^(total|மொத்தம்|motham|balance|bal)\b/i.test(s)) return null; // skip "Total 610"

    // Bank / UPI SMS: "Rs.250.00 debited from A/c XX12 to SWIGGY on ..."
    const sms = s.match(/(?:rs\.?|inr|₹)\s*([\d.]+).*?\b(debited|spent|paid|sent|credited|received)\b/i) ||
                s.match(/\b(debited|spent|paid|sent|credited|received)\b.*?(?:rs\.?|inr|₹)\s*([\d.]+)/i);
    if (sms) {
        const amount = Number(sms[1].match(/[\d.]/) ? sms[1] : sms[2]);
        const word = (sms[1].match(/[\d.]/) ? sms[2] : sms[1]).toLowerCase();
        const to = s.match(/\b(?:to|at|towards|info:?|vpa)\s+([A-Za-z][A-Za-z0-9 &._@-]{1,30}?)(?=\s+(?:on|ref|upi|via|avl|a\/c|\d)|[.,]|$)/i);
        if (!amount) return null;
        const isIncome = /credited|received/.test(word);
        const on = s.match(/\bon\s+(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/i);
        const by = s.match(/\b(?:by|from)\s+([A-Za-z][A-Za-z0-9 &._-]{1,25}?)(?=\s+(?:on|ref|upi|avl|a\/c|\d)|[.,]|$)/i);
        return {
            title: to && !isIncome ? to[1].replace(/@.*/, "").trim() : isIncome ? (by ? "Credit - " + by[1].trim() : "Bank Credit") : "UPI Payment",
            amount,
            type: isIncome ? "income" : "expense",
            date: on ? waDate(on[1], on[2], on[3]) : null
        };
    }

    // Prefer a number marked as money: ₹60, Rs.60, 60rs, 60/-
    let m = s.match(/(?:₹|\brs\.?|\binr)\s*(\d+(?:\.\d{1,2})?)/i) || s.match(/(\d+(?:\.\d{1,2})?)\s*(?:rs\b\.?|₹|\/-|rupees?|rubai|rupai|ruba|roobai|ரூ)/i);
    let amountStr;
    if (m) amountStr = m[0];
    else {
        // otherwise the last number that is NOT a quantity (2kg, 1 litre, 3 pcs)
        const nums = [...s.matchAll(/(?<![\d.])(\d+(?:\.\d{1,2})?)(?![\d.])(?!\s*(?:kg|g\b|gm|gram|l\b|ltr|litre|liter|ml|pcs?|nos?|packet|pkt|dozen|கிலோ|லிட்டர்))/gi)];
        if (!nums.length) return null;
        m = nums[nums.length - 1];
        amountStr = m[0];
    }
    const amount = Number(m[1]);
    if (!amount || amount <= 0) return null;

    const title = s.replace(amountStr, " ")
        .replace(/₹|\brs\.?|\/-|\brupees?\b|\brubai\b|\brupai\b|\bruba\b|\broobai\b|ரூபாய்|ரூ\.?/gi, " ")
        // spoken fillers: "paal ku 60", "petrol kku", "for tea", "selavu", "spent"
        .replace(/\b(selavu|spent|spend|kuduthen|koduthen|kudutha|vaanginen|vanginen|potten|for)\b/gi, " ")
        .replace(/^\s*(naan|nan|i|naa|na)\s+/i, " ")
        .replace(/\s+(ku|kku|ukku|ikku|ah|aa|la)\s*$/i, " ")
        .replace(/^[\s:=\-–—•*.)]+|[\s:=\-–—•*.(]+$/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();
    if (!/[a-z஀-௿]/i.test(title)) return null; // only numbers → skip
    return { title: title.charAt(0).toUpperCase() + title.slice(1), amount, type: "expense" };
}

// Split "milk 60 petrol 200 tea 40" into ["milk 60", "petrol 200", "tea 40"]
// but keep "2 kg rice 120" and "₹60 milk" together.
const UNIT_RE = /^(kg|g|gm|gram|grams|l|ltr|litre|liter|ml|pcs?|nos?|packet|pkt|dozen|கிலோ|லிட்டர்|rs\b|₹|rupees?|ரூபாய்|\/-)/i;
function splitPairs(seg) {
    const tokens = seg.trim().split(/\s+/);
    const out = [];
    let cur = [];
    const hasWord = (arr) => arr.some((t) => /[a-z஀-௿]/i.test(t) && !UNIT_RE.test(t));
    const hasNum = (arr) => arr.some((t) => /\d/.test(t));
    tokens.forEach((tok, i) => {
        cur.push(tok);
        const next = tokens[i + 1];
        const rest = tokens.slice(i + 1);
        if (/^[₹]?\d+(\.\d+)?(\/-|rs)?$/i.test(tok) && next && !UNIT_RE.test(next) && /[a-z஀-௿]/i.test(next) &&
            hasWord(cur) && hasNum(rest) && hasWord(rest)) {
            out.push(cur.join(" "));
            cur = [];
        }
    });
    if (cur.length) out.push(cur.join(" "));
    return out;
}

// ---------- Tamil / English number words → digits ----------
const TA_UNITS = { "ஒன்று": 1, "ஒரு": 1, "ஒண்ணு": 1, "இரண்டு": 2, "ரெண்டு": 2, "இரு": 2, "மூன்று": 3, "மூணு": 3, "நான்கு": 4, "நாலு": 4,
    "ஐந்து": 5, "அஞ்சு": 5, "ஆறு": 6, "ஏழு": 7, "எட்டு": 8, "ஒன்பது": 9, "பத்து": 10, "பதினொன்று": 11, "பன்னிரண்டு": 12,
    "பதிமூன்று": 13, "பதினான்கு": 14, "பதினைந்து": 15, "பதினாறு": 16, "பதினேழு": 17, "பதினெட்டு": 18, "பத்தொன்பது": 19 };
const TA_TENS = { "இருபது": 20, "இருபத்து": 20, "இருவது": 20, "முப்பது": 30, "முப்பத்து": 30, "நாற்பது": 40, "நாற்பத்து": 40,
    "ஐம்பது": 50, "ஐம்பத்து": 50, "அம்பது": 50, "அறுபது": 60, "அறுபத்து": 60, "எழுபது": 70, "எழுபத்து": 70,
    "எண்பது": 80, "எண்பத்து": 80, "தொண்ணூறு": 90, "தொண்ணூற்று": 90 };
const TA_HUNDREDS = { "நூறு": 100, "நூற்று": 100, "இருநூறு": 200, "இருநூற்று": 200, "முன்னூறு": 300, "முன்னூற்று": 300,
    "நானூறு": 400, "நானூற்று": 400, "ஐநூறு": 500, "ஐநூற்று": 500, "அறுநூறு": 600, "அறுநூற்று": 600,
    "எழுநூறு": 700, "எழுநூற்று": 700, "எண்ணூறு": 800, "எண்ணூற்று": 800, "தொள்ளாயிரம்": 900, "தொள்ளாயிரத்து": 900 };
const TA_THOUSAND = /^(ஆயிரம்|ஆயிரத்து|ஆயிரத்தி)$/;
const TA_LAKH = /^(லட்சம்|லட்சத்து|லட்ச)$/;
const EN_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

// ---------- Tanglish number words: "arubathu" 60, "irunooru" 200, "rendu aayiram" 2000 ----------
// Voice recognisers spell these many ways, so we normalise first:
// "arubadhu" / "arupathu" / "aaruppathu" all → same key.
function tnorm(w) {
    return w.toLowerCase().replace(/[^a-z]/g, "").replace(/dh/g, "th").replace(/zh/g, "l").replace(/ph/g, "p").replace(/(.)\1+/g, "$1");
}
const TG_UNITS = { onu: 1, ondru: 1, rendu: 2, irendu: 2, irandu: 2, randu: 2, munu: 3, monu: 3, mundru: 3, nalu: 4, nangu: 4,
    anju: 5, anchu: 5, ainthu: 5, aintu: 5, aru: 6, elu: 7, etu: 8, onbathu: 9, onpathu: 9, ombathu: 9, pathu: 10, patu: 10,
    pathinonu: 11, panirendu: 12, panirandu: 12, pathimunu: 13, pathinalu: 14, pathinanju: 15, pathinaru: 16, pathinelu: 17,
    pathinetu: 18, pathonbathu: 19 };
const TG_TENS = { irubathu: 20, iruvathu: 20, irupathu: 20, iruvatu: 20, mupathu: 30, mubathu: 30, narpathu: 40, nalpathu: 40,
    narbathu: 40, aimbathu: 50, ambathu: 50, aimpathu: 50, aimbatu: 50, arubathu: 60, arupathu: 60, aruvathu: 60, arbathu: 60,
    elubathu: 70, elupathu: 70, enbathu: 80, enpathu: 80, embathu: 80, thonuru: 90, tonuru: 90, thonoru: 90, thonutru: 90 };
const TG_HUND_PREFIX = { "": 1, iru: 2, mu: 3, na: 4, ai: 5, aru: 6, elu: 7, e: 8 };
// returns { v: number } for a value, { k: 1000 } thousand, { k: 100000 } lakh, or null
function tanglishNumber(word) {
    const t = tnorm(word);
    if (!t) return null;
    if (TG_UNITS[t] !== undefined) return { v: TG_UNITS[t] };
    if (TG_TENS[t] !== undefined) return { v: TG_TENS[t] };
    if (/^t?h?o?layiram$|^tholayiram$|^tolayiram$/.test(t)) return { v: 900 };
    const h = t.match(/^(iru|mu|na|ai|aru|elu|e)?n[ou](ru|tru|thru|thu)$/);
    if (h) return { v: TG_HUND_PREFIX[h[1] || ""] * 100 };
    if (/^a?yira(m|thu|thi|tu|ti)$/.test(t)) return { k: 1000 };
    if (/^la(k?sh|tch|ch|ks|k)a?m?$|^lakhs?$/.test(t)) return { k: 100000 };
    return null;
}

// "இருநூற்று ஐம்பது" → 250, "ரெண்டு ஆயிரம்" / "2 ஆயிரம்" → 2000, "sixty" → 60, "arubathu" → 60
function wordsToNumbers(text) {
    // keep commas as separate tokens so "arubadhu," is still read as 60
    const words = text.replace(/([,;|])/g, " $1 ").split(/\s+/).filter(Boolean);
    const isMult = (w) => TA_THOUSAND.test(w) || w === "thousand" || TA_LAKH.test(w) || w === "lakh" || !!(tanglishNumber(w) || {}).k;
    const out = [];
    let total = 0, chunk = 0, active = false;
    const flush = () => {
        if (active) out.push(String(total + chunk));
        total = 0; chunk = 0; active = false;
    };
    for (let i = 0; i < words.length; i++) {
        const raw = words[i];
        const t = raw.toLowerCase();
        const next = (words[i + 1] || "").toLowerCase();
        if (/^\d+(\.\d+)?$/.test(t) && isMult(next)) { flush(); chunk = Number(t); active = true; continue; }
        const tg = /^[a-z]+$/i.test(t) ? tanglishNumber(t) : null;
        const v = TA_UNITS[t] ?? TA_TENS[t] ?? TA_HUNDREDS[t] ?? EN_NUM[t] ?? (tg && tg.v);
        if (v !== undefined && v !== null) { chunk += v; active = true; continue; }
        if (t === "hundred" && active) { chunk = (chunk || 1) * 100; continue; }
        if (TA_THOUSAND.test(t) || t === "thousand" || (tg && tg.k === 1000)) { total += (chunk || 1) * 1000; chunk = 0; active = true; continue; }
        if (TA_LAKH.test(t) || t === "lakh" || (tg && tg.k === 100000)) { total += (chunk || 1) * 100000; chunk = 0; active = true; continue; }
        flush();
        out.push(raw);
    }
    flush();
    return out.join(" ");
}

function parseWhatsAppText(raw) {
    const today = todayStr();
    const yesterday = localDateStr(new Date(Date.now() - 86400000));
    const items = [];
    let currentDate = today;

    raw.split(/\r?\n/).forEach((line) => {
        let text = line.replace(/[‎‏‪-‮]/g, "").trim();
        if (!text) return;

        // WhatsApp header: [24/12/26, 9:15 pm] Name: message   OR   24/12/26, 9:15 pm - Name: message
        const wa = text.match(/^\[?(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?,?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?\]?\s*-?\s*([^:]{1,40}):\s*(.*)$/i);
        if (wa) {
            currentDate = waDate(wa[1], wa[2], wa[3]) || currentDate;
            text = wa[5];
            if (/<media omitted>|this message was deleted|image omitted/i.test(text)) return;
        } else {
            // Line that is only a date: "24/12/2026" or "Date: 24-12"
            const only = text.match(/^(?:date\s*[:\-]?\s*)?(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\s*[:\-]?$/i);
            if (only) { currentDate = waDate(only[1], only[2], only[3]) || currentDate; return; }
        }

        // today / yesterday words
        let lineDate = currentDate;
        if (/\b(yesterday|nethu|nethiku)\b|நேற்று/i.test(text)) {
            lineDate = yesterday;
            text = text.replace(/\b(yesterday|nethu|nethiku)\b|நேற்று/gi, " ");
        }
        text = text.replace(/\b(today|innaiku|inniku)\b|இன்று/gi, " ");

        // 1,250 → 1250 (Indian commas inside numbers) — must run before word conversion
        text = text.replace(/(\d),(?=\d{2,3}\b)/g, "$1").replace(/(\d),(?=\d{2,3}\b)/g, "$1");

        // "அறுபது" → 60, "sixty" → 60, "arubathu" → 60 (for voice / typed words)
        // (bank SMS are left untouched)
        if (!/debited|credited|a\/c|upi/i.test(text)) text = wordsToNumbers(text);

        // A bank SMS is one item; a normal list can have many items
        const isSms = /debited|credited|a\/c|upi/i.test(text);
        let parts = isSms ? [text] : text.split(/[,;|]|\s+\+\s+|\s+&\s+|\s+(?:and|then|apram|appuram|aprom|apparam|matrum|innum)\s+|\s+(?:மற்றும்|அப்புறம்|அப்பறம்)\s+/i);
        // "பால் 60 பெட்ரோல் 200" (no commas, e.g. from voice) → two items
        if (!isSms) parts = parts.flatMap(splitPairs);
        parts.forEach((p) => {
            const it = parseSegment(p);
            if (it) items.push({ ...it, date: it.date || lineDate, category: it.type === "expense" ? guessCategory(it.title) : "", include: true });
        });
    });
    return items;
}

let waItems = [];

function renderWaPreview() {
    const wrap = $("wa-preview-wrap");
    if (!waItems.length) { wrap.style.display = "none"; return; }
    wrap.style.display = "block";
    const catOpts = (sel) => expenseCats.map((c) => `<option value="${esc(c)}" ${c === sel ? "selected" : ""}>${getCategoryIcon(c)} ${esc(c)}</option>`).join("");
    $("wa-preview").innerHTML = waItems.map((it, i) => `
        <div style="background:#fff; border:1px solid ${it.include ? "#86efac" : "#e2e8f0"}; border-radius:12px; padding:8px; margin-bottom:6px; ${it.include ? "" : "opacity:0.5;"}">
            <div style="display:flex; gap:6px; align-items:center;">
                <input type="checkbox" ${it.include ? "checked" : ""} onchange="waUpdate(${i}, 'include', this.checked)" style="width:auto; margin:0;">
                <input type="text" value="${esc(it.title)}" onchange="waUpdate(${i}, 'title', this.value)" style="margin:0; padding:6px 8px; font-size:13px; flex:1.6;">
                <input type="text" value="${it.amount}" inputmode="decimal" onchange="waUpdate(${i}, 'amount', this.value)" style="margin:0; padding:6px 8px; font-size:13px; flex:1; font-weight:700;">
            </div>
            <div style="display:flex; gap:6px; margin-top:6px;">
                <select onchange="waUpdate(${i}, 'type', this.value)" style="margin:0; padding:5px 6px; font-size:11px; flex:0.9; color:${it.type === "income" ? "#15803d" : "#b91c1c"};">
                    <option value="expense" ${it.type === "expense" ? "selected" : ""}>↑ Expense</option>
                    <option value="income" ${it.type === "income" ? "selected" : ""}>↓ Income</option>
                </select>
                ${it.type === "expense"
                    ? `<select onchange="waUpdate(${i}, 'category', this.value)" style="margin:0; padding:5px 6px; font-size:11px; flex:1.3;">${catOpts(it.category)}</select>`
                    : `<span style="flex:1.3;"></span>`}
                <input type="date" value="${it.date}" onchange="waUpdate(${i}, 'date', this.value)" style="margin:0; padding:5px 6px; font-size:11px; flex:1.3;">
            </div>
        </div>`).join("");

    const chosen = waItems.filter((x) => x.include);
    const total = chosen.reduce((s, x) => s + (x.type === "expense" ? x.amount : 0), 0);
    $("wa-save-btn").textContent = chosen.length ? `✅ Save ${chosen.length} entr${chosen.length > 1 ? "ies" : "y"} (₹${fmt(total)} expense)` : "Select at least one";
    $("wa-save-btn").disabled = !chosen.length;
}

function waUpdate(i, field, value) {
    const it = waItems[i];
    if (!it) return;
    if (field === "amount") value = evalAmount(value) || 0;
    if (field === "type" && value === "expense" && !it.category) it.category = guessCategory(it.title);
    it[field] = value;
    if (field === "category") it.userPickedCat = true;
    renderWaPreview();
}

function readWaMessage() {
    const raw = $("wa-paste-box").value.trim();
    if (!raw) return toast("First paste a WhatsApp message", true);
    waItems = parseWhatsAppText(raw);
    if (!waItems.length) {
        $("wa-preview-wrap").style.display = "none";
        return toast("Couldn't find amounts. Example: Milk 60, Petrol 200", true);
    }
    // default "Paid from" = Cash if it exists
    const accSel = $("wa-account");
    accSel.innerHTML = bankList.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("");
    if (!accSel.dataset.touched) accSel.value = bankList.includes("Cash") ? "Cash" : bankList[0];
    renderWaPreview();
    toast(`🔍 Found ${waItems.length} item${waItems.length > 1 ? "s" : ""} — check and Save`);
    setTimeout(() => $("wa-preview-wrap").scrollIntoView({ behavior: "smooth", block: "start" }), 100);
}

$("wa-parse-btn").addEventListener("click", readWaMessage);
$("wa-account").addEventListener("change", function () { this.dataset.touched = "1"; });
// Auto-read right after pasting
$("wa-paste-box").addEventListener("paste", () => setTimeout(readWaMessage, 50));
$("wa-clear-btn").addEventListener("click", () => {
    $("wa-paste-box").value = "";
    waItems = [];
    renderWaPreview();
    $("wa-paste-box").focus();
});

async function pasteFromClipboard() {
    try {
        const text = await navigator.clipboard.readText();
        if (!text.trim()) return toast("Clipboard is empty — copy the message in WhatsApp first", true);
        $("wa-paste-box").value = text;
        readWaMessage();
    } catch (e) {
        $("wa-paste-box").focus();
        toast("Long-press the box and tap Paste", true);
    }
}
$("wa-clip-btn").addEventListener("click", pasteFromClipboard);

$("wa-save-btn").addEventListener("click", function () {
    const chosen = waItems.filter((x) => x.include && x.amount > 0);
    if (!chosen.length) return;
    const account = $("wa-account").value;
    chosen.forEach((it) => {
        const title = (it.title || "").trim() || it.category || "Expense";
        if (it.type === "income") {
            allEntries.push({ type: "income", title, amount: it.amount, date: it.date || todayStr(), account });
        } else {
            allEntries.push({ type: "expense", title, amount: it.amount, date: it.date || todayStr(), category: it.category, account });
            if (it.userPickedCat) waLearned[learnKey(title)] = it.category; // learn for next time
        }
    });
    store("wa_learned_cats", waLearned);
    $("wa-paste-box").value = "";
    waItems = [];
    renderWaPreview();
    afterSave(`✅ ${chosen.length} entries saved from WhatsApp`, chosen[chosen.length - 1].date);
});

// Home button → open entry screen at the WhatsApp box & try to paste
function openWhatsAppPaste(prefill) {
    showScreen("entry-screen");
    setTodayDates();
    selectEntryType(null);
    if (prefill) {
        $("wa-paste-box").value = prefill;
        setTimeout(readWaMessage, 150);
    } else {
        setTimeout(() => { $("wa-card").scrollIntoView({ behavior: "smooth", block: "start" }); $("wa-paste-box").focus(); }, 120);
    }
}
$("home-wa-btn").addEventListener("click", () => openWhatsAppPaste(""));

// =========================================================
// 🎤 VOICE ENTRY — say "பால் அறுபது, பெட்ரோல் இருநூறு" or "milk 60 petrol 200"
// Uses the phone's built-in speech recognition (Chrome on Android needs internet).
// =========================================================
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;
let listening = false;

$("voice-lang").value = localStorage.getItem("voice_lang") || "ta-IN";
$("voice-lang").addEventListener("change", function () { localStorage.setItem("voice_lang", this.value); });

function setVoiceButton(on) {
    listening = on;
    const b = $("voice-btn");
    b.classList.toggle("listening", on);
    b.textContent = on ? "🔴 Listening… tap to stop" : "🎤 Tap and speak";
}

function startVoice() {
    if (!SpeechRec) {
        alert("Voice entry is not supported in this browser. Please use Google Chrome.");
        return;
    }
    if (listening && recognizer) { recognizer.stop(); return; }
    recognizer = new SpeechRec();
    // Tanglish = listen in Indian English; Tamil words like "arubathu" are converted later
    recognizer.lang = $("voice-lang").value === "tanglish" ? "en-IN" : $("voice-lang").value;
    recognizer.interimResults = true;
    recognizer.continuous = false;
    recognizer.maxAlternatives = 1;
    const box = $("wa-paste-box");
    const before = box.value.trim();
    let finalText = "";
    recognizer.onstart = () => setVoiceButton(true);
    recognizer.onresult = (ev) => {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const r = ev.results[i];
            if (r.isFinal) finalText += r[0].transcript + " ";
            else interim += r[0].transcript;
        }
        box.value = (before ? before + "\n" : "") + (finalText + interim).trim();
    };
    recognizer.onerror = (ev) => {
        setVoiceButton(false);
        const msg = { "not-allowed": "Please allow microphone permission", "no-speech": "Didn't hear anything — try again", network: "Voice needs internet" }[ev.error];
        toast(msg || "Voice error: " + ev.error, true);
    };
    recognizer.onend = () => {
        setVoiceButton(false);
        if (finalText.trim()) readWaMessage();
    };
    try { recognizer.start(); } catch (e) { setVoiceButton(false); }
}
$("voice-btn").addEventListener("click", startVoice);
$("home-voice-btn").addEventListener("click", () => {
    openWhatsAppPaste("");
    setTimeout(startVoice, 300);
});

// ---------------------------------------------------------
// 8. MONTHLY FIXED BILLS
// ---------------------------------------------------------
function renderFixedBills() {
    const box = $("fixed-bills-chips");
    box.innerHTML = fixedBills.length
        ? fixedBills.map((b, i) => `<span style="background:#fff; border:1px solid #93c5fd; color:#1e3a8a; font-size:11px; padding:3px 8px; border-radius:10px; display:inline-flex; align-items:center; gap:4px;">
            ${esc(b.title)}: ₹${fmt(b.amount)} <b onclick="removeFixedBill(${i})" style="color:#ef4444; cursor:pointer;">×</b></span>`).join("")
        : `<span style="font-size:12px; color:#64748b;">No fixed bills yet.</span>`;
}
function removeFixedBill(i) {
    if (!confirm("Remove fixed bill '" + fixedBills[i].title + "'?")) return;
    fixedBills.splice(i, 1);
    store("fixed_bills_list", fixedBills);
    renderFixedBills();
}
$("add-fixed-bill-btn").addEventListener("click", function () {
    const title = prompt("Fixed Bill Name (e.g. Internet, Rent):");
    if (!title || !title.trim()) return;
    const amount = Number(prompt("Amount (₹):"));
    if (!amount || amount <= 0) return toast("Invalid amount", true);
    let category = prompt("Category (" + expenseCats.join(", ") + "):", "bills") || "bills";
    const match = expenseCats.find((c) => sameText(c, category));
    category = match || "bills";
    fixedBills.push({ title: title.trim(), amount, category });
    store("fixed_bills_list", fixedBills);
    renderFixedBills();
    toast("Fixed bill added");
});
$("run-fixed-bills-btn").addEventListener("click", function () {
    if (!fixedBills.length) return toast("No fixed bills added!", true);
    const month = currentMonthStr();
    const postedKey = "fixed_bills_posted_" + month;
    if (localStorage.getItem(postedKey) && !confirm("⚠️ Fixed bills were ALREADY posted for " + monthLabel(month) + ". Post again?")) return;
    if (!localStorage.getItem(postedKey) && !confirm(`Post all ${fixedBills.length} fixed bills for today?`)) return;
    const today = todayStr();
    const bank = bankList[0] || "Cash";
    fixedBills.forEach((b) => allEntries.push({ type: "expense", title: b.title, amount: b.amount, date: today, category: b.category, account: bank }));
    localStorage.setItem(postedKey, "1");
    afterSave("✅ All fixed bills posted", today);
});

// ---------------------------------------------------------
// 9. BUDGET / TRANSACTIONS SCREEN
// ---------------------------------------------------------
document.querySelectorAll(".filter-btn").forEach((btn) =>
    btn.addEventListener("click", function () {
        currentFilter = this.dataset.type;
        renderFilteredEntries();
    })
);
$("search-entry-input").addEventListener("input", renderFilteredEntries);
$("search-all-months").addEventListener("change", renderFilteredEntries);

function renderFilteredEntries() {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active-filter", b.dataset.type === currentFilter));
    const q = $("search-entry-input").value.trim().toLowerCase();
    const allMonths = $("search-all-months").checked;
    const rows = allEntries
        .map((e, i) => ({ e, i }))
        .filter(({ e }) =>
            (currentFilter === "all" || e.type === currentFilter) &&
            (allMonths || e.date.startsWith(selectedAppMonth)) &&
            (!q || [e.title, e.account, e.category, String(e.amount)].some((v) => (v || "").toString().toLowerCase().includes(q)))
        )
        .sort((a, b) => b.e.date.localeCompare(a.e.date) || b.i - a.i);

    const list = $("all-entries-list");
    if (!rows.length) {
        list.innerHTML = `<li class="empty-row">No entries found${allMonths ? "" : " for " + monthLabel(selectedAppMonth)}</li>`;
        $("ledger-summary").textContent = "";
        return;
    }

    let html = "", lastDate = "", sum = { income: 0, expense: 0, invest: 0 };
    rows.forEach(({ e, i }) => {
        if (e.date !== lastDate) {
            html += `<li class="date-header">${prettyDate(e.date)}</li>`;
            lastDate = e.date;
        }
        html += entryRowHTML(e, i, true);
        if (sum[e.type] !== undefined) sum[e.type] += e.amount;
    });
    list.innerHTML = html;

    const parts = [rows.length + " entries"];
    if (sum.income) parts.push(`<span style="color:#15803d">+₹${fmt(sum.income)}</span>`);
    if (sum.expense) parts.push(`<span style="color:#b91c1c">-₹${fmt(sum.expense)}</span>`);
    if (sum.invest) parts.push(`<span style="color:#a16207">★₹${fmt(sum.invest)}</span>`);
    $("ledger-summary").innerHTML = parts.join(" • ");
}

// Delete instantly with 5-second UNDO (no annoying confirm box)
function deleteEntry(index) {
    const e = allEntries[index];
    if (!e) return;
    allEntries.splice(index, 1);
    // If it was a chit installment, remove that installment too
    let chitPay = null;
    const chit = e.chitId && chits.find((c) => c.id === e.chitId);
    if (chit) {
        const pi = (chit.payments || []).findIndex((p) => p.date === e.date && p.amount === e.amount);
        if (pi >= 0) { chitPay = chit.payments.splice(pi, 1)[0]; saveChits(); }
    }
    saveToDatabase();
    refreshAll();
    toast(`🗑️ Deleted "${e.title}" ₹${fmt(e.amount)}`, false, {
        label: "UNDO",
        fn: () => {
            if (chit && chitPay) { chit.payments.push(chitPay); saveChits(); }
            allEntries.splice(Math.min(index, allEntries.length), 0, e);
            saveToDatabase();
            refreshAll();
            toast("↩️ Restored");
        }
    });
}

// Edit — full form (date, title, amount, category, account)
function fillSelect(sel, items, selected) {
    sel.innerHTML = items.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    if (selected && !items.includes(selected)) sel.innerHTML += `<option value="${esc(selected)}">${esc(selected)}</option>`;
    if (selected) sel.value = selected;
}

function editEntry(index) {
    const e = allEntries[index];
    if (!e) return;
    editingIndex = index;
    $("edit-date").value = e.date;
    $("edit-title").value = e.title;
    $("edit-amount").value = e.amount;
    $("edit-title").disabled = e.type === "transfer";
    $("edit-cat-wrap").style.display = e.type === "expense" ? "block" : "none";
    $("edit-acc-wrap").style.display = e.type === "transfer" ? "none" : "block";
    if (e.type === "expense") fillSelect($("edit-category"), expenseCats, e.category);
    if (e.type !== "transfer") fillSelect($("edit-account"), bankList, e.account);
    editPhoto = { newData: null, removed: false };
    showEditPhoto(e.photoId ? null : undefined, e.photoId);
    $("edit-modal").style.display = "flex";
}

// ---------- Photo inside the Edit popup ----------
let editPhoto = { newData: null, removed: false };
async function showEditPhoto(dataUrl, photoId) {
    const box = $("edit-photo-preview");
    let src = dataUrl;
    if (!src && photoId) { try { src = await PhotoDB.get(photoId); } catch (e) {} }
    box.innerHTML = src ? `<img src="${src}" class="photo-thumb" onclick="openPhotoViewer(this.src)" alt="Bill">` : `<small style="color:#94a3b8;">No photo</small>`;
    $("edit-photo-remove").style.display = src ? "block" : "none";
}
$("edit-photo-input").addEventListener("change", async function () {
    const f = this.files[0];
    this.value = "";
    if (!f) return;
    try {
        editPhoto = { newData: await compressImage(f), removed: false };
        showEditPhoto(editPhoto.newData);
    } catch (e) { toast("Could not read photo", true); }
});
$("edit-photo-remove").addEventListener("click", () => {
    editPhoto = { newData: null, removed: true };
    showEditPhoto(null, null);
});
$("edit-cancel-btn").addEventListener("click", () => ($("edit-modal").style.display = "none"));
$("edit-modal").addEventListener("click", (ev) => { if (ev.target.id === "edit-modal") $("edit-modal").style.display = "none"; });
$("edit-save-btn").addEventListener("click", function () {
    const e = allEntries[editingIndex];
    if (!e) return;
    const amount = readAmount("edit-amount"); if (amount === null) return;
    const date = readDate("edit-date"); if (!date) return;
    e.amount = amount;
    e.date = date;
    if (e.type !== "transfer") {
        e.title = $("edit-title").value.trim() || e.title;
        e.account = $("edit-account").value;
    }
    if (e.type === "expense") e.category = $("edit-category").value;
    if (editPhoto.newData) {
        if (e.photoId) PhotoDB.del(e.photoId).catch(() => {});
        e.photoId = "p" + Date.now();
        PhotoDB.put(e.photoId, editPhoto.newData).catch(() => toast("Photo could not be saved", true));
    } else if (editPhoto.removed && e.photoId) {
        PhotoDB.del(e.photoId).catch(() => {});
        delete e.photoId;
    }
    saveToDatabase();
    $("edit-modal").style.display = "none";
    refreshAll();
    toast("✏️ Entry updated");
});

// ---------------------------------------------------------
// 10. ANALYSIS SCREEN
// ---------------------------------------------------------
const ANA_BOXES = ["exp-analysis-box", "limit-analysis-box", "inc-analysis-box", "inv-analysis-box", "bank-analysis-box", "loan-analysis-box"];
document.querySelectorAll(".analysis-btn").forEach((btn) =>
    btn.addEventListener("click", function () {
        document.querySelectorAll(".analysis-btn").forEach((b) => b.classList.remove("active-ana-tab"));
        this.classList.add("active-ana-tab");
        ANA_BOXES.forEach((id) => ($(id).style.display = id === this.dataset.target ? "block" : "none"));
        renderAnalysis();
    })
);

function renderAnalysis() {
    showCategoryBars();
    renderChecklists();
    showBankSummary();
    renderGoalTracker();
    renderLoans();
    renderChits();
}

// --- Expense history (category-wise) + limits
function showCategoryBars() {
    const box = $("category-bars-container");
    const expList = $("analysis-expense-list");
    const ym = selectedAppMonth;

    const limitCats = Object.keys(categoryLimits);
    box.innerHTML = `<h4 style="margin:0 0 6px 0; font-size:14px; color:#0f172a;">📊 ${monthLabel(ym)} Limits</h4>` + (limitCats.length
        ? limitCats.map((cat, idx) => {
            const limit = categoryLimits[cat];
            const spent = spentInCategory(cat, ym);
            const raw = Math.round((spent / limit) * 100);
            const pct = Math.min(raw, 100);
            const color = raw >= 90 ? "#ef4444" : raw >= 70 ? "#f59e0b" : "#10b981";
            const left = limit - spent;
            return `<div style="padding:8px 0; border-bottom:1px solid #f1f5f9;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
                    <span style="font-size:13px; font-weight:600; color:#0f172a;">${getCategoryIcon(cat)} ${esc(cat)} <small style="color:#64748b; font-weight:400;">(${raw}%)</small></span>
                    <div style="display:flex; align-items:center; gap:6px;">
                        <span style="font-size:12px; color:#334155;">₹${fmt(spent)} / <strong>₹${fmt(limit)}</strong></span>
                        <button class="trash-btn" onclick="deleteCategoryLimitAt(${idx})" title="Remove" style="width:24px !important; height:24px !important;">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                        </button>
                    </div>
                </div>
                <div style="width:100%; height:6px; background:#e2e8f0; border-radius:6px; overflow:hidden;">
                    <div style="width:${pct}%; height:100%; background:${color}; border-radius:6px;"></div>
                </div>
                <small style="font-size:11px; color:${left < 0 ? "#b91c1c" : "#64748b"};">${left < 0 ? "Over by ₹" + fmt(-left) : "₹" + fmt(left) + " left"}</small>
            </div>`;
        }).join("")
        : `<p style="font-size:12px; color:#64748b; margin:4px 0 0;">No limits set yet. Choose a category above and set a ₹ limit.</p>`);

    // Category-wise summary + item list for selected month
    const items = allEntries.filter((e) => e.type === "expense" && e.date.startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date));
    if (!items.length) {
        expList.innerHTML = `<li style="color:#94a3b8;">No expenses in ${monthLabel(ym)}.</li>`;
        return;
    }
    const byCat = {};
    items.forEach((e) => (byCat[e.category || "Other"] = (byCat[e.category || "Other"] || 0) + e.amount));
    const total = items.reduce((s, e) => s + e.amount, 0);
    expList.style.paddingLeft = "0";
    expList.style.listStyle = "none";
    expList.innerHTML =
        Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) =>
            `<li style="display:flex; justify-content:space-between; padding:5px 0; border-bottom:1px solid #f1f5f9;"><span>${getCategoryIcon(c)} ${esc(c)}</span><strong>₹${fmt(v)} <small style="color:#64748b; font-weight:400;">${Math.round((v / total) * 100)}%</small></strong></li>`
        ).join("") +
        `<li style="display:flex; justify-content:space-between; padding:6px 0; font-weight:700; color:#0f172a;"><span>Total</span><span>₹${fmt(total)}</span></li>` +
        `<li><details style="margin-top:6px;"><summary style="cursor:pointer; color:#2563eb; font-size:12px; font-weight:600;">Show all ${items.length} items</summary>` +
        items.map((e) => `<div style="font-size:12px; padding:3px 0; color:#334155;">${prettyDate(e.date)} • ${esc(e.category)}: ${esc(e.title)} — ₹${fmt(e.amount)}</div>`).join("") +
        `</details></li>`;
}

function deleteCategoryLimitAt(idx) {
    const cat = Object.keys(categoryLimits)[idx];
    if (cat === undefined || !confirm("Remove limit for " + cat + "?")) return;
    delete categoryLimits[cat];
    saveToDatabase();
    showCategoryBars();
}

$("save-limit-btn").addEventListener("click", function () {
    const cat = $("limit-cat").value;
    const limit = Number($("cat-limit-input").value);
    if (!cat) return toast("Add a category first!", true);
    if (!limit || limit <= 0) return toast("Please enter a valid limit amount!", true);
    categoryLimits[cat] = limit;
    $("cat-limit-input").value = "";
    saveToDatabase();
    showCategoryBars();
    toast(`🎯 ${cat} limit: ₹${fmt(limit)} / month`);
});

$("add-exp-cat-btn").addEventListener("click", function () {
    const val = $("new-exp-cat").value.trim();
    if (!val) return;
    if (expenseCats.some((c) => sameText(c, val))) return toast(val + " already exists", true);
    expenseCats.push(val);
    store("custom_exp_cats", expenseCats);
    $("new-exp-cat").value = "";
    renderMasterLists();
    toast(val + " added");
});

$("del-exp-cat-btn").addEventListener("click", function () {
    const cat = $("limit-cat").value;
    if (!cat || !confirm("Delete category '" + cat + "'? (Old entries stay as they are)")) return;
    expenseCats = expenseCats.filter((c) => c !== cat);
    store("custom_exp_cats", expenseCats);
    delete categoryLimits[cat];
    saveToDatabase();
    renderMasterLists();
    showCategoryBars();
    toast(cat + " deleted");
});

// --- Income / Invest monthly checklists
// Auto-ticked when an entry exists for that month; you can also tick manually.
function tickKey(type, name) {
    return selectedAppMonth + "_" + type + "_" + name.trim().toLowerCase();
}
function toggleMonthlyTick(type, idx, checked) {
    const name = (type === "inc" ? incomeSources : investSchemes)[idx];
    monthlyTicks[tickKey(type, name)] = checked;
    store("monthly_checklist_ticks", monthlyTicks);
}

function renderChecklists() {
    const ym = selectedAppMonth;
    const build = (items, type, entryType, matchFn) => items.map((name, idx) => {
        let got = 0;
        allEntries.forEach((e) => { if (e.type === entryType && e.date.startsWith(ym) && matchFn(e, name)) got += e.amount; });
        const checked = got > 0 || !!monthlyTicks[tickKey(type, name)];
        return `<li style="padding:7px 0; border-bottom:1px solid #f1f5f9; display:flex; justify-content:space-between; align-items:center;">
            <label style="display:flex; align-items:center; gap:8px; cursor:pointer; ${checked ? "color:#15803d;" : ""}">
                <input type="checkbox" style="width:auto; margin:0;" ${checked ? "checked" : ""} ${got > 0 ? "disabled" : ""} onchange="toggleMonthlyTick('${type}', ${idx}, this.checked)">
                <span>${esc(name)}</span>
            </label>
            <div style="display:flex; align-items:center; gap:6px;">
                ${got > 0 ? `<small style="font-weight:700;">₹${fmt(got)}</small>` : `<small style="color:#94a3b8;">Pending</small>`}
                <button class="trash-btn" onclick="removeMasterItem('${type}', ${idx})" title="Delete" style="width:26px !important; height:26px !important;">🗑️</button>
            </div>
        </li>`;
    }).join("");

    $("inc-checklist").innerHTML = build(incomeSources, "inc", "income", (e, n) => sameText(e.title, n)) || `<li style="color:#94a3b8;">No income sources.</li>`;
    $("inv-checklist").innerHTML = build(investSchemes, "inv", "invest", (e, n) => sameText(e.title.split(" (")[0], n)) || `<li style="color:#94a3b8;">No schemes.</li>`;
}

function removeMasterItem(type, idx) {
    const arr = type === "inc" ? incomeSources : investSchemes;
    if (!confirm("Delete '" + arr[idx] + "' from list?")) return;
    arr.splice(idx, 1);
    store(type === "inc" ? "custom_inc_list" : "custom_inv_list", arr);
    renderMasterLists();
}

function addMasterItem(inputId, arr, key) {
    const val = $(inputId).value.trim();
    if (!val) return;
    // Someone typed an AMOUNT here instead of a name → help them add real money
    if (/^[₹\s]*[\d,.]+\s*$/.test(val)) {
        const amount = Number(val.replace(/[₹,\s]/g, ""));
        const isInc = key === "custom_inc_list";
        $(inputId).value = "";
        if (amount > 0 && confirm(`This box is only for a ${isInc ? "source NAME (e.g. Salary, Rent)" : "scheme NAME (e.g. RD, PPF)"}, not money.\n\nDo you want to add ₹${fmt(amount)} as ${isInc ? "Income" : "Investment"} now?`)) {
            showScreen("entry-screen");
            setTodayDates();
            selectEntryType(isInc ? "income" : "invest");
            $(isInc ? "inc-amount" : "invest-amount").value = amount;
        }
        return;
    }
    if (arr.some((x) => sameText(x, val))) return toast(val + " already exists", true);
    arr.push(val);
    store(key, arr);
    $(inputId).value = "";
    renderMasterLists();
    toast(val + " added");
}
$("add-inc-btn").addEventListener("click", () => addMasterItem("new-inc-item", incomeSources, "custom_inc_list"));
$("add-inv-btn").addEventListener("click", () => addMasterItem("new-inv-item", investSchemes, "custom_inv_list"));

// Fill every dropdown from saved lists
function renderMasterLists() {
    const keep = (id) => $(id).value;
    const ids = ["inc-type", "invest-type", "limit-cat", "exp-catagory", "inc-account", "exp-account", "invest-account", "trf-from", "trf-to"];
    const prev = {};
    ids.forEach((id) => (prev[id] = keep(id)));

    const opts = (arr) => arr.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    $("inc-type").innerHTML = opts(incomeSources);
    $("invest-type").innerHTML = opts(investSchemes);
    $("limit-cat").innerHTML = opts(expenseCats);
    $("exp-catagory").innerHTML = opts(expenseCats);
    ["inc-account", "exp-account", "invest-account", "trf-from", "trf-to", "chit-account"].forEach((id) => ($(id).innerHTML = opts(bankList)));
    if (bankList.length > 1 && !prev["trf-to"]) $("trf-to").value = bankList[1];

    ids.forEach((id) => {
        if (prev[id] && [...$(id).options].some((o) => o.value === prev[id])) $(id).value = prev[id];
    });
    renderChecklists();
}

// --- Banks
function showBankSummary() {
    const bb = bankBalances();
    const total = Object.values(bb).reduce((s, r) => s + r.bal, 0);
    $("bank-cards-container").innerHTML =
        `<div class="card" style="text-align:left; padding:14px; margin-bottom:10px; background:linear-gradient(135deg,#0f172a,#1e3a8a); color:#fff; border:none;">
            <small style="color:#93c5fd; text-transform:uppercase; letter-spacing:0.6px;">Total across all accounts (all time)</small>
            <h3 style="margin:4px 0 0; font-size:22px;">${money(total)}</h3>
        </div>` +
        bankList.map((bank, i) => {
            const r = bb[bank];
            return `<div class="card" style="text-align:left; padding:14px; margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <strong>🏦 ${esc(bank)}</strong>
                    <div style="display:flex; align-items:center;">
                        <strong style="color:${r.bal < 0 ? "#b91c1c" : "#1e3a8a"}; margin-right:4px;">${money(r.bal)}</strong>
                        <button class="trash-btn" onclick="deleteBank(${i})" title="Delete Bank">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                        </button>
                    </div>
                </div>
                <div style="font-size:12px; color:#334155; line-height:1.6;">
                    <span style="color:#15803d;">+₹${fmt(r.inc)} income</span> •
                    <span style="color:#b91c1c;">-₹${fmt(r.exp)} expense</span> •
                    <span style="color:#a16207;">-₹${fmt(r.inv)} invest</span>
                    ${r.tin || r.tout ? `<br><span style="color:#0369a1;">🔄 In ₹${fmt(r.tin)} • Out ₹${fmt(r.tout)}</span>` : ""}
                </div>
            </div>`;
        }).join("");
}

$("add-bank-btn").addEventListener("click", function () {
    const name = $("new-bank-input").value.trim();
    if (!name) return toast("Please enter Bank Name!", true);
    if (bankList.some((b) => sameText(b, name))) return toast(name + " already exists", true);
    bankList.push(name);
    store("budget_banks", bankList);
    $("new-bank-input").value = "";
    renderMasterLists();
    showBankSummary();
    toast("🏦 " + name + " added");
});

function deleteBank(i) {
    const name = bankList[i];
    const used = allEntries.filter((e) => e.account === name || e.fromAccount === name || e.toAccount === name).length;
    const warn = used ? `\n\n${used} entries use this account. They will stay, but won't show in bank summary.` : "";
    if (!confirm("Delete " + name + " account?" + warn)) return;
    bankList.splice(i, 1);
    store("budget_banks", bankList);
    renderMasterLists();
    showBankSummary();
}

// --- Savings goal (uses ALL-TIME investments)
$("set-goal-btn").addEventListener("click", function () {
    const name = prompt("Goal Name (e.g. Gold Purchase, Emergency Fund):", savingsGoal ? savingsGoal.name : "");
    if (!name || !name.trim()) return;
    const target = Number(prompt("Target Amount (₹):", savingsGoal ? savingsGoal.target : ""));
    if (!target || target <= 0) return toast("Invalid amount", true);
    savingsGoal = { name: name.trim(), target };
    store("savings_goal", savingsGoal);
    renderGoalTracker();
});
function clearGoal() {
    if (!confirm("Remove savings goal?")) return;
    savingsGoal = null;
    localStorage.removeItem("savings_goal");
    renderGoalTracker();
}
function renderGoalTracker() {
    const box = $("goal-tracker-box");
    if (!savingsGoal) { box.textContent = "No goal set yet."; return; }
    const saved = allEntries.filter((e) => e.type === "invest").reduce((s, e) => s + e.amount, 0);
    const pct = Math.min(Math.round((saved / savingsGoal.target) * 100), 100);
    const remaining = Math.max(savingsGoal.target - saved, 0);
    box.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
            <strong>🏆 ${esc(savingsGoal.name)}</strong>
            <span style="color:#7c3aed; font-weight:700;">${pct}% <b onclick="clearGoal()" style="color:#ef4444; cursor:pointer; margin-left:6px;" title="Remove goal">×</b></span>
        </div>
        <div style="width:100%; height:10px; background:#e2e8f0; border-radius:10px; overflow:hidden; margin-bottom:6px;">
            <div style="width:${pct}%; height:100%; background:linear-gradient(90deg,#7c3aed,#2563eb);"></div>
        </div>
        <small>Invested: <b>₹${fmt(saved)}</b> / Target: <b>₹${fmt(savingsGoal.target)}</b>${remaining ? ` • ₹${fmt(remaining)} to go` : " • 🎉 Goal reached!"}</small>`;
}

// --- Loans / Kadan tracker (money you GAVE or TOOK) + Net worth
function saveLoans() {
    store("loans_list", loans);
    autoWriteToPhoneFile();
}
const loanPaid = (l) => (l.payments || []).reduce((s, p) => s + p.amount, 0);
const loanLeft = (l) => Math.max(l.amount - loanPaid(l), 0);

$("add-loan-btn").addEventListener("click", function () {
    const person = $("loan-person").value.trim();
    if (!person) return toast("Enter person / bank name", true);
    const amount = readAmount("loan-amount"); if (amount === null) return;
    const date = $("loan-date").value || todayStr();
    loans.push({
        id: Date.now(), type: $("loan-type").value, person, amount, date,
        due: $("loan-due").value || "", note: $("loan-note").value.trim(), payments: []
    });
    saveLoans();
    ["loan-person", "loan-amount", "loan-note", "loan-due"].forEach((id) => ($(id).value = ""));
    $("loan-date").value = todayStr();
    renderLoans();
    toast("🤝 Loan saved");
});

function addLoanPayment(id) {
    const l = loans.find((x) => x.id === id);
    if (!l) return;
    const left = loanLeft(l);
    const val = prompt(`${l.type === "given" ? "Amount received back from" : "Amount you paid to"} ${l.person} (₹)\nRemaining: ₹${fmt(left)}`, left);
    if (val === null) return;
    const amt = Number(val);
    if (!amt || amt <= 0) return toast("Invalid amount", true);
    l.payments = l.payments || [];
    l.payments.push({ date: todayStr(), amount: Math.min(amt, left) });
    saveLoans();
    renderLoans();
    toast(loanLeft(l) === 0 ? "🎉 Fully settled!" : "✅ Payment recorded");
}

function deleteLoan(id) {
    const l = loans.find((x) => x.id === id);
    if (!l || !confirm(`Delete loan with ${l.person}?`)) return;
    loans = loans.filter((x) => x.id !== id);
    saveLoans();
    renderLoans();
}

function netWorth() {
    const bank = Object.values(bankBalances()).reduce((s, r) => s + r.bal, 0);
    const invested = allEntries.filter((e) => e.type === "invest").reduce((s, e) => s + e.amount, 0);
    const toGet = loans.filter((l) => l.type === "given").reduce((s, l) => s + loanLeft(l), 0);
    const toPay = loans.filter((l) => l.type === "taken").reduce((s, l) => s + loanLeft(l), 0);
    return { bank, invested, toGet, toPay, total: bank + invested + toGet - toPay };
}

function renderLoans() {
    const nw = netWorth();
    const today = todayStr();
    $("loan-summary").innerHTML = `
        <div class="card" style="text-align:left; padding:14px; margin-bottom:12px; background:linear-gradient(135deg,#0f172a,#1e3a8a); color:#fff; border:none;">
            <small style="color:#93c5fd; text-transform:uppercase; letter-spacing:0.6px;">💎 Net Worth</small>
            <h3 style="margin:2px 0 8px; font-size:22px;">${money(nw.total)}</h3>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px 10px; font-size:11px; color:#dbeafe;">
                <span>🏦 Accounts: ${money(nw.bank)}</span><span>★ Invested: ₹${fmt(nw.invested)}</span>
                <span style="color:#86efac;">💸 To get back: ₹${fmt(nw.toGet)}</span><span style="color:#fca5a5;">🙏 To pay: ₹${fmt(nw.toPay)}</span>
            </div>
        </div>`;

    const active = loans.filter((l) => loanLeft(l) > 0).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    const settled = loans.filter((l) => loanLeft(l) === 0);
    const card = (l) => {
        const left = loanLeft(l), paid = loanPaid(l);
        const pct = Math.round((paid / l.amount) * 100);
        const given = l.type === "given";
        let due = "";
        if (l.due && left > 0) {
            const d = Math.round((new Date(l.due) - new Date(today)) / 86400000);
            due = d < 0 ? `<span style="color:#b91c1c; font-weight:700;">⏰ Overdue ${-d}d</span>`
                : d === 0 ? `<span style="color:#b91c1c; font-weight:700;">🚨 Due today</span>`
                : `<span style="color:${d <= 7 ? "#b45309" : "#64748b"};">Due ${prettyDate(l.due)}</span>`;
        }
        return `<div class="card" style="text-align:left; padding:12px 14px; margin-bottom:10px; ${left === 0 ? "opacity:0.6;" : ""}">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="min-width:0;">
                    <strong style="font-size:14px;">${given ? "💸" : "🙏"} ${esc(l.person)}</strong>
                    <small style="display:block; color:#64748b; font-size:11px;">${given ? "You gave" : "You took"} ₹${fmt(l.amount)} on ${prettyDate(l.date)}${l.note ? " • " + esc(l.note) : ""}</small>
                </div>
                <div style="text-align:right; flex-shrink:0;">
                    <strong style="color:${given ? "#15803d" : "#b91c1c"};">${left === 0 ? "✅ Settled" : "₹" + fmt(left)}</strong>
                    <small style="display:block; font-size:10px; color:#64748b;">${left === 0 ? "" : given ? "to get back" : "to pay"}</small>
                </div>
            </div>
            <div style="width:100%; height:6px; background:#e2e8f0; border-radius:6px; overflow:hidden; margin:8px 0 6px;">
                <div style="width:${pct}%; height:100%; background:${given ? "#10b981" : "#f59e0b"};"></div>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px;">
                <span>${due || (paid ? "Paid ₹" + fmt(paid) + " (" + pct + "%)" : "")}</span>
                <span>
                    ${left > 0 ? `<button class="mini-btn" style="background:#dbeafe; color:#1d4ed8;" onclick="addLoanPayment(${l.id})">+ ${given ? "Received" : "Paid"}</button>` : ""}
                    <button class="mini-btn" style="background:#fee2e2; color:#b91c1c;" onclick="deleteLoan(${l.id})">🗑️</button>
                </span>
            </div>
        </div>`;
    };
    $("loan-list").innerHTML =
        (active.length ? active.map(card).join("") : `<p style="font-size:12px; color:#64748b; text-align:center;">No pending loans 👍</p>`) +
        (settled.length ? `<details><summary style="cursor:pointer; font-size:12px; color:#2563eb; font-weight:600; margin:4px 0 8px;">Settled (${settled.length})</summary>${settled.map(card).join("")}</details>` : "");
}

// --- 🪙 Chit / RD / Gold scheme tracker
// Each "Pay" also adds an Invest entry, so totals & charts stay correct.
const CHIT_ICON = { chit: "🪙", gold: "🥇", rd: "🏦", other: "📦" };
function saveChits() { store("chits_list", chits); autoWriteToPhoneFile(); }
const chitPaidCount = (c) => (Number(c.paidBefore) || 0) + (c.payments || []).length;
const chitPaidAmount = (c) => (Number(c.paidBefore) || 0) * c.monthly + (c.payments || []).reduce((s, p) => s + p.amount, 0);
function chitNextDue(c) {
    const [y, m, d] = c.start.split("-").map(Number);
    const n = chitPaidCount(c);
    const last = new Date(y, m - 1 + n + 1, 0).getDate(); // keep day valid (e.g. 31 → 30)
    return localDateStr(new Date(y, m - 1 + n, Math.min(d, last)));
}

$("chit-toggle-btn").addEventListener("click", function () {
    const f = $("chit-form");
    const open = f.style.display === "none";
    f.style.display = open ? "block" : "none";
    this.textContent = open ? "✕ Close" : "+ Add";
    if (open && !$("chit-start").value) $("chit-start").value = todayStr();
});

$("chit-save-btn").addEventListener("click", function () {
    const name = $("chit-name").value.trim();
    if (!name) return toast("Enter scheme name", true);
    const monthly = readAmount("chit-monthly"); if (monthly === null) return;
    const total = Number($("chit-total").value);
    if (!total || total < 1) return toast("Enter total months", true);
    const start = $("chit-start").value || todayStr();
    const maturity = evalAmount($("chit-maturity").value) || 0;
    const paidBefore = Math.min(Math.max(Number($("chit-already").value) || 0, 0), total);
    chits.push({ id: Date.now(), name, type: $("chit-type").value, monthly, total, start, maturity, paidBefore, account: $("chit-account").value, payments: [] });
    saveChits();
    ["chit-name", "chit-monthly", "chit-total", "chit-maturity", "chit-already"].forEach((id) => ($(id).value = ""));
    $("chit-toggle-btn").click();
    renderChits();
    toast("🪙 " + name + " added");
});

function payChit(id) {
    const c = chits.find((x) => x.id === id);
    if (!c) return;
    if (chitPaidCount(c) >= c.total) return toast("All installments already paid 🎉");
    const val = prompt(`${c.name} — installment ${chitPaidCount(c) + 1} of ${c.total}\nAmount (₹):`, c.monthly);
    if (val === null) return;
    const amount = evalAmount(val);
    if (!amount || amount <= 0) return toast("Invalid amount", true);
    const date = todayStr();
    c.payments = c.payments || [];
    c.payments.push({ date, amount });
    saveChits();
    // also record as an investment
    allEntries.push({ type: "invest", title: c.name, amount, date, account: c.account || bankList[0] || "Cash", chitId: c.id });
    saveToDatabase();
    refreshAll();
    toast(chitPaidCount(c) >= c.total ? "🎉 " + c.name + " fully paid!" : `✅ Installment ${chitPaidCount(c)}/${c.total} paid`);
}

function deleteChit(id) {
    const c = chits.find((x) => x.id === id);
    if (!c || !confirm(`Delete scheme "${c.name}"?\n(Investment entries already saved will stay.)`)) return;
    chits = chits.filter((x) => x.id !== id);
    saveChits();
    renderChits();
}

function renderChits() {
    const box = $("chit-list");
    if (!chits.length) { box.innerHTML = `<p style="margin:0; font-size:12px; color:#64748b;">No schemes yet. Tap "+ Add" to track a chit, RD or gold scheme.</p>`; return; }
    const today = todayStr();
    box.innerHTML = chits.map((c) => {
        const paid = chitPaidCount(c);
        const done = paid >= c.total;
        const pct = Math.round((paid / c.total) * 100);
        const due = done ? null : chitNextDue(c);
        const paidThisMonth = (c.payments || []).some((p) => p.date.startsWith(currentMonthStr()));
        let dueTxt = "";
        if (!done) {
            const days = Math.round((new Date(due) - new Date(today)) / 86400000);
            dueTxt = days < 0 ? `<span style="color:#b91c1c; font-weight:700;">⏰ Overdue since ${prettyDate(due)}</span>`
                : days === 0 ? `<span style="color:#b91c1c; font-weight:700;">🚨 Due today</span>`
                : `<span style="color:${days <= 5 ? "#b45309" : "#64748b"};">Next: ${prettyDate(due)}</span>`;
        }
        const endDate = (() => { const [y, m, d] = c.start.split("-").map(Number); return localDateStr(new Date(y, m - 1 + c.total - 1, d)); })();
        return `<div style="border:1px solid #fde68a; background:#fffbeb; border-radius:12px; padding:10px; margin-bottom:8px; ${done ? "opacity:0.65;" : ""}">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <strong style="color:#0f172a;">${CHIT_ICON[c.type] || "🪙"} ${esc(c.name)}</strong>
                <strong style="color:#a16207;">${paid}/${c.total}</strong>
            </div>
            <div style="width:100%; height:7px; background:#fde68a; border-radius:7px; overflow:hidden; margin:6px 0;">
                <div style="width:${pct}%; height:100%; background:linear-gradient(90deg,#ca8a04,#eab308);"></div>
            </div>
            <div style="font-size:11px; line-height:1.6;">
                Paid <b>₹${fmt(chitPaidAmount(c))}</b> • ₹${fmt(c.monthly)}/month • ${done ? "✅ Completed" : `${c.total - paid} left`}<br>
                ${c.maturity ? `Maturity: <b>₹${fmt(c.maturity)}</b> • ` : ""}Ends ${prettyDate(endDate)}
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px; font-size:11px;">
                <span>${dueTxt}${paidThisMonth && !done ? ` <span style="color:#15803d;">✔ paid this month</span>` : ""}</span>
                <span style="flex-shrink:0;">
                    ${done ? "" : `<button class="mini-btn" style="background:#ca8a04; color:#fff;" onclick="payChit(${c.id})">💰 Pay</button>`}
                    <button class="mini-btn" style="background:#fee2e2; color:#b91c1c;" onclick="deleteChit(${c.id})">🗑️</button>
                </span>
            </div>
        </div>`;
    }).join("");
}

// ---------------------------------------------------------
// 11. REMINDERS & IMPORTANT DATES
// ---------------------------------------------------------
$("add-rem-btn").addEventListener("click", function () {
    const title = $("rem-title").value.trim();
    const date = $("rem-date").value;
    if (!title || !date) return toast("Please enter Reminder Name and Date!", true);
    reminders.push({ title, date });
    store("budget_reminders", reminders);
    $("rem-title").value = "";
    $("rem-date").value = "";
    showReminders();
    toast("🔔 Reminder set");
});

function showReminders() {
    const list = $("reminder-list");
    const today = todayStr();
    list.style.listStyle = "none";
    list.style.paddingLeft = "0";
    const sorted = reminders.map((r, i) => ({ r, i })).sort((a, b) => a.r.date.localeCompare(b.r.date));
    list.innerHTML = sorted.length ? sorted.map(({ r, i }) => {
        let badge = "📅", color = "#1e293b", weight = "normal";
        if (r.date < today) { badge = "⏰ OVERDUE"; color = "#dc2626"; weight = "bold"; }
        else if (r.date === today) { badge = "🚨 TODAY"; color = "#dc2626"; weight = "bold"; }
        return `<li style="color:${color}; font-weight:${weight}; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center; gap:6px;">
            <span>${badge} ${prettyDate(r.date)} — ${esc(r.title)}</span>
            <span style="flex-shrink:0;">
                <button class="mini-btn" style="background:#dcfce7; color:#15803d;" onclick="doneReminder(${i}, true)" title="Done, remind next month">✔ +1M</button>
                <button class="mini-btn" style="background:#fee2e2; color:#b91c1c;" onclick="doneReminder(${i}, false)" title="Done, remove">✕</button>
            </span>
        </li>`;
    }).join("") : `<li style="color:#94a3b8;">No reminders.</li>`;
}

// Done → remove, or move to next month (for monthly RD / chit / bills)
function doneReminder(i, repeatMonthly) {
    const r = reminders[i];
    if (!r) return;
    if (repeatMonthly) {
        const [y, m, d] = r.date.split("-").map(Number);
        const lastDay = new Date(y, m + 1, 0).getDate();
        r.date = localDateStr(new Date(y, m, Math.min(d, lastDay)));
        toast("Moved to " + prettyDate(r.date));
    } else {
        reminders.splice(i, 1);
        toast("Reminder removed");
    }
    store("budget_reminders", reminders);
    showReminders();
}
function deleteReminder(i) { doneReminder(i, false); } // kept for old code compatibility

$("add-imp-btn").addEventListener("click", function () {
    const title = $("imp-title").value.trim();
    const date = $("imp-date").value;
    if (!title || !date) return toast("Please enter Event Name and Date!", true);
    importantDates.push({ title, date });
    store("important_dates", importantDates);
    $("imp-title").value = "";
    $("imp-date").value = "";
    renderImportantDates();
    toast("🎂 Saved");
});

// Birthdays / renewals repeat every year — show the next one
function nextOccurrence(dateStr) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const [y, m, d] = dateStr.split("-").map(Number);
    let target = new Date(y, m - 1, d);
    let yearly = false;
    if (target < today) {
        yearly = true;
        target = new Date(today.getFullYear(), m - 1, d);
        if (target < today) target = new Date(today.getFullYear() + 1, m - 1, d);
    }
    return { days: Math.round((target - today) / 86400000), target, yearly };
}

function renderImportantDates() {
    const list = $("imp-dates-list");
    list.style.listStyle = "none";
    list.style.paddingLeft = "0";
    const items = importantDates.map((it, idx) => ({ it, idx, n: nextOccurrence(it.date) })).sort((a, b) => a.n.days - b.n.days);
    list.innerHTML = items.length ? items.map(({ it, idx, n }) => {
        let text = "In " + n.days + " days", bg = "#eff6ff", color = "#1d4ed8";
        if (n.days === 0) { text = "🎉 TODAY!"; bg = "#dcfce7"; color = "#15803d"; }
        else if (n.days <= 7) { text = "⏳ In " + n.days + "d"; bg = "#fef3c7"; color = "#b45309"; }
        return `<li style="padding:8px 0; border-bottom:1px solid #f1f5f9; display:flex; justify-content:space-between; align-items:center;">
            <div>
                <strong style="color:#0f172a; display:block;">${esc(it.title)}</strong>
                <small style="color:#64748b;">📅 ${prettyDate(localDateStr(n.target))}${n.yearly ? " 🔁" : ""}</small>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
                <span style="background:${bg}; color:${color}; font-size:11px; font-weight:700; padding:3px 8px; border-radius:10px;">${text}</span>
                <button class="trash-btn" onclick="deleteImportantDate(${idx})" title="Delete" style="width:26px !important; height:26px !important;">🗑️</button>
            </div>
        </li>`;
    }).join("") : `<li style="color:#94a3b8;">No important dates.</li>`;
}
function deleteImportantDate(idx) {
    if (!confirm("Delete this important date?")) return;
    importantDates.splice(idx, 1);
    store("important_dates", importantDates);
    renderImportantDates();
}

// ---------------------------------------------------------
// 12. CHARTS (selected month)
// ---------------------------------------------------------
function setupCanvas(canvas, height) {
    const width = Math.max(260, Math.min(canvas.parentElement.clientWidth - 28, 400)) || 300;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width };
}

function drawDonutChart(canvasId, entryType, colors) {
    const canvas = $(canvasId);
    const totals = {};
    let grand = 0;
    allEntries.forEach((e) => {
        if (e.type === entryType && e.date.startsWith(selectedAppMonth)) {
            const label = entryType === "expense" ? (e.category || "Other") : e.title.split(" (")[0].trim();
            totals[label] = (totals[label] || 0) + e.amount;
            grand += e.amount;
        }
    });
    let keys = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
    // Group small slices into "Others" so legend fits
    if (keys.length > 7) {
        const others = keys.slice(6).reduce((s, k) => s + totals[k], 0);
        keys = keys.slice(0, 6);
        totals["Others"] = others;
        keys.push("Others");
    }
    const height = Math.max(180, keys.length * 24 + 24);
    const { ctx, width } = setupCanvas(canvas, height);
    const font = getComputedStyle(document.body).fontFamily;

    if (!grand) {
        ctx.fillStyle = "#94a3b8";
        ctx.font = `600 13px ${font}`;
        ctx.textAlign = "center";
        ctx.fillText(`No ${entryType} in ${monthLabel(selectedAppMonth)}`, width / 2, height / 2);
        return;
    }

    const cx = 82, cy = height / 2, r = 70;
    let start = -Math.PI / 2;
    keys.forEach((k, i) => {
        const slice = (totals[k] / grand) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, start, start + slice);
        ctx.closePath();
        ctx.fillStyle = colors[i % colors.length];
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK().bg;
        ctx.stroke();
        start += slice;

        // legend
        const ly = 16 + i * 24;
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(170, ly, 11, 11);
        ctx.fillStyle = INK().text;
        ctx.font = `600 11px ${font}`;
        ctx.textAlign = "left";
        let label = k.length > 12 ? k.slice(0, 11) + "…" : k;
        ctx.fillText(`${label} ${Math.round((totals[k] / grand) * 100)}%`, 186, ly + 10);
        ctx.fillStyle = "#64748b";
        ctx.font = `500 10px ${font}`;
        ctx.fillText("₹" + fmt(totals[k]), 186, ly + 21);
    });

    // donut hole with total
    ctx.beginPath();
    ctx.arc(cx, cy, 40, 0, Math.PI * 2);
    ctx.fillStyle = INK().bg;
    ctx.fill();
    ctx.fillStyle = INK().text;
    ctx.textAlign = "center";
    ctx.font = `700 12px ${font}`;
    ctx.fillText("₹" + fmt(grand), cx, cy + 4);
}

function drawMonthlyBarChart() {
    const canvas = $("monthly-bar-chart");
    const height = 200;
    const { ctx, width } = setupCanvas(canvas, height);
    const font = getComputedStyle(document.body).fontFamily;

    const months = [];
    for (let i = 5; i >= 0; i--) months.push(shiftMonth(selectedAppMonth, -i));
    const data = months.map((m) => monthTotals(m));
    const max = Math.max(1, ...data.map((d) => Math.max(d.income, d.expense, d.invest)));

    const top = 22, base = 160, left = 8;
    const groupW = (width - left * 2) / months.length;
    const barW = Math.min(12, (groupW - 10) / 3);

    ctx.strokeStyle = INK().grid;
    ctx.lineWidth = 1;
    [0, 0.5, 1].forEach((f) => {
        const y = base - (base - top) * f;
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(width - left, y); ctx.stroke();
    });
    ctx.fillStyle = "#94a3b8";
    ctx.font = `500 9px ${font}`;
    ctx.textAlign = "left";
    ctx.fillText("₹" + fmt(max), left, top - 6);

    const series = [["income", "#10b981"], ["expense", "#ef4444"], ["invest", "#eab308"]];
    data.forEach((d, i) => {
        const gx = left + i * groupW + (groupW - barW * 3 - 4) / 2;
        series.forEach(([k, c], j) => {
            const h = (d[k] / max) * (base - top);
            ctx.fillStyle = c;
            ctx.fillRect(gx + j * (barW + 2), base - h, barW, h);
        });
        ctx.fillStyle = months[i] === selectedAppMonth ? INK().accent : INK().sub;
        ctx.font = `${months[i] === selectedAppMonth ? 700 : 600} 10px ${font}`;
        ctx.textAlign = "center";
        ctx.fillText(MONTHS[Number(months[i].slice(5)) - 1], left + i * groupW + groupW / 2, base + 14);
    });

    // legend
    ctx.textAlign = "left";
    ctx.font = `600 10px ${font}`;
    series.forEach(([k, c], j) => {
        const x = left + j * 80;
        ctx.fillStyle = c;
        ctx.fillRect(x, base + 26, 10, 10);
        ctx.fillStyle = INK().sub;
        ctx.fillText(k[0].toUpperCase() + k.slice(1), x + 14, base + 35);
    });
}

function updateAllCharts() {
    if ($("charts-screen").style.display !== "block") return;
    drawMonthlyBarChart();
    drawDonutChart("expense-chart", "expense", ["#ef4444", "#f59e0b", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#94a3b8"]);
    drawDonutChart("income-chart", "income", ["#10b981", "#059669", "#0ea5e9", "#6366f1", "#84cc16", "#14b8a6", "#94a3b8"]);
    drawDonutChart("invest-chart", "invest", ["#2563eb", "#7c3aed", "#eab308", "#06b6d4", "#f97316", "#ec4899", "#94a3b8"]);
    renderYearSummary();
}

// 12-month table for the selected year
function renderYearSummary() {
    const year = selectedAppMonth.slice(0, 4);
    $("year-summary-title").textContent = "📅 Year Summary " + year;
    const tot = { income: 0, expense: 0, invest: 0 };
    let rows = "";
    for (let m = 1; m <= 12; m++) {
        const ym = year + "-" + String(m).padStart(2, "0");
        const t = monthTotals(ym);
        tot.income += t.income; tot.expense += t.expense; tot.invest += t.invest;
        if (!t.income && !t.expense && !t.invest) continue;
        const save = t.income - t.expense - t.invest;
        rows += `<tr class="${ym === selectedAppMonth ? "current" : ""}"><td>${MONTHS[m - 1]}</td>
            <td style="color:#15803d;">${fmt(t.income)}</td><td style="color:#b91c1c;">${fmt(t.expense)}</td>
            <td style="color:#a16207;">${fmt(t.invest)}</td><td style="color:${save < 0 ? "#b91c1c" : "#1e3a8a"};">${fmt(save)}</td></tr>`;
    }
    if (!rows) { $("year-summary").innerHTML = `<p style="font-size:12px; color:#94a3b8; margin:0;">No entries in ${year}.</p>`; return; }
    const save = tot.income - tot.expense - tot.invest;
    const rate = tot.income ? Math.round(((tot.income - tot.expense) / tot.income) * 100) : 0;
    $("year-summary").innerHTML = `<table class="year-table">
        <tr><th>Month</th><th>Income</th><th>Expense</th><th>Invest</th><th>Balance</th></tr>${rows}
        <tr class="total"><td>Total</td><td>${fmt(tot.income)}</td><td>${fmt(tot.expense)}</td><td>${fmt(tot.invest)}</td><td>${fmt(save)}</td></tr>
        </table><p style="font-size:11px; color:#64748b; margin:8px 0 0;">Saved ${rate}% of income in ${year} (income − expense).</p>`;
}
window.addEventListener("resize", updateAllCharts);
// kept for compatibility
function drawExpenseChart() { updateAllCharts(); }

// ---------------------------------------------------------
// 13. PROFILE, THEME & FONTS
// ---------------------------------------------------------
$("profile-pic-input").addEventListener("change", function (ev) {
    const file = ev.target.files[0];
    if (!file) return;
    // Shrink the photo so it doesn't fill up phone storage
    const reader = new FileReader();
    reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
            const c = document.createElement("canvas");
            const size = 200;
            c.width = c.height = size;
            const s = Math.min(img.width, img.height);
            c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
            const data = c.toDataURL("image/jpeg", 0.85);
            $("profile-pic-preview").src = data;
            try { localStorage.setItem("profile_pic", data); } catch (err) { toast("Photo too big to save", true); }
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
});

$("save-personal-btn").addEventListener("click", function () {
    const name = $("prof-name").value.trim();
    const email = $("prof-email").value.trim();
    if (name) {
        $("profile-greeting").textContent = "Hi, " + name + "!";
        localStorage.setItem("profile_name", name);
    }
    localStorage.setItem("profile_email", email);
    toast("✅ Personal info saved");
});

function loadProfileData() {
    const name = localStorage.getItem("profile_name");
    const email = localStorage.getItem("profile_email");
    const pic = localStorage.getItem("profile_pic");
    if (name) {
        $("prof-name").value = name;
        $("profile-greeting").textContent = "Hi, " + name + "!";
    }
    if (email) $("prof-email").value = email;
    if (pic) $("profile-pic-preview").src = pic;
    else $("profile-pic-preview").src = "icon.png";
}

$("font-style-select").addEventListener("change", function () {
    document.querySelector(".app-container").style.fontFamily = this.value;
    localStorage.setItem("app_font", this.value);
});

// Text size: whole app scales (Small / Medium / Large)
const TEXT_ZOOM = { "12px": 0.9, "14px": 1, "16px": 1.1, "18px": 1.1 };
function applyTextSize(size) {
    document.querySelector(".app-container").style.zoom = TEXT_ZOOM[size] || 1;
}
$("font-size-select").addEventListener("change", function () {
    applyTextSize(this.value);
    localStorage.setItem("app_text_size", this.value);
});

document.querySelectorAll(".theme-dot").forEach((dot, index) =>
    dot.addEventListener("click", function () {
        document.querySelectorAll(".theme-dot").forEach((d) => d.classList.remove("active-swatch"));
        this.classList.add("active-swatch");
        const app = document.querySelector(".app-container");
        app.style.background = this.dataset.bg;
        app.style.color = this.dataset.text;
        localStorage.setItem("app_bg", this.dataset.bg);
        localStorage.setItem("app_text", this.dataset.text);
        localStorage.setItem("active_theme_idx", index);
    })
);
document.querySelectorAll(".text-dot").forEach((dot, index) =>
    dot.addEventListener("click", function () {
        document.querySelectorAll(".text-dot").forEach((d) => d.classList.remove("active-swatch"));
        this.classList.add("active-swatch");
        document.querySelector(".app-container").style.color = this.dataset.color;
        localStorage.setItem("app_text", this.dataset.color);
        localStorage.setItem("active_text_idx", index);
    })
);

// ---------- 🌙 DARK MODE ----------
function isDark() { return document.body.classList.contains("dark"); }
// Colours used when drawing charts
function INK() {
    return isDark()
        ? { text: "#e2e8f0", sub: "#cbd5e1", grid: "#334155", bg: "#111a2e", accent: "#93c5fd" }
        : { text: "#0f172a", sub: "#334155", grid: "#e2e8f0", bg: "#ffffff", accent: "#1d4ed8" };
}
const darkMQ = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : { matches: false, addEventListener() {} };
function applyDarkMode() {
    const mode = localStorage.getItem("app_dark") || "off";
    const on = mode === "on" || (mode === "auto" && darkMQ.matches);
    document.body.classList.toggle("dark", on);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", on ? "#0b1220" : "#0f172a");
    updateAllCharts();
}
$("dark-mode-select").value = localStorage.getItem("app_dark") || "off";
$("dark-mode-select").addEventListener("change", function () {
    localStorage.setItem("app_dark", this.value);
    applyDarkMode();
});
darkMQ.addEventListener("change", applyDarkMode);

// ---------- 🔒 AUTO-LOCK ----------
// Locks the app after X minutes of no touch, or when you come back to it
// after X minutes in another app. Default: 5 minutes.
let lastActive = Date.now();
let hiddenAt = null;
const lockMinutes = () => Number(localStorage.getItem("autolock_min") ?? 5);
const isUnlocked = () => $("login-screen").style.display === "none";

function lockApp(reason) {
    if (!isUnlocked()) return;
    ["edit-modal", "photo-modal"].forEach((id) => ($(id).style.display = "none"));
    if (typeof listening !== "undefined" && listening && recognizer) recognizer.stop();
    document.querySelector(".bottom-nav").style.display = "none";
    $("login-pass").value = "";
    $("login-pass").type = "password";
    showScreen("login-screen");
    toast("🔒 App locked (" + reason + ")");
}
["pointerdown", "keydown", "touchstart", "wheel"].forEach((ev) =>
    document.addEventListener(ev, () => (lastActive = Date.now()), { passive: true })
);
setInterval(() => {
    const m = lockMinutes();
    if (m && isUnlocked() && Date.now() - lastActive > m * 60000) lockApp(m + " min idle");
}, 15000);
document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const m = lockMinutes();
    if (m && hiddenAt && Date.now() - hiddenAt > m * 60000) lockApp("away " + m + "+ min");
    hiddenAt = null;
    lastActive = Date.now();
});
$("autolock-select").value = String(lockMinutes());
$("autolock-select").addEventListener("change", function () {
    localStorage.setItem("autolock_min", this.value);
    lastActive = Date.now();
    toast(this.value === "0" ? "Auto-lock off" : "🔒 Auto-lock after " + this.value + " min");
});

function loadSavedTheme() {
    const app = document.querySelector(".app-container");
    const font = localStorage.getItem("app_font");
    if (font) { app.style.fontFamily = font; $("font-style-select").value = font; }
    let size = localStorage.getItem("app_text_size");
    if (size) {
        if (size === "18px") size = "16px";
        $("font-size-select").value = size;
        applyTextSize(size);
    }
    if (localStorage.getItem("app_bg")) app.style.background = localStorage.getItem("app_bg");
    if (localStorage.getItem("app_text")) app.style.color = localStorage.getItem("app_text");
    const t = localStorage.getItem("active_theme_idx");
    if (t !== null && document.querySelectorAll(".theme-dot")[t]) document.querySelectorAll(".theme-dot")[t].classList.add("active-swatch");
    const x = localStorage.getItem("active_text_idx");
    if (x !== null && document.querySelectorAll(".text-dot")[x]) document.querySelectorAll(".text-dot")[x].classList.add("active-swatch");
}

// ---------------------------------------------------------
// 14. EXPORT, BACKUP, RESTORE, RESET
// ---------------------------------------------------------
function downloadFile(content, name, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

$("export-excel-btn").addEventListener("click", function () {
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    let csv = "Date,Type,Title,Category,Account,Amount\n";
    [...allEntries].sort((a, b) => a.date.localeCompare(b.date)).forEach((e) => {
        csv += [e.date, e.type, e.title, e.category || "-", e.account || "-", e.amount].map(cell).join(",") + "\n";
    });
    // \uFEFF = Excel opens Tamil / ₹ correctly
    downloadFile("\uFEFF" + csv, `My_Budget_${todayStr()}.csv`, "text/csv;charset=utf-8");
    toast("📊 CSV downloaded");
});

$("export-pdf-btn").addEventListener("click", function () {
    const ym = selectedAppMonth;
    const t = monthTotals(ym);
    const rows = allEntries.filter((e) => e.date.startsWith(ym)).sort((a, b) => a.date.localeCompare(b.date));
    const w = window.open("", "_blank");
    if (!w) return toast("Please allow pop-ups to create PDF", true);
    const color = { income: "#15803d", expense: "#b91c1c", invest: "#a16207", transfer: "#0369a1" };
    w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>My Budget - ${monthLabel(ym)}</title>
        <style>body{font-family:Segoe UI,Arial,sans-serif;padding:24px;color:#0f172a}h1{margin:0 0 4px}
        .sum{display:flex;gap:12px;margin:16px 0}.sum div{flex:1;border:1px solid #e2e8f0;border-radius:10px;padding:10px}
        table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:7px;border-bottom:1px solid #e2e8f0;text-align:left}
        th{background:#f1f5f9}td.amt{text-align:right;font-weight:600}</style></head><body>
        <h1>My Budget — ${monthLabel(ym)}</h1><small>Generated on ${prettyDate(todayStr())}</small>
        <div class="sum"><div>Income<br><b>₹${fmt(t.income)}</b></div><div>Expense<br><b>₹${fmt(t.expense)}</b></div>
        <div>Invest<br><b>₹${fmt(t.invest)}</b></div><div>Balance<br><b>₹${fmt(t.income - t.expense - t.invest)}</b></div></div>
        <table><tr><th>Date</th><th>Type</th><th>Description</th><th>Category</th><th>Account</th><th style="text-align:right">Amount</th></tr>
        ${rows.map((e) => `<tr><td>${prettyDate(e.date)}</td><td style="color:${color[e.type]}">${e.type.toUpperCase()}</td><td>${esc(e.title)}</td><td>${esc(e.category || "-")}</td><td>${esc(e.account || "-")}</td><td class="amt">₹${fmt(e.amount)}</td></tr>`).join("") || `<tr><td colspan="6">No entries</td></tr>`}
        </table><script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
});

function backupObject() {
    return {
        app: "My Budget", version: 2.1, exportedAt: new Date().toISOString(),
        entries: allEntries, limits: categoryLimits, banks: bankList, reminders,
        incomeSources, investSchemes, expenseCats, fixedBills, savingsGoal, importantDates, monthlyTicks, dailyLimit,
        monthlyBudget, loans, chits
    };
}

$("backup-json-btn").addEventListener("click", async function () {
    const data = backupObject();
    // include bill photos in the backup file
    data.photos = {};
    for (const e of allEntries) {
        if (e.photoId) { try { const p = await PhotoDB.get(e.photoId); if (p) data.photos[e.photoId] = p; } catch (err) {} }
    }
    downloadFile(JSON.stringify(data, null, 2), `My_Budget_Backup_${todayStr()}.json`, "application/json");
    localStorage.setItem("last_backup_date", todayStr());
    const n = Object.keys(data.photos).length;
    toast("💾 Backup downloaded" + (n ? ` (with ${n} photo${n > 1 ? "s" : ""})` : ""));
});

$("restore-json-input").addEventListener("change", function (ev) {
    const file = ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const d = JSON.parse(e.target.result);
            if (!Array.isArray(d.entries)) throw new Error("no entries");
            if (!confirm(`Restore ${d.entries.length} entries? Current data will be replaced.`)) return;
            allEntries = d.entries.map((x) => ({ ...x, amount: Number(x.amount) || 0 }));
            if (d.limits) categoryLimits = d.limits;
            if (d.banks) { bankList = d.banks; store("budget_banks", bankList); }
            if (d.reminders) { reminders = d.reminders; store("budget_reminders", reminders); }
            if (d.incomeSources) { incomeSources = d.incomeSources; store("custom_inc_list", incomeSources); }
            if (d.investSchemes) { investSchemes = d.investSchemes; store("custom_inv_list", investSchemes); }
            if (d.expenseCats) { expenseCats = d.expenseCats; store("custom_exp_cats", expenseCats); }
            if (d.fixedBills) { fixedBills = d.fixedBills; store("fixed_bills_list", fixedBills); }
            if (d.savingsGoal !== undefined) { savingsGoal = d.savingsGoal; store("savings_goal", savingsGoal); }
            if (d.importantDates) { importantDates = d.importantDates; store("important_dates", importantDates); }
            if (d.monthlyTicks) { monthlyTicks = d.monthlyTicks; store("monthly_checklist_ticks", monthlyTicks); }
            if (d.dailyLimit !== undefined) { dailyLimit = Number(d.dailyLimit) || 0; localStorage.setItem("daily_exp_limit", dailyLimit); }
            if (d.monthlyBudget !== undefined) { monthlyBudget = Number(d.monthlyBudget) || 0; localStorage.setItem("monthly_budget_total", monthlyBudget); }
            if (Array.isArray(d.loans)) { loans = d.loans; store("loans_list", loans); }
            if (Array.isArray(d.chits)) { chits = d.chits; store("chits_list", chits); }
            if (d.photos) Object.entries(d.photos).forEach(([id, p]) => PhotoDB.put(id, p).catch(() => {}));
            saveToDatabase();
            renderMasterLists();
            renderFixedBills();
            refreshAll();
            toast("✅ All data restored");
        } catch (err) {
            toast("❌ Invalid backup file!", true);
        }
    };
    reader.readAsText(file);
    this.value = "";
});

$("link-folder-btn").addEventListener("click", async function () {
    if (!window.showSaveFilePicker) {
        alert("This browser does not support direct file linking. Please use the 'Full Backup' button.");
        return;
    }
    try {
        linkedFileHandle = await window.showSaveFilePicker({
            suggestedName: "My_Budget_AutoSave.json",
            types: [{ description: "JSON Data", accept: { "application/json": [".json"] } }]
        });
        await autoWriteToPhoneFile();
        toast("✅ Linked! Every save now auto-writes to that file (until app is closed).");
    } catch (err) {
        toast("File selection cancelled.");
    }
});
async function autoWriteToPhoneFile() {
    if (!linkedFileHandle) return;
    try {
        const w = await linkedFileHandle.createWritable();
        await w.write(JSON.stringify(backupObject(), null, 2));
        await w.close();
    } catch (e) {
        console.log("Auto-write skipped:", e);
    }
}

$("reset-data-btn").addEventListener("click", function () {
    if (!confirm("⚠️ Are you sure? ALL entries and limits will be deleted!")) return;
    if (!confirm("Last chance! Take a Full Backup first if needed. Delete everything?")) return;
    ["budget_entries", "budget_limits", "monthly_checklist_ticks"].forEach((k) => localStorage.removeItem(k));
    location.reload();
});

// ---------------------------------------------------------
// 15. LOGIN, SECURITY & FINGERPRINT
// ---------------------------------------------------------
function enterApp() {
    $("login-screen").style.display = "none";
    document.querySelector(".bottom-nav").style.display = "flex";
    showScreen("home-screen");
    // Message shared from WhatsApp (Share → My Budget) — open it after login
    const shared = sessionStorage.getItem("pending_share");
    if (shared) {
        sessionStorage.removeItem("pending_share");
        openWhatsAppPaste(shared);
        return;
    }
    dueAlerts();
    backupNudge();
}

// WhatsApp → long-press message → Share → My Budget  (installed app on Android)
(function catchSharedText() {
    const p = new URLSearchParams(location.search);
    const text = [p.get("shared_title"), p.get("shared_text"), p.get("shared_url")].filter(Boolean).join("\n").trim();
    if (!text) return;
    sessionStorage.setItem("pending_share", text);
    history.replaceState(null, "", location.pathname); // clean the address bar
})();

// On login: tell what is due today / overdue (reminders, loans, important dates)
function dueAlerts() {
    const today = todayStr();
    const items = [];
    reminders.forEach((r) => { if (r.date <= today) items.push("🔔 " + r.title); });
    loans.forEach((l) => { if (l.due && l.due <= today && loanLeft(l) > 0) items.push((l.type === "given" ? "💸 Collect from " : "🙏 Pay ") + l.person); });
    chits.forEach((c) => { if (chitPaidCount(c) < c.total && chitNextDue(c) <= today) items.push("🪙 " + c.name + " installment ₹" + fmt(c.monthly)); });
    importantDates.forEach((d) => { if (nextOccurrence(d.date).days === 0) items.push("🎉 " + d.title); });
    if (!items.length || localStorage.getItem("due_alert_shown") === today) return;
    localStorage.setItem("due_alert_shown", today); // once a day only
    alert("📌 Due today / overdue:\n\n" + items.join("\n"));
}

// Gentle reminder to take a backup every 15 days
function backupNudge() {
    if (!allEntries.length) return;
    const last = localStorage.getItem("last_backup_date");
    const days = last ? Math.round((new Date(todayStr()) - new Date(last)) / 86400000) : 999;
    if (days >= 15) setTimeout(() => toast("💾 Tip: take a Full Backup from Profile (" + (last ? days + " days since last" : "never backed up") + ")"), 800);
}

$("toggle-pass-eye").addEventListener("click", function () {
    const p = $("login-pass");
    p.type = p.type === "password" ? "text" : "password";
    this.style.color = p.type === "text" ? "#2563eb" : "#64748b";
});

$("login-btn").addEventListener("click", function () {
    const user = $("login-user").value.trim();
    const pass = $("login-pass").value.trim();
    const savedUser = localStorage.getItem("app_user") || "admin";
    const savedPass = localStorage.getItem("app_pass") || "1234";
    if (user === savedUser && pass === savedPass) {
        if ($("remember-me").checked) localStorage.setItem("remember_me", "true");
        else localStorage.removeItem("remember_me");
        enterApp();
        if (!localStorage.getItem("app_pass")) setTimeout(() => toast("🔒 You are using default login. Change it in Profile → Password & Security"), 3200);
    } else {
        toast("Wrong Username or Password!", true);
        $("login-pass").select();
    }
});
["login-user", "login-pass"].forEach((id) => $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") $("login-btn").click(); }));

$("save-security-btn").addEventListener("click", function () {
    const oldPass = $("sec-old-pass").value.trim();
    const newUser = $("sec-username").value.trim() || localStorage.getItem("app_user") || "admin";
    const newPass = $("sec-new-pass").value.trim();
    const question = $("sec-question").value;
    const answer = $("sec-answer").value.trim();
    const currentPass = localStorage.getItem("app_pass") || "1234";

    if (oldPass !== currentPass) return toast("Current password is wrong!", true);
    if (newPass && newPass.length < 4) return toast("New password must be at least 4 characters", true);
    localStorage.setItem("app_user", newUser);
    if (newPass) localStorage.setItem("app_pass", newPass);
    if (question) localStorage.setItem("app_q", question);
    if (answer) localStorage.setItem("app_a", answer);
    ["sec-old-pass", "sec-new-pass", "sec-answer"].forEach((id) => ($(id).value = ""));
    if (localStorage.getItem("remember_me") === "true") {
        $("login-user").value = newUser;
        $("login-pass").value = localStorage.getItem("app_pass") || "1234";
    }
    toast("🔒 Security updated");
});

$("logout-btn").addEventListener("click", function () {
    document.querySelector(".bottom-nav").style.display = "none";
    showScreen("login-screen");
    if (localStorage.getItem("remember_me") !== "true") $("login-pass").value = "";
});

$("forgot-pass-link").addEventListener("click", function () {
    const box = $("recovery-box");
    box.style.display = box.style.display === "none" ? "block" : "none";
});
$("recover-btn").addEventListener("click", function () {
    const email = $("rec-email").value.trim().toLowerCase();
    const ans = $("rec-answer").value.trim().toLowerCase();
    const savedEmail = (localStorage.getItem("profile_email") || "").toLowerCase();
    const savedAns = (localStorage.getItem("app_a") || "").toLowerCase();
    if (!savedEmail || !savedAns) return alert("Please set your Email & Security Answer in Profile first!");
    if (email === savedEmail && ans === savedAns) {
        alert("Verified! Username: " + (localStorage.getItem("app_user") || "admin") + " | Password: " + (localStorage.getItem("app_pass") || "1234"));
        $("recovery-box").style.display = "none";
    } else {
        toast("Email ID or Security Answer does not match!", true);
    }
});

// Fingerprint (WebAuthn) — works on https or localhost
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

$("fingerprint-btn").addEventListener("click", async function () {
    if (!window.PublicKeyCredential || !navigator.credentials) {
        return alert("This browser does not support Fingerprint login!");
    }
    try {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        if (!localStorage.getItem("bio_registered")) {
            // Ask password once before registering a new fingerprint
            const pass = prompt("Enter your app password to set up fingerprint:");
            if (pass === null) return;
            if (pass.trim() !== (localStorage.getItem("app_pass") || "1234")) return toast("Wrong password!", true);
            const cred = await navigator.credentials.create({
                publicKey: {
                    challenge,
                    rp: { name: "My Budget App" },
                    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "user@mybudget", displayName: "Budget User" },
                    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
                    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
                    timeout: 60000
                }
            });
            localStorage.setItem("bio_registered", "true");
            localStorage.setItem("bio_cred_id", b64(cred.rawId));
            toast("✅ Fingerprint registered!");
        } else {
            const id = localStorage.getItem("bio_cred_id");
            await navigator.credentials.get({
                publicKey: {
                    challenge,
                    userVerification: "required",
                    timeout: 60000,
                    ...(id ? { allowCredentials: [{ type: "public-key", id: unb64(id) }] } : {})
                }
            });
        }
        enterApp();
    } catch (err) {
        toast("Fingerprint cancelled or failed!", true);
    }
});

// ---------------------------------------------------------
// 16. START THE APP
// ---------------------------------------------------------
loadSavedTheme();
applyDarkMode();
loadProfileData();
renderMasterLists();
renderFixedBills();
setupCalcInputs();
cleanupPhotos();
setTodayDates();
updateCalendarLabels();
localStorage.setItem("active_budget_month", currentMonthStr());

if (localStorage.getItem("remember_me") === "true") {
    $("login-user").value = localStorage.getItem("app_user") || "admin";
    $("login-pass").value = localStorage.getItem("app_pass") || "1234";
    $("remember-me").checked = true;
}
showScreen("login-screen");

// Offline app support (works when opened from http/https, not file://)
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch((e) => console.log("SW not registered:", e));
}
