import { isAbsolute, relative, resolve, sep } from "node:path";

export const PART = 2 * 1024 * 1024;
export const MAX_BYTES = 256 * 1024 * 1024;

export function safeRoot(path:string | undefined) {
  if (!path || !isAbsolute(path)) return null;
  const root=resolve(path);
  const local=relative(process.cwd(),root);
  if (!local || (!local.startsWith(".."+sep) && !isAbsolute(local) &&
      !local.startsWith("exports"+sep))) return null;
  return root;
}

export function validId(id:string) {
  return /^[a-f0-9]{64}$/.test(id);
}

export function partSize(bytes:number,index:number) {
  if (!Number.isSafeInteger(bytes) || bytes<5 || bytes>MAX_BYTES ||
      !Number.isSafeInteger(index) || index<0 || index*PART>=bytes) return 0;
  return Math.min(PART,bytes-index*PART);
}
