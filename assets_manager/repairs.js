import { db, auth } from "./firebase-config.js";
import { sharedApp } from "../shared-app-session.js?v=20261016-idle-logout";
import { addDoc, collection, doc, getDocs, orderBy, query, serverTimestamp, updateDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-functions.js";
import { listAssets } from "./asset-store.js";
import { parseMoney } from "./money.js";

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 2 });
const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let assets = [];
let repairs = [];
let services = [];
let completing = null;

const docsApi = () => httpsCallable(getFunctions(sharedApp), "assetDocs", { timeout: 120000 });

function say(selector, text, isError = false) {
  const el = $(selector);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("error-text", isError);
}

function errorText(error) {
  return error?.message?.replace(/^.*?:\s*/, "") || "Something went wrong. Please try again.";
}

function fmtDate(value) {
  if (!value) return "-";
  const date = new Date(value + "T00:00:00");
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}

const assetOptionLabel = (a) => `${a.name} (${a.tag})`;

// The pickers are search boxes; the typed text is matched back to an asset by label or tag.
function findAsset(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return null;
  return assets.find((a) => assetOptionLabel(a).toLowerCase() === text) || assets.find((a) => a.tag.toLowerCase() === text) || null;
}

function fillAssetSelects() {
  const list = $("#repair-asset-list");
  if (list) list.replaceChildren(...assets.map((a) => Object.assign(document.createElement("option"), { value: assetOptionLabel(a) })));
  document.querySelectorAll("#repair-form [name=asset], #service-form [name=asset]").forEach((input) => {
    input.placeholder = assets.length ? "Type to search by name or tag" : "No assets in the register yet";
  });
}

async function loadAssetsForPickers() {
  try {
    assets = await listAssets();
  } catch {
    assets = [];
  }
  fillAssetSelects();
}

function assetLabel(tag) {
  const asset = assets.find((a) => a.tag === tag);
  return asset ? `${asset.name} (${asset.tag})` : tag;
}

// ---- Repairs ----
async function loadRepairs() {
  const body = $("#repairs-body");
  try {
    const snapshot = await getDocs(query(collection(db, "asset_repairs"), orderBy("created_at", "desc")));
    repairs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
  } catch (error) {
    repairs = [];
    body.innerHTML = `<tr><td colspan="6">${esc(errorText(error))}</td></tr>`;
    return;
  }
  renderRepairs();
}

function renderRepairs() {
  const body = $("#repairs-body");
  if (!repairs.length) {
    body.innerHTML = '<tr><td colspan="6">No repairs recorded yet.</td></tr>';
    return;
  }
  body.innerHTML = repairs.map((r) => {
    const docs = (r.documents || []).map((d, i) => `<button type="button" class="doc-chip" data-repair="${esc(r.id)}" data-doc="${i}" title="Download ${esc(d.name)}">${esc(d.kind)}</button>`).join("") || "-";
    return `<tr><td>${esc(fmtDate(r.repair_date))}</td><td>${esc(r.asset_name)} <small>(${esc(r.asset_tag)})</small></td><td>${esc(r.description)}</td><td>${esc(r.vendor || "-")}</td><td>${esc(money.format(r.cost || 0))}</td><td class="doc-cell">${docs}</td></tr>`;
  }).join("");
}

