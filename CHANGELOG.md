# CHANGELOG

## Emoji Cheatsheet
- :pencil2: doc updates
- :bug: when fixing a bug
- :rocket: when making general improvements
- :white_check_mark: when adding tests
- :arrow_up: when upgrading dependencies
- :tada: when adding new features

## Version History
### v1.5.2 - 2026-12-30
- :tada: `IconsetPath` of a share and of a test device has the icon picker of CloudTAK (schema hint `@widget: icon`). The picker stores `<iconset uid>/<folder>/<name>`, and a value of that form (or one that contains `:` or starts with `COT_MAPPING_`) is used as it is. Before, `IconsetPath` was always prefixed with the iconset uid, which made a picker value invalid. Any other value is still a path inside the Responder Icons iconset (`de450cbf-2ffc-47fb-bd2b-ba2db89b035e`), so a stored value such as `Lifelines/communications_infrastructure-gray-halo.png` gives the same icon as before. A blank or whitespace value now sets no icon. There is no default icon
- :white_check_mark: Test `iconFor` (picker values, paths without an iconset uid, blank values), that a value stored before the icon picker gives the same icon, and the `@widget` hint on the share and the test device schema (`npm test` went from 34 to 37 tests)
- :arrow_up: Update `@tak-ps/etl` to 11.6.0, which brings `@tak-ps/node-cot` 14.69.0 (it was 14.63.0). node-cot is a peer dependency of `@tak-ps/etl`, so the lockfile resolves it and `package.json` does not list it. Changes of node-cot 14.64.0 to 14.69.0 that touch this task: `from_geojson` adds `.png` to an icon path without an image extension, and writes a `speed` of `0` to `<track>`. No code change was needed
- :arrow_up: Update `eslint` to 10.17.0, `tsx` to 4.23.18 and `typescript-eslint` to 8.79.0, raise the ranges in `package.json` to match, and update the lockfile. `npm audit` reports 0 vulnerabilities (the `minimatch` finding of the previous lockfile is cleared). `typescript` stays on 6.0.3, as `typescript-eslint` requires below 6.1.0
- :arrow_up: Build with the `public.ecr.aws/lambda/nodejs:26` image and run the lint workflow and the deploy workflow checks on Node.js 26, as etl-aprs does. `engines` stays at `>= 24`
- :pencil2: Update the licence notice in the README

