/**
 * Single shared WebSocket to the backend with automatic reconnect.
 * Subscriptions are reference counted and replayed after a reconnect.
 */
import type { Bar, Quote } from './types'

type BarListener = (bar: Bar) => void
type QuoteListener = (quotes: Quote[]) => void
type EventListener = (event: ServerEvent) => void
type StatusListener = (status: ConnectionStatus) => void

export type ConnectionStatus = 'connecting' | 'open' | 'closed'

export interface ServerEvent {
  type: string
  [key: string]: unknown
}

class Realtime {
  private ws: WebSocket | null = null
  private status: ConnectionStatus = 'closed'
  private retry = 0
  private barListeners = new Map<string, Set<BarListener>>()
  private quoteListeners = new Map<number, { symbols: Set<string>; fn: QuoteListener }>()
  private eventListeners = new Set<EventListener>()
  private statusListeners = new Set<StatusListener>()
  private nextId = 1
  private pingTimer: number | undefined
  private quoteSyncTimer: number | undefined

  connect() {
    if (this.ws && this.status !== 'closed') return
    this.setStatus('connecting')
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}/ws`)
    this.ws = ws
    ws.onopen = () => {
      this.retry = 0
      this.setStatus('open')
      for (const key of this.barListeners.keys()) {
        const [symbol, tf] = splitKey(key)
        this.send({ op: 'sub_bars', symbol, tf })
      }
      this.syncQuotes()
      window.clearInterval(this.pingTimer)
      this.pingTimer = window.setInterval(() => this.send({ op: 'ping' }), 25_000)
    }
    ws.onmessage = (e) => this.handle(JSON.parse(e.data as string) as ServerEvent)
    ws.onclose = () => {
      window.clearInterval(this.pingTimer)
      this.ws = null
      this.setStatus('closed')
      const delay = Math.min(15_000, 500 * 2 ** this.retry++)
      window.setTimeout(() => this.connect(), delay)
    }
  }

  private setStatus(status: ConnectionStatus) {
    this.status = status
    this.statusListeners.forEach((fn) => fn(status))
  }

  getStatus() {
    return this.status
  }

  onStatus(fn: StatusListener) {
    this.statusListeners.add(fn)
    return () => void this.statusListeners.delete(fn)
  }

  private send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  private handle(msg: ServerEvent) {
    if (msg.type === 'bar') {
      const key = barKey(msg.symbol as string, msg.tf as string)
      this.barListeners.get(key)?.forEach((fn) => fn(msg.bar as Bar))
      return
    }
    if (msg.type === 'quotes') {
      const quotes = msg.data as Quote[]
      for (const { symbols, fn } of this.quoteListeners.values()) {
        const mine = quotes.filter((q) => symbols.has(q.symbol))
        if (mine.length) fn(mine)
      }
      return
    }
    if (msg.type === 'pong') return
    this.eventListeners.forEach((fn) => fn(msg))
  }

  subscribeBars(symbol: string, tf: string, fn: BarListener): () => void {
    const key = barKey(symbol, tf)
    let set = this.barListeners.get(key)
    if (!set) {
      set = new Set()
      this.barListeners.set(key, set)
      this.send({ op: 'sub_bars', symbol, tf })
    }
    set.add(fn)
    return () => {
      const s = this.barListeners.get(key)
      if (!s) return
      s.delete(fn)
      if (s.size === 0) {
        this.barListeners.delete(key)
        this.send({ op: 'unsub_bars', symbol, tf })
      }
    }
  }

  subscribeQuotes(symbols: string[], fn: QuoteListener): () => void {
    const id = this.nextId++
    this.quoteListeners.set(id, { symbols: new Set(symbols), fn })
    this.scheduleQuoteSync()
    return () => {
      this.quoteListeners.delete(id)
      this.scheduleQuoteSync()
    }
  }

  private scheduleQuoteSync() {
    window.clearTimeout(this.quoteSyncTimer)
    this.quoteSyncTimer = window.setTimeout(() => this.syncQuotes(), 50)
  }

  private syncQuotes() {
    const all = new Set<string>()
    for (const { symbols } of this.quoteListeners.values()) symbols.forEach((s) => all.add(s))
    this.send({ op: 'sub_quotes', symbols: [...all] })
  }

  onEvent(fn: EventListener) {
    this.eventListeners.add(fn)
    return () => void this.eventListeners.delete(fn)
  }
}

const SEP = '\u0000'
const barKey = (symbol: string, tf: string) => `${symbol}${SEP}${tf}`
const splitKey = (key: string) => key.split(SEP) as [string, string]

export const realtime = new Realtime()
