/**
 * In-process browser session owned by the daemon.
 *
 * A Session launches (or attaches to) Chrome, connects over CDP, runs the
 * telemetry collectors and executes session commands directly. There is no
 * separate worker process: the daemon process *is* the session.
 */

import type { CDPConnection } from '@/connection/cdp.js';
import { ChromeLaunchError } from '@/connection/errors.js';
import type { ConnectionLossCause } from '@/connection/types.js';
import { TelemetryStore } from '@/daemon/session/TelemetryStore.js';
import { CaptureGate, TELEMETRY_READS } from '@/daemon/session/captureGate.js';
import { connectCDP, connectPage, navigateToTarget } from '@/daemon/session/cdpSetup.js';
import {
  attachToBrowserTab,
  externalChromePort,
  findPageTarget,
  setupChromeConnection,
} from '@/daemon/session/chromeConnection.js';
import { runCleanups, startTelemetryCollectors } from '@/daemon/session/collectors.js';
import {
  createCommandRegistry,
  type CommandRegistry,
  type TabControl,
} from '@/daemon/session/commandRegistry.js';
import { withMatchedStylesReset } from '@/daemon/session/matchedStylesReset.js';
import { PageSwitcher, type PageHost, type PageStart } from '@/daemon/session/pageSwitcher.js';
import { telemetryPluginsOf } from '@/daemon/session/plugins.js';
import { assertTabRendered } from '@/daemon/session/renderedFrame.js';
import { acquireSessionResources, type StartOperations } from '@/daemon/session/startSequence.js';
import { TabTracker } from '@/daemon/session/tabs.js';
import { releaseConnection, terminateChrome } from '@/daemon/session/teardown.js';
import type { SessionConfig } from '@/daemon/session/types.js';
import { CommandError } from '@/errors/index.js';
import {
  attachedTabSwitchError,
  chromeInUseBySessionError,
  unknownSessionCommandMessage,
} from '@/errors/messages.js';
import type { ChromeNoticeCode, NoticeSink } from '@/errors/notices.js';
import type { CommandName, CommandSchemas } from '@/ipc/index.js';
import type { PageLoadingState } from '@/ipc/protocol/commands.js';
import type { DialogInfo } from '@/ipc/protocol/domTypes.js';
import type { StateSummary } from '@/ipc/protocol/stateTypes.js';
import type { TabClosedSwitch } from '@/ipc/protocol/tabTypes.js';
import type { SessionOptions } from '@/ipc/session/lifecycle.js';
import type { StatusResponseData } from '@/ipc/session/queries.js';
import { restoreAuthStateBeforeLoad } from '@/runtime/page/authState.js';
import { applySessionEmulation, type SessionEmulation } from '@/runtime/page/emulation.js';
import { readPageLoadingState } from '@/runtime/page/loadingState.js';
import { cancelPendingDocument } from '@/runtime/page/pendingDocument.js';
import { findConflictingOwner } from '@/session/chromeOwners.js';
import { reapOrphanedChrome, removeSessionFiles } from '@/session/cleanup/staleSession.js';
import { writeSessionMetadata } from '@/session/metadata.js';
import { getSessionPort } from '@/session/port.js';
import { pageCrashedCommandError } from '@/telemetry/pageCrash.js';
import type { CleanupFunction, FailedLoad, LaunchedChrome } from '@/types.js';
import { createLogger } from '@/ui/logging/index.js';
import { formatChromeNotice } from '@/ui/messages/chrome.js';
import { delay } from '@/utils/async.js';
import { displayUrl } from '@/utils/displayUrl.js';
import { getErrorMessage } from '@/utils/errors.js';
import { EXIT_CODES } from '@/utils/exitCodes.js';
import { filterDefined } from '@/utils/objects.js';
import { isProcessAlive } from '@/utils/process.js';
import { ResourceStack } from '@/utils/resourceStack.js';
import { displayChromeEndpoint, validateUrl } from '@/utils/url.js';

const log = createLogger('session');

/** Why a session ended. */
export type SessionEndReason = 'normal' | 'crash' | 'timeout' | 'closed' | 'disconnected';

/** What bdg knows of Chrome after the page connection was lost */
export type ChromeAfterLoss = 'running' | 'exited' | 'unknown';