### v1.5.1 - 2026-12-10
- :bug: Submit features with the `default` Output schema, so CloudTAK can style them with the layer's Field Mappings. Without a `schema`, `@tak-ps/etl` posts to the legacy `/layer/<id>/cot` endpoint, which only applies the layer's legacy Styles and ignores its Mappings. The task publishes a single unnamed Output schema, which `@tak-ps/etl` exposes as `default`. Includes the empty submissions sent when there is nothing to send
- :rocket: No Mapping is needed: features without a matching Mapping are delivered as CoT exactly as this task builds them, so a layer that does not use Styles or Mappings sees no change. Define Mappings (schema `default`, destination `CoreFeature`) to adjust styling from CloudTAK
- :white_check_mark: Test that the task publishes the submitted schema (`test/schema.test.ts`); the existing run test also checks the submission carries the schema
- :arrow_up: Update dependencies: `@tak-ps/etl` 11.4.1, `@sinclair/typebox` 0.34.52, `eslint` 10.16.0, `typescript-eslint` 8.75.0, `tsx` 4.23.15, and raise the ranges in `package.json` to match. `npm audit` reports 0 vulnerabilities, so the `npm audit --production` CI step passes. `typescript` stays on 6.0.3, as `typescript-eslint` requires below 6.1.0
### v1.5.0 - 2026-12-07
- :bug: Callsigns no longer default to the Share ID, which put the Share ID into the callsign shown to every TAK user of the layer. A configured `CallSign` still applies to every device of the share, otherwise the name shown on the Garmin map (`Map Display Name`, then `Name`, then `inReach <last 4 of the IMEI>`) is used. Shares with several devices, such as inReach Professional accounts, now get a callsign per device when `CallSign` is left blank
- :bug: Course is no longer sent while the device is not moving (Garmin marks the heading invalid at speed 0) or when Garmin sends none. It was sent as 0 before
- :rocket: A feed that cannot be read now fails the run, after the working shares were submitted, so the layer shows the error in CloudTAK. Before, errors were logged and the run succeeded. A zero byte response from Garmin counts as a failure: that is what a wrong Share ID or a share with MapShare switched off returns. A KML document without positions, from a quiet device, is not a failure
- :rocket: The Garmin `Note` field is added to the CoT remarks when present
- :rocket: Test mode is now chosen when the image is built. The Dockerfile has an `ENABLE_TEST_MODE` build argument (default `false`) and the settings `TEST_MODE` and `TEST_DEVICES` only exist in images built with `ENABLE_TEST_MODE=true`. Images without it ignore these settings even when a layer has them stored. The `ENABLE_TEST_MODE` constant in `task.ts`, which had to be changed by hand for production, is removed. The Demo job in the deploy workflow builds with test mode, the production job without. For other environments pass `--build-arg ENABLE_TEST_MODE=true` to CloudTAK's `deploy-etl.sh`
- :rocket: Simulated test devices no longer go through a generated KML document. They produce the same device record as the real feed, and carry no Garmin portal link
- :rocket: Entries of the emergency state are removed after 7 days without a report, unless the device is still in an emergency. The state also keeps each device's callsign, so an emergency cancelled after a timeout uses the callsign and not `Device <IMEI>`
- :rocket: `task.ts` is split into `kml.ts` (fetch and parse the MapShare feed), `cot.ts` (CoT features and emergency alerts), `simulator.ts` (test devices) and `device.ts` (shared types)
- :rocket: Remove the unused `DEBUG` layer setting. The `DEBUG` environment variable still turns on event logging
- :white_check_mark: Add behaviour tests: parsing of a MapShare export (with the track line) and of several devices, invalid positions, empty and malformed responses, retries, callsign and course rules, SOS start, cancel and timeout, state pruning, test mode being limited to test builds, and a failing share failing the run. `npm test` went from 5 to 33 tests
- :arrow_up: Update `@tak-ps/etl` to 11.4.1 and `eslint` to 10.16.0, and update the other dependencies within their ranges, which clears the two `npm audit` findings (both in dev-only dependencies). `typescript` stays on 6.x because `typescript-eslint` only supports TypeScript below 6.1
- :pencil2: README: Garmin account setup (MapShare, not LiveTrack, and Professional accounts), callsigns, feed errors and test mode builds. Fix the `prviate` typo in `package.json` (now `private`) and remove the unused `ts-node` block from `tsconfig.json`
- :pencil2: The Docker image was built locally with and without `ENABLE_TEST_MODE`, and the schema was read from both images. The push to ECR with `docker buildx --build-arg` was not run

