/** Tela 0.6.3, ABI 5. No model, workflow or UI defaults are applied by this module. */
export const base = 'http://127.0.0.1:18766';
export const serviceId = 'tela-h3:native-v1';
export const routes = {
    live: 'GET /livez', ready: 'GET /readyz', health: 'GET /health', metrics: 'GET /metrics',
    models: 'GET /v1/models', model: 'GET /v1/models/{id}', refmods: 'GET /v1/refmods',
    free: 'POST /free',
    generateImage: 'POST /v1/images/generations', editImage: 'POST /v1/images/edits', imageContent: 'GET /v1/images/{id}/content',
    createVideo: 'POST /v1/videos', videos: 'GET /v1/videos', video: 'GET /v1/videos/{id}',
    remix: 'POST /v1/videos/{id}/remix', preview: 'GET /v1/videos/{id}/preview',
    events: 'GET /v1/videos/{id}/events', videoContent: 'GET /v1/videos/{id}/content', deleteVideo: 'DELETE /v1/videos/{id}',
    legacyRender: 'POST /render'
};
Object.freeze(routes);
export class TelaError extends Error {
    status;
    reply;
    constructor(status, message, reply) {
        super(message);
        this.status = status;
        this.reply = reply;
        this.name = 'TelaError';
    }
}
export function describeRequest(op, o = {}) {
    if (!Object.hasOwn(routes, op))
        throw Error('Unknown Tela operation');
    const [verb, path] = routes[op].split(' ');
    const id = o.id || '';
    if (path.includes('{id}') && (!id.trim() || id === '.' || id === '..' || /[\\/\x00-\x1f]/.test(id)))
        throw Error('Invalid Tela id');
    const args = Object.entries(o.query || {}).filter(([, v]) => v !== undefined);
    const query = args.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&');
    const url = base + path.replace('{id}', encodeURIComponent(id)) + (query ? '?' + query : '');
    const method = o.optionsOnly ? 'OPTIONS' : verb;
    if (o.form && o.body)
        throw Error('Use JSON or multipart');
    if ((o.form || o.body) && method !== 'POST')
        throw Error('Unexpected request body');
    const binary = ['imageContent', 'videoContent', 'preview'].includes(op);
    const stream = op === 'events' || o.body?.stream === true || ['true', '1', 'on'].includes(o.form?.fields?.stream || '');
    if (stream && !o.optionsOnly && !o.onData)
        throw Error('Supply onData for SSE');
    const mode = o.optionsOnly ? 'text' : binary ? 'binary' : stream ? 'events' : 'text';
    return { ...o, method, url, mode, timeout: o.timeout ?? (mode === 'events' || op === 'generateImage' || op === 'editImage' || op === 'legacyRender' ? 1800 : binary ? 300 : 75) };
}
export function createClient(transport) {
    const raw = (op, o = {}) => transport(describeRequest(op, o));
    async function call(op, o = {}) {
        const res = await raw(op, o);
        if (res.status_code < 200 || res.status_code >= 300) {
            let msg = typeof res.body === 'string' ? res.body : '';
            try {
                const e = JSON.parse(msg).error;
                msg = typeof e === 'string' ? e : e?.message || msg;
            }
            catch { }
            throw new TelaError(res.status_code, 'Tela ' + op + ' HTTP ' + res.status_code + ' ' + msg.slice(0, 800), res);
        }
        if (typeof res.body !== 'string' || op === 'metrics')
            return res.body;
        if (!res.body.trim())
            return undefined;
        try {
            return JSON.parse(res.body);
        }
        catch {
            throw new TelaError(res.status_code, 'Invalid Tela JSON: ' + op, res);
        }
    }
    return {
        raw, call,
        options: (op, id) => raw(op, { id, optionsOnly: true }),
        live: () => call('live'), ready: () => call('ready'), health: () => call('health'), metrics: () => call('metrics'),
        free: () => call('free', { body: {} }),
        models: () => call('models'), model: (id = 'default') => call('model', { id }),
        refmods: () => call('refmods'),
        generateImage: (body, onData) => call('generateImage', { body, onData }),
        editImage: (body, onData) => call('editImage', { body, onData }),
        imageContent: (id) => call('imageContent', { id }),
        createVideo: (body) => call('createVideo', { body }),
        videos: (query = {}) => call('videos', { query }),
        video: (id) => call('video', { id }),
        remix: (id, body) => call('remix', { id, body }),
        preview: (id) => call('preview', { id }),
        events: (id, onData, signal) => call('events', { id, onData, signal }),
        videoContent: (id) => call('videoContent', { id }),
        deleteVideo: (id) => call('deleteVideo', { id }),
        legacyRender: (body) => call('legacyRender', { body })
    };
}
export const cliCommands = ['render', 'decode', 'refmod', 'serve', 'doctor', 'quantize', 'pull', 'version', '--help'];
Object.freeze(cliCommands);
export function cliArgs(command, args = []) {
    if (!cliCommands.includes(command) || args.some(a => typeof a !== 'string' || a.includes('\0')))
        throw Error('Invalid Tela command or argument');
    return [command, ...args];
}
