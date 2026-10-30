/**
 * Faux serveur pour les tests : `fetch` est remplacé par une table
 * « MÉTHODE /chemin » → réponse. Chaque appel est journalisé, ce qui permet
 * de vérifier ce que l'app a réellement envoyé.
 */
export type FakeReply = { status?: number; body?: unknown } | ((body: any) => { status?: number; body?: unknown });

export type FakeCall = { method: string; path: string; body: any; auth: string | null };

export function installFakeApi(routes: Record<string, FakeReply>) {
  const calls: FakeCall[] = [];
  (globalThis as any).fetch = jest.fn(async (url: string, init: any = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    const path = url.replace(/^https?:\/\/[^/]+\/api/, '').split('?')[0];
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body, auth: init.headers?.Authorization ?? null });

    const route = routes[`${method} ${path}`];
    if (!route) {
      return { ok: false, status: 404, text: async () => JSON.stringify({ code: 'NOT_FOUND', message: `${method} ${path}` }) };
    }
    const reply = typeof route === 'function' ? route(body) : route;
    const status = reply.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (reply.body === undefined ? '' : JSON.stringify(reply.body)),
    };
  });
  return calls;
}