/** Called once when a launched session ends, with the connection loss cause for `disconnected` */
export type SessionEndedCallback = (reason: SessionEndReason, cause?: ConnectionLossCause) => void;

/**
 * Why a session whose page connection was lost ended: Chrome exited
 * (`crash`); the connection named a cause such as a message over the size
 * limit or missed pongs (`disconnected`); a launched Chrome still running
 * closed the connection without one, so its tab was closed (`closed`). An
 * attached Chrome whose connection closed without a cause or with a socket
 * error stays `crash`: bdg cannot tell whether that Chrome still runs, and a
 * dying Chrome often resets the socket. Missed pongs and an oversized
 * message show Chrome was there, so they are `disconnected` in attach mode too.
 *
 * @param chrome - Launched Chrome still running or exited; unknown for an attached Chrome
 * @param cause - Why the connection was lost, when the connection knows
 * @returns End reason
 */
export function lossEndReason(
  chrome: ChromeAfterLoss,
  cause: ConnectionLossCause | undefined
): SessionEndReason {
  if (chrome === 'exited') return 'crash';
  if (cause === 'socket-error' && chrome === 'unknown') return 'crash';
  if (cause) return 'disconnected';
  return chrome === 'running' ? 'closed' : 'crash';
}

/**
 * Commands that wait for Chrome to render a frame: on a background tab of an
 * attached Chrome they would never be answered (headless Linux Chrome does
 * not render background tabs), so they fail fast there instead.
 */
const NEEDS_RENDERED_FRAME: ReadonlySet<CommandName> = new Set<CommandName>(['dom_screenshot']);

/** How long Chrome gets to exit after the page connection drops, before the end is called a closed tab */
const CRASH_SETTLE_MS = 500;

/** `Inspector.detached` reason when the page's tab closed */
const TARGET_CLOSED = 'target_closed';

/** Why a start ends when the session is stopped while starting */
const STOPPED_DURING_STARTUP = 'Session was stopped during startup';

/** Ports tried when automatically chosen ports turn out to be taken */
const PORT_ATTEMPTS = 3;

/**
 * Commands that still work after the page's renderer crashed: they read what
 * the session collected, load the page again (`page reload`/`navigate`),
 * move to or close a tab, or send raw CDP. Every other command needs the page and fails at once.
 */
const RUN_ON_CRASHED_PAGE: ReadonlySet<CommandName> = new Set<CommandName>([
  ...TELEMETRY_READS,
  'page_navigate',
  'page_tabs',
  'page_switch',
  'page_close',
  'cdp_call',
]);

/**
 * Commands that act on the page: the first one after the session's tab
 * closed on its own and the session moved is refused once (it was meant for
 * the tab that closed), see {@link TabTracker.refuseActionAfterMove}.
 */
const PAGE_ACTIONS: ReadonlySet<CommandName> = new Set<CommandName>([
  'dom_fill',
  'dom_click',
  'dom_submit',
  'dom_press_key',
  'dom_scroll',
  'page_navigate',
  'state_load',
]);

/**
 * CDP methods `bdg cdp` may still send after a renderer crash: loading the
 * page again, and domains the browser process answers. Others wait for the
 * renderer, which never answers.
 */
const CRASH_SAFE_CDP =
  /^(Page\.(navigate|reload|getNavigationHistory|navigateToHistoryEntry)|Target\.|Browser\.|Inspector\.|Network\.(?!getResponseBody|getRequestPostData)|Storage\.|SystemInfo\.)/;

/**
 * Whether a launch failed because another process holds the port.
 *
 * @param error - Launch error
 * @returns True for a PORT_IN_USE launch error
 */
function isPortConflict(error: unknown): boolean {
  return error instanceof ChromeLaunchError && error.issue?.code === 'PORT_IN_USE';
}

/** Summary of a running session, as reported to the CLI on start. */
export interface SessionInfo {
  chromePid: number;
  port: number;
  targetUrl: string;
  targetTitle?: string;
  /** HTTP status of the page's main document, when known */
  documentStatus?: number;
  /** The page had not finished loading when the readiness wait ended */
  loading?: PageLoadingState;
  /** JavaScript dialogs answered while the session started (the page load included) */
  dialogs?: DialogInfo[];
  /** What `--state` restored */
  state?: StateSummary;
  /** Attached to a tab as it was (`bdg attach`) */
  attached?: boolean;
  /** The attached tab shows a failed load (`bdg attach`), or the page is Chrome's certificate warning */
  failedLoad?: FailedLoad;
}

