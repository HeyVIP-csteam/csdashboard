import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import {
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Copy,
  ExternalLink,
  Gauge,
  KeyRound,
  Loader2,
  Lock,
  MessagesSquare,
  Plug,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  SOURCE_KINDS,
  parseSpreadsheetId,
  spreadsheetUrl,
  type DataSource,
  type SourceKind,
  type SourceStatus,
} from "../../shared/sources";
import {
  ApiError,
  detectMode,
  sourcesClient,
  type ApiMode,
  type SetupInfo,
} from "../lib/sourcesApi";
import { fmtTimestamp } from "../lib/format";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Hint,
  inputClass,
} from "../components/ui/primitives";

const STATUS: Record<
  SourceStatus,
  {
    label: string;
    tone: "neutral" | "good" | "warn" | "bad";
    icon: React.ReactNode;
  }
> = {
  not_tested: {
    label: "Not checked",
    tone: "neutral",
    icon: <CircleDashed size={12} />,
  },
  connected: {
    label: "Connected",
    tone: "good",
    icon: <CircleCheck size={12} />,
  },
  warning: {
    label: "Check tabs",
    tone: "warn",
    icon: <TriangleAlert size={12} />,
  },
  error: { label: "Failed", tone: "bad", icon: <CircleAlert size={12} /> },
};

const THIS_YEAR = new Date().getFullYear();

const KIND_ICON: Record<SourceKind, React.ReactNode> = {
  chat_report: <MessagesSquare size={16} />,
  skill_report: <Gauge size={16} />,
  mistake_report: <ShieldAlert size={16} />,
};

