import { invokeTauriCommand, isTauriRuntime, listenTauriEvent } from './runtimeBridge';

export type IrohSignalBridgeState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'error';

export interface IrohSignalStatusSnapshot {
  state: IrohSignalBridgeState;
  mode: 'browser-wasm' | 'tauri-native';
  endpointId: string | null;
  ticket: string | null;
  relayUrl: string | null;
  error: string | null;
}

export interface InboundIrohSignal {
  fromPeerId: string;
  remoteEndpointId: string;
  roomCode: string;
  envelope: Record<string, unknown>;
}

interface WasmIrohNodeHandle {
  start: (
    localPeerId: string,
    customRelayUrl: string | null | undefined,
    onSignal: (rawJson: string) => void
  ) => Promise<string>;
  get_ticket: () => string | undefined;
  send_to_ticket: (
    targetTicket: string,
    targetPeerId: string,
    roomCode: string,
    envelopeJson: string
  ) => Promise<boolean>;
  send_to_peer: (
    targetPeerId: string,
    roomCode: string,
    envelopeJson: string
  ) => Promise<boolean>;
  close: () => Promise<void>;
}

interface WasmIrohModule {
  default: (moduleOrPath?: string) => Promise<unknown>;
  IrohSignalNode: new () => WasmIrohNodeHandle;
}

/**
 * Unified Serverless Iroh Pairing & WebRTC Signaling Bridge:
 * - In Browsers (e.g. static GitHub Pages): lazily loads the compiled Rust->WASM
 *   `fieldcast_iroh_wasm` bundle, binds an Iroh 1.0 endpoint over the encrypted public
 *   n0 relay (or a custom relay), and exchanges Waiting Room knocks + WebRTC SDP/ICE
 *   envelopes with zero Fieldcast servers.
 * - In Tauri Desktop/Android: bridges directly to the native Rust `iroh_node.rs`
 *   `FRAME_SIGNAL` channel (`iroh:signal` event + `iroh_send_signal` command) so
 *   Desktop Hosts and Browser Guests pair seamlessly across platforms.
 */
export class IrohSignalBridge {
  private localPeerId: string;
  private onSignal: (sig: InboundIrohSignal) => void;
  private onStatus: (status: IrohSignalStatusSnapshot) => void;
  private wasmNode: WasmIrohNodeHandle | null = null;
  private nativeUnlisten: (() => void) | null = null;
  private peerTicketById = new Map<string, string>();
  private status: IrohSignalStatusSnapshot;
  private startPromise: Promise<IrohSignalStatusSnapshot> | null = null;

  constructor(
    localPeerId: string,
    callbacks: {
      onSignal: (sig: InboundIrohSignal) => void;
      onStatus: (status: IrohSignalStatusSnapshot) => void;
    }
  ) {
    this.localPeerId = localPeerId;
    this.onSignal = callbacks.onSignal;
    this.onStatus = callbacks.onStatus;
    this.status = {
      state: 'idle',
      mode: isTauriRuntime() ? 'tauri-native' : 'browser-wasm',
      endpointId: null,
      ticket: null,
      relayUrl: null,
      error: null,
    };
  }

  public getStatus(): IrohSignalStatusSnapshot {
    return this.status;
  }

  public rememberPeerTicket(peerId: string, ticket: string): void {
    if (peerId && ticket.trim()) {
      this.peerTicketById.set(peerId, ticket.trim());
    }
  }

  private emitStatus(patch: Partial<IrohSignalStatusSnapshot>): IrohSignalStatusSnapshot {
    this.status = { ...this.status, ...patch };
    this.onStatus(this.status);
    return this.status;
  }