/** Session metadata as reported in status responses. */
export type SessionStatusMetadata = NonNullable<StatusResponseData['sessionMetadata']>;

/**
 * A launch that failed because the session was stopped while starting.
 */
export class StartCancelledError extends Error {
  override readonly name = 'StartCancelledError';

  constructor() {
    super('The start was cancelled: the session was stopped while it was starting');
  }
}

/**
 * A running browser session.
 */
export class Session {
  private readonly store = new TelemetryStore();
  private readonly tabs = new TabTracker();
  /** Called with the page connection of each tab the session moves to */
  private readonly pageSwitchListeners: Array<(cdp: CDPConnection) => void> = [];
  /** The session's page connection, moved between tabs */
  private readonly pages = new PageSwitcher(this.pageHost());
  private readonly registry: CommandRegistry = createCommandRegistry(
    this.store,
    {
      get: () =>
        filterDefined({ viewport: this.config.viewport, colorScheme: this.config.colorScheme }),
      set: (emulation) => this.setEmulation(emulation),
    },
    this.tabControl()
  );
  private readonly captures = new CaptureGate();
  private readonly notify: NoticeSink<ChromeNoticeCode> = (notice) =>
    log.info(formatChromeNotice(notice));
  private chrome: LaunchedChrome | null = null;
  /** The attached tab closed: the browser no longer lists it (`bdg attach`) */
  private attachedTabClosed = false;
  /** Releases of what the session acquired, run last first on stop or a failed start */
  private readonly resources = new ResourceStack(log);
  private timeoutTimer: NodeJS.Timeout | null = null;
  /** When `--stop-after` stops the session (epoch ms) */
  private autoStopAt: number | undefined;
  private stopping: Promise<void> | null = null;
  /** Why the session was first asked to stop ('normal' = user, signal or abandoned start) */
  private stopReason: SessionEndReason | null = null;
  /** Aborted by stop(): ends the start at the next step, and at once in steps that wait or retry */
  private readonly stopAbort = new AbortController();
  private started = false;
  private documentRequestId: string | undefined;
  private loading: PageLoadingState | undefined;
  /** Dialogs answered while the session started */
  private startDialogs: DialogInfo[] = [];
  /** What `--state` restored before the first navigation */
  private stateRestored: StateSummary | undefined;

  private constructor(
    private config: SessionConfig,
    private readonly onEnded: SessionEndedCallback
  ) {
    this.store.includeAll = config.includeAll ?? false;
  }

  /**
   * Validate the request and create a session that has not been launched yet.
   *
   * Synchronous so the caller can register the session (and stop it) before
   * any asynchronous work starts; the CDP port is resolved in {@link launch}.
   *
   * @param url - Target URL (not checked for `bdg attach`, which never navigates)
   * @param options - Session options from the start request
   * @param onEnded - Called once when a launched session ends for any reason
   * @returns Unlaunched session
   * @throws CommandError for an invalid URL
   */
  static create(url: string, options: SessionOptions, onEnded: SessionEndedCallback): Session {
    const validation =
      options.attachTab === undefined ? validateUrl(url) : { valid: true as const };
    if (!validation.valid) {
      throw new CommandError(
        validation.error,
        filterDefined({ suggestion: validation.suggestion }),
        EXIT_CODES.INVALID_URL
      );
    }
    return new Session(buildConfig(url, options.port ?? 0, options), onEnded);
  }

  /**
   * Whether the session was started with `bdg attach`: one browser
   * connection, its tab never navigated.
   *
   * @returns True for an attached tab
   */
  private get attachedTab(): boolean {
    return this.config.attachTab !== undefined;
  }

