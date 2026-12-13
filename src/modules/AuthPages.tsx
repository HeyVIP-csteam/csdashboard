import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { PASSWORD_MIN } from '../../shared/auth'
import { ApiError, api, post } from '../lib/api'
import { useSession } from '../state/session'
import { inputClass } from '../components/ui/primitives'

function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-navy-900 px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2">
          <img src={`${import.meta.env.BASE_URL}heyvip-logo.webp`} alt="HeyVIP" className="h-10 w-auto" />
          <span className="h-5 w-px bg-white/20" aria-hidden />
          <span className="text-[14px] font-semibold tracking-wide text-white">Dashboard</span>
        </div>
        <div className="rounded-2xl bg-surface p-6 shadow-pop">
          <h1 className="text-[17px] font-semibold text-ink">{title}</h1>
          {subtitle && <p className="mt-1 text-[13px] text-ink-3">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
      </div>
    </div>
  )
}

function TextField({
  label,
  value,
  onChange,
  type = 'text',
  error,
  autoComplete,
  autoFocus,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  error?: string
  autoComplete?: string
  autoFocus?: boolean
}) {
  const [show, setShow] = useState(false)
  const isPw = type === 'password'
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      <span className="relative block">
        <input
          className={clsx(inputClass, 'h-10', error && 'border-bad', isPw && 'pr-10')}
          type={isPw && show ? 'text' : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          spellCheck={false}
        />
        {isPw && (
          <button
            type="button"
            onClick={() => setShow(!show)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
            aria-label={show ? 'Hide password' : 'Show password'}
          >
            {show ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        )}
      </span>
      {error && <span className="mt-1 block text-[11px] text-bad">{error}</span>}
    </label>
  )
}

function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent text-[13px] font-semibold text-white shadow-sm hover:bg-accent-strong disabled:opacity-60"
    >
      {busy && <Loader2 size={15} className="animate-spin" />}
      {children}
    </button>
  )
}

function FormError({ message }: { message: string | null }) {
  return message ? <p className="rounded-lg bg-bad-soft px-3 py-2 text-xs text-bad">{message}</p> : null
}

const PW_HINT = `At least ${PASSWORD_MIN} characters, with letters and numbers.`

/** First run: create the first Owner with the server's setup code. */
export function SetupPage() {
  const { refresh } = useSession()
  const [f, setF] = useState({ code: '', name: '', email: '', password: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setErrors({})
    try {
      await post('/api/auth/setup', f)
      await refresh()
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setErrors(err.fieldErrors)
      else setError(err instanceof Error ? err.message : 'Setup failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Create the Owner account" subtitle="First-time setup. This page closes once the account exists.">
      <form onSubmit={submit} className="space-y-4">
        <TextField label="Setup code" value={f.code} onChange={set('code')} error={errors.code} autoComplete="off" autoFocus />
        <TextField label="Your name" value={f.name} onChange={set('name')} error={errors.name} autoComplete="name" />
        <TextField label="Email" type="email" value={f.email} onChange={set('email')} error={errors.email} autoComplete="email" />
        <div>
          <TextField label="Password" type="password" value={f.password} onChange={set('password')} error={errors.password} autoComplete="new-password" />
          {!errors.password && <span className="mt-1 block text-[11px] text-ink-3">{PW_HINT}</span>}
        </div>
        <FormError message={error} />
        <SubmitButton busy={busy}>Create account</SubmitButton>
      </form>
    </AuthLayout>
  )
}

export function LoginPage() {
  const { refresh, signedOutReason } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [owners, setOwners] = useState<string[] | null>(null)
  const openForgot = () => {
    setForgot(!forgot)
    if (owners === null)
      api<{ owners: string[] }>('/api/auth/owners')
        .then((r) => setOwners(r.owners))
        .catch(() => setOwners([]))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await post('/api/auth/login', { email, password })
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Sign in">
      <form onSubmit={submit} className="space-y-4">
        {signedOutReason && (
          <div role="status" className="rounded-lg border border-warn/30 bg-warn-soft px-3.5 py-2.5 text-[12px] text-warn">
            {signedOutReason}
          </div>
        )}
        <TextField label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" autoFocus />
        <TextField label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        <div className="-mt-1 text-right">
          <button type="button" onClick={openForgot} aria-expanded={forgot} className="text-[12px] font-medium text-accent hover:underline">
            Forgot password?
          </button>
        </div>
        {forgot && (
          <div role="note" className="rounded-lg border border-line bg-canvas px-3.5 py-3 text-[12px] leading-relaxed text-ink-2">
            <p className="font-semibold text-ink">Reset your password</p>
            {owners && owners.length > 0 && (
              <p className="mt-1.5">
                Contact {owners.length === 1 ? 'the Owner' : 'an Owner'}:{' '}
                <span className="font-semibold text-ink">{owners.length > 1 ? `${owners.slice(0, -1).join(', ')} or ${owners[owners.length - 1]}` : owners[0]}</span>
              </p>
            )}
            <ol className="mt-1.5 list-decimal space-y-1 pl-4">
              <li>Ask {owners && owners.length ? 'them' : 'an Owner of this dashboard'} to open User Management.</li>
              <li>They click the key button next to your name and send you the reset link.</li>
              <li>Open the link and choose a new password. It works once and expires in 7 days.</li>
            </ol>
          </div>
        )}
        <FormError message={error} />
        <SubmitButton busy={busy}>Sign in</SubmitButton>
      </form>
    </AuthLayout>
  )
}

/** Opened from a one-time setup link: set a password and sign in. */
export function InvitePage() {
  const { token = '' } = useParams()
  const { refresh } = useSession()
  const navigate = useNavigate()
  const [info, setInfo] = useState<{ email: string; name: string; isReset: boolean } | null>(null)
  const [invalid, setInvalid] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ email: string; name: string; isReset: boolean }>(`/api/auth/invite/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch((e) => setInvalid(e instanceof Error ? e.message : 'This link is not valid.'))
  }, [token])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== confirm) {
      setErrors({ confirm: 'Passwords do not match' })
      return
    }
    setBusy(true)
    setErrors({})
    try {
      await post(`/api/auth/invite/${encodeURIComponent(token)}`, { password })
      await refresh()
      navigate('/', { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) setErrors(err.fieldErrors)
      else setInvalid(err instanceof Error ? err.message : 'Could not set the password')
    } finally {
      setBusy(false)
    }
  }

  if (invalid)
    return (
      <AuthLayout title="Link not valid">
        <p className="text-[13px] text-ink-2">{invalid}</p>
      </AuthLayout>
    )
  if (!info)
    return (
      <AuthLayout title="Checking link…">
        <Loader2 size={18} className="animate-spin text-ink-3" />
      </AuthLayout>
    )
  return (
    <AuthLayout title={info.isReset ? 'Set a new password' : `Welcome, ${info.name}`} subtitle={info.email}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <TextField label="Password" type="password" value={password} onChange={setPassword} error={errors.password} autoComplete="new-password" autoFocus />
          {!errors.password && <span className="mt-1 block text-[11px] text-ink-3">{PW_HINT}</span>}
        </div>
        <TextField label="Confirm password" type="password" value={confirm} onChange={setConfirm} error={errors.confirm} autoComplete="new-password" />
        <SubmitButton busy={busy}>{info.isReset ? 'Save password' : 'Activate account'}</SubmitButton>
      </form>
    </AuthLayout>
  )
}

export function LoadingScreen() {
  return (
    <div className="flex min-h-full items-center justify-center bg-navy-900">
      <Loader2 size={22} className="animate-spin text-white/60" />
    </div>
  )
}
