// Shared by scripts/test-server.mjs (which builds the locked test site with it)
// and tests/site-mode.modes.spec.ts (which unlocks it). Plain JS so the server
// script can import it. Never used for a deploy.
export const TEST_PASSWORD = 'test-password-not-for-deploys';
