'use client'

// Prospect links view — the "Prospect" side of the Candidates tab.
// ONE permanent link per account from day one (never revocable) plus
// optional channel-tagged links (LinkedIn / WhatsApp / Facebook / SMS /
// Email / Other) so the recruiter can see exactly where the traffic comes
// from. Funnel stats: opens → submissions → resume attached → contact
// coverage (phone / email / both).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/client-api'
import type { ProspectLinkRow, ProspectLinksOverall } from '@/lib/types'
import { fmtEtDate, relDaysEt } from '@/lib/est-time'
import {
  Check, CheckSquare, ChevronDown, Copy, Facebook, Link2, Linkedin, Loader2, Mail,
  MapPin, MessageCircle, MessageSquare, Paperclip, Phone, Plus, Zap,
} from 'lucide-react'

function OpenLocationsInline({ locations }: { locations: { country: string; opens: number }[] }) {
  if (!locations.length) return null
  return (
    <span className="inline-flex items-center gap-1 font-medium text-[#475569]">
      <MapPin className="w-3.5 h-3.5 text-[#94a3b8]" />
      {locations.map((l) => `${l.country} ${l.opens}`).join(' · ')}
    </span>
  )
}

const CHANNELS: { key: string; label: string; icon: React.ReactNode; hint: string }[] = [
  { key: 'linkedin', label: 'LinkedIn', icon: <Linkedin className="w-4 h-4" />, hint: 'Post it in LinkedIn groups / DMs' },
  { key: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle className="w-4 h-4" />, hint: 'Drop it in WhatsApp groups' },
  { key: 'facebook', label: 'Facebook', icon: <Facebook className="w-4 h-4" />, hint: 'Facebook groups & pages' },
  { key: 'sms', label: 'Text / SMS', icon: <MessageSquare className="w-4 h-4" />, hint: 'Blast it by text message' },
  { key: 'email', label: 'Email', icon: <Mail className="w-4 h-4" />, hint: 'Paste it into your email blasts' },
  { key: 'other', label: 'Other', icon: <Link2 className="w-4 h-4" />, hint: 'Indeed, flyers, QR codes…' },
]

function channelMeta(channel: string) {
  if (channel === 'primary') return { label: 'Main link', icon: <Zap className="w-4 h-4" /> }
  return CHANNELS.find((c) => c.key === channel) ?? { label: 'Link', icon: <Link2 className="w-4 h-4" />, hint: '' }
}

const SHARE_TEXT = `Hi! We're always looking for great healthcare professionals. Tell us what you're looking for — takes about a minute, no account needed:`

