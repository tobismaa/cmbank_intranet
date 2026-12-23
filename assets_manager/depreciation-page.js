import { computeDepreciation } from "./depreciation.js";

const $ = (s) => document.querySelector(s);
const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 2 });
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const MONTHS = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });
let current = [];

function asOfDate() {
  const value = $("#depr-asof")?.value;
  const date = value ? new Date(`${value}T23:59:59`) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function rows() {
  const asOf = asOfDate();
  return current.map((asset) => {
    if (!asset.useful_life_years) return { asset, legacy: true, cost: Number(asset.purchase_cost || 0), accumulated: Number(asset.purchase_cost || 0) - Number(asset.book_value || 0), book: Number(asset.book_value || 0), monthly: 0 };
    const r = computeDepreciation({ cost: asset.purchase_cost, salvage: asset.salvage_value, lifeYears: asset.useful_life_years, purchaseDate: asset.purchase_date, asOf });
    return { asset, r, cost: Number(asset.purchase_cost || 0), accumulated: r.accumulated, book: r.bookValue, monthly: r.months >= r.totalMonths || !asset.purchase_date ? 0 : r.monthly };
  });
}

function monthLabel(start, offset) {
  return MONTHS.format(new Date(start.getFullYear(), start.getMonth() + offset, 1));
}

function scheduleHtml(asset, asOf = new Date()) {
  if (!asset.useful_life_years) return '<p class="muted">This asset was registered before automatic depreciation, so its book value is a manual figure and has no schedule.</p>';
  if (!asset.purchase_date) return '<p class="muted">Add a purchase date to see the depreciation schedule.</p>';
  const r = computeDepreciation({ cost: asset.purchase_cost, salvage: asset.salvage_value, lifeYears: asset.useful_life_years, purchaseDate: asset.purchase_date, asOf });
  const start = new Date(`${asset.purchase_date}T00:00:00`);
  const cost = Number(asset.purchase_cost);
  const body = [];
  for (let m = 1; m <= r.totalMonths; m += 1) {
    const acc = m >= r.totalMonths ? cost - r.salvage : Math.round(r.monthly * m * 100) / 100;
    body.push(`<tr class="${m > r.months ? "future" : ""}"><td>${esc(monthLabel(start, m - 1))}</td><td>${money.format(r.monthly)}</td><td>${money.format(acc)}</td><td>${money.format(cost - acc)}</td></tr>`);
  }
  const summary = `<p class="muted">Cost ${money.format(cost)} &middot; salvage ${money.format(r.salvage)} &middot; ${esc(r.lifeYears)} year(s) &middot; ${money.format(r.monthly)} per month. Accumulated to date: <strong>${money.format(r.accumulated)}</strong>, net book value <strong>${money.format(r.bookValue)}</strong>. Greyed rows are future months.</p>`;
  return `${summary}<div class="table-wrap schedule-wrap"><table><thead><tr><th>Month</th><th>Charge</th><th>Accumulated</th><th>Net book value</th></tr></thead><tbody>${body.join("")}</tbody></table></div>`;
}

export function openSchedule(asset) {
  const dialog = $("#schedule-dialog");
  if (!dialog) return;
  $("#schedule-title").textContent = `${asset.name} (${asset.tag})`;
  $("#schedule-body").innerHTML = scheduleHtml(asset);
  dialog.showModal();
}

export function renderDepreciation(assets) {
  if (assets) current = assets.filter((a) => a.asset_type !== "intangible");
  const body = $("#depr-body");
  if (!body) return;
  const list = rows();
  const sum = (key) => list.reduce((t, x) => t + x[key], 0);
  $("#depr-total-cost").textContent = money.format(sum("cost"));
  $("#depr-total-acc").textContent = money.format(sum("accumulated"));
  $("#depr-total-book").textContent = money.format(sum("book"));
  $("#depr-total-month").textContent = money.format(sum("monthly"));
  if (!list.length) {
    body.innerHTML = '<tr><td colspan="8" class="empty-cell">No assets in the register yet.</td></tr>';
    $("#depr-detail").hidden = true;
    return;
  }
  body.innerHTML = list.map((x, i) => `<tr class="depr-row" data-i="${i}" tabindex="0"><td>${esc(x.asset.name)}<small> (${esc(x.asset.tag)})</small></td><td>${esc(x.asset.purchase_date || "-")}</td><td>${money.format(x.cost)}</td><td>${x.legacy ? "-" : `${esc(x.asset.useful_life_years)} yrs`}</td><td>${x.legacy ? "-" : money.format(x.monthly)}</td><td>${money.format(x.accumulated)}</td><td>${money.format(x.book)}</td><td>${x.legacy ? '<span class="status">Manual value</span>' : x.r.months >= x.r.totalMonths ? '<span class="status">Fully depreciated</span>' : '<span class="status active">Depreciating</span>'}</td></tr>`).join("");
}

function exportCsv() {
  const asOf = $("#depr-asof").value;
  const head = ["Tag", "Asset", "Purchase date", "Cost", "Useful life (years)", "Monthly charge", "Accumulated depreciation", "Net book value"];
  const lines = [head, ...rows().map((x) => [x.asset.tag, x.asset.name, x.asset.purchase_date || "", x.cost, x.asset.useful_life_years || "", x.monthly, x.accumulated, x.book])]
    .map((line) => line.map((cell) => { let t = String(cell ?? ""); if (/^[=+\-@]/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; }).join(","));
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `depreciation-${asOf}.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function setupDepreciation() {
  const input = $("#depr-asof");
  if (!input) return;
  input.value = new Date().toISOString().slice(0, 10);
  input.addEventListener("change", () => { $("#depr-detail").hidden = true; renderDepreciation(); });
  $("#depr-export")?.addEventListener("click", exportCsv);
  $("#schedule-close")?.addEventListener("click", () => $("#schedule-dialog").close());
  const open = (event) => {
    const tr = event.target.closest(".depr-row");
    if (!tr) return;
    const row = rows()[Number(tr.dataset.i)];
    $("#depr-detail-title").textContent = `${row.asset.name} (${row.asset.tag})`;
    $("#depr-detail-body").innerHTML = scheduleHtml(row.asset, asOfDate());
    $("#depr-detail").hidden = false;
  };
  $("#depr-body").addEventListener("click", open);
  $("#depr-body").addEventListener("keydown", (e) => { if (e.key === "Enter") open(e); });
  renderDepreciation();
}