type Client = ReturnType<typeof sourcesClient>;

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-good" : "bg-line-strong",
      )}
    >
      <span
        className={clsx(
          "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-4.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
  tone,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  tone?: "bad";
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        "flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-canvas disabled:opacity-40",
        tone === "bad" ? "hover:text-bad" : "hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

/** One sheet link: year on the left, the link in a wide box, Save on the right. A row without `source` adds a new link. */
function LinkRow({
  kind,
  source,
  client,
  onSaved,
  onRemoved,
  onCancel,
}: {
  kind: SourceKind;
  source?: DataSource;
  client: Client | null;
  onSaved: (s: DataSource) => void;
  onRemoved?: () => void;
  onCancel?: () => void;
}) {
  const initialLink = source ? spreadsheetUrl(source.spreadsheetId) : "";
  const [link, setLink] = useState(initialLink);
  const [year, setYear] = useState(String(source?.year ?? THIS_YEAR));
  const [busy, setBusy] = useState<
    "save" | "test" | "toggle" | "remove" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const dirty =
    !source ||
    parseSpreadsheetId(link) !== source.spreadsheetId ||
    Number(year) !== source.year;
  const st = source ? STATUS[source.status] : null;

  const test = async (id: string) => {
    if (!client) return;
    const { source: s } = await client.test(id);
    onSaved(s);
  };

  const save = async () => {
    if (!client) return;
    setBusy("save");
    setError(null);
    try {
      const input = {
        name: `INR ${SOURCE_KINDS[kind].label} ${year}`,
        kind,
        spreadsheet: link,
        year: Number(year),
        description: source?.description ?? "",
        enabled: source?.enabled ?? true,
      };
      const saved = source
        ? await client.update(source.id, input)
        : await client.create(input);
      onSaved(saved);
      await test(saved.id);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors)
        setError(Object.values(e.fieldErrors)[0] ?? e.message);
      else setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(null);
    }
  };

  const run = async (
    what: "test" | "toggle" | "remove",
    fn: () => Promise<void>,
  ) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(null);
    }
  };

  const message =
    error ??
    (source && (source.status === "error" || source.status === "warning")
      ? source.lastMessage
      : null);

  return (
    <div className="border-t border-line px-5 py-3.5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex w-40 shrink-0 items-center gap-2.5">
          {source ? (
            <>
              <span
                className={clsx(
                  "h-2.5 w-2.5 shrink-0 rounded-full",
                  source.status === "connected"
                    ? "bg-good"
                    : source.status === "error"
                      ? "bg-bad"
                      : source.status === "warning"
                        ? "bg-warn"
                        : "bg-line-strong",
                )}
              />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-ink">
                  {source.year}
                </div>
                {source.spreadsheetTitle && (
                  <a
                    href={spreadsheetUrl(source.spreadsheetId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] text-ink-3 hover:text-accent"
                    title={source.spreadsheetTitle}
                  >
                    <span className="truncate">{source.spreadsheetTitle}</span>
                    <ExternalLink size={10} className="shrink-0" />
                  </a>
                )}
              </div>
            </>
          ) : (
            <label className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-ink-3">
              Year
              <input
                type="number"
                min={2020}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className={clsx(
                  inputClass,
                  "h-9 w-20 text-[13px] font-semibold normal-case tracking-normal",
                )}
                aria-label="Year"
              />
            </label>
          )}
        </div>

        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && dirty && link && save()}
          placeholder="https://docs.google.com/spreadsheets/d/…/edit"
          spellCheck={false}
          autoComplete="off"
          aria-label={`${SOURCE_KINDS[kind].label} link`}
          className={clsx(
            inputClass,
            "h-9 min-w-0 flex-1 text-[13px]",
            error && "border-bad",
          )}
        />

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden w-28 xl:block">
            {st && !dirty && (
              <Badge tone={st.tone} icon={st.icon}>
                {st.label}
              </Badge>
            )}
          </span>
          {confirming ? (
            <>
              <span className="text-xs text-ink-2">Remove?</span>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Keep
              </Button>
              <Button
                variant="danger"
                disabled={busy !== null}
                onClick={() =>
                  source &&
                  client &&
                  run("remove", async () => {
                    await client.remove(source.id);
                    onRemoved?.();
                  })
                }
              >
                Remove
              </Button>
            </>
          ) : (
            <>
              {dirty ? (
                <Button
                  variant="primary"
                  className="w-24 justify-center"
                  onClick={save}
                  disabled={busy !== null || !link.trim() || !client}
                >
                  {busy === "save" ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Save size={14} />
                  )}{" "}
                  Save
                </Button>
              ) : (
                <Button
                  className="w-24 justify-center"
                  onClick={() => source && run("test", () => test(source.id))}
                  disabled={busy !== null || !client}
                >
                  {busy === "test" ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Plug size={14} />
                  )}{" "}
                  Test
                </Button>
              )}
              <span className="flex w-[7.5rem] items-center justify-end gap-0.5">
                {source ? (
                  <>
                    {dirty && (
                      <IconButton
                        label="Undo changes"
                        onClick={() => {
                          setLink(initialLink);
                          setYear(String(source.year));
                          setError(null);
                        }}
                      >
                        <X size={15} />
                      </IconButton>
                    )}
                    <span
                      className="mx-1 flex items-center"
                      title={
                        source.enabled ? "Included in sync" : "Sync paused"
                      }
                    >
                      <Toggle
                        checked={source.enabled}
                        onChange={(v) =>
                          client &&
                          run("toggle", async () =>
                            onSaved(await client.setEnabled(source.id, v)),
                          )
                        }
                        label={`${source.enabled ? "Pause" : "Resume"} sync`}
                        disabled={busy !== null}
                      />
                    </span>
                    <IconButton
                      label="Remove"
                      tone="bad"
                      onClick={() => setConfirming(true)}
                    >
                      <Trash2 size={15} />
                    </IconButton>
                  </>
                ) : (
                  onCancel && (
                    <IconButton label="Cancel" onClick={onCancel}>
                      <X size={15} />
                    </IconButton>
                  )
                )}
              </span>
            </>
          )}
        </div>
      </div>
      {(message || (source && source.lastTestedAt && !dirty)) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 md:pl-[10.75rem]">
          {message && (
            <span
              className={clsx(
                "text-[11px]",
                error || source?.status === "error" ? "text-bad" : "text-warn",
              )}
            >
              {message}
            </span>
          )}
          {source?.lastTestedAt && !dirty && (
            <span className="text-[11px] text-ink-3">
              Checked {fmtTimestamp(source.lastTestedAt)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function KindSection({
  kind,
  items,
  client,
  onSaved,
  onRemoved,
}: {
  kind: SourceKind;
  items: DataSource[];
  client: Client | null;
  onSaved: (s: DataSource) => void;
  onRemoved: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const showDraft = items.length === 0 || adding;
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <header className="flex items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
            {KIND_ICON[kind]}
          </span>
          <h3 className="text-[14px] font-semibold text-ink">
            {SOURCE_KINDS[kind].label}
          </h3>
          <Hint text={SOURCE_KINDS[kind].description} />
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-ink-3 sm:inline">
            {items.length} {items.length === 1 ? "sheet" : "sheets"}
          </span>
          {items.length > 0 && !adding && (
            <Button
              variant="ghost"
              onClick={() => setAdding(true)}
              disabled={!client}
            >
              <Plus size={14} /> Add year
            </Button>
          )}
        </div>
      </header>
      {items.map((s) => (
        <LinkRow
          key={s.id}
          kind={kind}
          source={s}
          client={client}
          onSaved={onSaved}
          onRemoved={() => onRemoved(s.id)}
        />
      ))}
      {showDraft && (
        <LinkRow
          key={`draft-${items.length}`}
          kind={kind}
          client={client}
          onSaved={(s) => {
            onSaved(s);
            setAdding(false);
          }}
          onCancel={items.length > 0 ? () => setAdding(false) : undefined}
        />
      )}
    </section>
  );
}

function ServiceAccountBar({
  setup,
  mode,
}: {
  setup: SetupInfo | null;
  mode: ApiMode;
}) {
  const [copied, setCopied] = useState(false);
  const email = setup?.serviceAccountEmail;
  const ready = mode === "server" && setup?.serviceAccountConfigured;
  return (
    <Card bodyClassName="flex flex-wrap items-center gap-x-4 gap-y-2 !py-3.5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <KeyRound size={15} className="text-ink-3" /> Service account
        <Hint text="Share each Google Sheet with this email as Viewer. The key is stored as the Cloudflare secret GOOGLE_SA_KEY." />
      </div>
      <Badge
        tone={ready ? "good" : "warn"}
        icon={ready ? <CircleCheck size={12} /> : <TriangleAlert size={12} />}
      >
        {ready ? "Ready" : mode === "browser" ? "Preview" : "Not configured"}
      </Badge>
      {email && (
        <div className="flex min-w-0 items-center gap-1.5 sm:ml-auto">
          <code className="min-w-0 truncate rounded-md bg-canvas px-2 py-1 text-[11px] text-ink ring-1 ring-line">
            {email}
          </code>
          <IconButton
            label={copied ? "Copied" : "Copy email"}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(email);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                /* clipboard blocked */
              }
            }}
          >
            {copied ? (
              <Check size={14} className="text-good" />
            ) : (
              <Copy size={14} />
            )}
          </IconButton>
        </div>
      )}
    </Card>
  );
}

export function DataSourcesPage() {
  const [mode, setMode] = useState<ApiMode | null>(null);
  const [setup, setSetup] = useState<SetupInfo | null>(null);
  const [list, setList] = useState<DataSource[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const client = useMemo(() => (mode ? sourcesClient(mode) : null), [mode]);

  useEffect(() => {
    detectMode().then(setMode);
  }, []);

  const refresh = useCallback(async () => {
    if (!client) return;
    try {
      const [s, items] = await Promise.all([client.setup(), client.list()]);
      setSetup(s);
      setList(items);
      setLoadError(null);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403))
        setNeedsSignIn(true);
      else
        setLoadError(
          e instanceof Error ? e.message : "Could not load data sources",
        );
    }
  }, [client]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const replace = (s: DataSource) =>
    setList((prev) =>
      prev
        ? prev.some((x) => x.id === s.id)
          ? prev.map((x) => (x.id === s.id ? s : x))
          : [...prev, s]
        : [s],
    );

  return (
    <>
      {mode === "browser" && (
        <div className="mb-4 rounded-lg border border-warn/25 bg-warn-soft px-4 py-2.5 text-xs text-warn">
          <strong className="font-semibold">Preview mode</strong> — links are
          saved in this browser only and cannot connect.
        </div>
      )}

      {needsSignIn ? (
        <Card>
          <EmptyState icon={<Lock size={22} />} title="Sign-in required" />
        </Card>
      ) : loadError ? (
        <Card>
          <EmptyState
            icon={<CircleAlert size={22} />}
            title="Could not load data sources"
          >
            {loadError}
            <div className="mt-3">
              <Button onClick={refresh}>Try again</Button>
            </div>
          </EmptyState>
        </Card>
      ) : list === null ? (
        <Card>
          <div className="flex items-center gap-2 py-6 text-xs text-ink-3">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          {(Object.keys(SOURCE_KINDS) as SourceKind[]).map((k) => (
            <KindSection
              key={k}
              kind={k}
              items={list
                .filter((s) => s.kind === k)
                .sort((a, b) => b.year - a.year)}
              client={client}
              onSaved={replace}
              onRemoved={(id) =>
                setList((prev) => (prev ?? []).filter((x) => x.id !== id))
              }
            />
          ))}
        </div>
      )}

      <div className="mt-4">
        <ServiceAccountBar setup={setup} mode={mode ?? "browser"} />
      </div>
    </>
  );
}
