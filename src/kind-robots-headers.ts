// Shared auth headers for authenticated Kind Robots calls (art-submit.ts,
// chat-submit.ts). Sends the service token under every alias the KR
// `authGuard` beta-admin-token path accepts, so one token works everywhere.

export function krAuthHeaders(token: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    'X-KR-API-Token': token,
    'x-admin-token': token,
    'x-api-key': token,
    authorization: `Bearer ${token}`,
  }
}