### v1.4.1 - 2026-11-24
- :arrow_up: Update `@tak-ps/etl` to `^11.4.0`. CloudTAK v14 requires ETLs to be on ETL-Base v11 or higher. v11 publishes Output schemas as named schemas, so this task needed no change for that, and the release also works with CloudTAK v13
- :arrow_up: Update the other dependencies within their existing ranges, which clears the `npm audit --production` findings that the deploy workflow checks
### v1.4.0 - 2026-10-07
- :arrow_up: Raise the `@tak-ps/etl` range from `^10.8.0` to `^10.22.2`, satisfying the `>= 10.13.0` requirement for manifest-based capabilities (the lockfile already resolved 10.22.2). `task.ts` was re-checked against the 10.22.2 API (`Task.init`, `handler`, `local`, `DataFlowType`, `InvocationType`, `SchemaType`) and needed no changes. `npm update` changed nothing further and `npm audit` reports 0 vulnerabilities
- :pencil2: `capabilities.json` was re-checked against the actual API usage in `task.ts` and is unchanged. `feature:submit` remains the only permission: only `submit()` is permission gated, while `env()`, `ephemeral()` and `setEphemeral()` are not, and the Garmin request uses the global `fetch` rather than `this.fetch`
- :pencil2: Still deliberately NOT adopting the `cloudtak-etl` CLI for the build and push. Re-verified against `@tak-ps/etl` 10.22.2: `bin/build.ts` hardcodes the destination as `tak-vpc-<Environment>-cloudtak-tasks` with no override, while the TAK.NZ ECR repository is `<stackname>-etltasks`, resolved in `etl-deploy.yml` through the `EcrEtlTasksRepoArn` CloudFormation export. Switching would push to a repository CloudTAK does not read. The manual `docker buildx build` with the `com.cloudtak.capabilities` annotation and the export lookup are kept. Adopting the CLI needs an upstream change making the repository name configurable
- :rocket: Add `.agents/` to `.dockerignore` so workflow artifacts stay out of the image build context
### v1.3.0 - 2026-10-07
- :tada: Add a `capabilities.json` manifest so CloudTAK can read the task's requirements from the image. It declares a single required permission, `feature:submit` (the only CloudTAK API call that publishes data is `submit()`; `env()` and the ephemeral state calls are not gated by a permission), 1024 MB memory / 120 s timeout, and a default `rate(1 minute)` schedule. The one minute default keeps the minute-aligned `TEST_MODE` device simulation (`MessageInterval`) working as before. It is validated against `StaticCapabilitiesSchema` from `@tak-ps/etl`, and a test guards it in CI
- :rocket: Build and push the image with `docker buildx` in the demo and production deploy jobs, embedding `capabilities.json` as the `com.cloudtak.capabilities` OCI annotation, with `docker/setup-buildx-action@v4` providing the `docker-container` builder the annotation needs. The `docker build` / `docker tag` / `docker push` sequence is replaced by a single `docker buildx build`. The image build and contents were checked locally with a plain `docker build`; the buildx annotation push itself has not been run against ECR or checked in the demo environment
- :pencil2: Deliberately NOT adopting the `cloudtak-etl` CLI from `@tak-ps/etl` for the build and push: its `bin/build.ts` hardcodes the destination ECR repository as `tak-vpc-<Environment>-cloudtak-tasks`, which does not match the `<stackname>-etltasks` repository used by TAK.NZ base-infra. The existing lookup of the repository through the `EcrEtlTasksRepoArn` CloudFormation export is kept unchanged
- :white_check_mark: Add a basic test suite (`npm test`, `node:test` run through `tsx`) covering the task's static config, input and output schemas and the manifest; the `lint` script now also covers `test/`. `npm test` was previously `exit 0`
- :rocket: Require Node 24 (`engines` `>= 24`), and use Node 24 in the lint and deploy workflows (both were still on Node 18), matching the Lambda base image
- :arrow_up: Update dependencies within their existing ranges: `@tak-ps/etl` 10.22.2, `eslint` 10.12.0 and `typescript-eslint` 8.71.1, and add `tsx` ^4.23.15 for the test runner. `npm audit` now reports 0 vulnerabilities (7 before: 3 moderate, 3 high, 1 critical). `typescript` stays on 6.0.3 as `typescript-eslint` still limits supported versions to below 6.1.0
- :rocket: Add a `.dockerignore` so `.git`, `.github`, `node_modules`, `dist`, `test`, `docs`, `.env*` and markdown files are kept out of the image build context. `capabilities.json`, `task.ts`, `package*.json` and `tsconfig.json` stay in the context
- :rocket: Use `docker/setup-buildx-action` v4 in the deploy jobs, in line with the Node.js 24 action updates in the entries below. Not yet run in CI on this version
### v5.1.0 - 2024-08-04

