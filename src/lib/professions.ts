// Healthcare profession dictionary — shared by the raw-text parser and the
// natural-language candidate search, so "LPN" in pasted data and "lpn" in a
// query both resolve to the same canonical profession token. Deterministic —
// no AI involved.

export type ProfessionEntry = {
  canonical: string // display form, e.g. "LPN"
  aliases: string[] // lowercase match tokens (word-boundary)
  family?: string // broader bucket for matching, e.g. "nurse"
}

export const PROFESSIONS: ProfessionEntry[] = [
  { canonical: 'RN', aliases: ['rn', 'registered nurse', 'r.n.', 'rn-c', 'bsn', 'msn'], family: 'nurse' },
  { canonical: 'LPN', aliases: ['lpn', 'licensed practical nurse'], family: 'nurse' },
  { canonical: 'LVN', aliases: ['lvn', 'licensed vocational nurse'], family: 'nurse' },
  { canonical: 'CNA', aliases: ['cna', 'certified nursing assistant', 'nurse aide', 'na'], family: 'nurse' },
  { canonical: 'Nurse Practitioner', aliases: ['np', 'nurse practitioner', 'crnp', 'apr-n', 'aprn'], family: 'nurse' },
  { canonical: 'CRNA', aliases: ['crna', 'certified registered nurse anesthetist'], family: 'nurse' },
  { canonical: 'CNS', aliases: ['cns', 'clinical nurse specialist'], family: 'nurse' },
  { canonical: 'CNM', aliases: ['cnm', 'certified nurse midwife', 'nurse midwife'], family: 'nurse' },
  { canonical: 'Pharmacist', aliases: ['pharmacist', 'rph', 'pharmd', 'pharm d', 'pharm.d.'], family: 'pharmacy' },
  { canonical: 'Pharmacy Technician', aliases: ['pharmacy technician', 'pharmacy tech', 'cpht'], family: 'pharmacy' },
  { canonical: 'Physician Assistant', aliases: ['pa', 'pa-c', 'physician assistant', 'physician assistant certified'], family: 'provider' },
  { canonical: 'MD / DO', aliases: ['md', 'do', 'physician'], family: 'provider' },
  { canonical: 'Physical Therapist', aliases: ['pt', 'dpt', 'physical therapist'], family: 'therapy' },
  { canonical: 'PT Assistant', aliases: ['pta', 'physical therapist assistant'], family: 'therapy' },
  { canonical: 'Occupational Therapist', aliases: ['ot', 'otr', 'occupational therapist', 'cota', 'occupational therapy assistant'], family: 'therapy' },
  { canonical: 'Speech-Language Pathologist', aliases: ['slp', 'speech language pathologist', 'speech therapist', 'cfy'], family: 'therapy' },
  { canonical: 'Respiratory Therapist', aliases: ['rt', 'rrt', 'crt', 'respiratory therapist'], family: 'respiratory' },
  { canonical: 'Surgical Technologist', aliases: ['cst', 'surgical technologist', 'surgical tech', 'scrub tech', 'cvor'], family: 'surgical' },
  { canonical: 'Radiology Technologist', aliases: ['rad tech', 'radiology tech', 'radiologic technologist', 'arrt', 'x-ray tech', 'xray tech'], family: 'imaging' },
  { canonical: 'CT Technologist', aliases: ['ct tech', 'ctt'], family: 'imaging' },
  { canonical: 'MRI Technologist', aliases: ['mri tech'], family: 'imaging' },
  { canonical: 'Ultrasound Tech', aliases: ['sonographer', 'ultrasound tech', 'rdms'], family: 'imaging' },
  { canonical: 'Cath Lab Tech', aliases: ['cath lab tech', 'rcis'], family: 'imaging' },
  { canonical: 'Medical Technologist', aliases: ['mlt', 'mt', 'medical technologist', 'medical laboratory technician', 'medical lab tech'], family: 'lab' },
  { canonical: 'Phlebotomist', aliases: ['phlebotomist'], family: 'lab' },
  { canonical: 'Dialysis Technician', aliases: ['dialysis technician', 'dialysis tech', 'cht', 'hemodialysis technician', 'dialysis rn'], family: 'dialysis' },
  { canonical: 'Medical Assistant', aliases: ['ma', 'cma', 'medical assistant'], family: 'clinical-support' },
  { canonical: 'Paramedic', aliases: ['paramedic', 'emt', 'emt-p', 'aemt'], family: 'emergency' },
  { canonical: 'Behavioral Health Tech', aliases: ['mht', 'mental health technician', 'behavioral health technician', 'bht'], family: 'behavioral' },
  { canonical: 'Social Worker', aliases: ['lmsw', 'lcsw', 'social worker', 'sw'], family: 'behavioral' },
  { canonical: 'Case Manager', aliases: ['case manager', 'ccm'], family: 'behavioral' },
  { canonical: 'Home Health Aide', aliases: ['hha', 'chha', 'home health aide', 'home health assistant'], family: 'aide' },
  { canonical: 'Sterile Processing Tech', aliases: ['sterile processing technician', 'sterile processing tech', 'crcst'], family: 'surgical' },
]

const BY_ALIAS: Map<string, ProfessionEntry> = (() => {
  const m = new Map<string, ProfessionEntry>()
  for (const p of PROFESSIONS) {
    for (const a of p.aliases) m.set(a, p)
  }
  return m
})()

// Find the first profession mentioned in free text (leftmost wins).
// Longest alias wins at the same position ("licensed practical nurse" > "nurse").
export function findProfession(text: string): { entry: ProfessionEntry; index: number } | null {
  const lower = text.toLowerCase()
  let best: { entry: ProfessionEntry; index: number } | null = null
  for (const [alias, entry] of BY_ALIAS) {
    if (alias.length < 2) continue
    let from = 0
    for (;;) {
      const idx = lower.indexOf(alias, from)
      if (idx === -1) break
      const before = idx === 0 ? ' ' : lower[idx - 1]
      const after = idx + alias.length >= lower.length ? ' ' : lower[idx + alias.length]
      if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) {
        from = idx + 1
        continue // inside a word — not a match
      }
      if (
        !best ||
        idx < best.index ||
        (idx === best.index && alias.length > (best.entry.aliases.find((a) => lower.startsWith(a, idx))?.length ?? 0))
      ) {
        best = { entry, index: idx }
      }
      break
    }
  }
  return best
}

// Match a candidate row's text (interest, job titles, specialty, notes) against
// a profession — canonical, aliases, or family all count.
export function professionMatches(entry: ProfessionEntry, ...fields: (string | null | undefined)[]): boolean {
  const hay = fields.filter(Boolean).join(' ').toLowerCase()
  if (!hay) return false
  const tokens = [entry.canonical, ...entry.aliases, ...(entry.family ? [entry.family] : [])]
  return tokens.some((t) => {
    if (t.length < 2) return false
    const idx = hay.indexOf(t)
    if (idx === -1) return false
    const before = idx === 0 ? ' ' : hay[idx - 1]
    const after = idx + t.length >= hay.length ? ' ' : hay[idx + t.length]
    return !/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)
  })
}
