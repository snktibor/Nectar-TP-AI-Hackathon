import type {
  AgentId,
  BackendAgentRunResult,
  BackendAuditReport,
  BackendAuditStatusResponse,
  BackendBenchmarkRisk,
  BackendConsistencyError,
  BackendDocTypeScope,
  BackendEnterpriseReportPayload,
  BackendEvidenceChunk,
  BackendMissingElement,
  BackendRemediationAction,
} from '../lib/backendAudit'
import type { IngestedDocument, IngestResponse } from '../types/api'

export const AUDIT_TASK_ID = '22222222-2222-4222-8222-222222222222'
export const SESSION_ID = '11111111-1111-4111-8111-111111111111'

const DOCUMENT_TYPES = {
  'hig_master_file_2024.pdf': 'master_file',
  'hig_local_file_2024_faulty.pdf': 'local_file',
  'HIG_Contracts_2024.pdf': 'contract',
  'hig_benchmark_study_2024.pdf': 'benchmark_study',
  'HIG_Invoices_2024.pdf': 'invoice',
} as const

export const REQUIRED_FILENAMES = Object.keys(DOCUMENT_TYPES)

export function createFile(name: string, content = `content of ${name}`): File {
  return new File([content], name, { lastModified: 1 })
}

export function createDocument(overrides: Partial<IngestedDocument> = {}): IngestedDocument {
  const filename = overrides.filename ?? 'hig_master_file_2024.pdf'
  return {
    document_id: `id of ${filename}`,
    filename,
    size_bytes: 200_000,
    detected_type: DOCUMENT_TYPES[filename as keyof typeof DOCUMENT_TYPES] ?? 'other',
    confidence: 0.97,
    page_count: 13,
    chunk_count: 31,
    status: 'success',
    error: null,
    ...overrides,
  }
}

/** One valid document of every required type. */
export function createRequiredDocuments(): IngestedDocument[] {
  return REQUIRED_FILENAMES.map((filename) => createDocument({ filename }))
}

export function createIngestResponse(
  documents: readonly IngestedDocument[] = createRequiredDocuments(),
  sessionId = SESSION_ID,
): IngestResponse {
  const processed = documents.filter(({ status }) => status === 'success').length
  return {
    session_id: sessionId,
    total_files: documents.length,
    processed,
    failed: documents.length - processed,
    documents,
  }
}

export function createEvidence(overrides: Partial<BackendEvidenceChunk> = {}): BackendEvidenceChunk {
  return {
    filename: 'hig_contracts_2024.pdf',
    page: 7,
    chunk_index: 3,
    quote: 'A licencdíj mértéke 50.000.000 Ft.',
    source_kind: 'document',
    ...overrides,
  }
}

function createAttribution(
  agentId: AgentId,
  scope: BackendDocTypeScope,
  evidence: BackendEvidenceChunk[],
  legalReferences: readonly string[],
): NonNullable<BackendConsistencyError['attribution']> {
  return {
    agent_id: agentId,
    doc_type_scope: scope,
    confidence: 0.97,
    evidence_chunks: evidence,
    reasoning: 'A két összeg nem egyezik.',
    legal_references: legalReferences,
  }
}

export function createConsistencyError(
  overrides: Partial<BackendConsistencyError> = {},
): BackendConsistencyError {
  return {
    error_id: 'consistency-1',
    description: 'A licencdíjnál 5.000.000 Ft eltérés van a szerződés és a Local File között.',
    severity: 'critical',
    locations: [
      { filename: 'hig_contracts_2024.pdf', line_numbers: null },
      { filename: 'hig_local_file_2024_faulty.pdf', line_numbers: [12] },
    ],
    evidence: 'Szerződés: 50.000.000 Ft, Local File: 45.000.000 Ft.',
    attribution: createAttribution(
      'cross_doc_consistency_agent',
      'cross_document',
      [createEvidence(), createEvidence({ filename: 'hig_local_file_2024_faulty.pdf', page: 12 })],
      ['OECD_TPG_2022.para_1.51-1.106', 'HU_VAT_Act_CXXVII_2007.section_58'],
    ),
    ...overrides,
  }
}

export function createBenchmarkRisk(
  overrides: Partial<BackendBenchmarkRisk> = {},
): BackendBenchmarkRisk {
  return {
    risk_id: 'benchmark-1',
    metric: 'berry_ratio',
    observed_value: 1.19,
    benchmark_range: [1.05, 1.1],
    severity: 'high',
    rationale: 'A Berry-ráta a tartomány felett van.',
    locations: [{ filename: 'hig_benchmark_study_2024.pdf', line_numbers: null }],
    attribution: createAttribution(
      'benchmark_agent',
      'benchmark_study',
      [createEvidence({ filename: 'hig_benchmark_study_2024.pdf', page: 7 })],
      ['45_2025_NGM.section_8(3)'],
    ),
    ...overrides,
  }
}

