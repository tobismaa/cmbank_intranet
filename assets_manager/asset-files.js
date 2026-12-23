import { sharedApp } from "../shared-app-session.js?v=20261016-idle-logout";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-functions.js";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 6;
const TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp";
const LABELS = { photo: "Photo", receipt: "Receipt", invoice: "Invoice", other: "Other" };
const docsApi = () => httpsCallable(getFunctions(sharedApp), "assetDocs", { timeout: 120000 });
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}

function addRow(rows) {
  const row = document.createElement("div");
  row.className = "doc-row";
  row.innerHTML = `<select aria-label="Document type"><option value="photo">Asset photo</option><option value="receipt">Receipt</option><option value="invoice">Invoice</option><option value="other">Other</option></select><input type="file" accept="${ACCEPT}" /><button type="button" class="doc-remove" title="Remove" aria-label="Remove document">&times;</button>`;
  row.querySelector(".doc-remove").addEventListener("click", () => { row.remove(); if (!rows.children.length) addRow(rows); });
  rows.append(row);
}

export function resetAssetFiles() {
  const rows = document.querySelector("#asset-doc-rows");
  if (!rows) return;
  rows.innerHTML = "";
  addRow(rows);
}

export function setupAssetFiles() {
  const rows = document.querySelector("#asset-doc-rows");
  if (!rows) return;
  resetAssetFiles();
  document.querySelector("#add-asset-doc")?.addEventListener("click", () => { if (rows.children.length < MAX_FILES) addRow(rows); });
}

export function pickedAssetFiles() {
  const picks = [];
  for (const row of document.querySelectorAll("#asset-doc-rows .doc-row")) {
    const file = row.querySelector("input[type=file]").files[0];
    if (file) picks.push({ kind: row.querySelector("select").value, file });
  }
  if (picks.length > MAX_FILES) throw new Error(`Attach at most ${MAX_FILES} documents.`);
  for (const { file } of picks) {
    if (!TYPES.includes(file.type)) throw new Error(`${file.name} is not a PDF, PNG, JPG or WebP file.`);
    if (file.size > MAX_BYTES) throw new Error(`${file.name} is larger than 10 MB.`);
  }
  return picks;
}

export async function uploadAssetFiles(picks, onProgress) {
  const documents = [];
  for (const [index, { kind, file }] of picks.entries()) {
    onProgress?.(`Uploading ${LABELS[kind].toLowerCase()} (${index + 1} of ${picks.length})...`);
    const result = await docsApi()({ action: "upload", kind, name: file.name, mimeType: file.type, base64: await readBase64(file) });
    documents.push(result.data);
  }
  return documents;
}

export function fileChips(asset) {
  return (asset.documents || []).map((d, i) => `<button type="button" class="doc-chip" data-asset-tag="${esc(asset.tag)}" data-doc="${i}" title="Download ${esc(d.name)}">${esc(LABELS[d.kind] || d.kind)}</button>`).join("") || "-";
}

export async function downloadAssetFile(file) {
  const result = await docsApi()({ action: "download", fileId: file.fileId, path: file.path, bucketId: file.bucketId });
  const bytes = Uint8Array.from(atob(result.data.base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }));
  const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}