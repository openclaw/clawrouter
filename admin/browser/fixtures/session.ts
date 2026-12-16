export const fixtureNow = Date.parse('2026-11-02T12:00:00.000Z');

export const fixtureResponses: Record<string, unknown> = {
  '/v1/providers': { providers: [] }, '/v1/routes': { openaiCompatible: [], manifestProxy: [] },
  '/v1/session': { authenticated: true, auth: 'cloudflare_access', role: 'user', email: 'member@example.com', tenantId: 'personal-fixture', entitlements: { providers: [], policies: [] } },
  '/v1/session/credentials': { credentials: [] },
  '/v1/session/usage': { policies: [] },
};