export function createMissingElement(
  overrides: Partial<BackendMissingElement> = {},
): BackendMissingElement {
  return {
    element_id: 'missing-1',
    description: 'Hiányzik a menedzsmentdíj hasznossági tesztje.',
    expected_in: 'hig_local_file_2024_faulty.pdf',
    required_by: '45/2025. (XII. 23.) NGM rendelet 6. § (3) bek.',
    severity: 'medium',
    attribution: createAttribution(
      'local_file_agent',
      'local_file',
      [createEvidence({ filename: 'hig_local_file_2024_faulty.pdf', page: 7 })],
      [],
    ),
    ...overrides,
  }
}

export function createAgentRun(
  overrides: Partial<BackendAgentRunResult> = {},
): BackendAgentRunResult {
  return {
    agent_id: 'local_file_agent',
    doc_type_scope: 'local_file',
    prompt_version: 'v1',
    model: 'mock',
    started_at: '2026-05-12T10:00:00Z',
    finished_at: '2026-05-12T10:00:02.500Z',
    tool_calls: 4,
    input_tokens: 1000,
    output_tokens: 200,
    cache_read_tokens: 50,
    cache_creation_tokens: 10,
    consistency_errors: [],
    benchmark_risks: [],
    missing_elements: [],
    status: 'ok',
    error: null,
    ...overrides,
  }
}

/** A report with one finding of every kind. */
export function createReport(overrides: Partial<BackendAuditReport> = {}): BackendAuditReport {
  return {
    audit_task_id: AUDIT_TASK_ID,
    session_id: SESSION_ID,
    generated_at: '2026-05-12T10:00:03Z',
    consistency_errors: [createConsistencyError()],
    benchmark_risks: [createBenchmarkRisk()],
    missing_elements: [createMissingElement()],
    overall_risk: 'critical',
    summary: 'Átfogó NAV-kockázat: KRITIKUS.',
    agent_runs: [createAgentRun(), createAgentRun({ agent_id: 'benchmark_agent' })],
    ...overrides,
  }
}

export function createAuditStatus(
  overrides: Partial<BackendAuditStatusResponse> = {},
): BackendAuditStatusResponse {
  return {
    audit_task_id: AUDIT_TASK_ID,
    session_id: SESSION_ID,
    status: 'completed',
    progress: 100,
    stage: 'done',
    started_at: '2026-05-12T10:00:00Z',
    updated_at: '2026-05-12T10:00:03Z',
    error: null,
    agent_progress: { local_file_agent: 'ok' },
    ...overrides,
  }
}

function createRemediationActions(report: BackendAuditReport): BackendRemediationAction[] {
  const findings = [
    ...report.consistency_errors.map(({ error_id: id, severity }) => ({ id, severity })),
    ...report.benchmark_risks.map(({ risk_id: id, severity }) => ({ id, severity })),
    ...report.missing_elements.map(({ element_id: id, severity }) => ({ id, severity })),
  ]
  return findings.map(({ id, severity }, index) => ({
    finding_id: id,
    finding_ref: `#${index + 1}`,
    severity,
    phase: 'immediate_30',
    title: `Cím ${index + 1}`,
    owner: 'Pénzügy + Adó',
    due_in_days: 30,
    recommendation: `Javaslat ${index + 1}: a két dokumentum összegeinek egyeztetése.`,
    source_type: 'consistency',
  }))
}

export function createEnterprisePayload(
  report: BackendAuditReport = createReport(),
): BackendEnterpriseReportPayload {
  const actions = createRemediationActions(report)
  const counts = { critical: 1, high: 1, medium: 1, low: 0 }
  return {
    audit_task_id: report.audit_task_id,
    session_id: report.session_id,
    generated_at: report.generated_at,
    overall_risk: report.overall_risk,
    findings_total: actions.length,
    severity_breakdown: counts,
    severity_type_matrix: [
      { severity: 'critical', consistency: 1, benchmark: 0, completeness: 0, total: 1 },
    ],
    severity_transaction_matrix: [
      { ...counts, transaction_type: 'Licencdíj', total: 3, dominant_issue: 'Licencdíj eltérés' },
    ],
    financial_estimate: {
      line_items: [
        { item: 'Adóbírság', legal_basis: 'Art. 215. §', amount_huf: 5_895_000, notes: null },
      ],
      estimated_tax_shortfall_huf: 11_790_000,
      default_penalty_huf: 5_895_000,
      bad_faith_penalty_huf: 23_580_000,
      delay_interest_huf: 4_598_100,
      documentation_fine_huf: 9_750_000,
      functional_adjustment_huf: 82_000_000,
      base_total_huf: 32_033_100,
      max_total_huf: 131_718_100,
    },
    remediation_plan: { immediate_30: actions, short_90: [], mid_180: [], all_actions: actions },
    source_report: report,
  }
}