async function saveRepair(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $('[form="repair-form"]');
  if (button.disabled) return;
  const asset = findAsset(form.elements.asset.value);
  const cost = parseMoney(form.elements.cost.value);
  if (!asset) return say("#repair-message", "Select the asset that was repaired.", true);
  if (!form.elements.date.value) return say("#repair-message", "Enter the repair date.", true);
  if (!form.elements.description.value.trim()) return say("#repair-message", "Describe what was repaired.", true);
  if (!Number.isFinite(cost) || cost < 0) return say("#repair-message", "Enter a valid repair cost.", true);
  const picks = [];
  for (const row of form.querySelectorAll(".doc-row")) {
    const file = row.querySelector("input[type=file]").files[0];
    if (file) picks.push({ kind: row.querySelector("select").value, file });
  }
  if (picks.length > 6) return say("#repair-message", "Attach at most 6 documents to one repair.", true);
  for (const { file } of picks) {
    if (!TYPES.includes(file.type)) return say("#repair-message", `${file.name} is not a PDF, PNG, JPG or WebP file.`, true);
    if (file.size > MAX_BYTES) return say("#repair-message", `${file.name} is larger than 10 MB.`, true);
  }
  button.disabled = true;
  try {
    const documents = [];
    for (const [index, { kind, file }] of picks.entries()) {
      say("#repair-message", `Uploading ${kind} (${index + 1} of ${picks.length})...`);
      const result = await docsApi()({ action: "upload", kind, name: file.name, mimeType: file.type, base64: await readBase64(file) });
      documents.push(result.data);
    }
    await addDoc(collection(db, "asset_repairs"), {
      asset_tag: asset.tag,
      asset_name: asset.name,
      repair_date: form.elements.date.value,
      description: form.elements.description.value.trim(),
      vendor: form.elements.vendor.value.trim() || null,
      cost,
      documents,
      created_by: auth.currentUser?.uid || null,
      created_by_email: auth.currentUser?.email || null,
      created_at: serverTimestamp(),
    });
    form.reset();
    resetDocRows();
    fillAssetSelects();
    say("#repair-message", "Repair saved.");
    await loadRepairs();
  } catch (error) {
    say("#repair-message", errorText(error), true);
  } finally {
    button.disabled = false;
  }
}

async function downloadDocument(event) {
  const chip = event.target.closest(".doc-chip");
  if (!chip) return;
  const repair = repairs.find((r) => r.id === chip.dataset.repair);
  const file = repair?.documents?.[Number(chip.dataset.doc)];
  if (!file) return;
  chip.disabled = true;
  try {
    const result = await docsApi()({ action: "download", fileId: file.fileId, path: file.path, bucketId: file.bucketId });
    const bytes = Uint8Array.from(atob(result.data.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }));
    const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (error) {
    say("#repair-message", errorText(error), true);
  } finally {
    chip.disabled = false;
  }
}

// ---- Maintenance (servicing) ----
async function loadServices() {
  const body = $("#services-body");
  try {
    const snapshot = await getDocs(query(collection(db, "asset_servicing"), orderBy("due_date", "asc")));
    services = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
  } catch (error) {
    services = [];
    body.innerHTML = `<tr><td colspan="8">${esc(errorText(error))}</td></tr>`;
    return;
  }
  renderServices();
}

