# Contributing

Start Docker Desktop or Docker Engine with Compose v2. From a checkout, run:

```sh
docker compose run --rm --build test
docker compose run --rm --build envdoctor scan --strict
```

The core package handles discovery, parsing, indexing and diagnostics. The CLI handles presentation and exit codes. For a new diagnostic, add a unique rule ID, default severity and remediation to the registry, enable its configuration override, and cover both a triggering example and a clean example. Keep reports compatible with their declared schema version.

Use synthetic values for fixtures. For parser, file access or reporter changes, exercise malformed inputs and verify the output excludes source lines and values. Document changes to CLI behavior and include a reproduction or test in the pull request.
