---
standard: OWASP Top 10
edition: '2025'
source: https://top10.owasp.org/2025/
label: OWASP Top 10:2025
prefix: A
---

# OWASP Top 10:2025 lens

The OWASP Top 10 ranks the most common categories of risk in web applications. It describes itself as an awareness document, not a checklist, so read each entry against the attack-surface map rather than against files in isolation. Each entry's `**CWEs:**` field names the main weaknesses from the category's official list of mapped CWEs; the official page contains the full list.

## A01: Broken Access Control

**Look for:** An action or a record that a user reaches without a check that the user may reach it: a handler without an authorization check, a check made only in the client, an object fetched by an ID that the request supplies without confirming its owner, a path built from user input that escapes its directory, a server-side fetch of a URL that the user controls, and a state-changing request that does not resist forgery.

**Where:** The map's authorization boundaries and every entry point that reads or changes a record; file-path construction; outbound HTTP calls whose target comes from a request.

**CWEs:** CWE-22, CWE-200, CWE-284, CWE-285, CWE-352, CWE-601, CWE-639, CWE-862, CWE-863, CWE-918

## A02: Security Misconfiguration

**Look for:** A setting that weakens a default: debug mode or verbose errors in production configuration, permissive CORS, a cookie without `Secure` or `HttpOnly`, an XML parser that resolves external entities, a default account or sample application left enabled, and a missing security header.

**Where:** Framework and server configuration, environment defaults, infrastructure and container definitions, and the code that builds responses and cookies.

**CWEs:** CWE-16, CWE-489, CWE-611, CWE-614, CWE-942, CWE-1004

## A03: Software Supply Chain Failures

**Look for:** A dependency, a build step, or a tool that the project trusts without verifying it: an unpinned or unmaintained dependency, a package fetched from an unexpected registry, a CI workflow that runs code from a fork with secrets in reach, an action or image referenced by a mutable tag, and a build that downloads and runs a script.

**Where:** Manifests and lockfiles, CI workflow files, container files, install and build scripts, and the baseline's dependency audit.

**CWEs:** CWE-1035, CWE-1104, CWE-1329, CWE-1357, CWE-1395

## A04: Cryptographic Failures

**Look for:** Sensitive data that is unprotected, or protected weakly: plaintext transport, a broken or obsolete algorithm, a hard-coded or reused key, a non-random value used as a token or a nonce, a password hashed without a slow, salted function, and a signature that is not verified.

**Where:** Every use of a cryptographic library, token and password handling, key loading, and outbound connections.

**CWEs:** CWE-319, CWE-321, CWE-327, CWE-328, CWE-330, CWE-338, CWE-347, CWE-916

## A05: Injection

**Look for:** Untrusted data that reaches an interpreter without parameterization or encoding: SQL or NoSQL queries built by concatenation, shell commands built from input, template or expression evaluation of input, HTML output without context-aware encoding, and LDAP or XPath queries built from input.

**Where:** The map's ingress points, traced to every query builder, `exec` or `spawn` call, template renderer, `eval`, and HTML sink that they reach.

**CWEs:** CWE-20, CWE-77, CWE-78, CWE-79, CWE-89, CWE-94, CWE-917

## A06: Insecure Design

**Look for:** A flaw in the design rather than in its code: a business rule that the server does not enforce, a workflow whose steps can be skipped or reordered, a missing limit on an action that is cheap for the attacker and costly for the system, a race between a check and its use, and an upload accepted without restricting its type.

**Where:** The map's multi-step flows, payment and quota logic, state machines, and upload handlers.

**CWEs:** CWE-362, CWE-434, CWE-501, CWE-602, CWE-656, CWE-693, CWE-799, CWE-841, CWE-1021

## A07: Authentication Failures

**Look for:** A weakness in how an identity is established or kept: a credential in the source, a login without a limit on attempts, a session identifier that survives login or logout, a session that does not expire, a password-reset flow that leaks or accepts a guessable token, a missing check for a critical function, and certificate validation that is disabled.

**Where:** The map's authentication boundaries: login, registration, password reset, session creation and expiry, and token issuance.

**CWEs:** CWE-287, CWE-295, CWE-306, CWE-307, CWE-384, CWE-521, CWE-613, CWE-798

## A08: Software or Data Integrity Failures

**Look for:** Code or data accepted without checking where it came from: deserialization of untrusted input into objects, an update or a plugin loaded without a signature check, a client-supplied field bound onto a model without an allow-list, and a script or a library loaded from a third-party origin without integrity metadata.

**Where:** Deserialization calls, model binding, update and plugin loaders, and `<script>` tags that load third-party code.

**CWEs:** CWE-345, CWE-494, CWE-502, CWE-829, CWE-915

## A09: Security Logging and Alerting Failures

**Look for:** A security-relevant event that is not recorded, or a record that causes harm: a failed login, an access denial, or a change of privilege that is not logged; a log line built from unencoded input; and a log that contains a secret or personal data.

**Where:** Authentication and authorization code, error handlers, and every logging call on those paths.

**CWEs:** CWE-117, CWE-223, CWE-532, CWE-778

## A10: Mishandling of Exceptional Conditions

**Look for:** An error that leaves the system in an unsafe state: an exception that fails open past a security check, a return value that is not checked, an error message that discloses internals, a handler that swallows every exception, and a division or a dereference of a value that may be missing.

**Where:** Error handlers and `catch` blocks on security-relevant paths, middleware ordering, and the responses that errors produce.

**CWEs:** CWE-209, CWE-252, CWE-390, CWE-476, CWE-636, CWE-703, CWE-754, CWE-755
