/** Describes the unit of a finding's metric for the queue and the report. */
import type { Metric } from './schemas.ts';

/** Returns `customers` or `users`, or for an amount its currency and whose money it is, such as `USD from customers`. */
export function describeMetricUnit(metric: Metric): string {
  return metric.counts === 'amount' ? `${metric.currency} from ${metric.of}` : metric.counts;
}