  /**
   * Launch: start Chrome (or attach), connect CDP, start collectors, navigate.
   *
   * Every resource is owned by the session as soon as it is acquired, so a
   * concurrent {@link stop} (signal, disconnect) can always release it. On
   * failure or abort, whatever was acquired is released before rethrowing;
   * `onEnded` is only called for sessions that finished launching.
   *
   * @throws Launch/connection errors, or an abort error if stopped meanwhile
   */
  async launch(): Promise<void> {
    try {
      await this.acquireResources();
    } catch (error) {
      const cancelled = this.stopReason === 'normal';
      await this.releaseResources();
      throw cancelled ? new StartCancelledError() : error;
    }
    this.started = true;
    if (this.config.timeout) this.autoStopAt = Date.now() + this.config.timeout * 1000;
    writeSessionMetadata(this.metadata());
    if (this.config.timeout) {
      log.info(`Auto-stop after ${this.config.timeout}s`);
      this.timeoutTimer = setTimeout(() => void this.stop('timeout'), this.config.timeout * 1000);
    }
  }

  /**
   * Execute a registered command against this session. After a renderer
   * crash only {@link RUN_ON_CRASHED_PAGE} commands run (`bdg cdp` only for
   * {@link CRASH_SAFE_CDP} methods); others fail with exit 107 instead of
   * waiting for a page that cannot answer. Commands that may change the page
   * drop `dom inspect`'s kept matched rules ({@link withMatchedStylesReset}).
   * Page commands run once a screenshot running before them has put the
   * page's emulation back ({@link CaptureGate}), on the tab a tab switch
   * running before them moved to. The first page action after the session's
   * tab closed on its own and the session moved is refused once (exit 90)
   * instead of running on the other tab.
   *
   * @param name - Command name
   * @param params - Command parameters
   * @param abandoned - Aborted when the requesting client disconnects
   * @returns Command result
   */
  execute<K extends CommandName>(
    name: K,
    params: CommandSchemas[K]['requestSchema'],
    abandoned?: AbortSignal
  ): Promise<CommandSchemas[K]['responseSchema']> {
    if (!this.pages.connection || !this.started || this.stopping) {
      return Promise.reject(new Error('No active session'));
    }
    const crashedAt = this.store.pageCrashedAt;
    const cdpMethod = name === 'cdp_call' ? (params as { method: string }).method : undefined;
    const needsPage =
      !RUN_ON_CRASHED_PAGE.has(name) ||
      (cdpMethod !== undefined && !CRASH_SAFE_CDP.test(cdpMethod));
    if (crashedAt !== undefined && needsPage) {
      return Promise.reject(pageCrashedCommandError(crashedAt));
    }
    if (!Object.hasOwn(this.registry, name)) {
      return Promise.reject(
        new CommandError(unknownSessionCommandMessage(name), {}, EXIT_CODES.INVALID_ARGUMENTS)
      );
    }
    const handler = this.registry[name];
    return this.captures.run(name, async () => {
      await this.pages.settled();
      const cdp = this.pages.connection;
      if (!cdp) throw new Error('No active session');
      if (PAGE_ACTIONS.has(name)) this.tabs.refuseActionAfterMove();
      if (this.attachedTab && NEEDS_RENDERED_FRAME.has(name)) await assertTabRendered(cdp);
      return withMatchedStylesReset(cdp, name, () => handler(cdp, params, abandoned));
    });
  }

  /**
   * The session's move to another tab after its tab closed on its own, for
   * the next command's response; given once.
   *
   * @returns The move, or undefined when there is none to report
   */
  takeTabMoveNotice(): TabClosedSwitch | undefined {
    return this.tabs.takeMoveNotice();
  }

  /**
   * Summary of this session for start responses: the target URL without
   * user info and with its tokens masked (#623).
   *
   * @returns Session info
   */
  info(): SessionInfo {
    const target = this.store.targetInfo;
    const problem = this.store.failedLoad;
    const documentStatus = this.store.networkRequests.find(
      (request) => request.requestId === this.documentRequestId && request.status
    )?.status;
    return {
      chromePid: this.chrome?.pid ?? 0,
      port: this.config.port,
      targetUrl: problem?.certificate ? problem.url : displayUrl(target?.url ?? this.config.url),
      ...(target?.title && { targetTitle: target.title }),
      ...(documentStatus !== undefined && { documentStatus }),
      ...(this.loading && { loading: this.loading }),
      ...(this.startDialogs.length > 0 && { dialogs: this.startDialogs }),
      ...(this.stateRestored && { state: this.stateRestored }),
      ...(this.attachedTab && { attached: true }),
      ...(problem && (this.attachedTab || problem.certificate) && { failedLoad: problem }),
    };
  }

