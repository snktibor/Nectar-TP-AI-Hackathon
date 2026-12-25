import { Document, Font, Page, Text, View } from '@react-pdf/renderer'
import {
  formatHuf,
  SEVERITIES,
  severityLabel,
  type BackendEnterpriseReportPayload,
  type BackendRemediationAction,
  type BackendRiskSeverity,
} from '../../lib/backendAudit'
import { documentTypeLabel } from '../../lib/documentDisplay'
import {
  buildPrintableFindings,
  formatDateHu,
  isMockAudit,
  type PrintableFinding,
} from '../../lib/enterpriseReport'
import type { IngestedDocument } from '../../types/api'
import { BulletList, KpiGrid, Note, Section, Table, type SectionPages } from './ReportPrimitives'
import { REPORT_FONT, styles } from './reportStyles'

Font.register({
  family: REPORT_FONT,
  fonts: [
    { src: '/fonts/Roboto-Regular.ttf', fontWeight: 400 },
    { src: '/fonts/Roboto-Bold.ttf', fontWeight: 700 },
  ],
})

const LONGEST_WHOLE_WORD = 32

// The built-in hyphenation is English. Here only words that may be wider than a column are split.
Font.registerHyphenationCallback((word) =>
  word.length <= LONGEST_WHOLE_WORD ? [word] : (word.match(/.{1,16}/gu) ?? [word]),
)

const SEVERITY_PILL_COLORS: Readonly<Record<BackendRiskSeverity, string>> = {
  critical: '#b91c1c',
  high: '#d97706',
  medium: '#b45309',
  low: '#15803d',
}
const CRITICAL_COLOR = '#b91c1c'
const HIGH_COLOR = '#b45309'
const MONEY_COLOR = '#0f766e'

const TITLES = {
  contents: '00 · Tartalomjegyzék',
  summary: '01 · Vezetői összefoglaló',
  scope: '02 · Audit hatókör és módszertan',
  agents: '02 · Ügynök futások és telemetry',
  risks: '03 · Kockázati áttekintés és hőtérkép',
  exposure: '04 · Pénzügyi kitettség és NAV-becslés',
  findings: '05 · Részletes megállapítások',
  remediation: '06 · Remediációs ütemterv',
  legal: '07 · Jogi hivatkozások jegyzéke',
  oecd: '07 · OECD Transfer Pricing Guidelines',
  disclaimer: '08 · Módszertani disclaimer',
}

function FindingCard({ finding }: Readonly<{ finding: PrintableFinding }>): JSX.Element {
  const { ref, severity, typeLabel, title, description, sources, snippet } = finding
  return (
    <View style={styles.findingCard}>
      <View style={styles.findingHeader}>
        <Text style={styles.findingTitle}>Megállapítás {ref}</Text>
        <Text style={[styles.severityPill, { backgroundColor: SEVERITY_PILL_COLORS[severity] }]}>
          {severityLabel(severity)}
        </Text>
      </View>
      <View style={styles.pillRow}>
        <Text style={styles.typePill}>{typeLabel}</Text>
        <Text style={styles.typePill}>{title}</Text>
      </View>
      <Text style={styles.paragraph}>{description}</Text>
      <Text style={styles.label}>Forráshivatkozások</Text>
      <BulletList items={sources.length > 0 ? sources : ['Nincs explicit forráslistázás.']} />
      <Text style={styles.label}>Forrás snippet</Text>
      <Text style={styles.snippet}>{snippet}</Text>
      <Text style={styles.label}>Jogi alap</Text>
      <BulletList items={finding.legalBasis} />
      <Text style={styles.label}>Javasolt lépés</Text>
      <Text style={styles.paragraph}>{finding.recommendation}</Text>
    </View>
  )
}

function RemediationPhase({
  title,
  actions,
}: Readonly<{ title: string; actions: readonly BackendRemediationAction[] }>): JSX.Element {
  return (
    <View>
      <Text style={styles.subTitle}>{title}</Text>
      <Table
        header={['Finding', 'Felelős', 'Javasolt lépés', 'Határidő']}
        weights={[0.8, 1.4, 4, 1]}
        rows={actions.map((action) => [
          action.finding_ref,
          action.owner,
          action.recommendation,
          `${action.due_in_days} nap`,
        ])}
      />
    </View>
  )
}

export interface EnterpriseReportPdfDocumentProps {
  readonly payload: BackendEnterpriseReportPayload
  /** The audited documents. */
  readonly documents: readonly IngestedDocument[]
}

