export const DEFAULT_LIFE_YEARS = 5;

const round2 = (value) => Math.round(value * 100) / 100;

// Straight-line, monthly: depreciation starts in the month of purchase and runs for whole elapsed months.
export function computeDepreciation({ cost, salvage = 0, lifeYears = DEFAULT_LIFE_YEARS, purchaseDate, asOf = new Date() }) {
  const price = Number(cost);
  if (!Number.isFinite(price) || price < 0) return null;
  const residual = Math.min(Math.max(Number(salvage) || 0, 0), price);
  const life = Number(lifeYears) > 0 ? Number(lifeYears) : DEFAULT_LIFE_YEARS;
  const start = purchaseDate ? new Date(`${purchaseDate}T00:00:00`) : null;
  const totalMonths = Math.round(life * 12);
  let months = 0;
  if (start && !Number.isNaN(start.getTime()) && start <= asOf) {
    months = (asOf.getFullYear() - start.getFullYear()) * 12 + (asOf.getMonth() - start.getMonth());
    if (asOf.getDate() < start.getDate()) months -= 1;
    months = Math.min(Math.max(months, 0), totalMonths);
  }
  const monthly = (price - residual) / totalMonths;
  const accumulated = months >= totalMonths ? price - residual : round2(monthly * months);
  return { monthly: round2(monthly), months, totalMonths, accumulated, bookValue: round2(price - accumulated), salvage: residual, lifeYears: life };
}

export function withLiveBookValue(asset) {
  if (!asset.useful_life_years) return asset;
  const result = computeDepreciation({ cost: asset.purchase_cost, salvage: asset.salvage_value, lifeYears: asset.useful_life_years, purchaseDate: asset.purchase_date });
  return result ? { ...asset, accumulated_depreciation: result.accumulated, book_value: result.bookValue } : asset;
}