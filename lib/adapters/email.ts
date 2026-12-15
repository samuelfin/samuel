/** Email delivery boundary. Implementations must own credentials and licence/configuration metadata. */
export interface EmailMessage { to: string; subject: string; text: string; }
export interface EmailAdapter { send(message: EmailMessage): Promise<{ providerMessageId: string }>; }

/** No provider is wired in Phase 5; callers must handle this as unavailable. */
export const emailAdapter: EmailAdapter | null = null;