export function ProspectLinksView({ onChanged }: { onChanged: () => void }) {
  const [links, setLinks] = useState<ProspectLinkRow[]>([])
  const [overall, setOverall] = useState<ProspectLinksOverall | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [newChannel, setNewChannel] = useState('linkedin')
  const [newLabel, setNewLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const d = await api<{ links: ProspectLinkRow[]; overall: ProspectLinksOverall }>('/api/prospects/links')
      setLinks(d.links)
      setOverall(d.overall)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load links')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const primary = useMemo(() => links.find((l) => l.channel === 'primary') ?? null, [links])
  const extras = useMemo(() => links.filter((l) => l.channel !== 'primary'), [links])

  const shareUrl = (token: string) =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/?p=${token}`

  async function copyLink(l: ProspectLinkRow) {
    try {
      await navigator.clipboard.writeText(shareUrl(l.token))
      setCopiedId(l.id)
      setTimeout(() => setCopiedId(null), 1600)
    } catch { /* clipboard blocked */ }
  }

  async function createLink() {
    setCreating(true)
    setCreateError('')
    try {
      await api('/api/prospects/links', {
        method: 'POST',
        body: JSON.stringify({ channel: newChannel, label: newLabel.trim() || undefined }),
      })
      setAddOpen(false)
      setNewLabel('')
      await refresh()
      onChanged()
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : 'Failed to create')
    } finally {
      setCreating(false)
    }
  }

  async function toggleArchive(l: ProspectLinkRow) {
    const archiving = !l.archivedAt
    if (archiving && !confirm(`Stop the ${channelMeta(l.channel).label} link? Candidates who already submitted are kept. You can turn it back on anytime.`)) return
    try {
      await api(`/api/prospects/links/${l.id}`, { method: 'PATCH', body: JSON.stringify({ archived: archiving }) })
      await refresh()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed')
    }
  }

  const conv = primary && primary.views > 0 ? Math.round((primary.submissions / primary.views) * 100) : null

  return (
    <div>
      {error && (
        <div className="mb-4 text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{error}</div>
      )}

      {/* ===== Permanent main link ===== */}
      <div className="rounded-3xl overflow-hidden border border-[#1F7A44]/30 shadow-[0_12px_40px_rgba(15,23,42,0.08)] mb-5"
        style={{ background: 'radial-gradient(500px 180px at 100% 0%, rgba(46,158,91,0.28), transparent 65%), linear-gradient(135deg,#0A2B23 0%, #0E3B32 60%, #124F41 100%)' }}>
        <div className="px-5 sm:px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-[0.9px] text-[#A8CFB8] flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" /> Your permanent link · works from day one
              </div>
              <h2 className="text-[17px] font-extrabold text-white mt-1.5">One link · every candidate</h2>
              <p className="text-[12.5px] text-[#A8CFB8] mt-1 max-w-[520px] leading-relaxed">
                This link never expires and never changes — save it once in your templates. Every nurse who opens it
                fills a quick 60-second form (name + phone + role, everything else optional) and lands in your candidates table.
              </p>
            </div>
            {primary && (
              <div className="flex items-center gap-4 text-right shrink-0">
                <div>
                  <div className="text-[20px] font-extrabold text-white leading-none">{primary.views}</div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#A8CFB8] mt-1">opens</div>
                </div>
                <div>
                  <div className="text-[20px] font-extrabold text-white leading-none">{primary.submissions}</div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#A8CFB8] mt-1">candidates</div>
                </div>
                <div>
                  <div className="text-[20px] font-extrabold text-[#7BE3A2] leading-none">{conv != null ? `${conv}%` : '—'}</div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#A8CFB8] mt-1">convert</div>
                </div>
              </div>
            )}
          </div>

          {primary && (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1 bg-white/10 border border-white/15 rounded-xl px-3.5 py-2.5">
                  <Link2 className="w-4 h-4 shrink-0 text-[#A8CFB8]" />
                  <code className="text-[12px] font-bold text-white truncate min-w-0" data-testid="primary-share-url">{shareUrl(primary.token)}</code>
                </div>
                <Button onClick={() => copyLink(primary)}
                  className="h-11 font-bold gap-2 px-5 shrink-0"
                  style={{ background: copiedId === primary.id ? '#1E6B3C' : 'linear-gradient(180deg,#2E9E5B,#1E6B3C)', boxShadow: '0 4px 14px rgba(31,122,68,0.30)' }}>
                  {copiedId === primary.id ? <CheckSquare className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedId === primary.id ? 'Copied' : 'Copy link'}
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a href={`https://wa.me/?text=${encodeURIComponent(`${SHARE_TEXT} ${shareUrl(primary.token)}`)}`} target="_blank" rel="noreferrer"
                  className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors cursor-pointer">
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </a>
                <a href={`sms:?&body=${encodeURIComponent(`${SHARE_TEXT} ${shareUrl(primary.token)}`)}`}
                  className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors cursor-pointer">
                  <MessageSquare className="w-3.5 h-3.5" /> Text
                </a>
                <a href={`mailto:?subject=${encodeURIComponent('Tell us what you\u2019re looking for')}&body=${encodeURIComponent(`${SHARE_TEXT}\n\n${shareUrl(primary.token)}`)}`}
                  className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors cursor-pointer">
                  <Mail className="w-3.5 h-3.5" /> Email
                </a>
              </div>
              {primary.openLocations.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5" data-testid="primary-open-locations">
                  <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#A8CFB8] inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" /> Opens from
                  </span>
                  {primary.openLocations.map((loc) => (
                    <span key={loc.country} className="text-[12px] font-semibold text-white/90">
                      {loc.country} <span className="text-[#7BE3A2] font-extrabold">{loc.opens}</span>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ===== Funnel stats ===== */}
      {overall && overall.submissions > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-5">
          <FunnelStat value={overall.opens} label="opens" />
          <FunnelStat value={overall.submissions} label="filled the form" highlight />
          <FunnelStat value={overall.resumes} label="resume attached" />
          <FunnelStat value={overall.phone} label="phone present" />
          <FunnelStat value={overall.email} label="email present" />
          <FunnelStat value={overall.both} label="phone + email" />
        </div>
      )}

      {/* ===== Opens by location ===== */}
      {overall && overall.openLocations.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-5" data-testid="overall-open-locations">
          <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#94a3b8] inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" /> Opens by location
          </span>
          {overall.openLocations.map((loc) => (
            <span key={loc.country} title={loc.cities.map((c) => `${c.city} ${c.opens}`).join(' · ')}
              className="text-[11.5px] font-bold text-[#334155] bg-[#E9F5EC] border border-[#CBE8D6] rounded-lg px-2.5 py-1">
              {loc.country}
              {loc.cities.length > 0 && <span className="text-[#64748b] font-semibold"> ({loc.cities.map((c) => c.city).slice(0, 2).join(', ')})</span>}
              {' '}<span className="text-[#1E6B3C] font-extrabold">{loc.opens}</span>
            </span>
          ))}
        </div>
      )}

      {/* ===== Channel links ===== */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#eef1f6] bg-[#f8fafc]">
          <div>
            <div className="text-[13px] font-extrabold text-[#0f172a]">Channel links — see where candidates come from</div>
            <p className="text-[11.5px] text-[#64748b] mt-0.5">
              Post a different link on each channel; every candidate row shows which one they used.
            </p>
          </div>
          <Button onClick={() => setAddOpen(true)} variant="outline" size="sm"
            className="h-9 font-bold gap-1.5 border-[#9DDBB6] text-[#1E6B3C] hover:bg-[#f0faf2]">
            <Plus className="w-4 h-4" /> Add channel link
          </Button>
        </div>

        {loading ? (
          <div className="py-14 flex justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : extras.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <Link2 className="w-9 h-9 mx-auto text-[#CBE8D6] mb-2.5" />
            <div className="font-bold text-[14px] text-[#334155]">Just your main link so far</div>
            <p className="text-[12.5px] text-[#94a3b8] mt-1 max-w-md mx-auto leading-relaxed">
              Add a LinkedIn link, a WhatsApp link, a Facebook link… post each where it fits and watch which channel fills your pipeline fastest.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#eef1f6]">
            {extras.map((l) => {
              const meta = channelMeta(l.channel)
              const conv = l.views > 0 ? Math.round((l.submissions / l.views) * 100) : null
              return (
                <div key={l.id} className={`px-4 sm:px-5 py-4 ${l.archivedAt ? 'opacity-55' : ''}`}>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#E9F5EC] border border-[#CBE8D6] text-[#1E6B3C] inline-flex items-center justify-center shrink-0">
                      {meta.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[13.5px] text-[#0f172a]">{meta.label}</span>
                        {l.label && <span className="text-[12px] text-[#64748b] truncate">· {l.label}</span>}
                        {l.archivedAt && (
                          <span className="text-[10px] font-extrabold uppercase tracking-wide bg-[#f1f5f9] text-[#94a3b8] border border-[#e2e8f0] px-2 py-0.5 rounded-md">paused</span>
                        )}
                      </div>
                      <div className="text-[11.5px] text-[#94a3b8] mt-1 flex flex-wrap gap-x-3 gap-y-1">
                        <span className="font-bold text-[#475569]">{l.views} opens</span>
                        <span className="font-bold text-[#475569]">{l.submissions} candidates{conv != null ? ` · ${conv}%` : ''}</span>
                        {l.resumes > 0 && <span>{l.resumes} resume{l.resumes === 1 ? '' : 's'}</span>}
                        {l.phone > 0 && <span>{l.phone} phone</span>}
                        {l.email > 0 && <span>{l.email} email</span>}
                        {l.openLocations.length > 0 && <OpenLocationsInline locations={l.openLocations} />}
                        <span>created {fmtEtDate(l.createdAt)}</span>
                        {l.lastViewedAt && <span>last open {relDaysEt(l.lastViewedAt) ?? fmtEtDate(l.lastViewedAt)}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button variant="ghost" size="sm" className="h-9 gap-1.5" title="Copy channel link" onClick={() => copyLink(l)}>
                        {copiedId === l.id ? <Check className="w-4 h-4 text-[#1F7A44]" /> : <Copy className="w-4 h-4" />}
                      </Button>
                      <a href={`https://wa.me/?text=${encodeURIComponent(`${SHARE_TEXT} ${shareUrl(l.token)}`)}`} target="_blank" rel="noreferrer"
                        title="Share via WhatsApp"
                        className="h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-[12px] font-bold text-[#64748b] hover:bg-[#f0faf2] hover:text-[#1E6B3C] transition-colors cursor-pointer">
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>
                      <Button variant="ghost" size="sm" className="h-9 text-[12px] font-bold" onClick={() => toggleArchive(l)}>
                        {l.archivedAt ? 'Resume' : 'Pause'}
                      </Button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Channel summary strip */}
        {extras.length > 0 && (
          <div className="px-4 sm:px-5 py-3 bg-[#f8fafc] border-t border-[#eef1f6] text-[11.5px] text-[#64748b] flex items-center gap-2 flex-wrap">
            <Paperclip className="w-3.5 h-3.5 text-[#94a3b8]" />
            Best channel:{' '}
            <span className="font-extrabold text-[#1E6B3C]" data-testid="best-channel">
              {(() => {
                const best = [...extras].sort((a, b) => b.submissions - a.submissions)[0]
                return best && best.submissions > 0 ? `${channelMeta(best.channel).label} (${best.submissions})` : 'no channel submissions yet'
              })()}
            </span>
          </div>
        )}
      </div>

      {/* ===== Add channel link dialog ===== */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Plus className="w-4 h-4 text-[#1F7A44]" /> Add a channel link</DialogTitle>
            <DialogDescription>
              Pick where you&apos;ll post this one. It works exactly like your main link — candidates just get tagged as coming from this channel.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div>
              <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Channel</Label>
              <div className="grid grid-cols-2 gap-2 mt-1.5">
                {CHANNELS.map((c) => (
                  <button key={c.key} type="button" onClick={() => setNewChannel(c.key)}
                    className={`flex items-start gap-2.5 rounded-2xl border px-3 py-2.5 text-left cursor-pointer transition-colors ${
                      newChannel === c.key ? 'bg-[#f0faf2] border-[#9DDBB6]' : 'bg-white border-[#e2e8f0] hover:border-[#b8c2d4]'
                    }`}>
                    <span className={`shrink-0 mt-0.5 ${newChannel === c.key ? 'text-[#1E6B3C]' : 'text-[#64748b]'}`}>{c.icon}</span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-extrabold text-[#0f172a]">{c.label}</span>
                      <span className="block text-[11px] text-[#94a3b8] mt-0.5 leading-tight">{c.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label htmlFor="ch-label" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Label (optional)</Label>
              <Input id="ch-label" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="e.g. ICU nurses group blast"
                className="h-10 mt-1.5" maxLength={120} />
            </div>
            {createError && <div className="text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{createError}</div>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={createLink} disabled={creating} className="font-bold gap-2"
              style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Create link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function FunnelStat({ value, label, highlight }: { value: number; label: string; highlight?: boolean }) {
  return (
    <div className={`rounded-2xl border px-3.5 py-3 ${highlight ? 'bg-[#E9F5EC] border-[#CBE8D6]' : 'bg-white border-[#eef1f6]'}`}>
      <div className={`text-[19px] font-extrabold leading-none ${highlight ? 'text-[#1E6B3C]' : 'text-[#0f172a]'}`}>{value}</div>
      <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#94a3b8] mt-1.5">{label}</div>
    </div>
  )
}
