/**
 * Returns the display amount per seat and per month (`BillingPrice.monthlyUnitAmountMinorUnits`
 * of `components/billing-plans.yaml`): the amount itself for a monthly price, and the yearly
 * amount divided by twelve, rounded half up to a whole minor unit, for a yearly price.
 */
export function monthlyUnitAmount(
  interval: 'month' | 'year',
  unitAmountMinorUnits: number,
): number {
  if (!Number.isSafeInteger(unitAmountMinorUnits) || unitAmountMinorUnits < 0) {
    throw new RangeError('A unit amount is a non-negative whole number of minor units.');
  }
  if (interval === 'month') return unitAmountMinorUnits;
  const whole = Math.floor(unitAmountMinorUnits / 12);
  return unitAmountMinorUnits - whole * 12 >= 6 ? whole + 1 : whole;
}
