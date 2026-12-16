---
standard: Supplementary
edition: ASVS 5.0.0; CWE Top 25 2025
source:
  - https://github.com/OWASP/ASVS/tree/v5.0.0
  - https://cwe.mitre.org/top25/archive/2025/2025_cwe_top25.html
label: Supplementary
prefix: S
---

# Supplementary lens

These checks cover what neither Top 10 lens covers. Each one is drawn from a weakness of the CWE Top 25 2025 that is absent from every Top 10 category's list of mapped CWEs, or from a chapter of the OWASP ASVS 5.0.0 that does not have a Top 10 counterpart. S03 is the exception: It covers CWE-770 outside a model call, and LLM06 covers it within one. A finding that also maps to a Top 10 entry takes that entry's label.

## S01: Out-of-bounds memory access

**Look for:** A read or a write past the end of a buffer: copies sized by the input rather than by the destination, index arithmetic without a bounds check, and length fields from untrusted data used to size an allocation or a copy.

**Where:** Native code, `unsafe` blocks, foreign-function bindings, and parsers of binary formats.

**Source:** CWE Top 25 2025: CWE-787, CWE-125, CWE-120, CWE-121, CWE-122.

**CWEs:** CWE-120, CWE-121, CWE-122, CWE-125, CWE-787

## S02: Use after free

**Look for:** Memory used after it is released: a pointer kept after the object that it names is freed, a callback that outlives its owner, and an object freed on one path of an error handler and used on another.

**Where:** Native code, `unsafe` blocks, and foreign-function bindings that manage lifetimes by hand.

**Source:** CWE Top 25 2025: CWE-416.

**CWEs:** CWE-416

## S03: Unbounded resource allocation

**Look for:** An allocation that an input sizes without a limit, outside a model call: request bodies, uploads, or decompressed archives read into memory whole; collections that grow per request; a pool or a queue without a ceiling; and a query whose result size the user controls.

**Where:** Request parsing, upload and archive handling, caches, queues, and paginated queries.

**Source:** CWE Top 25 2025: CWE-770.

**CWEs:** CWE-770

## S04: Web frontend protections

**Look for:** A browser-side defense that is absent or weakened: a Content Security Policy that allows inline script or any origin, a `postMessage` handler that does not check the sender's origin, DOM sinks such as `innerHTML` fed from the URL or from storage, and a page that another origin can frame.

**Where:** HTML templates, response headers, and client-side code that handles messages, URLs, and storage.

**Source:** ASVS 5.0.0, V3 Web Frontend Security.

## S05: API and web service surface

**Look for:** An API that accepts more than it should: a GraphQL schema without limits on query depth or cost, introspection enabled in production, HTTP methods that a route accepts but does not authorize, a WebSocket connection that is not authenticated after the handshake, and a request body without a schema check.

**Where:** API route definitions, GraphQL schema and server configuration, and WebSocket handlers.

**Source:** ASVS 5.0.0, V4 API and Web Service.

## S06: File handling

**Look for:** File processing that trusts the file: an upload stored under a name that the user supplies, stored inside the web root, or served with the content type that the user declared; an archive extracted without a check on entry paths or total size; and a file parsed by a library that the file's format makes dangerous.

**Where:** Upload handlers, archive extraction, file storage, and the code that serves stored files.

**Source:** ASVS 5.0.0, V5 File Handling.

## S07: Self-contained tokens

**Look for:** A token whose claims are trusted without full validation: a JWT accepted with the `none` algorithm or with an algorithm that the token chooses, a signature checked against a key that the token names, and claims such as expiry, audience, and issuer that are not checked.

**Where:** Token parsing and verification code, and the configuration of each token library.

**Source:** ASVS 5.0.0, V9 Self-contained Tokens.

## S08: OAuth and OpenID Connect

**Look for:** A flaw in a delegated-authorization flow: a redirect URI matched by prefix or by pattern, a missing `state` or PKCE check, an ID token whose audience, nonce, or issuer is not checked, a client secret in code that ships to a browser or a device, and tokens requested with broader scopes than the feature needs.

**Where:** OAuth client and server configuration, callback handlers, and token-exchange code.

**Source:** ASVS 5.0.0, V10 OAuth and OIDC.

## S09: Data protection and retention

**Look for:** Sensitive data kept where it should not be, or longer than it should be: personal data in browser storage or in shared caches, responses with sensitive data that lack cache-control headers, data kept without a deletion path, and backups or exports that leave the access rules of their source behind.

**Where:** Data models, cache configuration, client-side storage, export and backup jobs, and deletion code.

**Source:** ASVS 5.0.0, V14 Data Protection.

## S10: WebRTC

**Look for:** A real-time media path that an outsider can join or relay through: TURN credentials that do not expire or that ship in client code, a signaling channel that is not authenticated, and a media server that accepts sessions without checking who opened them.

**Where:** Signaling servers, TURN and media-server configuration, and client code that creates peer connections. Skip this entry when the scope does not use WebRTC.

**Source:** ASVS 5.0.0, V17 WebRTC.
