const CARGO_TYPES = new Set(["standard", "fragile", "hazardous", "refrigerated"]);

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculatePrice({ distanceKm, weightTons, cargoType }, tariff) {
  if (typeof distanceKm !== "number" || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    throw new RangeError("Відстань має бути додатним числом.");
  }
  if (typeof weightTons !== "number" || !Number.isFinite(weightTons) || weightTons <= 0) {
    throw new RangeError("Вага має бути додатним числом.");
  }
  if (!CARGO_TYPES.has(cargoType)) {
    throw new TypeError("Вказано невідомий тип вантажу.");
  }
  if (!tariff || tariff.cargoType !== cargoType) {
    throw new TypeError("Не знайдено тариф для вибраного типу вантажу.");
  }

  const tariffValues = [tariff.pricePerKm, tariff.pricePerTon, tariff.surchargeMultiplier, tariff.minimumCost];
  if (tariffValues.some((value) => typeof value !== "number" || !Number.isFinite(value))
    || tariff.pricePerKm < 0 || tariff.pricePerTon < 0
    || tariff.surchargeMultiplier < 1 || tariff.minimumCost < 0) {
    throw new TypeError("Тариф містить некоректні значення.");
  }

  const roundedDistance = Number(distanceKm.toFixed(2));
  const distanceCharge = roundMoney(roundedDistance * tariff.pricePerKm);
  const weightCharge = roundMoney(weightTons * tariff.pricePerTon);
  const baseCost = roundMoney(distanceCharge + weightCharge);
  const cargoSurcharge = roundMoney(baseCost * (tariff.surchargeMultiplier - 1));
  const subtotal = roundMoney(baseCost + cargoSurcharge);
  const minimumAdjustment = roundMoney(Math.max(0, tariff.minimumCost - subtotal));

  return {
    distanceKm: roundedDistance,
    distanceCharge,
    weightCharge,
    cargoSurcharge,
    subtotal,
    minimumCost: tariff.minimumCost,
    minimumAdjustment,
    total: roundMoney(Math.max(subtotal, tariff.minimumCost)),
  };
}
