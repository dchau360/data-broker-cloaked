/** Contract between the guided browser window and its toolbar. The broker's page has no access to it. */
import type { ChecklistProfile, ExposedDetails, ExposedListing } from './exposed-details';
import type { BrokerStatus, EmailSubmission, RemovalTier } from './types';

export const GUIDED_MODES = ['lookup', 'opt_out'] as const;
export type GuidedMode = (typeof GUIDED_MODES)[number];

export interface GuidedBrowserInput {
  brokerId: string;
  /** Which page to open: the search for a listing (default) or the opt-out page. */
  mode?: GuidedMode;
  /** The search page to offer instead of the broker's known one. Must be `https:`. */
  lookupUrl?: string;
  /** Brokers to step through, in this order and with `brokerId` among them. Without it, any queue under way ends. */
  queueBrokerIds?: string[];
}

export const GUIDED_VERDICTS = ['exposed', 'clear', 'in_progress', 'skipped', 'defunct'] as const;
export type GuidedVerdict = (typeof GUIDED_VERDICTS)[number];

export type GuidedAction =
  | { type: 'back' | 'forward' | 'reload' | 'open_external' | 'auto_fill' | 'copy_letter' | 'copy_email' }
  /** Goes to a neighbor in the queue without recording anything. */
  | { type: 'queue_prev' | 'queue_next' }
  /** Goes to the broker's search page or opt-out page. */
  | { type: 'open_page'; page: GuidedMode }
  /** Makes an email address of the profile the active one, and enters it into the email fields of a trusted page. */
  | { type: 'select_email'; email: string }
  /** Records that the active email address was submitted, and makes the next one active. The queue stays where it is. */
  | { type: 'log_email_submitted' }
  /** Goes to a link in the steps. Must be `https:`. */
  | { type: 'open_url'; url: string }
  /** The details are what the user ticked, and count only with the verdict `exposed`. */
  | ({ type: 'verdict'; verdict: GuidedVerdict } & Partial<ExposedDetails>);

/** What the toolbar shows about an action. */
export interface GuidedNotice {
  tone: 'success' | 'info' | 'error';
  text: string;
  /** Shown in the tooltip. */
  detail?: string;
  /** The broker the action led to. The notice stays on screen as the toolbar changes to it. */
  brokerId?: string;
}

/** Verdicts that finish a broker of the queue. After `exposed`, the user still has the form to submit. */
export const isAdvancing = (verdict: GuidedVerdict): boolean => verdict !== 'exposed';

export interface GuidedQueue {
  /** Position of the broker on screen, from 0. */
  index: number;
  total: number;
  /** Brokers with an advancing verdict. */
  completedCount: number;
  /** Set once the last broker has its verdict. */
  done: boolean;
}

export interface GuidedState extends ExposedListing {
  brokerId: string;
  brokerName: string;
  /** Set while the user steps through several brokers. */
  queue?: GuidedQueue;
  removalTier: RemovalTier;
  requiredInfoToRemove: string[];
  status: BrokerStatus;
  /** What the user can tick as exposed. */
  profile: ChecklistProfile;
  /** The addresses the user can submit to the broker, each one once. */
  profileEmails: string[];
  /** The one that forms are filled in with, and that is recorded with an opt-out. Null without any in the profile. */
  activeEmail: string | null;
  /** The addresses submitted to the broker so far, the latest first. */
  submittedEmails: EmailSubmission[];
  /** The registry's opt-out steps, and where they are from. */
  instructionsMd?: string;
  registrySource?: string;
  privacyEmail?: string;
  /** Set when the address on record or the privacy email is not at the broker's own domain. */
  trustWarning?: string;
  hasPublicSearch: boolean;
  lookupUrl: string;
  /** The broker's home page if the user prefers to start there, or if no opt-out page is known. */
  optOutUrl: string;
  isOptOutHomepage: boolean;
  /** Which of the two pages was opened last. */
  page: GuidedMode;
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
  /** Set while the page on screen is a domain-for-sale or parking page, so that the broker may be defunct. */
  parkedWarning?: string;
  /** Set when the page did not load. */
  loadError?: string;
}

/** Without the steps. The least the toolbar can be. */
export const GUIDED_TOOLBAR_HEIGHT = 104;

/** Exposed to the toolbar as `window.guided`. */
export interface GuidedApi {
  getState(): Promise<GuidedState>;
  /** `brokerId` is the broker on screen when the user clicked; the action is refused if it has changed since. */
  run(brokerId: string, action: GuidedAction): Promise<GuidedNotice | null>;
  /** Puts the address of the page on screen on the clipboard. */
  copyUrl(): Promise<{ copied: boolean }>;
  /** Makes room for the toolbar by moving the broker's page down. Limited to what the window can spare. */
  setToolbarHeight(px: number): Promise<void>;
  onState(cb: (state: GuidedState) => void): () => void;
  /** Notices about something that the user did not ask for, such as filling in a form as it loads. */
  onNotice(cb: (notice: GuidedNotice) => void): () => void;
}

export const GUIDED_CHANNELS = {
  getState: 'cloaked-guided:get-state',
  run: 'cloaked-guided:run',
  copyUrl: 'cloaked-guided:copy-url',
  setToolbarHeight: 'cloaked-guided:set-toolbar-height',
  state: 'cloaked-guided:state',
  notice: 'cloaked-guided:notice',
} as const;
