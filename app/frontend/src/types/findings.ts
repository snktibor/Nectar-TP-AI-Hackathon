import type {
  BackendBenchmarkRisk,
  BackendConsistencyError,
  BackendMissingElement,
} from '../lib/backendAudit'

/** A finding of any list of the audit report, tagged with the list it came from. */
export type AnyFinding =
  | { readonly kind: 'consistency'; readonly finding: BackendConsistencyError }
  | { readonly kind: 'benchmark'; readonly finding: BackendBenchmarkRisk }
  | { readonly kind: 'missing'; readonly finding: BackendMissingElement }
