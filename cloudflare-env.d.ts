// Bindings available to the Worker (see wrangler.jsonc). Minimal shapes so the
// app type-checks without pulling in the full Workers type library.
interface CloudflareEnv {
  HYPERDRIVE: { connectionString: string };
  UPLOADS: {
    put(key: string, value: ArrayBuffer | ArrayBufferView | ReadableStream | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream; httpEtag: string; httpMetadata?: { contentType?: string } } | null>;
  };
}
