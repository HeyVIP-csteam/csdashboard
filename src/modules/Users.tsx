import { useCallback, useEffect, useState } from 'react'
import clsx from 'clsx'
import { Check, Copy, KeyRound, Link2, Loader2, Minus, Plus, Trash2, UserX, UserCheck } from 'lucide-react'
import type { PublicUser } from '../../shared/auth'
import { PERMISSIONS, ROLE_LABELS, ROLE_PERMISSIONS, type Permission } from '../../shared/permissions'
import type { Role } from '../../shared/types'
import { ApiError, api, post } from '../lib/api'
import { fmtTimestamp } from '../lib/format'
import { useSession } from '../state/session'
import { Badge, Button, Card, EmptyState, Field, PageHeader, inputClass } from '../components/ui/primitives'
import { Modal } from '../components/ui/Modal'

const ROLES: Role[] = ['owner', 'admin']

function PermissionMatrix() {
  return (
    <Card title="Role permissions">
      <div className="overflow-x-auto rounded-lg border border-line-strong">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-canvas text-[11px] uppercase tracking-wide text-ink-2">
              <th className="border-b-2 border-line-strong px-3 py-2.5 text-center font-semibold">Permission</th>
              {ROLES.map((r) => (
                <th key={r} className="border-b-2 border-l border-line-strong border-l-line px-3 py-2.5 text-center font-semibold">
                  {ROLE_LABELS[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(PERMISSIONS) as Permission[]).map((p) => (
              <tr key={p} className="border-t border-line">
                <td className="px-3 py-2.5 text-ink">{PERMISSIONS[p]}</td>
                {ROLES.map((r) => (
                  <td key={r} className="border-l border-line px-3 py-2.5 text-center">
                    {ROLE_PERMISSIONS[r].has(p) ? <Check size={15} className="inline text-good" aria-label="Allowed" /> : <Minus size={15} className="inline text-ink-3" aria-label="Not allowed" />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Shows a one-time setup link with a copy button. */
function LinkBox({ path, title, onClose }: { path: string; title: string; onClose: () => void }) {
  const url = `${window.location.origin}${path}`
  const [copied, setCopied] = useState(false)
  return (
    <Modal title={title} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <p className="text-[13px] text-ink-2">Send this link to the person. It works once and expires in 7 days.</p>
      <div className="mt-3 flex items-center gap-2">
        <input readOnly value={url} className={clsx(inputClass, 'font-mono text-[12px]')} onFocus={(e) => e.target.select()} aria-label="Setup link" />
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url)
              setCopied(true)
            } catch {
              /* clipboard blocked: the field is selectable */
            }
          }}
        >
          {copied ? <Check size={14} className="text-good" /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </Modal>
  )
}

function AddUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: (u: PublicUser, linkPath: string) => void }) {
  const [f, setF] = useState<{ name: string; email: string; role: Role }>({ name: '', email: '', role: 'admin' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setErrors({})
    setError(null)
    try {
      const r = await post<{ user: PublicUser; linkPath: string }>('/api/users', f)
      onCreated(r.user, r.linkPath)
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) setErrors(e.fieldErrors)
      else setError(e instanceof Error ? e.message : 'Could not add the user')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Add user"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add & create link
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Field label="Name">
          <input className={clsx(inputClass, errors.name && 'border-bad')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" />
          {errors.name && <span className="mt-1 block text-[11px] text-bad">{errors.name}</span>}
        </Field>
        <Field label="Email">
          <input className={clsx(inputClass, errors.email && 'border-bad')} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="off" />
          {errors.email && <span className="mt-1 block text-[11px] text-bad">{errors.email}</span>}
        </Field>
        <Field label="Role">
          <select className={inputClass} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-ink-3">{f.role === 'owner' ? 'Full control, including users and settings.' : 'Everything except managing users and settings.'}</span>
        </Field>
        {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-xs text-bad">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

const STATUS_BADGE: Record<PublicUser['status'], { tone: 'good' | 'warn' | 'neutral'; label: string }> = {
  active: { tone: 'good', label: 'Active' },
  invited: { tone: 'warn', label: 'Invited' },
  disabled: { tone: 'neutral', label: 'Disabled' },
}

export function UsersPage() {
  const { mode } = useSession()
  const [list, setList] = useState<PublicUser[] | null>(null)
  const [me, setMe] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [link, setLink] = useState<{ path: string; title: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ users: PublicUser[]; me: string }>('/api/users')
      setList(r.users)
      setMe(r.me)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load users')
    }
  }, [])

  useEffect(() => {
    if (mode === 'signedIn') load()
  }, [mode, load])

  const act = async (id: string, fn: () => Promise<void>) => {
    setBusy(id)
    setNotice(null)
    try {
      await fn()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Action failed')
    } finally {
      setBusy(null)
    }
  }
  const replace = (u: PublicUser) => setList((prev) => (prev ?? []).map((x) => (x.id === u.id ? u : x)))

  if (mode === 'preview')
    return (
      <>
        <div className="mb-4">
          <Badge tone="accent">Users can be managed on the deployed dashboard</Badge>
        </div>
        <PermissionMatrix />
      </>
    )

  return (
    <>
      <PageHeader
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus size={14} /> Add user
          </Button>
        }
      />

      {notice && (
        <div role="status" className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-bad-soft px-4 py-2.5 text-xs text-bad">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      <Card title="Users">
        {error ? (
          <EmptyState title="Could not load users">{error}</EmptyState>
        ) : list === null ? (
          <div className="flex items-center gap-2 py-8 text-xs text-ink-3">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line-strong">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-canvas text-[11px] uppercase tracking-wide text-ink-2">
                  {['Name', 'Email', 'Role', 'Status', 'Last sign-in', ''].map((h, i) => (
                    <th key={i} className="border-b-2 border-r border-b-line-strong border-r-line px-3 py-2.5 text-center font-semibold last:border-r-0">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((u) => {
                  const st = STATUS_BADGE[u.status]
                  const isMe = u.id === me
                  return (
                    <tr key={u.id} className="border-b border-line-strong/70 last:border-0 even:bg-canvas/40">
                      <td className="border-r border-line px-3 py-2.5 font-semibold text-ink">
                        {u.name} {isMe && <span className="ml-1 text-[11px] font-normal text-ink-3">(you)</span>}
                      </td>
                      <td className="border-r border-line px-3 py-2.5 text-ink-2">{u.email}</td>
                      <td className="border-r border-line px-3 py-2">
                        <select
                          className={clsx(inputClass, 'h-8 w-28 py-0')}
                          value={u.role}
                          disabled={busy === u.id}
                          aria-label={`Role for ${u.name}`}
                          onChange={(e) => act(u.id, async () => replace((await api<{ user: PublicUser }>(`/api/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ role: e.target.value }) })).user))}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="border-r border-line px-3 py-2.5">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="border-r border-line px-3 py-2.5 text-ink-2">{u.lastLoginAt ? fmtTimestamp(u.lastLoginAt) : '—'}</td>
                      <td className="px-3 py-2">
                        {confirmDelete === u.id ? (
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-xs text-ink-2">Remove?</span>
                            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
                              Keep
                            </Button>
                            <Button
                              variant="danger"
                              disabled={busy === u.id}
                              onClick={() =>
                                act(u.id, async () => {
                                  await api(`/api/users/${u.id}`, { method: 'DELETE' })
                                  setList((prev) => (prev ?? []).filter((x) => x.id !== u.id))
                                  setConfirmDelete(null)
                                })
                              }
                            >
                              Remove
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            {u.status !== 'disabled' && (
                              <Button
                                variant="ghost"
                                title={u.status === 'invited' ? 'New setup link' : 'Password reset link'}
                                aria-label={u.status === 'invited' ? `New setup link for ${u.name}` : `Password reset link for ${u.name}`}
                                disabled={busy === u.id}
                                onClick={() =>
                                  act(u.id, async () => {
                                    const r = await post<{ linkPath: string }>(`/api/users/${u.id}/link`)
                                    setLink({ path: r.linkPath, title: u.status === 'invited' ? `Setup link for ${u.name}` : `Password reset link for ${u.name}` })
                                  })
                                }
                              >
                                {u.status === 'invited' ? <Link2 size={14} /> : <KeyRound size={14} />}
                              </Button>
                            )}
                            {!isMe && (
                              <Button
                                variant="ghost"
                                title={u.status === 'disabled' ? 'Enable' : 'Disable'}
                                aria-label={`${u.status === 'disabled' ? 'Enable' : 'Disable'} ${u.name}`}
                                disabled={busy === u.id}
                                onClick={() => act(u.id, async () => replace((await api<{ user: PublicUser }>(`/api/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ disabled: u.status !== 'disabled' }) })).user))}
                              >
                                {u.status === 'disabled' ? <UserCheck size={14} /> : <UserX size={14} />}
                              </Button>
                            )}
                            {!isMe && (
                              <Button variant="ghost" title="Remove" aria-label={`Remove ${u.name}`} onClick={() => setConfirmDelete(u.id)}>
                                <Trash2 size={14} />
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-4">
        <PermissionMatrix />
      </div>

      {adding && (
        <AddUserModal
          onClose={() => setAdding(false)}
          onCreated={(u, path) => {
            setList((prev) => [...(prev ?? []), u])
            setAdding(false)
            setLink({ path, title: `Setup link for ${u.name}` })
          }}
        />
      )}
      {link && <LinkBox path={link.path} title={link.title} onClose={() => setLink(null)} />}
    </>
  )
}