export default function EnterpriseReportPdfDocument({
  payload,
  documents,
}: EnterpriseReportPdfDocumentProps): JSX.Element {
  const {
    source_report: report,
    severity_breakdown: severityCounts,
    financial_estimate: exposure,
    remediation_plan: plan,
  } = payload
  const findings = buildPrintableFindings(payload)
  const isMock = isMockAudit(report)
  const sectionPages: SectionPages = new Map()
  const contentsRow = (title: string, label = title): [string, () => string] => [
    label,
    () => String(sectionPages.get(title) ?? ''),
  ]

  return (
    <Document
      title={`Nectar TP Enterprise Report ${payload.session_id.slice(0, 8)}`}
      author="NECTAR TP - Kerek Barackok"
      subject="Transfer pricing compliance report"
      keywords="transfer pricing, NAV, audit, tax, NECTAR TP"
    >
      <Page size="A4" style={[styles.page, styles.coverPage]}>
        <View style={styles.accentLine} />
        <Text style={styles.eyebrow}>PwC Magyarország - Adótanácsadás | Bizalmas</Text>
        <Text style={styles.coverTitle}>Transzferár{`\n`}Megfelelőségi{`\n`}Jelentés</Text>
        <Text style={styles.coverSubtitle}>
          Kereszt-dokumentum konzisztencia, teljesség és benchmark-ellenőrzés a magyar
          transzferár dokumentációs szabályok és a NAV auditgyakorlat figyelembevételével.
        </Text>
        <KpiGrid
          items={[
            { label: 'Generálva', value: formatDateHu(payload.generated_at) },
            { label: 'Megállapítások', value: String(payload.findings_total) },
            { label: 'Vizsgált források', value: String(documents.length) },
            {
              label: 'NAV kockázat',
              value: severityLabel(payload.overall_risk).toUpperCase(),
              color: payload.overall_risk === 'critical' ? CRITICAL_COLOR : undefined,
            },
          ]}
        />
        <Note>
          Session {payload.session_id.slice(0, 8)} · Audit task {payload.audit_task_id.slice(0, 8)}{' '}
          · Big4-szintű vezetői riport{' '}
          {isMock ? 'mock/PoC audit adatokból' : 'AI-ügynökök audit adataiból'}.
        </Note>
        <View style={styles.coverFooter}>
          <Text>NECTAR TP v2.0 · Multi-ügynökös TP Auditor</Text>
          <Text>Kerek Barackok · PwC Hungary AI Hackathon 2026</Text>
        </View>
      </Page>

      <Section title={TITLES.contents} sectionPages={sectionPages}>
        <Table
          header={['Fejezet', 'Oldal']}
          weights={[4, 1]}
          rows={[
            contentsRow(TITLES.summary),
            contentsRow(TITLES.scope),
            contentsRow(TITLES.agents),
            contentsRow(TITLES.risks),
            contentsRow(TITLES.exposure),
            findings.length > 0
              ? contentsRow(TITLES.findings, `${TITLES.findings} (#1-#${findings.length})`)
              : [`${TITLES.findings} (nincs)`, '-'],
            contentsRow(TITLES.remediation),
            contentsRow(TITLES.legal),
            contentsRow(TITLES.disclaimer),
          ]}
        />
        <Text style={styles.paragraph}>
          A teljes dokumentum dinamikusan épül az audit findingekből. A jelen{' '}
          {isMock && 'mock '}futás {findings.length} részletes finding-oldalt és teljes remediációs
          tervet tartalmaz.
        </Text>
      </Section>

      <Section title={TITLES.summary} sectionPages={sectionPages}>
        <KpiGrid
          items={[
            { label: 'Kritikus', value: String(severityCounts.critical), color: CRITICAL_COLOR },
            { label: 'Magas', value: String(severityCounts.high), color: HIGH_COLOR },
            { label: 'Közepes', value: String(severityCounts.medium) },
            {
              label: 'Max. NAV kitettség',
              value: formatHuf(exposure.max_total_huf),
              color: MONEY_COLOR,
            },
          ]}
        />
        <Text style={styles.paragraph}>{report.summary}</Text>
        <Table
          header={['Tétel', 'Darab']}
          weights={[4, 1]}
          rows={[
            ['Összes konzisztencia finding', String(report.consistency_errors.length)],
            ['Összes benchmark kockázat', String(report.benchmark_risks.length)],
            ['Összes teljességi hiány', String(report.missing_elements.length)],
          ]}
        />
      </Section>

      <Section title={TITLES.scope} sectionPages={sectionPages}>
        <Text style={styles.paragraph}>
          A vizsgálat hatóköre a feltöltött transzferár dokumentációs csomag: Master File, Local
          File, benchmark tanulmány, vállalatközi szerződések és számlák. A rendszer célzottan
          kereszt-dokumentumos inkonzisztenciára, dokumentációs hiányosságokra és benchmark
          eltérésre optimalizált.
        </Text>
        <Text style={styles.paragraph}>
          A pipeline szabályalapú ingest és klasszifikáció után ügynökökkel elemzi a dokumentumokat.
          Minden megállapítás attribúcióval, forráshivatkozással és severity szinttel kerül a
          riportba.
        </Text>
        <Table
          header={['Vizsgált dokumentum / forrás', 'Típus']}
          weights={[4, 2]}
          rows={documents.map((document) => [
            document.filename,
            documentTypeLabel(document.detected_type),
          ])}
        />
        <Note>
          A módszertan a 45/2025 NGM (korábbi adóévekre a 32/2017 NGM), Tao. tv. 18. §, Art. 215. §
          és OECD TPG irányelvek szerinti compliance fókuszt követi. A findingek evidence-hoz
          kötött, reprodukálható megállapítások.
        </Note>
      </Section>

      <Section title={TITLES.agents} sectionPages={sectionPages}>
        <Table
          header={['Ügynök', 'Scope', 'Státusz', 'Tool call', 'Token']}
          weights={[2.3, 1.6, 1, 1, 1.2]}
          rows={report.agent_runs.map((run) => [
            run.agent_id,
            run.doc_type_scope,
            run.status,
            String(run.tool_calls),
            String(
              run.input_tokens +
                run.output_tokens +
                run.cache_read_tokens +
                run.cache_creation_tokens,
            ),
          ])}
        />
        <Text style={styles.paragraph}>
          A rendszer részleges futási hiba esetén is auditálható: minden ügynök külön telemetry sort
          kap, így a döntéshozó látja, mely részeredmények támasztják alá a végső kockázati képet.
        </Text>
      </Section>

      <Section title={TITLES.risks} sectionPages={sectionPages}>
        <Text style={styles.subTitle}>Súlyosság × Típus mátrix</Text>
        <Table
          header={['Súlyosság', 'Konzisztencia', 'Benchmark', 'Teljesség', 'Összes']}
          weights={[1.4, 1.3, 1.3, 1.3, 1]}
          rows={payload.severity_type_matrix.map((row) => [
            severityLabel(row.severity),
            String(row.consistency),
            String(row.benchmark),
            String(row.completeness),
            String(row.total),
          ])}
        />
        <Text style={styles.subTitle}>Súlyosság × Ügylettípus mátrix</Text>
        <Table
          header={['Ügylettípus', 'Krit.', 'Magas', 'Köz.', 'Al.', 'Össz.', 'Domináns probléma']}
          weights={[1.7, 0.6, 0.7, 0.6, 0.6, 0.7, 2.6]}
          rows={payload.severity_transaction_matrix.map((row) => [
            row.transaction_type,
            ...SEVERITIES.map((severity) => String(row[severity])),
            String(row.total),
            row.dominant_issue,
          ])}
        />
      </Section>

      <Section title={TITLES.exposure} sectionPages={sectionPages}>
        <Text style={styles.paragraph}>
          Az értékek indikativ proxy számítások: céljuk a kockázati sorrend és vezetői döntés
          támogatása, nem a könyvelési pontosságú adóhiány megállapítása.
        </Text>
        <Table
          header={['Tétel', 'Jogalap', 'Összeg', 'Megjegyzés']}
          weights={[2.4, 1.5, 1.2, 2.4]}
          rows={exposure.line_items.map((item) => [
            item.item,
            item.legal_basis ?? '-',
            formatHuf(item.amount_huf),
            item.notes ?? '-',
          ])}
        />
        <KpiGrid
          items={[
            { label: 'Alapeset', value: formatHuf(exposure.base_total_huf), color: MONEY_COLOR },
            { label: 'Worst-case', value: formatHuf(exposure.max_total_huf), color: CRITICAL_COLOR },
            { label: 'Adóhiány', value: formatHuf(exposure.estimated_tax_shortfall_huf) },
            { label: 'Mulasztási bírság', value: formatHuf(exposure.documentation_fine_huf) },
          ]}
        />
      </Section>

      {findings.map((finding) => (
        <Section key={finding.id} title={TITLES.findings} sectionPages={sectionPages}>
          <FindingCard finding={finding} />
        </Section>
      ))}

      <Section title={TITLES.remediation} sectionPages={sectionPages}>
        <RemediationPhase title="Azonnali (0-30 nap)" actions={plan.immediate_30} />
        <RemediationPhase title="Rövid távú (31-90 nap)" actions={plan.short_90} />
        <RemediationPhase title="Középtávú (91-180 nap)" actions={plan.mid_180} />
      </Section>

      <Section title={TITLES.legal} sectionPages={sectionPages}>
        <Text style={styles.subTitle}>Magyar jogszabályok</Text>
        <Table
          header={['Jogforrás', 'Tárgy', 'Relevancia']}
          weights={[2.1, 2.2, 2.3]}
          rows={[
            // The tax years are set by 45/2025 NGM 15. §.
            [
              '45/2025. (XII. 23.) NGM rendelet',
              'TP nyilvántartás és adatszolgáltatás',
              '2026-tól kezdődő adóévek, választható a 2025-ös helyi dokumentumokra',
            ],
            [
              '32/2017. (X. 18.) NGM rendelet',
              'TP nyilvántartási kötelezettség',
              '2026 előtt kezdődött adóévek',
            ],
            [
              '45/2025 NGM 6. § (3) f)',
              'FAR elemzés kötelező tartalma',
              'Funkcionális ellentmondások, 2026-tól kezdődő adóévek',
            ],
            ['Tao. tv. 18. § (1)', 'Szokásos piaci ár', 'Adóalap-korrekció kockázat'],
            ['Tao. tv. 18. § (5)', 'Árat alátámasztó tények rögzítése', 'Kereszt-dokumentum konzisztencia'],
            ['Tao. tv. 18. § (9), (12)', 'IQR / medián igazítás', 'Benchmark tartományellenőrzés'],
            ['Art. 215. §', 'Adóbírság', 'Worst-case NAV forgatókönyv'],
            ['Art. 230. §', 'Mulasztási bírság', 'Dokumentációs hiányok'],
          ]}
        />
        <Text style={styles.paragraph}>
          A jogi megfelelőség validálása során célszerű a pontos hatályos szövegeket visszaellenőrizni,
          különös tekintettel a vizsgált adóévre, az évközi módosításokra és a társaság tényállására.
        </Text>
      </Section>

      <Section title={TITLES.oecd} sectionPages={sectionPages}>
        <Table
          header={['OECD TPG szakasz', 'Tartalom', 'Tipikus finding kapcsolat']}
          weights={[1.6, 2.5, 2.5]}
          rows={[
            ['1.42-1.50', 'Szerződéses feltételek vs tényleges magatartás', 'Management fee és szerződéses eltérés'],
            ['1.51-1.106', 'Funkcionális elemzés (FAR)', 'Profil-ellentmondás'],
            ['2.1-2.18', 'Módszerválasztás alapelvei', 'Cost-plus vs TNMM konfliktus'],
            ['3.55-3.66', 'Interkvartilis tartomány', 'Benchmark tartományon kívüliség'],
            ['6.34-6.58', 'DEMPE keretrendszer', 'IP licencdíj alátámasztás'],
            ['7.6-7.18', 'Benefit test / shareholder activity', 'Menedzsmentszolgáltatás levonhatóság'],
          ]}
        />
        <Text style={styles.paragraph}>
          A normatív háttér célja, hogy minden findinghez auditálható jogi és módszertani kontextus
          társuljon.
        </Text>
      </Section>

      <Section title={TITLES.disclaimer} sectionPages={sectionPages}>
        <Text style={styles.paragraph}>
          Ez a jelentés automatizált, AI-vezérelt audit kimenet. Nem minősül önálló adótanácsadói
          szakvéleménynek, és nem helyettesíti a felelős adótanácsadó vagy jogi szakértő
          ellenőrzését.
        </Text>
        <Text style={styles.paragraph}>
          A pénzügyi kitettség számítások modellezett proxy értékek. A tényleges
          NAV-megállapításokat befolyásolja a teljes tényállás, a társaság együttműködése és az
          ellenőrzés során feltárt bizonyítékok köre.
        </Text>
        <Text style={styles.subTitle}>Ajánlott következő lépések</Text>
        <BulletList
          items={[
            'A findingek validálása felelős adótanácsadói review-val.',
            'A remediációs terv vezetői jóváhagyása és owner-kijelölés.',
            'A benchmark és FAR alapú kritikus tételek 30 napon belüli újraszámolása.',
            'Az önellenőrzési és APA lehetőségek üzleti mérlegelése.',
          ]}
        />
        <Note>
          Bizalmas - adózási és transzferár érzékeny információkat tartalmaz. A dokumentum kizárólag
          belső döntéstámogatási célra használható.
        </Note>
      </Section>
    </Document>
  )
}
