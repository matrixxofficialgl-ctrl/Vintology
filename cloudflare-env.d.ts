// Bindings available to the Worker (see wrangler.jsonc). Minimal shapes so the
// app type-checks without pulling in the full Workers type library.
interface CloudflareEnv {
  HYPERDRIVE: { connectionString: string };
  UPLOADS: {
    put(key: string, value: ArrayBuffer | ArrayBufferView | ReadableStream | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream; httpEtag: string; httpMetadata?: { contentType?: string } } | null>;
  };
  // Cloudflare Email Service (sending domain vintology.shop).
  AI: { run(model: string, inputs: unknown, options?: { signal?: AbortSignal }): Promise<unknown> };
  EMAIL: {
    send(message: {
      from: string | { email: string; name?: string };
      to: string | string[];
      subject: string;
      text?: string;
      html?: string;
      replyTo?: string | { email: string; name?: string };
      headers?: Record<string, string>;
    }): Promise<{ messageId: string }>;
  };
}