  /**
   * Metadata for status responses and session-conflict checks.
   *
   * @param forUse - Only in-memory comparisons need the complete gateway URL.
   * @returns Session metadata
   */
  metadata(forUse: 'status' | 'comparison' = 'status'): SessionStatusMetadata {
    const target = this.store.targetInfo;
    const ws = target?.webSocketDebuggerUrl;
    return {
      bdgPid: process.pid,
      chromePid: this.chrome?.pid ?? 0,
      startTime: this.store.sessionStartTime,
      port: this.config.port,
      activeTelemetry: this.store.activeTelemetry,
      ...filterDefined({
        autoStopAt: this.autoStopAt,
        targetId: target?.id,
        webSocketDebuggerUrl: ws && forUse === 'status' ? displayChromeEndpoint(ws) : ws,
        attached: this.attachedTab || undefined,
        viewport: this.config.viewport,
        colorScheme: this.config.colorScheme,
        dialog: this.config.dialog,
      }),
    };
  }

  /**
   * Record a page emulation changed mid-session, so screenshots restore it
   * and `bdg status` reports it.
   *
   * @param emulation - Viewport and color scheme now emulated
   */
  private setEmulation(emulation: SessionEmulation): void {
    const { viewport: _viewport, colorScheme: _colorScheme, ...rest } = this.config;
    this.config = { ...rest, ...emulation };
    this.writeMetadata();
  }

