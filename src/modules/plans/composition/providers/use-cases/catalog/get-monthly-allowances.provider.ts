import type { FactoryProvider } from '@nestjs/common';

import { GetMonthlyAllowances } from '../../../../application/use-cases/queries/catalog/get-monthly-allowances/get-monthly-allowances.use-case.js';

/** Provides the monthly allowances of the published plan catalog. */
export const getMonthlyAllowancesProvider: FactoryProvider<GetMonthlyAllowances> = {
  provide: GetMonthlyAllowances,
  useFactory: (): GetMonthlyAllowances => new GetMonthlyAllowances(),
};