function serviceState(service) {
  if (service.status === "Completed") return { label: "Completed", cls: "active" };
  const days = Math.floor((new Date(service.due_date + "T00:00:00") - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days < 0) return { label: "Overdue", cls: "disposal" };
  if (days <= 14) return { label: "Due soon", cls: "service-due" };
  return { label: "Scheduled", cls: "review" };
}

function renderServices() {
  const body = $("#services-body");
  if (!services.length) {
    body.innerHTML = '<tr><td colspan="8">No services scheduled yet.</td></tr>';
    return;
  }
  const open = services.filter((s) => s.status !== "Completed");
  const done = services.filter((s) => s.status === "Completed").sort((a, b) => String(b.completed_on).localeCompare(String(a.completed_on)));
  body.innerHTML = [...open, ...done].map((s) => {
    const state = serviceState(s);
    const cost = s.status === "Completed" ? s.actual_cost : s.estimated_cost;
    const date = s.status === "Completed" ? s.completed_on : s.due_date;
    const action = s.status === "Completed" ? "" : `<button type="button" class="ghost-button" data-complete="${esc(s.id)}">Mark completed</button>`;
    return `<tr><td>${esc(fmtDate(date))}</td><td>${esc(s.asset_name)} <small>(${esc(s.asset_tag)})</small></td><td>${esc(s.type)}</td><td>${esc(s.vendor || "-")}</td><td>${cost ? esc(money.format(cost)) : "-"}</td><td>${esc(s.meter || "-")}</td><td><span class="status ${state.cls}">${state.label}</span></td><td>${action}</td></tr>`;
  }).join("");
}

async function saveService(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $('[form="service-form"]');
  if (button.disabled) return;
  const asset = findAsset(form.elements.asset.value);
  const cost = parseMoney(form.elements.cost.value);
  if (!asset) return say("#service-message", "Select the asset to service.", true);
  if (!form.elements.date.value) return say("#service-message", "Enter the service due date.", true);
  if (!Number.isFinite(cost) || cost < 0) return say("#service-message", "Enter a valid cost.", true);
  button.disabled = true;
  try {
    await addDoc(collection(db, "asset_servicing"), {
      asset_tag: asset.tag,
      asset_name: asset.name,
      type: form.elements.type.value,
      due_date: form.elements.date.value,
      vendor: form.elements.vendor.value.trim() || null,
      estimated_cost: cost,
      meter: form.elements.meter.value.trim() || null,
      notes: form.elements.notes.value.trim() || null,
      status: "Scheduled",
      created_by: auth.currentUser?.uid || null,
      created_at: serverTimestamp(),
    });
    form.reset();
    fillAssetSelects();
    say("#service-message", "Service scheduled.");
    await loadServices();
  } catch (error) {
    say("#service-message", errorText(error), true);
  } finally {
    button.disabled = false;
  }
}

function setupCompleteDialog() {
  const dialog = $("#complete-dialog");
  const form = $("#complete-form");
  $("#services-body").addEventListener("click", (event) => {
    const button = event.target.closest("[data-complete]");
    if (!button) return;
    completing = services.find((s) => s.id === button.dataset.complete);
    form.reset();
    form.elements.completed.value = new Date().toISOString().slice(0, 10);
    form.elements.cost.value = completing?.estimated_cost ? completing.estimated_cost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
    say("#complete-message", "");
    dialog.showModal();
  });
  $("#complete-cancel").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!completing) return;
    const cost = parseMoney(form.elements.cost.value);
    if (!Number.isFinite(cost) || cost < 0) return say("#complete-message", "Enter a valid cost.", true);
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await updateDoc(doc(db, "asset_servicing", completing.id), { status: "Completed", completed_on: form.elements.completed.value, actual_cost: cost, completed_by: auth.currentUser?.uid || null, updated_at: serverTimestamp() });
      if (form.elements.next.value) {
        const { id, status, completed_on, actual_cost, completed_by, updated_at, created_at, ...rest } = completing;
        await addDoc(collection(db, "asset_servicing"), { ...rest, due_date: form.elements.next.value, status: "Scheduled", created_by: auth.currentUser?.uid || null, created_at: serverTimestamp() });
      }
      dialog.close();
      await loadServices();
    } catch (error) {
      say("#complete-message", errorText(error), true);
    } finally {
      submit.disabled = false;
    }
  });
}

export async function initRepairs() {
  if (!$("#repair-form")) return;
  setupDocRows();
  $("#repair-form").addEventListener("submit", saveRepair);
  $("#service-form").addEventListener("submit", saveService);
  $("#repairs-body").addEventListener("click", downloadDocument);
  $("#refresh-repairs").addEventListener("click", loadRepairs);
  $("#refresh-services").addEventListener("click", loadServices);
  $("#refresh-assets")?.addEventListener("click", loadAssetsForPickers);
  ["#tab-repairs", "#tab-maintenance"].forEach((id) => $(id)?.addEventListener("click", loadAssetsForPickers));
  setupCompleteDialog();
  await loadAssetsForPickers();
  loadRepairs();
  loadServices();
}

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp";
function addDocRow() {
  const rows = $("#doc-rows");
  if (!rows) return;
  const row = document.createElement("div");
  row.className = "doc-row";
  row.innerHTML = `<select aria-label="Document type"><option value="invoice">Invoice</option><option value="receipt">Receipt</option><option value="other">Other</option></select><input type="file" accept="${ACCEPT}" /><button type="button" class="doc-remove" title="Remove" aria-label="Remove document">&times;</button>`;
  row.querySelector(".doc-remove").addEventListener("click", () => { row.remove(); if (!rows.children.length) addDocRow(); });
  rows.append(row);
}
function resetDocRows() {
  const rows = $("#doc-rows");
  if (rows) rows.innerHTML = "";
  addDocRow();
}
function setupDocRows() {
  resetDocRows();
  $("#add-doc")?.addEventListener("click", () => { if ($("#doc-rows").children.length < 6) addDocRow(); });
}