  public async start(customRelayUrl?: string | null): Promise<IrohSignalStatusSnapshot> {
    if (this.status.state === 'ready' && (!customRelayUrl || customRelayUrl === this.status.relayUrl)) {
      return this.status;
    }
    if (this.startPromise) return this.startPromise;

    this.startPromise = this.doStart(customRelayUrl).finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async doStart(customRelayUrl?: string | null): Promise<IrohSignalStatusSnapshot> {
    // 1. Tauri Native Runtime: subscribe to native `iroh:signal` events
    if (isTauriRuntime()) {
      this.emitStatus({ state: 'loading', mode: 'tauri-native', error: null });
      if (!this.nativeUnlisten) {
        this.nativeUnlisten = await listenTauriEvent<{
          fromPeerId: string;
          remoteEndpointId: string;
          roomCode: string;
          envelopeJson: string;
        }>('iroh:signal', (payload) => {
          this.handleRawInbound(
            payload.fromPeerId,
            payload.remoteEndpointId,
            payload.roomCode,
            payload.envelopeJson
          );
        });
      }
      return this.emitStatus({
        state: 'ready',
        mode: 'tauri-native',
        error: null,
      });
    }

    // 2. Browser Runtime: lazy-load compiled Rust->WASM Iroh bundle from static public/wasm
    this.emitStatus({ state: 'loading', mode: 'browser-wasm', error: null });
    try {
      const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
      const moduleUrl = `${base}wasm/fieldcast_iroh_wasm.js`;
      const wasmBinaryUrl = `${base}wasm/fieldcast_iroh_wasm_bg.wasm`;

      const mod = (await import(/* @vite-ignore */ moduleUrl)) as Partial<WasmIrohModule>;
      if (typeof mod.default !== 'function' || typeof mod.IrohSignalNode !== 'function') {
        return this.emitStatus({
          state: 'unavailable',
          error:
            'Iroh WASM module is not built in this preview environment. GitHub Pages builds compile it automatically via wasm-pack.',
        });
      }

      await mod.default(wasmBinaryUrl);

      if (this.wasmNode) {
        try {
          await this.wasmNode.close();
        } catch {
          // ignore
        }
        this.wasmNode = null;
      }

      const node = new mod.IrohSignalNode();
      const rawRes = await node.start(
        this.localPeerId,
        customRelayUrl?.trim() || null,
        (rawEventJson: string) => {
          try {
            const parsed = JSON.parse(rawEventJson) as {
              fromPeerId: string;
              remoteEndpointId: string;
              roomCode: string;
              envelopeJson: string;
            };
            this.handleRawInbound(
              parsed.fromPeerId,
              parsed.remoteEndpointId,
              parsed.roomCode,
              parsed.envelopeJson
            );
          } catch {
            // ignore malformed inbound signal
          }
        }
      );

      const started = JSON.parse(rawRes) as {
        endpointId: string;
        ticket: string;
        relayUrl?: string | null;
      };
      this.wasmNode = node;

      return this.emitStatus({
        state: 'ready',
        mode: 'browser-wasm',
        endpointId: started.endpointId,
        ticket: started.ticket,
        relayUrl: started.relayUrl || customRelayUrl || 'Public n0 Iroh Relay',
        error: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isMissingArtifact =
        msg.includes('Failed to fetch') ||
        msg.includes('dynamically imported module') ||
        msg.includes('404') ||
        msg.includes('MIME type');

      return this.emitStatus({
        state: isMissingArtifact ? 'unavailable' : 'error',
        error: isMissingArtifact
          ? 'Browser Iroh WASM pairing bundle is not built locally yet (compiled automatically on GitHub Pages via wasm-pack). LAN & Offline Tickets remain active.'
          : msg,
      });
    }
  }

  private handleRawInbound(
    fromPeerId: string,
    remoteEndpointId: string,
    roomCode: string,
    envelopeJson: string
  ): void {
    try {
      const envelope = JSON.parse(envelopeJson) as Record<string, unknown>;
      if (!envelope || typeof envelope !== 'object') return;
      this.onSignal({
        fromPeerId: fromPeerId || remoteEndpointId,
        remoteEndpointId,
        roomCode,
        envelope,
      });
    } catch {
      // ignore invalid JSON envelope
    }
  }

  public async sendToTicket(
    targetTicket: string,
    targetPeerId: string,
    roomCode: string,
    envelope: Record<string, unknown>
  ): Promise<boolean> {
    const cleanedTicket = targetTicket.trim();
    if (!cleanedTicket) return false;
    if (targetPeerId) {
      this.peerTicketById.set(targetPeerId, cleanedTicket);
    }

    const envelopeJson = JSON.stringify(envelope);

    if (isTauriRuntime()) {
      const sent = await invokeTauriCommand<boolean>('iroh_send_signal', {
        targetPeerId: targetPeerId || '',
        targetTicket: cleanedTicket,
        roomCode,
        envelopeJson,
      });
      return Boolean(sent);
    }

    if (!this.wasmNode) {
      const st = await this.start();
      if (st.state !== 'ready' || !this.wasmNode) return false;
    }

    return this.wasmNode.send_to_ticket(cleanedTicket, targetPeerId || '', roomCode, envelopeJson);
  }

  public async sendToPeer(
    targetPeerId: string,
    roomCode: string,
    envelope: Record<string, unknown>
  ): Promise<boolean> {
    if (!targetPeerId) return false;
    const envelopeJson = JSON.stringify(envelope);

    if (isTauriRuntime()) {
      const sent = await invokeTauriCommand<boolean>('iroh_send_signal', {
        targetPeerId,
        targetTicket: this.peerTicketById.get(targetPeerId) || null,
        roomCode,
        envelopeJson,
      });
      return Boolean(sent);
    }

    if (!this.wasmNode) return false;
    const direct = await this.wasmNode.send_to_peer(targetPeerId, roomCode, envelopeJson);
    if (direct) return true;

    const cachedTicket = this.peerTicketById.get(targetPeerId);
    if (cachedTicket) {
      return this.wasmNode.send_to_ticket(cachedTicket, targetPeerId, roomCode, envelopeJson);
    }
    return false;
  }

  public async dispose(): Promise<void> {
    if (this.nativeUnlisten) {
      this.nativeUnlisten();
      this.nativeUnlisten = null;
    }
    if (this.wasmNode) {
      try {
        await this.wasmNode.close();
      } catch {
        // ignore
      }
      this.wasmNode = null;
    }
    this.peerTicketById.clear();
  }
}
