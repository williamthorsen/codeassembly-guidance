/** Describes the unit of a finding's metric for the queue and the report. */
import type { Metric } from './finding-schemas.ts';

/**
 * Returns `customers` or `users`, for an amount its currency and whose money it is, such as `USD from customers`, or
 * for another unit its name, such as `subscriptions`.
 */
export function describeMetricUnit(metric: Metric): string {
  if (metric.counts === 'amount') return `${metric.currency} from ${metric.of}`;
  return metric.counts === 'other' ? metric.unit : metric.counts;
}