- :arrow_up: Update Core Deps
- :arrow_up: Update GitHub Actions to releases that run on Node.js 24, clearing the Node.js 20 deprecation warnings: `actions/checkout` v7, `actions/setup-node` v7 and `aws-actions/configure-aws-credentials` v6. `aws-actions/amazon-ecr-login` v2 already runs on Node.js 24. Not yet run in CI on these versions
- :rocket: Pin the workflow runners to `ubuntu-24.04` instead of `ubuntu-latest`, so the `ubuntu-latest` migration to Ubuntu 26 (starting October 19, 2026) does not change the build environment unannounced

### v5.0.0 - 2024-07-02

- :tada: Split EverywhereHub ETL into its own package

### v4.10.0 - 2024-06-17

- :rocket: Introduce debug options for ETL Webhooks

### v4.9.0 - 2024-06-16

- :rocket: Update incoming Webhooks URL

### v4.8.0 - 2024-05-21

- :rocket: Update to use new Share URL

### v4.7.1 - 2024-05-21

- :rocket: Log Human UI URL

### v4.7.0 - 2024-05-21

- :rocket: Increased fault tolerance

### v4.6.0 - 2024-04-17

- :rocket: Support Express@5 in ETL

### v4.5.0 - 2024-04-17

- :rocket: Additional Debug options

### v4.4.0 - 2024-04-17

- :rocket: Specify types so node Strip Types works

### v4.3.0 - 2024-04-16

- :tada: Allow running locally

### v4.2.2 - 2024-04-16

- :bug: Temp Debug

### v4.2.1 - 2024-04-16

- :bug: Temp Debug

### v4.2.0 - 2024-04-16

- :rocket: Add additional debug options

### v4.1.0 - 2024-04-16

- :bug: `Alias` is an optional field
- :arrow_up: Update all core deps

### v4.0.0

- :tada: Update to `CloudTAK@v6`

### v3.10.0

- :tada: Increase Capabilities API support

### v3.9.0

- :rocket: Add incoming/outgoing support

### v3.8.0

- :rocket: Add MapShare link if available

### v3.7.3

- :rocket: Switch to IMEI as Id is a message ID and not a device

### v3.7.2

- :rocket: Use device ID for CoT UID

### v3.7.1

- :rocket: Handle errors and return status code

### v3.7.0

- :rocket: Add strong types & submission of Webhook CoTs

### v3.6.4

- :bug: Add WebHook ID to Schema Syntax

### v3.6.3

- :arrow_up: Update ETL-Base

### v3.6.2

- :arrow_up: Update ETL-Base

### v3.6.1

- :bug: Fix TS Build Errors

### v3.6.0

- :tada: Start to sketch out WebHook Support

### v3.5.0

- :rocket: Add password support for Garmin KML
- :arrow_up: Update all deps

### v3.4.1

- :arrow_up: Remove Legacy ESLint

### v3.4.0

- :arrow_up: Update to latest ETL Base

### v3.3.0

- :rocket: Use metadata

### v3.2.0

- :rocket: Add `inreachReceive` time

### v3.1.4

- :arrow_up: Update ETL Base

### v3.1.3

- :arrow_up: Update Core Deps

### v3.1.2

- :arrow_up: Update Core Deps

### v3.1.1

- :arrow_up: Update Core Deps

### v3.1.0

- :rocket: Add additional properties including `Course` and `Speed`

### v3.0.0

- :rocket: Update in latest token format

### v2.0.1

- :bug: Continue on parsing error

### v2.0.0

- :rocket: Update to ETL@2

### v1.6.1

- :rocket: Add increased logging

### v1.6.0

- :tada: Parse XML Document

### v1.5.2

- :bug: Fix Schema Statement

### v1.5.1

- :rocket: Add `CallSign` field and display as simple table

### v1.5.0

- :tada: Initial Commit
