export function parseMoney(value) {
  const text = String(value ?? "").replace(/,/g, "").trim();
  return text ? Number(text) : 0;
}

export function setupMoneyInputs() {
  document.querySelectorAll(".money-input").forEach((input) => {
    input.addEventListener("input", () => {
      const cleaned = input.value.replace(/[^\d.]/g, "");
      const [whole, ...rest] = cleaned.split(".");
      const decimals = rest.join("").slice(0, 2);
      const grouped = whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      input.value = cleaned.includes(".") ? `${grouped || "0"}.${decimals}` : grouped;
    });
    input.addEventListener("blur", () => {
      if (!input.value) return;
      input.value = parseMoney(input.value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    });
  });
}
async function loadCategories(selected) {
  const select = document.querySelector("#category-select");
  if (!select) return;
  let names = [];
  try { names = await listCategories(); } catch (error) { setMessage(friendlyError(error), true); }
  const current = selected || select.value;
  select.replaceChildren(new Option(names.length ? "Select a category" : "No categories yet - add one", ""), ...names.map(name => new Option(name, name)));
  if (current && names.includes(current)) select.value = current;
}
