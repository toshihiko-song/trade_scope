import { Bell, Check, Loader2, Mail, MessageCircle, Monitor, Moon, Palette, Send, ShieldCheck, Sun, Wallet, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { testNotifier } from '@/features/alerts/api'
import { usePreferences, useSystemInfo, useUpdatePreferences } from '@/features/settings/api'
import { useWorkspace } from '@/features/workspace/store'
import type { Channel, Preferences } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Badge, Field, Input, Switch } from '@/shared/ui/input'
import { Dialog, DialogContent, DialogFooter } from '@/shared/ui/overlays'

type Section = 'markets' | 'notifications' | 'appearance' | 'trading'

const SECTIONS: { id: Section; label: string; icon: typeof Bell }[] = [
  { id: 'markets', label: 'Markets', icon: Wallet },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'trading', label: 'Trading', icon: ShieldCheck },
]

export function SettingsDialog() {
  const open = useWorkspace((s) => s.settingsOpen)
  const setOpen = useWorkspace((s) => s.setSettingsOpen)
  const { data: prefs } = usePreferences()
  const update = useUpdatePreferences()
  const [draft, setDraft] = useState<Preferences | null>(null)
  const [section, setSection] = useState<Section>('markets')

  useEffect(() => {
    if (open && prefs) setDraft(prefs)
  }, [open, prefs])

  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d))
  const dirty = draft && prefs ? JSON.stringify(draft) !== JSON.stringify(prefs) : false

  const saveAll = async () => {
    if (!draft) return
    try {
      await update.mutateAsync(draft)
      toast.success('Settings saved')
    } catch (e) {
      toast.error('Could not save settings', { description: (e as Error).message })
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent title="Settings" description="Data sources, notification channels and appearance." className="sm:w-[min(780px,calc(100vw-2rem))]">
        <div className="flex min-h-0 flex-col sm:min-h-[440px] sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="no-scrollbar flex shrink-0 gap-0.5 overflow-x-auto border-b border-border p-2 sm:w-44 sm:flex-col sm:space-y-0.5 sm:border-r sm:border-b-0"
          >
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => setSection(s.id)}
                aria-pressed={section === s.id}
                className={cn(
                  'relative flex shrink-0 items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] whitespace-nowrap transition-colors duration-150 sm:w-full',
                  section === s.id ? 'text-foreground' : 'text-muted hover:text-foreground',
                )}
              >
                {section === s.id && (
                  <motion.span
                    layoutId="settings-nav"
                    className="absolute inset-0 rounded-sm border border-border bg-surface-2"
                    transition={{ type: 'spring', stiffness: 520, damping: 40 }}
                  />
                )}
                <s.icon className="relative size-4" />
                <span className="relative">{s.label}</span>
              </button>
            ))}
          </nav>
          <div className="min-w-0 flex-1 p-4 sm:p-6">
            {!draft ? (
              <Loader2 className="size-5 animate-spin text-muted" />
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={section}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-5"
                >
                  {section === 'markets' && <MarketsSection draft={draft} set={set} />}
                  {section === 'notifications' && <NotificationsSection draft={draft} set={set} dirty={dirty} />}
                  {section === 'appearance' && <AppearanceSection />}
                  {section === 'trading' && <TradingSection />}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </div>
        <DialogFooter>
          <span className="mr-auto hidden text-[12px] text-subtle sm:block">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
          <Button variant="primary" onClick={() => void saveAll()} disabled={!dirty || update.isPending}>
            {update.isPending ? <Loader2 className="animate-spin" /> : <Check />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type SectionProps = { draft: Preferences; set: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void }

function MarketsSection({ draft, set }: SectionProps) {
  const { data: system } = useSystemInfo()
  const [filter, setFilter] = useState('')
  const all = system?.supportedExchanges ?? []
  const shown = all.filter((e) => e.includes(filter.toLowerCase())).slice(0, 60)
  const toggle = (id: string) =>
    set('cryptoExchanges', draft.cryptoExchanges.includes(id) ? draft.cryptoExchanges.filter((x) => x !== id) : [...draft.cryptoExchanges, id])

  return (
    <>
      <SectionTitle title="Crypto exchanges" hint="Public CCXT market data, no API keys. Search uses these exchanges; you can still open any exchange with a prefix like binance:BTC/USDT." />
      <div className="flex flex-wrap gap-1.5">
        {draft.cryptoExchanges.map((id) => (
          <motion.span layout key={id} className="flex h-7 items-center gap-1 rounded-full border border-accent/40 bg-accent/10 pr-1 pl-3 text-[12px] font-medium">
            {id}
            <button onClick={() => toggle(id)} className="rounded-full p-0.5 text-muted hover:text-foreground" aria-label={`Remove ${id}`}>
              <X className="size-3" />
            </button>
          </motion.span>
        ))}
      </div>
      <Input placeholder={`Search ${all.length} exchanges…`} value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="grid max-h-44 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-3">
        {shown.map((id) => (
          <button
            key={id}
            onClick={() => toggle(id)}
            className={cn(
              'flex items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-[12px] transition-colors duration-150',
              draft.cryptoExchanges.includes(id) ? 'bg-accent/10 text-foreground' : 'text-muted hover:bg-surface-2',
            )}
          >
            {id}
            {draft.cryptoExchanges.includes(id) && <Check className="size-3 text-accent" />}
          </button>
        ))}
      </div>
      <div className="grid gap-3 rounded-md border border-border bg-surface-2/30 p-3 text-[12px] text-muted sm:grid-cols-2">
        <div>
          <div className="font-medium text-foreground">US stocks</div>
          Yahoo Finance (keyless). Prefix <span className="font-mono">US:</span>
        </div>
        <div>
          <div className="font-medium text-foreground">Philippine stocks</div>
          PSE Edge, daily bars. Prefix <span className="font-mono">PSE:</span>
        </div>
      </div>
    </>
  )
}

function NotificationsSection({ draft, set, dirty }: SectionProps & { dirty: boolean }) {
  return (
    <>
      <SectionTitle title="Notification channels" hint="Alerts always show in-app. Enable more channels here, then pick them per alert." />
      <Channel
        icon={Send}
        title="Telegram"
        description="Create a bot with @BotFather, then message it once and use your chat id."
        enabled={draft.telegramEnabled}
        onEnabled={(v) => set('telegramEnabled', v)}
        channel="telegram"
        dirty={dirty}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bot token">
            <Input type="password" value={draft.telegramBotToken} onChange={(e) => set('telegramBotToken', e.target.value)} placeholder="123456:ABC…" />
          </Field>
          <Field label="Chat id">
            <Input value={draft.telegramChatId} onChange={(e) => set('telegramChatId', e.target.value)} placeholder="e.g. 987654321" />
          </Field>
        </div>
      </Channel>
      <Channel icon={MessageCircle} title="Discord" description="Post to a channel through a webhook URL." enabled={draft.discordEnabled} onEnabled={(v) => set('discordEnabled', v)} channel="discord" dirty={dirty}>
        <Field label="Webhook URL">
          <Input type="password" value={draft.discordWebhookUrl} onChange={(e) => set('discordWebhookUrl', e.target.value)} placeholder="https://discord.com/api/webhooks/…" />
        </Field>
      </Channel>
      <Channel icon={Monitor} title="Desktop" description="Native notifications via notify-send on the machine running the backend." enabled={draft.desktopEnabled} onEnabled={(v) => set('desktopEnabled', v)} channel="desktop" dirty={dirty} />
      <Channel icon={Mail} title="Email" description="Send through any SMTP server (STARTTLS)." enabled={draft.emailEnabled} onEnabled={(v) => set('emailEnabled', v)} channel="email" dirty={dirty}>
        <div className="grid gap-3 sm:grid-cols-[1fr_100px]">
          <Field label="SMTP host">
            <Input value={draft.smtpHost} onChange={(e) => set('smtpHost', e.target.value)} placeholder="smtp.gmail.com" />
          </Field>
          <Field label="Port">
            <Input type="number" value={draft.smtpPort} onChange={(e) => set('smtpPort', Number(e.target.value))} />
          </Field>
          <Field label="Username">
            <Input value={draft.smtpUsername} onChange={(e) => set('smtpUsername', e.target.value)} />
          </Field>
          <Field label="Password">
            <Input type="password" value={draft.smtpPassword} onChange={(e) => set('smtpPassword', e.target.value)} />
          </Field>
          <Field label="From">
            <Input value={draft.emailFrom} onChange={(e) => set('emailFrom', e.target.value)} />
          </Field>
          <Field label="To">
            <Input value={draft.emailTo} onChange={(e) => set('emailTo', e.target.value)} />
          </Field>
        </div>
      </Channel>
    </>
  )
}

function Channel({
  icon: Icon,
  title,
  description,
  enabled,
  onEnabled,
  channel,
  dirty,
  children,
}: {
  icon: typeof Bell
  title: string
  description: string
  enabled: boolean
  onEnabled: (v: boolean) => void
  channel: Channel
  dirty: boolean
  children?: React.ReactNode
}) {
  const [testing, setTesting] = useState(false)
  const test = async () => {
    setTesting(true)
    try {
      const { result } = await testNotifier(channel)
      if (result === 'ok') toast.success(`${title} works`, { description: 'Test notification sent.' })
      else toast.error(`${title} test failed`, { description: result })
    } catch (e) {
      toast.error(`${title} test failed`, { description: (e as Error).message })
    } finally {
      setTesting(false)
    }
  }
  return (
    <div className={cn('rounded-md border border-border p-4 transition-colors', enabled && 'border-border-strong bg-surface-2/30')}>
      <div className="flex items-start gap-3">
        <div className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-2 transition-colors',
            enabled && 'border-accent bg-accent text-accent-foreground',
          )}>
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">{title}</div>
          <div className="text-[12px] text-muted">{description}</div>
        </div>
        {enabled && (
          <Button size="sm" variant="ghost" onClick={() => void test()} disabled={testing || dirty} title={dirty ? 'Save first' : undefined}>
            {testing ? <Loader2 className="animate-spin" /> : <Send />} Test
          </Button>
        )}
        <Switch checked={enabled} onCheckedChange={onEnabled} />
      </div>
      {/* The fields fade in; height is never animated, so the card never jitters mid-reveal. */}
      <AnimatePresence initial={false}>
        {enabled && children && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="pt-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function AppearanceSection() {
  const theme = useWorkspace((s) => s.theme)
  const toggleTheme = useWorkspace((s) => s.toggleTheme)
  return (
    <>
      <SectionTitle title="Theme" hint="Applies to the whole workspace, including charts and the script editor." />
      <div className="grid grid-cols-2 gap-3">
        {(['dark', 'light'] as const).map((t) => (
          <button
            key={t}
            onClick={() => theme !== t && toggleTheme()}
            className={cn(
              'lift group overflow-hidden rounded-md border text-left',
              theme === t ? 'border-accent' : 'border-border hover:border-border-strong',
            )}
          >
            <div className={cn('flex h-24 items-end gap-1 p-3', t === 'dark' ? 'bg-[#0a0d14]' : 'bg-[#f5f7fa]')}>
              {[40, 62, 48, 75, 58, 82, 70].map((h, i) => (
                <span key={i} className={cn('w-3 rounded-sm', i % 3 === 2 ? 'bg-down' : 'bg-up')} style={{ height: `${h}%` }} />
              ))}
            </div>
            <div className="flex items-center gap-2 px-3 py-2 text-[13px] font-medium capitalize">
              {t === 'dark' ? <Moon className="size-3.5" /> : <Sun className="size-3.5" />}
              {t}
              {theme === t && <Check className="ml-auto size-3.5 text-accent" />}
            </div>
          </button>
        ))}
      </div>
    </>
  )
}

function TradingSection() {
  const { data: system } = useSystemInfo()
  return (
    <>
      <SectionTitle title="Trading mode" hint="Order execution arrives in a later phase. Paper trading is the default and live trading is locked." />
      <div className="flex items-center gap-3 rounded-md border border-border bg-surface-2/30 p-4">
        <ShieldCheck className="size-5 text-up" />
        <div className="flex-1">
          <div className="text-[13px] font-medium">Paper trading</div>
          <div className="text-[12px] text-muted">Simulated fills only. No exchange API keys are stored or used.</div>
        </div>
        <Badge tone={system?.tradingMode === 'live' ? 'down' : 'up'} className="capitalize">{system?.tradingMode ?? 'paper'}</Badge>
      </div>
      <p className="text-[12px] text-subtle">
        Live trading stays off until <span className="font-mono">LIVE_TRADING_ENABLED=true</span> is set in the backend environment.
      </p>
    </>
  )
}

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div>
      <h3 className="text-[14px] font-semibold">{title}</h3>
      <p className="mt-1 text-[12px] text-muted">{hint}</p>
    </div>
  )
}
