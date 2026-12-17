import type { APIRoute } from "astro";
import { PluginStorageRepository } from "emdash";
// @ts-ignore - módulo virtual do runtime Cloudflare (Astro 6 / adapter v13+)
import { env } from "cloudflare:workers";

export const prerender = false;

const ADMIN_ROLE = 50;
const NOINDEX = "noindex, nofollow, noarchive";

// Storage declarado pelo plugin "Receber arquivos" (`plugins/receber-arquivos`).
const PLUGIN_ID = "receber-arquivos";
const PLUGIN_UPLOADS_COLLECTION = "uploads";

interface DownloadMeta {
  storageKey: string;
  filename: string;
  contentType: string;
  size: number;
  status: string;
}

function textResponse(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "private, no-store",
      "x-robots-tag": NOINDEX,
    },
  });
}

function parseRange(header: string | null, size: number): { start: number; length: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startRaw, endRaw] = match;
  if (startRaw === "" && endRaw === "") return null;

  if (startRaw === "") {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    const length = Math.min(suffix, size);
    return { start: size - length, length };
  }

  const start = Number(startRaw);
  const end = endRaw === "" ? size - 1 : Math.min(Number(endRaw), size - 1);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null;
  return { start, length: end - start + 1 };
}

function contentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export const GET: APIRoute = async ({ params, locals, request }) => {
  const id = params.id;
  if (!id) return textResponse(400, "Requisição inválida.");

  const user = locals.user;
  if (!user) return textResponse(401, "Faça login para baixar este arquivo.");
  if (typeof user.role !== "number" || user.role < ADMIN_ROLE) {
    return textResponse(403, "Sem permissão para baixar este arquivo.");
  }

  // Os metadados vivem no storage do plugin e a chave do R2 só é resolvida
  // aqui, no servidor (SEC-004): a rota privada `admin/meta` não a devolve.
  // `PluginStorageRepository` é a API pública do EmDash para o mesmo storage
  // declarado pelo plugin — leitura direta, sem passar pelo dispatcher HTTP.
  let meta: DownloadMeta | null = null;
  try {
    const repo = new PluginStorageRepository<DownloadMeta>(
      locals.emdash.db,
      PLUGIN_ID,
      PLUGIN_UPLOADS_COLLECTION,
      [],
    );
    meta = await repo.get(id);
  } catch {
    return textResponse(503, "Não foi possível ler o arquivo agora.");
  }

  if (!meta?.storageKey) return textResponse(404, "Arquivo não encontrado.");
  if (meta.status !== "ready") return textResponse(409, "O arquivo ainda não terminou de chegar.");

  const bucket = (env as { MEDIA?: {
    get(key: string, options?: { range?: { offset: number; length: number } }): Promise<
      { body: ReadableStream; size: number } | null
    >;
  } } | undefined)?.MEDIA;
  if (!bucket) return textResponse(503, "Armazenamento indisponível.");

  const range = parseRange(request.headers.get("range"), meta.size);
  const object = await bucket.get(
    meta.storageKey,
    range ? { range: { offset: range.start, length: range.length } } : undefined,
  );
  if (!object) return textResponse(404, "Arquivo não encontrado.");

  // Tipos executáveis ou suscetíveis a XSS no navegador são forçados para octet-stream
  const DANGEROUS_TYPES = [
    "text/html",
    "text/xml",
    "application/xml",
    "application/xhtml+xml",
    "image/svg+xml",
    "text/javascript",
    "application/javascript",
    "application/x-javascript",
  ];
  const declaredType = (meta.contentType || "").toLowerCase().split(";")[0].trim();
  const safeContentType = DANGEROUS_TYPES.includes(declaredType)
    ? "application/octet-stream"
    : meta.contentType || "application/octet-stream";

  const headers = new Headers({
    "content-type": safeContentType,
    "content-length": String(range ? range.length : meta.size),
    "content-disposition": contentDisposition(meta.filename),
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "x-robots-tag": NOINDEX,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; sandbox",
  });
  if (range) {
    headers.set(
      "content-range",
      `bytes ${range.start}-${range.start + range.length - 1}/${meta.size}`,
    );
  }

  return new Response(object.body, { status: range ? 206 : 200, headers });
};
