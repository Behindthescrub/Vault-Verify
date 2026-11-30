import { daysBetweenEt } from './est-time'

// ATS pipeline: stages + derived lead heat. Framework-free (client + server).
//
// Stage is the explicit dimension the recruiter sets:
//   new → interested → submitted → interview → offered
//   (rejected / backout / archived can follow ANY stage at any time —
//    the full sequence lives in ProspectStageHistory)
//
// Heat is DERIVED from lastContactedAt — never stored, never hand-set:
//   hot   = contacted 0–7 ET-days ago  (contacted today stays hot through day 7)
//   warm  = 8–14 ET-days
//   cold  = 15+ ET-days
//   none  = never contacted

export const STAGES = [
  'new',
  'interested',
  'submitted',
  'interview',
  'offered',
  'rejected',
  'backout',
  'archived',
] as const

export type Stage = (typeof STAGES)[number]

export const STAGE_LABELS: Record<Stage, string> = {
  new: 'New',
  interested: 'Interested',
  submitted: 'Submitted',
  interview: 'Interview',
  offered: 'Offered',
  rejected: 'Rejected',
  backout: 'Backout',
  archived: 'Archived',
}

// Badge colors per stage (teal ramp + semantic reds/gray)
export const STAGE_BADGE: Record<Stage, string> = {
  new: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#475569]',
  interested: 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]',
  submitted: 'bg-[#E0F2FE] border-[#BAE0FB] text-[#075985]',
  interview: 'bg-[#EDE9FE] border-[#DDD3FB] text-[#5B21B6]',
  offered: 'bg-[#FEF3C7] border-[#FDE9A9] text-[#92400E]',
  rejected: 'bg-[#FDEEEE] border-[#F5C9CA] text-[#B4222A]',
  backout: 'bg-[#FFF1EC] border-[#F8D2BF] text-[#9A3412]',
  archived: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#94a3b8]',
}

export function isStage(v: string): v is Stage {
  return (STAGES as readonly string[]).includes(v)
}

// Stages it makes sense to advance to from the current one (for pickers).
// Terminal stages (rejected/backout/archived/offered) stay reachable from
// everywhere via the full stage menu — this list only orders the quick picks.
export const QUICK_NEXT: Record<Stage, Stage[]> = {
  new: ['interested', 'submitted'],
  interested: ['submitted'],
  submitted: ['interview', 'offered'],
  interview: ['offered'],
  offered: [],
  rejected: [],
  backout: [],
  archived: ['new'],
}

export type Heat = 'none' | 'hot' | 'warm' | 'cold'

export const HEAT_LABELS: Record<Heat, string> = {
  none: '—',
  hot: 'Hot',
  warm: 'Warm',
  cold: 'Cold',
}

export function heatFromLastContact(
  lastContactedAt: Date | string | null | undefined,
  now: Date = new Date(),
): Heat {
  if (!lastContactedAt) return 'none'
  const days = daysBetweenEt(new Date(lastContactedAt), now)
  if (days <= 7) return 'hot'
  if (days <= 14) return 'warm'
  return 'cold'
}

// Days of lead heat left (for the "going cold" nudge): 7 - daysSinceContact.
export function heatDaysLeft(lastContactedAt: Date | string, now: Date = new Date()): number {
  return 7 - daysBetweenEt(new Date(lastContactedAt), now)
}
