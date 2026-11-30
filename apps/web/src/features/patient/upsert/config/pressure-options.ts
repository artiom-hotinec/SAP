import { MAX_PRESSURE, MIN_PRESSURE } from '../model/form-values';

/** 4.0 - 20.0 cmH2O in 0.5 steps (the API accepts 4-20). */
export const PRESSURE_OPTIONS = Array.from(
  { length: (MAX_PRESSURE - MIN_PRESSURE) * 2 + 1 },
  (_, i) => {
    const value = MIN_PRESSURE + i / 2;

    return { value: String(value), label: `${value.toFixed(1)} cm H2O` };
  },
);
