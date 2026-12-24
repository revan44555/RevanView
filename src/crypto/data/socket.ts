/**
 * A stream connection that keeps its subscriptions: it reconnects with backoff,
 * resubscribes, and replaces a socket that has gone silent.
 */
import type { SourceState } from "./source.ts";

export interface SocketOptions {
  url: string;
  onMessage: (data: unknown) => void;
  onState: (state: SourceState) => void;
  /** Silence after which the socket is considered dead. */
  staleMs?: number;
  impl?: typeof WebSocket;
}

export class StreamSocket {
  private socket: WebSocket | null = null;
  private wanted = new Set<string>();
  private sent = new Set<string>();
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private lastMessageAt = 0;
  private id = 0;

  constructor(private readonly options: SocketOptions) {}

  set(streams: Iterable<string>): void {
    this.wanted = new Set(streams);
    if (this.wanted.size === 0) return this.stop();
    if (!this.socket && !this.retry) this.open();
    else this.sync();
  }

  stop(): void {
    if (this.retry) clearTimeout(this.retry);
    if (this.watchdog) clearInterval(this.watchdog);
    this.retry = this.watchdog = null;
    const socket = this.socket;
    this.socket = null;
    this.attempt = 0;
    socket?.close();
  }

  private open(): void {
    const Impl = this.options.impl ?? globalThis.WebSocket;
    this.options.onState(this.attempt ? "reconnecting" : "connecting");
    const socket = new Impl(this.options.url);
    this.socket = socket;
    this.sent = new Set();
    this.lastMessageAt = Date.now();
    // Events of a replaced socket are ignored.
    socket.onopen = () => {
      if (socket !== this.socket) return;
      this.attempt = 0;
      this.lastMessageAt = Date.now();
      this.sync();
      this.options.onState("connected");
    };
    socket.onmessage = (message: MessageEvent) => {
      if (socket !== this.socket) return;
      this.lastMessageAt = Date.now();
      try {
        const payload = JSON.parse(String(message.data)) as { data?: unknown };
        if (payload.data !== undefined) this.options.onMessage(payload.data);
      } catch {
        // One malformed frame is not worth a reconnect.
      }
    };
    socket.onclose = () => {
      if (socket !== this.socket) return;
      this.reconnect();
    };
    this.watchdog ??= setInterval(() => {
      if (this.socket && Date.now() - this.lastMessageAt > (this.options.staleMs ?? 30_000)) {
        const dead = this.socket;
        this.reconnect();
        dead.close();
      }
    }, 5_000);
  }

  private reconnect(): void {
    this.socket = null;
    this.options.onState("reconnecting");
    const delay = Math.min(30_000, 1_000 * 2 ** this.attempt++);
    this.retry = setTimeout(() => {
      this.retry = null;
      if (this.wanted.size) this.open();
    }, delay);
  }

  private sync(): void {
    if (this.socket?.readyState !== 1) return;
    const add = [...this.wanted].filter((s) => !this.sent.has(s));
    const drop = [...this.sent].filter((s) => !this.wanted.has(s));
    if (add.length) this.socket.send(JSON.stringify({ method: "SUBSCRIBE", params: add, id: ++this.id }));
    if (drop.length) this.socket.send(JSON.stringify({ method: "UNSUBSCRIBE", params: drop, id: ++this.id }));
    this.sent = new Set(this.wanted);
  }
}
