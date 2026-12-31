/** Tela 0.6.3, ABI 5. No model, workflow or UI defaults are applied by this module. */
export declare const base = "http://127.0.0.1:18766";
export declare const serviceId = "tela-h3:native-v1";
export declare const routes: {
    readonly live: "GET /livez";
    readonly ready: "GET /readyz";
    readonly health: "GET /health";
    readonly metrics: "GET /metrics";
    readonly models: "GET /v1/models";
    readonly model: "GET /v1/models/{id}";
    readonly refmods: "GET /v1/refmods";
    readonly free: "POST /free";
    readonly generateImage: "POST /v1/images/generations";
    readonly editImage: "POST /v1/images/edits";
    readonly imageContent: "GET /v1/images/{id}/content";
    readonly createVideo: "POST /v1/videos";
    readonly videos: "GET /v1/videos";
    readonly video: "GET /v1/videos/{id}";
    readonly remix: "POST /v1/videos/{id}/remix";
    readonly preview: "GET /v1/videos/{id}/preview";
    readonly events: "GET /v1/videos/{id}/events";
    readonly videoContent: "GET /v1/videos/{id}/content";
    readonly deleteVideo: "DELETE /v1/videos/{id}";
    readonly legacyRender: "POST /render";
};
export type Operation = keyof typeof routes;
export type Fields = Record<string, unknown>;
export type Health = Fields & {
    ok: boolean;
    ready: boolean;
    version: string;
    abi_version: number;
    vram_loaded: boolean;
    jobs_in_progress: number;
    jobs_queued: number;
};
export type Card = Fields & {
    id: string;
    family: string;
    capabilities?: Record<string, boolean>;
};
export type Job = Fields & {
    id: string;
    status: string;
    progress: number;
    error?: {
        message?: string;
    };
};
export type Page<T> = Fields & {
    data: T[];
    has_more?: boolean;
    first_id?: string;
    last_id?: string;
};
export type Upload = {
    fields?: Record<string, string>;
    files?: {
        field: string;
        filename: string;
        content_type?: string;
        data_base64: string;
    }[];
};
export type Options = {
    id?: string;
    query?: Record<string, string | number | boolean | undefined>;
    body?: Fields;
    form?: Upload;
    headers?: Record<string, string>;
    timeout?: number;
    signal?: AbortSignal;
    onData?: (chunk: string) => void;
    optionsOnly?: boolean;
};
export type Request = Options & {
    url: string;
    method: 'GET' | 'POST' | 'DELETE' | 'OPTIONS';
    mode: 'text' | 'binary' | 'events';
    timeout: number;
};
export type Reply = {
    status_code: number;
    body: string | Uint8Array;
    headers?: Record<string, string>;
};
export type Transport = (req: Request) => Promise<Reply>;
export declare class TelaError extends Error {
    status: number;
    reply: Reply;
    constructor(status: number, message: string, reply: Reply);
}
export declare function describeRequest(op: Operation, o?: Options): Request;
export declare function createClient(transport: Transport): {
    raw: (op: Operation, o?: Options) => Promise<Reply>;
    call: <T = Fields>(op: Operation, o?: Options) => Promise<T>;
    options: (op: Operation, id?: string) => Promise<Reply>;
    live: () => Promise<Fields>;
    ready: () => Promise<Fields>;
    health: () => Promise<Health>;
    metrics: () => Promise<string>;
    free: () => Promise<Fields>;
    models: () => Promise<Page<Card>>;
    model: (id?: string) => Promise<Card>;
    refmods: () => Promise<Page<Fields>>;
    generateImage: (body: Fields, onData?: Options["onData"]) => Promise<Fields>;
    editImage: (body: Fields, onData?: Options["onData"]) => Promise<Fields>;
    imageContent: (id: string) => Promise<Uint8Array<ArrayBufferLike>>;
    createVideo: (body: Fields) => Promise<Job>;
    videos: (query?: {
        limit?: number;
        after?: string;
        order?: "asc" | "desc";
    }) => Promise<Page<Job>>;
    video: (id: string) => Promise<Job>;
    remix: (id: string, body: Fields) => Promise<Job>;
    preview: (id: string) => Promise<Uint8Array<ArrayBufferLike>>;
    events: (id: string, onData: NonNullable<Options["onData"]>, signal?: AbortSignal) => Promise<void>;
    videoContent: (id: string) => Promise<Uint8Array<ArrayBufferLike>>;
    deleteVideo: (id: string) => Promise<Fields>;
    legacyRender: (body: Fields) => Promise<Fields>;
};
export type NativeClient = ReturnType<typeof createClient>;
export declare const cliCommands: readonly ["render", "decode", "refmod", "serve", "doctor", "quantize", "pull", "version", "--help"];
export declare function cliArgs(command: typeof cliCommands[number], args?: readonly string[]): string[];
