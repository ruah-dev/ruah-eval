# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | Yes       |

## Reporting a Vulnerability

If you discover a security vulnerability in `@ruah-dev/eval`, please report it responsibly.

**Do not open a public GitHub issue for security vulnerabilities.**

Instead, please email **peter.whzm@gmail.com** with:

- A description of the vulnerability
- Steps to reproduce it
- The potential impact
- Any suggested fix (optional)

You will receive an acknowledgment within 48 hours. We will work with you to understand the issue and coordinate a fix before any public disclosure.

## Security Considerations

`@ruah-dev/eval` runs user-specified executors and shell criteria, so its security model matters. Key areas:

### Process Execution Is Explicit

The harness spawns **only** what the eval spec declares: the executors you list (`cli`/`script` types) and the `command` criteria you write. It never executes content produced by an executor, and the built-in `mock` executors run in-process without spawning anything. Treat eval spec files like build scripts — only run specs you trust.

### Sandbox Isolation

Every run happens in a fresh temp directory under the OS temp root. Seed file paths and mock file writes are resolved through a traversal guard — paths that escape the sandbox (`../`, absolute paths) are rejected. Criteria checks (`file_exists`, `json_valid`) apply the same guard. Note that `cli`/`script` executors are OS processes: the sandbox sets their working directory but is not an OS-level jail; combine with `ruah-guard` policies or containers for untrusted agents.

### File System Writes

Outside of temp sandboxes, the package writes only files you explicitly request: `--out` results files and `.ruah/evals/` on `init`. It reads `.ruah/opt.json` for cost estimates and never modifies it.

### No Network Access

The package itself makes no network requests, ever. Executors you configure may, of course, do whatever they do.

### No Secrets

The package never reads, stores, or transmits credentials. Executor processes inherit your environment — scrub secrets from the environment before evaluating untrusted executors.

### Dependencies

`@ruah-dev/eval` has **zero runtime dependencies**. The attack surface from supply chain compromises is limited to dev dependencies (TypeScript, Biome, @types/node, @ruah-dev/schema) which are not shipped in the published package.
