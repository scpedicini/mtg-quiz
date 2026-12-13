# Deploying MTG Quiz

The site is a static Vite build. [The workflow](../.github/workflows/deploy.yml) runs on a push to `prod`. Manual runs also require `prod`. Ordinary branches and pull requests have no automated jobs.

## Before promoting a commit

Use the Node version in `.nvmrc` and the pnpm version in `package.json`. Stop any preview on port 8267 before running Playwright. The unit and browser suites run locally.

```sh
pnpm install --frozen-lockfile
pnpm test:run
pnpm e2e
pnpm check
pnpm build
pnpm data:verify
node scripts/check-build.mjs
```

Review any fixes made by `pnpm check`. For deployment changes, also run `actionlint`, `shellcheck scripts/deploy/*.sh tests/deploy.sh` and `bash tests/deploy.sh` on Linux with GNU coreutils and flock. The release test uses a temporary directory.

## First deployment

1. Set the repository secrets `SSH_HOST`, `SSH_USERNAME`, `SSH_KEY`, `SSH_KNOWN_HOSTS` and `DEPLOY_BASE`. Use the verified server host key. The base is the site's existing directory, without the trailing `/current`. The deploy account needs write access to it.
2. Roll out the MTG Caddy block first. It keeps the original site available until `current/index.html` exists. Verify the old homepage still works. A request for a missing asset should return 404 with `Cache-Control: no-store`.
3. Promote the tested application commit to `prod`. Check the live verification step. It verifies the release stamp, homepage, hashed asset, stable icons and previews, and a missing file.

## Release layout

The runner lints, type-checks, builds and checks `dist/`. It stamps the build with the commit, run ID and attempt, then sends a temporary tar archive over SSH. The runner keeps no release artifact.

[Activation](../scripts/deploy/activate.sh) takes a lock, checks the release, then atomically switches `current`. Open tabs can still load the previous build's hashed card packs, frames and set icons. Each release carries one previous generation. Reload an older tab if it can no longer load an edition.

Caddy serves HTML and the release stamp with `no-store`, hashed assets with one year of immutable caching, and stable files with a one-day cache lifetime. Missing files return 404 with `no-store`.

## Recovery

A failed live check can occur after activation. Compare the site's `/_release-id` with the run before deciding to roll back. The simplest recovery is to redeploy a known-good commit through `prod`.

For an immediate server-side rollback, take the same `$DEPLOY_BASE/.deploy.lock` with flock. Verify the path recorded in `$DEPLOY_BASE/.previous-release` is a release directory containing the intended index and stamp. Create a temporary symlink to it beside `current`, then use `mv -T` to replace `current` atomically. Verify the public release ID again. The first deployment has no prior managed release.
