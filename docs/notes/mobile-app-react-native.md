# React Native app in the SAP monorepo

Question: can `apps/mobile` (React Native) be added to the npm-workspaces monorepo? Yes. Expo works with
npm workspaces and `apps/*` already covers the new app. The decisions below need to be made first.

## What changes

1. **Auth is the main work.** Web relies on the httpOnly `access-token` cookie, set same-origin through the Next
   rewrite. A native app has no same-origin proxy and no browser cookie jar. Options:
   - **Bearer tokens (recommended):** the API accepts `Authorization: Bearer` and returns tokens in the response
     body for mobile clients. The app stores them in `expo-secure-store`.
   - Cookie handling in the app: fragile on native.

   Mobile also needs short-lived access tokens plus refresh tokens, so the refresh-token item in
   `docs/notes/backend-improvements.md` becomes a prerequisite.

2. **API client sharing.** The orval client lives in `apps/web` under FSD. To reuse it, move it into
   `packages/api-client` (generated from the same OpenAPI schema) and import it from both apps. Alternative:
   generate a second copy in `apps/mobile` (simpler, duplicates code). Base URL and auth injection must be
   configurable, because web assumes relative `/api/*`.
3. **Tooling friction.**
   - Metro (React Native's bundler) needs monorepo config. Current Expo SDKs detect workspaces, but hoisting
     conflicts are common.
   - React versions must match what the Expo SDK expects. Web is on React 19, so check the SDK's version; a
     mismatch can force pinning or dependency isolation.
   - Tailwind 4 does not carry over directly. Use NativeWind or plain `StyleSheet`.
   - FSD can be reused for the folder structure; Next-specific layers (`app/`, `proxy.ts`) cannot.
4. **Product scope.** Decide who the app is for: patients tracking sessions, or providers reviewing stats.
   Charts (`ui-bar-chart`, `ui-line-chart`) are web components and need `react-native-svg` rewrites.

## Suggested steps

1. API: Bearer-token support and refresh tokens, with tests.
2. Extract the OpenAPI client into `packages/api-client` (or generate a second copy).
3. Scaffold `apps/mobile` with Expo and TypeScript: `expo-router`, secure token storage, login screen.
4. Add one read-only screen first (for example the patient list); then decide how much stats UI to port.
5. Update docs in the same change: root `CLAUDE.md` (layout, data flow, commands such as `dev:mobile`) and a new
   `apps/mobile/CLAUDE.md`.

## Risks

- Running the Expo dev server against the local API on a physical device needs the LAN IP, not `localhost`.
- Store builds (EAS, signing, Apple developer account) are a separate effort from the code.

## Open questions

- Audience: patients, providers, or both?
- Shared `packages/api-client` or a generated copy per app?
- Has `auth/` already got refresh tokens? Not yet checked.
