/**
 * Ride-hailing fare model for the booking assistant (AI Mode "book an auto to …").
 *
 * EDIT HERE. Ola and Rapido publish no live-price API, so every number shown in
 * the app is an ESTIMATE from these rates, never a live price. The final price is
 * the one the booking app shows.
 *
 * VERIFY before relying on them: rates are approximate Pune figures from the
 * providers' in-app fare breakdowns (Dec 2026). Update them when you check again.
 *
 * Per class: fare = max(minFare, baseFare + perKm × km + perMin × min) + bookingFee,
 * shown as a range: fare × rangeLow … fare × rangeHigh (demand pricing, route variance).
 */

export type RideProvider = 'uber' | 'ola' | 'rapido';
export type RideClass = 'auto' | 'bike' | 'cab';

export interface ClassRates {
  baseFare: number;
  perKm: number;
  perMin: number;
  minFare: number;
  bookingFee: number;
}

export interface ProviderConfig {
  name: string;
  /** Rates per class; a class left out isn't offered by that provider. */
  rates: Partial<Record<RideClass, ClassRates>>;
  /**
   * Typical wait for a pickup in Pune, minutes (an assumption, not live). Used to
   * rank "fastest": the ride itself takes the same time with every provider.
   */
  typicalPickupMin: Partial<Record<RideClass, number>>;
}

export const rideFareConfig: {
  /** Range around the estimate (demand pricing, route variance). */
  rangeLow: number;
  rangeHigh: number;
  providers: Record<RideProvider, ProviderConfig>;
} = {
  rangeLow: 0.9,
  rangeHigh: 1.2,
  providers: {
    uber: {
      name: 'Uber',
      rates: {
        auto: { baseFare: 30, perKm: 16, perMin: 0.5, minFare: 35, bookingFee: 2 },
        bike: { baseFare: 20, perKm: 7, perMin: 1, minFare: 30, bookingFee: 2 },
        cab: { baseFare: 55, perKm: 13, perMin: 1.5, minFare: 110, bookingFee: 5 },
      },
      typicalPickupMin: { auto: 5, bike: 4, cab: 6 },
    },
    ola: {
      name: 'Ola',
      rates: {
        auto: { baseFare: 30, perKm: 15, perMin: 0.5, minFare: 35, bookingFee: 3 },
        bike: { baseFare: 18, perKm: 7, perMin: 1, minFare: 28, bookingFee: 2 },
        cab: { baseFare: 50, perKm: 13.5, perMin: 1.25, minFare: 105, bookingFee: 5 },
      },
      typicalPickupMin: { auto: 6, bike: 5, cab: 7 },
    },
    rapido: {
      name: 'Rapido',
      rates: {
        auto: { baseFare: 25, perKm: 14.5, perMin: 0.5, minFare: 30, bookingFee: 2 },
        bike: { baseFare: 15, perKm: 6, perMin: 1, minFare: 25, bookingFee: 1 },
        cab: { baseFare: 50, perKm: 12.5, perMin: 1.25, minFare: 100, bookingFee: 4 },
      },
      typicalPickupMin: { auto: 4, bike: 3, cab: 7 },
    },
  },
};
