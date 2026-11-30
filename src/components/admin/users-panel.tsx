'use client'

// Admin console → Users & auth: all accounts with live online status
// (online now / last online), the manual kill switch (force logout) and
// saved calculator runs across the platform.
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/client-api'
import type { AdminUserRow, AdminCalculationRow } from '@/lib/types'
import { Calculator, Loader2, LogOut, ShieldCheck, Users } from 'lucide-react'

type Props = { version: number }

function sinceLabel(iso: string | null): string {
  if (!iso) return 'never'
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 60_000) return 'just now'
  if (ms < 60 * 60_000) return `${Math.floor(ms / 60_000)} min ago`
  if (ms < 24 * 60 * 60_000) return `${Math.floor(ms / (60 * 60_000))}h ago`
  const d = new Date(iso)
  return d.toLocaleDateString()
}

export function UsersPanel({ version }: Props) {
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [calcs, setCalcs] = useState<AdminCalculationRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [killed, setKilled] = useState('')

  useEffect(() => {
    Promise.all([
      api<{ users: AdminUserRow[] }>('/api/admin/users'),
      api<{ calculations: AdminCalculationRow[] }>('/api/admin/calculations'),
    ])
      .then(([u, c]) => { setUsers(u.users); setCalcs(c.calculations) })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false))
  }, [version])

  async function forceLogout(u: AdminUserRow) {
    if (!confirm(`Force ${u.email} to log out on every device right now? Their idle sessions die too.`)) return
    try {
      await api('/api/admin/users/force-logout', { method: 'POST', body: JSON.stringify({ userId: u.id }) })
      setKilled(u.email)
      setTimeout(() => setKilled(''), 3000)
      const d = await api<{ users: AdminUserRow[] }>('/api/admin/users')
      setUsers(d.users)
    } catch { /* non-fatal */ }
  }

  if (loading) {
    return <div className="py-16 flex justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
  }
  if (error) {
    return (
      <div className="text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">
        {error}
      </div>
    )
  }

  const onlineCount = users.filter((u) => u.online).length

  return (
    <div className="space-y-5">
      {killed && (
        <div className="text-[13px] font-semibold text-[#2E9E5B] bg-[#E9F5EC] border-l-[3px] border-[#34A853] rounded-md px-3.5 py-2.5">
          {killed} has been logged out everywhere.
        </div>
      )}

      {/* Accounts */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] px-6 sm:px-7 py-5">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.6px] text-[#334155] mb-3.5 flex items-center gap-2">
          <Users className="w-4 h-4 text-[#1F7A44]" /> Accounts ({users.length})
          <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-bold text-[#2E7D4F] bg-[#DFF2E3] border border-[#BFE3CE] px-2.5 py-1 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e] animate-pulse" />
            {onlineCount} online now
          </span>
        </h2>
        <div className="rounded-2xl border border-[#eef1f6] divide-y divide-[#eef1f6] overflow-hidden">
          {users.map((u) => (
            <div key={u.id} className="px-4 py-3 flex items-center gap-3 flex-wrap hover:bg-[#f8fafc] transition-colors">
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-bold text-[#0f172a] truncate">{u.email}</div>
                <div className="text-[11.5px] text-[#94a3b8]">
                  {u.role === 'superadmin' ? 'platform admin' : u.company || 'no company'}
                  {' · '}{u.checklistCount} checklists · {u.prospectCount} candidates · {u.calculationCount} saved runs
                  {' · joined '}{new Date(u.createdAt).toLocaleDateString()}
                </div>
              </div>
              {u.role === 'superadmin' && (
                <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-1 rounded-full bg-[#0A2B23] text-white">
                  admin
                </span>
              )}
              <span
                title={u.online
                  ? 'Authenticated activity within the last 5 minutes'
                  : u.lastSeenAt ? `Last online: ${new Date(u.lastSeenAt).toLocaleString()}` : 'Never signed in'}
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                  u.online
                    ? 'bg-[#DFF2E3] border-[#BFE3CE] text-[#2E7D4F]'
                    : 'bg-[#f1f5f9] border-[#e2e8f0] text-[#94a3b8]'
                }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${u.online ? 'bg-[#22c55e] animate-pulse' : 'bg-[#cbd5e1]'}`} />
                {u.online
                  ? 'Online now'
                  : `Last online ${sinceLabel(u.lastSeenAt)}`}
              </span>
              {u.role !== 'superadmin' && u.activeSessions > 0 && (
                <Button variant="ghost" size="sm" title={`Kill switch — log ${u.email} out everywhere now`}
                  onClick={() => forceLogout(u)}
                  className="h-8 px-2.5 text-[11.5px] font-bold gap-1.5 text-[#E5484D] hover:bg-[#FDEEEE] hover:text-[#C13A3E]">
                  <LogOut className="w-3.5 h-3.5" /> Log out
                </Button>
              )}
            </div>
          ))}
        </div>
        <p className="text-[11.5px] text-[#94a3b8] mt-3 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          &ldquo;Online now&rdquo; = authenticated activity in the last 5 minutes. Idle accounts are logged out
          automatically by the session kill switch (see Keys &amp; access) — or instantly with the Log out button.
        </p>
      </div>

      {/* Saved calculator runs */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] px-6 sm:px-7 py-5">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.6px] text-[#334155] mb-3.5 flex items-center gap-2">
          <Calculator className="w-4 h-4 text-[#1F7A44]" /> Saved calculator runs ({calcs.length})
        </h2>
        {calcs.length === 0 ? (
          <div className="text-[13px] text-[#94a3b8] py-4 text-center">No saved bill-to-pay runs yet.</div>
        ) : (
          <div className="rounded-2xl border border-[#eef1f6] max-h-72 overflow-y-auto divide-y divide-[#eef1f6]">
            {calcs.map((c) => (
              <div key={c.id} className="px-4 py-2.5 flex items-center gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[#334155] truncate">{c.name}</div>
                  <div className="text-[11.5px] text-[#94a3b8] truncate">
                    {c.ownerEmail} · {new Date(c.createdAt).toLocaleString()}
                  </div>
                </div>
                {c.billRate != null && (
                  <span className="text-[12.5px] font-bold tabular-nums text-[#1F7A44]">
                    ${c.billRate.toFixed(2)}/hr
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
