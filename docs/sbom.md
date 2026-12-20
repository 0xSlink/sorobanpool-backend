# Software Bill of Materials (SBOM)

On each GitHub release, CI generates a CycloneDX SBOM for the production
dependency graph and attaches it to the release assets.

## Files

- `sbom.cdx.json` - CycloneDX JSON
- `sbom.cdx.xml` - CycloneDX XML

## Generation

Workflow: `.github/workflows/sbom.yml` (runs on release publish, or manually via
`workflow_dispatch`).

Local dry run:

```sh
pnpm install --frozen-lockfile
mkdir -p dist-sbom
pnpm sbom
```

This writes `dist-sbom/sbom.cdx.json` using `@cyclonedx/cyclonedx-npm`.
