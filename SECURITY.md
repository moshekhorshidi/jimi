# Security

Report a suspected disclosure or path isolation issue privately to the repository maintainer. Use GitHub private vulnerability reporting when enabled. Include the version, invocation, operating system and a minimal project with synthetic values. Keep real environment files, credentials and source secrets out of issues and reports.

Scans run locally and have no telemetry. The supplied Compose service uses a read-only project mount, a read-only root filesystem, dropped Linux capabilities and disabled networking. Image builds download pinned dependencies. File names, variable names and source locations are visible in reports.

For CI, mount a stable checkout and use contract-only mode to review configuration declarations without providing runtime credentials. Maintain the pinned base image and npm lockfile as part of release maintenance.

## Support and reporting

Security fixes target the latest source release. Include the exact version or Git commit when filing a report. Maintainers can enable private vulnerability reporting under the repository's GitHub security settings. Once enabled, use the **Report a vulnerability** button on the Security tab. If private reporting is unavailable, request a private contact channel in an issue before sharing details.

## Runtime assumptions

Use a local Docker engine and a stable checkout readable by the container user. Repository configuration controls the selected files and rule severities. Review config and workflow changes when basing a merge decision on a contributor's scan. The desktop build uses local ad hoc signing for bundle integrity. Homebrew verifies the pinned source revision and compiles it on the user's machine.
