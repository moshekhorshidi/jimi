# Security

Report a suspected disclosure or path isolation issue privately to the repository maintainer. Use GitHub private vulnerability reporting when enabled. Include the version, invocation, operating system and a minimal project with synthetic values. Keep real environment files, credentials and source secrets out of issues and reports.

Scans run locally and have no telemetry. The supplied Compose service uses a read-only project mount, a read-only root filesystem, dropped Linux capabilities and disabled networking. Image builds download pinned dependencies. File names, variable names and source locations are visible in reports.

For CI, mount a stable checkout and use contract-only mode to review configuration declarations without providing runtime credentials. Maintain the pinned base image and npm lockfile as part of release maintenance.