  /**
   * Write the session metadata again after it changed mid-session (emulation, tab).
   */
  private writeMetadata(): void {
    if (!this.started) return;
    try {
      writeSessionMetadata(this.metadata());
    } catch (error) {
      log.debug(`Session metadata not updated: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Whether `bdg cdp Fetch.enable` left requests to pause until continued,
   * which stalls loads and actions (named when a command times out).
   *
   * @returns True while Fetch interception is on
   */
  fetchInterceptionEnabled(): boolean {
    return this.store.fetchInterceptionEnabled;
  }

  /**
   * Whether a user stop (`bdg stop`, Ctrl-C or SIGTERM of the start, its
   * client gone, the daemon stopped) came while the session was still
   * starting. A crash or a lost connection during the start is not one: its
   * Chrome keeps the graceful shutdown.
   *
   * @returns True when the teardown ends a cancelled start
   */
  private startCancelled(): boolean {
    return this.stopReason === 'normal' && !this.started;
  }

  /**
   * Whether stop() has been called.
   *
   * @returns True once the session is stopping
   */
  stopRequested(): boolean {
    return this.stopping !== null;
  }

  /**
   * Stop the session: cancel a pending navigation (Chrome holds the page's
   * commands meanwhile, the teardown's too), stop collectors, close CDP,
   * terminate Chrome.
   *
   * Idempotent: concurrent and repeated calls share one stop. Safe to call
   * while launching; the launch then aborts and releases what it acquired.
   *
   * @param reason - Why the session is ending
   * @param cause - Why the connection to Chrome was lost (`disconnected`)
   * @returns Promise resolved when teardown is complete
   */
  stop(reason: SessionEndReason, cause?: ConnectionLossCause): Promise<void> {
    this.stopReason ??= reason;
    this.stopAbort.abort(new Error(STOPPED_DURING_STARTUP));
    this.stopping ??= (async () => {
      if (this.timeoutTimer) clearTimeout(this.timeoutTimer);
      log.info(`Stopping session (reason: ${reason}${cause ? `, cause: ${cause}` : ''})`);
      if (this.pages.connection) await cancelPendingDocument(this.pages.connection);
      await this.releaseResources();
      if (!this.started) return;
      removeSessionFiles(process.pid);
      this.onEnded(reason, cause);
    })();
    return this.stopping;
  }

  /**
   * Acquire Chrome, CDP and collectors in the order
   * {@link acquireSessionResources} defines, each release registered on
   * {@link resources}; a stop ends the start through {@link stopAbort}.
   */
  private async acquireResources(): Promise<void> {
    this.store.resetSessionStart();
    await acquireSessionResources(this.resources, this.stopAbort.signal, this.startOperations());
  }

  /**
   * The session's start steps and their releases.
   *
   * @returns Start operations
   */
  private startOperations(): StartOperations {
    const external = Boolean(this.config.chromeWsUrl);
    return {
      launchChrome: async (signal) => {
        this.chrome = await this.connectChrome(signal);
        return this.chrome;
      },
      findPageTarget: () => findPageTarget(this.config, this.store, log),
      connect: async (signal) => {
        const onLost = (lost: CDPConnection): void => this.pages.onPageDisconnected(lost);
        const cdp = !this.attachedTab
          ? await connectCDP(this.store, log, onLost, { external, signal })
          : await attachToBrowserTab(
              this.config,
              this.store,
              log,
              (lost) => {
                this.attachedTabClosed = lost.pageSessionEnded;
                onLost(lost);
              },
              signal
            );
        this.pages.adopt(cdp, []);
        return cdp;
      },
      restoreState: (cdp) => this.restoreState(cdp),
      applyEmulation: (cdp) => applySessionEmulation(cdp, this.config),
      startCollectors: (cdp) =>
        startTelemetryCollectors(cdp, this.config, this.store, log, {
          plugins: telemetryPluginsOf('session'),
          onPageSwitch: (listener) => void this.pageSwitchListeners.push(listener),
        }),
      startPage: async (cdp) => {
        this.tabs.setCurrent(this.store.targetInfo?.id ?? '');
        this.pages.adopt(cdp, await this.startPage(cdp, { kind: 'first' }));
      },
      navigate: async (cdp, chrome, signal) => {
        if (this.attachedTab) return;
        this.documentRequestId = await navigateToTarget(
          cdp,
          this.config,
          this.store,
          chrome,
          log,
          signal
        );
      },
      readReadiness: async (cdp) => {
        this.loading = await readPageLoadingState(cdp, this.store.pendingNetworkRequests.values());
        this.startDialogs = [...this.store.dialogs];
      },
      ...this.startReleases(external),
    };
  }

  /**
   * The releases of the start steps.
   *
   * @param external - Attached to the user's Chrome
   * @returns Releases
   */
  private startReleases(
    external: boolean
  ): Pick<StartOperations, 'terminateChrome' | 'closeConnection' | 'stopCollectors' | 'stopPage'> {
    return {
      terminateChrome: (chrome) =>
        terminateChrome(chrome, log, { cancelledStart: this.startCancelled() }),
      closeConnection: (chrome) =>
        releaseConnection({
          chrome,
          cdp: this.pages.takeConnection(),
          external,
          log,
          notify: this.notify,
          cancelledStart: this.startCancelled(),
        }),
      stopCollectors: (cleanups) => runCleanups(cleanups, log),
      stopPage: () => runCleanups(this.pages.takeCleanups(), log),
    };
  }

  /**
   * Restore `--state` before the first navigation, while no collector runs
   * (the blank documents it opens are not the page's), then forget it.
   *
   * @param cdp - The session tab's connection
   */
  private async restoreState(cdp: CDPConnection): Promise<void> {
    const { state, ...rest } = this.config;
    if (!state) return;
    this.config = rest;
    this.stateRestored = await restoreAuthStateBeforeLoad(cdp, state);
    log.info(
      `State restored (${this.stateRestored.cookies} cookies, ${this.stateRestored.origins.length} origins)`
    );
  }

  /**
   * Attach to the user's Chrome (`--chrome-ws-url`), or launch one.
   *
   * @param signal - The session's stop signal
   * @returns The launched Chrome, or null when attached
   */
  private connectChrome(signal: AbortSignal): Promise<LaunchedChrome | null> {
    const { chromeWsUrl } = this.config;
    if (!chromeWsUrl) return this.launchOwnChrome(signal);
    this.config = { ...this.config, port: externalChromePort(chromeWsUrl) };
    if (this.attachedTab) return Promise.resolve(null);
    return setupChromeConnection(this.config, this.store, log, this.notify, signal);
  }

  /**
   * Choose the port and launch Chrome on it.
   *
   * A Chrome left by this session's crashed daemon is reaped first, so the
   * session gets its remembered port back. If another process took an
   * automatically chosen port before Chrome could listen on it, another port
   * is chosen (the taken one now answers, so it is skipped).
   *
   * @param signal - The session's stop signal: no Chrome is launched once it aborted
   * @returns The launched Chrome
   */
  private async launchOwnChrome(signal: AbortSignal): Promise<LaunchedChrome | null> {
    await reapOrphanedChrome();
    const explicitPort = this.config.port || undefined;
    for (let attempt = 1; ; attempt++) {
      this.config = { ...this.config, port: await getSessionPort(explicitPort) };
      try {
        return await setupChromeConnection(this.config, this.store, log, this.notify, signal);
      } catch (error) {
        const retry = !explicitPort && attempt < PORT_ATTEMPTS && isPortConflict(error);
        if (!retry) throw error;
        log.info(`Port ${this.config.port} was taken by another process; choosing another`);
      }
    }
  }

  /**
   * The handlers' view of the session's tabs.
   *
   * @returns Tab control
   */
  private tabControl(): TabControl {
    return {
      list: () => this.pages.list(),
      switchTo: (target) => this.pages.switchTo(target),
      close: (target) => this.pages.close(target),
      onPageSwitch: (listener) => void this.pageSwitchListeners.push(listener),
      openedCount: () => this.tabs.openedCount(),
      openedSince: (mark) => this.tabs.openedSince(mark),
      takeClosedSwitch: () => this.tabs.takeClosedSwitch(),
      pageLost: (cdp) => this.pages.pageLost(cdp),
      unavailable: () => this.tabs.unavailable,
    };
  }

  /**
   * What the page switcher needs of the session.
   *
   * @returns Page host
   */
  private pageHost(): PageHost {
    return {
      store: this.store,
      tabs: this.tabs,
      isAttached: () => Boolean(this.config.chromeWsUrl),
      connect: (wsUrl, onLost) => connectPage(wsUrl, log, onLost),
      startPage: (cdp, start) => this.startPage(cdp, start),
      assertTabFree: (targetId, pageWsUrl) => this.assertTabFree(targetId, pageWsUrl),
      chromeRunning: (tabClosed) => this.chromeRunning(tabClosed),
      endAfterLoss: (lost) => this.endAfterDisconnect(lost.lossCause),
      endBroken: () => this.stop('crash'),
      switched: (cdp) => this.switchedTo(cdp),
      isStarted: () => this.started,
      isStopping: () => this.stopping !== null,
    };
  }

  /**
   * Start what follows the session tab: the emulation (on a tab switched
   * to), the page collectors, noticing the tab closing (Chrome says so
   * before it drops the connection) and tab tracking. A tab switched to
   * without tab tracking fails the switch; on the first tab (or the tab a
   * failed switch went back to) it is noted, and the tab commands say so.
   *
   * @param cdp - The tab's connection
   * @param start - How the collectors start
   * @returns Their cleanups
   */
  private async startPage(cdp: CDPConnection, start: PageStart): Promise<CleanupFunction[]> {
    if (start.kind === 'switched') await applySessionEmulation(cdp, this.config);
    const cleanups = await startTelemetryCollectors(cdp, this.config, this.store, log, {
      plugins: telemetryPluginsOf('page'),
      pageStart: start,
    });
    cleanups.push(this.watchTabClosing(cdp));
    try {
      cleanups.push(await this.tabs.attach(cdp));
      this.tabs.unavailable = undefined;
    } catch (error) {
      if (start.kind === 'switched') {
        await runCleanups(cleanups, log);
        throw error;
      }
      this.tabs.unavailable = getErrorMessage(error);
      log.info(`Tabs not tracked: ${this.tabs.unavailable}`);
    }
    return cleanups;
  }

  /**
   * Treat the tab closing (`Inspector.detached` with `target_closed`) like
   * its connection being lost, without waiting for the socket to close.
   *
   * @param cdp - The tab's connection
   * @returns Stops watching
   */
  private watchTabClosing(cdp: CDPConnection): CleanupFunction {
    return cdp.on<{ reason: string }>('Inspector.detached', ({ reason }, sessionId) => {
      if (sessionId === undefined && reason === TARGET_CLOSED) {
        this.pages.onPageDisconnected(cdp, true);
      }
    });
  }

  /**
   * The session moved to another tab: let collectors and handlers follow,
   * bring it to the front and record it in the session metadata.
   *
   * @param cdp - The tab's connection
   */
  private switchedTo(cdp: CDPConnection): void {
    this.pageSwitchListeners.forEach((listener) => listener(cdp));
    void cdp
      .send('Page.bringToFront')
      .catch((error: unknown) => log.debug(`Tab not brought to front: ${getErrorMessage(error)}`));
    this.writeMetadata();
  }

  /**
   * Refuse a tab of an attached Chrome that another bdg session drives.
   *
   * @param targetId - The tab
   * @param pageWsUrl - WebSocket URL of the session's page (for the message)
   * @throws CommandError (90) naming the other session
   */
  private async assertTabFree(targetId: string, pageWsUrl: string): Promise<void> {
    if (this.attachedTab) {
      const err = attachedTabSwitchError();
      throw new CommandError(
        err.message,
        { suggestion: err.suggestion },
        EXIT_CODES.INVALID_ARGUMENTS
      );
    }
    if (!this.config.chromeWsUrl) return;
    const ids = this.tabs.list().map((tab) => tab.targetId);
    const owner = await findConflictingOwner(ids, targetId);
    if (owner?.targetId !== targetId) return;
    const { protocol, host } = new URL(pageWsUrl);
    const endpoint = `${protocol === 'wss:' ? 'https' : 'http'}://${host}`;
    const err = chromeInUseBySessionError(endpoint, owner);
    throw new CommandError(
      err.message,
      { suggestion: err.suggestion },
      EXIT_CODES.RESOURCE_CONFLICT
    );
  }

  /**
   * After a lost page connection: whether Chrome still runs. A launched
   * Chrome gets a moment to exit first unless the tab said it closed (a
   * crashing Chrome can drop the connection just before it exits).
   *
   * @param tabClosed - Chrome said the tab closed
   * @returns False when a launched Chrome exited
   */
  private async chromeRunning(tabClosed: boolean): Promise<boolean> {
    if (this.chrome && !tabClosed) await delay(CRASH_SETTLE_MS);
    return this.chrome === null || isProcessAlive(this.chrome.pid);
  }

  /**
   * End the session after its page connection was lost. Chrome gets a
   * moment to exit first (a crashing Chrome can drop the connection just
   * before it exits); `lossEndReason` then tells a crash, a lost connection
   * with a known cause and a closed tab (e.g. `Target.closeTarget`) apart.
   *
   * @param cause - Why the connection was lost, when the connection knows
   */
  private async endAfterDisconnect(cause?: ConnectionLossCause): Promise<void> {
    if (this.chrome) await delay(CRASH_SETTLE_MS);
    const chrome: ChromeAfterLoss = !this.chrome
      ? this.attachedTabClosed
        ? 'running'
        : 'unknown'
      : isProcessAlive(this.chrome.pid)
        ? 'running'
        : 'exited';
    const reason = lossEndReason(chrome, cause);
    if (reason === 'closed') log.info('The page was closed; ending the session');
    if (reason === 'disconnected') log.info(`The connection to Chrome was lost (${cause})`);
    await this.stop(reason, cause);
  }

  /**
   * Release every resource currently held, last acquired first. Each
   * resource is released once: later calls only release what was acquired
   * since (a start still running when the session was stopped).
   */
  private async releaseResources(): Promise<void> {
    this.chrome = null;
    await this.resources.dispose();
  }
}

/**
 * Build the session configuration from a start request.
 *
 * @param url - Target URL
 * @param port - Resolved CDP port
 * @param options - Session options from the start request
 * @returns Session configuration
 */
function buildConfig(url: string, port: number, options: SessionOptions): SessionConfig {
  return {
    url,
    port,
    telemetry: options.telemetry ?? ['network', 'console', 'dom'],
    includeAll: options.includeAll ?? false,
    headless: options.headless ?? false,
    ...filterDefined({
      timeout: options.timeout,
      userDataDir: options.userDataDir,
      maxBodySize: options.maxBodySize,
      chromeWsUrl: options.chromeWsUrl,
      attachTab: options.attachTab,
      activePortFile: options.activePortFile,
      chromeFlags: options.chromeFlags,
      viewport: options.viewport,
      colorScheme: options.colorScheme,
      dialog: options.dialog,
      state: options.state,
    }),
  };
}
