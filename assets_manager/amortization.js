import { computeDepreciation } from "./depreciation.js";
import { openSchedule } from "./depreciation-page.js";

const $ = (s) => document.querySelector(s);
const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 2 });
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let items = [];

const asOf = () => { const v = $("#am-asof")?.value; const d = v ? new Date(`${v}T23:59:59`) : new Date(); return Number.isNaN(d.getTime()) ? new Date() : d; };
const calc = (a) => computeDepreciation({ cost: a.purchase_cost, salvage: 0, lifeYears: a.useful_life_years, purchaseDate: a.purchase_date, asOf: asOf() });

export function renderAmortization(assets) {
  if (assets) items = assets.filter((a) => a.asset_type === "intangible");
  const body = $("#am-body");
  if (!body) return;
  const list = items.map((a) => ({ a, r: calc(a) })).filter((row) => row.r && row.a.purchase_date);
  const sum = (fn) => list.reduce((t, row) => t + fn(row), 0);
  $("#am-total-cost").textContent = money.format(sum((row) => Number(row.a.purchase_cost || 0)));
  $("#am-total-acc").textContent = money.format(sum((row) => row.r.accumulated));
  $("#am-total-book").textContent = money.format(sum((row) => row.r.bookValue));
  $("#am-total-month").textContent = money.format(sum((row) => (row.r.months >= row.r.totalMonths ? 0 : row.r.monthly)));
  if (!list.length) { body.innerHTML = '<tr><td colspan="9" class="empty-cell">No intangible assets yet. Add one in the Asset register.</td></tr>'; return; }
  body.innerHTML = list.map(({ a, r }) => `<tr><td>${esc(a.name)}<small> (${esc(a.tag)})</small></td><td>${esc(a.category)}</td><td>${esc(a.purchase_date)}</td><td>${esc(r.totalMonths)} mo</td><td>${money.format(a.purchase_cost)}</td><td>${money.format(r.monthly)}</td><td>${money.format(r.accumulated)}</td><td>${money.format(r.bookValue)}</td><td><button type="button" class="ghost-button view-am" data-tag="${esc(a.tag)}">View schedule</button></td></tr>`).join("");
}

function exportCsv() {
  const lines = [["Tag", "Name", "Category", "Start date", "Term (months)", "Cost", "Monthly charge", "Amortised", "Carrying value"],
    ...items.map((a) => { const r = calc(a); return r ? [a.tag, a.name, a.category, a.purchase_date || "", r.totalMonths, a.purchase_cost, r.monthly, r.accumulated, r.bookValue] : null; }).filter(Boolean)]
    .map((line) => line.map((cell) => { let t = String(cell ?? ""); if (/^[=+\-@]/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; }).join(","));
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `amortization-${$("#am-asof").value}.csv` });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function initAmortization() {
  if (!$("#am-body")) return;
  $("#am-asof").value = new Date().toISOString().slice(0, 10);
  $("#am-asof").addEventListener("change", () => renderAmortization());
  $("#am-export").addEventListener("click", exportCsv);
  $("#am-body").addEventListener("click", (e) => {
    const b = e.target.closest(".view-am");
    const a = b && items.find((x) => x.tag === b.dataset.tag);
    if (a) openSchedule(a);
  });
  renderAmortization();
}