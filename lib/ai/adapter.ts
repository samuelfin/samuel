import "server-only";
import type { AiModelAdapter } from "./types";

/** No model vendor is selected until provider terms and AI-processing rights are approved. */
export function getAiModelAdapter(): AiModelAdapter | null {
  if (process.env.SFI_AI_ENABLED !== "true") return null;
  // Intentionally fail closed. A provider implementation must be added behind this
  // interface after vendor, retention and data-processing terms are approved.
  return null;
}
