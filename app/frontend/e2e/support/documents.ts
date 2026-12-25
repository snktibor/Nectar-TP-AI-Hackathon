import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const DATASETS_FOLDER = join(import.meta.dirname, '../../../backend/datasets')

/** Sample documents of every required type. The report of the mock audit cites these files. */
export const SAMPLE_DOCUMENTS = {
  masterFile: join(DATASETS_FOLDER, 'master/hig_master_file_2024.pdf'),
  localFile: join(DATASETS_FOLDER, 'local/hig_local_file_2024_faulty.pdf'),
  contracts: join(DATASETS_FOLDER, 'szerzodesek/HIG_Contracts_2024.pdf'),
  benchmarkStudy: join(DATASETS_FOLDER, 'benchmark/hig_benchmark_study_2024.pdf'),
  invoices: join(DATASETS_FOLDER, 'szamlak/HIG_Invoices_2024.pdf'),
} as const

export const ALL_SAMPLE_DOCUMENTS: readonly string[] = Object.values(SAMPLE_DOCUMENTS)

export interface UploadFile {
  readonly name: string
  readonly mimeType: string
  readonly buffer: Buffer
}

/** Content of a sample document under another name. */
export function renamedDocument(path: string, name: string): UploadFile {
  return { name, mimeType: 'application/pdf', buffer: readFileSync(path) }
}

export function filenamesOf(paths: readonly string[]): string[] {
  return paths.map((path) => basename(path))
}
