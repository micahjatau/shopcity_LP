# Dependabot Security Alert Backlog — snapshot 2027-01-01

**State:** Separate security backlog; not part of P8-C/P8-G approval or acceptance. Read-only GitHub API snapshot of open alerts for `micahjatau/shopcity_LP`; counts can change. No alert was dismissed, snoozed, patched, or otherwise modified by this inventory. Triage and remediation require normal security review and CI.

## Snapshot

- Open alerts inventoried: **143**
- Severity: **5 critical, 53 high, 66 medium, 19 low**
- Scope: **28 runtime / 115 development**
- Manifests: root `package-lock.json` (85 alerts); `apps/web/package-lock.json` (58 alerts).
- This is alert count, not unique-vulnerability or unique-package count; duplicate advisories across manifests/versions may appear as separate alerts.

## Triage backlog

1. **P0 — 5 critical alerts:** identify reachable code paths, exposed surfaces, and patched versions immediately; isolate/mitigate if no safe patch; land minimal fixes with tests and security review. Do not dismiss based only on development scope.
2. **P1 — 53 high alerts:** prioritize 6 runtime and 47 development alerts by reachability, exploit prerequisites, internet exposure, and fix availability; patch transitive dependency roots where possible.
3. **P2 — 66 medium alerts:** 19 runtime and 47 development; group by dependency root and lockfile, resolve within security-owner-approved timelines.
4. **P3 — 19 low alerts:** development scope; batch compatible upgrades after P0–P2 review.
5. For every remediation: assign owner/due date, identify direct/transitive dependency and affected app, review `first_patched_version`, update lockfile with package-manager tooling, run affected tests/build/lint and security scan, inspect SBOM/production bundle impact, open PR, and verify alert closure after merge. If no patch exists, document compensating controls and an expiry/review date; do not silently dismiss.

## Concentration (counts by package; not a remediation order)

| Package                     | Open alerts |
| --------------------------- | ----------: |
| `undici`                    |          36 |
| `tar`                       |          20 |
| `hono`                      |          13 |
| `next`                      |           9 |
| `domutils`                  |           9 |
| `cross-spawn`               |           6 |
| `minimatch`                 |           5 |
| `@modelcontextprotocol/sdk` |           4 |
| `fast-uri`                  |           4 |
| `@hono/node-server`         |           4 |
| `systeminformation`         |           3 |
| `js-yaml`                   |           2 |
| `smol-toml`                 |           2 |
| `markdown-it`               |           2 |
| `axios`                     |           2 |
| `brace-expansion`           |           2 |
| `qs`                        |           2 |
| `glob`                      |           2 |
| `protobufjs`                |           2 |
| `source-map-js`             |           1 |
| `sharp`                     |           1 |
| `es-toolkit`                |           1 |
| `uuid`                      |           1 |
| `csv-parse`                 |           1 |
| `@fastify/busboy`           |           1 |
| `i18next`                   |           1 |
| `terser`                    |           1 |
| `css-what`                  |           1 |
| `semver`                    |           1 |
| `cron-parser`               |           1 |
| `postcss-selector-parser`   |           1 |
| `@tootallnate/once`         |           1 |
| `esbuild`                   |           1 |

## Itemized snapshot

|                                                                     Alert | Severity | Package                     | Scope       | Manifest                     | Vulnerable range        | First patched | Advisory                              |
| ------------------------------------------------------------------------: | -------- | --------------------------- | ----------- | ---------------------------- | ----------------------- | ------------- | ------------------------------------- |
| [#111](https://github.com/micahjatau/shopcity_LP/security/dependabot/111) | critical | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 13.4.0, < 15.5.24`  | `15.5.24`     | GHSA-p293-qw3h-jr36 / CVE-2026-75604  |
| [#112](https://github.com/micahjatau/shopcity_LP/security/dependabot/112) | critical | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 10.0.0, < 15.5.24`  | `15.5.24`     | GHSA-2xp9-vwfh-vxw4                   |
| [#217](https://github.com/micahjatau/shopcity_LP/security/dependabot/217) | critical | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 10.0.0, <= 15.5.27` | `15.5.28`     | GHSA-2464-fhr4-w9xw                   |
| [#292](https://github.com/micahjatau/shopcity_LP/security/dependabot/292) | critical | `cross-spawn`               | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.1.0`     | `7.1.0`       | GHSA-ghv9-86vm-4v8m / CVE-2026-137199 |
| [#296](https://github.com/micahjatau/shopcity_LP/security/dependabot/296) | critical | `cross-spawn`               | development | `package-lock.json`          | `>= 7.0.0, < 7.1.0`     | `7.1.0`       | GHSA-ghv9-86vm-4v8m / CVE-2026-137199 |
|     [#9](https://github.com/micahjatau/shopcity_LP/security/dependabot/9) | high     | `minimatch`                 | development | `package-lock.json`          | `>= 10.0.0, < 10.2.3`   | `10.2.3`      | GHSA-7r86-cg39-jmmj / CVE-2026-27903  |
| [#113](https://github.com/micahjatau/shopcity_LP/security/dependabot/113) | high     | `js-yaml`                   | development | `apps/web/package-lock.json` | `>= 4.0.0, < 4.3.2`     | `4.3.2`       | GHSA-2883-xcg3-v3hh / CVE-2026-84375  |
| [#118](https://github.com/micahjatau/shopcity_LP/security/dependabot/118) | high     | `smol-toml`                 | development | `package-lock.json`          | `<= 1.7.0`              | `1.7.1`       | GHSA-7w5x-hrqm-74c2 / CVE-2026-85730  |
| [#142](https://github.com/micahjatau/shopcity_LP/security/dependabot/142) | high     | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.24.1, < 7.29.1`   | `7.29.1`      | GHSA-w293-vg96-wgc3 / CVE-2026-84961  |
| [#190](https://github.com/micahjatau/shopcity_LP/security/dependabot/190) | high     | `source-map-js`             | runtime     | `apps/web/package-lock.json` | `>= 1.0.0, < 1.2.2`     | `1.2.2`       | GHSA-68fv-2mgg-jv7q / CVE-2026-93749  |
| [#197](https://github.com/micahjatau/shopcity_LP/security/dependabot/197) | high     | `markdown-it`               | development | `package-lock.json`          | `>= 14.1.0, < 14.3.3`   | `14.3.3`      | GHSA-gfr2-rv44-r23c / CVE-2026-111758 |
| [#209](https://github.com/micahjatau/shopcity_LP/security/dependabot/209) | high     | `sharp`                     | runtime     | `apps/web/package-lock.json` | `< 0.35.5`              | `0.35.5`      | GHSA-wq5f-xc86-pv6w                   |
| [#210](https://github.com/micahjatau/shopcity_LP/security/dependabot/210) | high     | `@modelcontextprotocol/sdk` | development | `apps/web/package-lock.json` | `>= 1.12.0, < 1.31.0`   | `1.31.0`      | GHSA-6qxp-vccf-f47h / CVE-2026-104850 |
| [#213](https://github.com/micahjatau/shopcity_LP/security/dependabot/213) | high     | `@modelcontextprotocol/sdk` | development | `apps/web/package-lock.json` | `>= 1.24.0, < 1.32.0`   | `1.32.0`      | GHSA-22jm-h49p-29qw / CVE-2026-111767 |
| [#216](https://github.com/micahjatau/shopcity_LP/security/dependabot/216) | high     | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 13.0.0, <= 15.5.27` | `15.5.28`     | GHSA-p3m5-59mp-jv5r / CVE-2026-94482  |
| [#227](https://github.com/micahjatau/shopcity_LP/security/dependabot/227) | high     | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.18.0, < 7.30.1`   | `7.30.1`      | GHSA-xjj6-f33q-929c / CVE-2026-109869 |
| [#232](https://github.com/micahjatau/shopcity_LP/security/dependabot/232) | high     | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-qrxm-fqhp-jwvm / CVE-2026-87018  |
| [#233](https://github.com/micahjatau/shopcity_LP/security/dependabot/233) | high     | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-2m5v-pch6-74hx / CVE-2026-109383 |
| [#234](https://github.com/micahjatau/shopcity_LP/security/dependabot/234) | high     | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-4w7w-5xrc-9h26 / CVE-2026-109829 |
| [#245](https://github.com/micahjatau/shopcity_LP/security/dependabot/245) | high     | `undici`                    | development | `package-lock.json`          | `>= 6.23.0, < 6.29.1`   | `6.29.1`      | GHSA-xjj6-f33q-929c / CVE-2026-109869 |
| [#246](https://github.com/micahjatau/shopcity_LP/security/dependabot/246) | high     | `undici`                    | development | `package-lock.json`          | `>= 7.18.0, < 7.30.1`   | `7.30.1`      | GHSA-xjj6-f33q-929c / CVE-2026-109869 |
| [#247](https://github.com/micahjatau/shopcity_LP/security/dependabot/247) | high     | `undici`                    | development | `package-lock.json`          | `>= 8.0.0, < 8.12.2`    | `8.12.2`      | GHSA-xjj6-f33q-929c / CVE-2026-109869 |
| [#254](https://github.com/micahjatau/shopcity_LP/security/dependabot/254) | high     | `undici`                    | development | `package-lock.json`          | `>= 4.2.1, < 6.29.1`    | `6.29.1`      | GHSA-qrxm-fqhp-jwvm / CVE-2026-87018  |
| [#255](https://github.com/micahjatau/shopcity_LP/security/dependabot/255) | high     | `undici`                    | development | `package-lock.json`          | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-qrxm-fqhp-jwvm / CVE-2026-87018  |
| [#256](https://github.com/micahjatau/shopcity_LP/security/dependabot/256) | high     | `undici`                    | development | `package-lock.json`          | `>= 8.0.0, < 8.12.2`    | `8.12.2`      | GHSA-qrxm-fqhp-jwvm / CVE-2026-87018  |
| [#257](https://github.com/micahjatau/shopcity_LP/security/dependabot/257) | high     | `undici`                    | development | `package-lock.json`          | `>= 4.0.0, < 6.29.1`    | `6.29.1`      | GHSA-2m5v-pch6-74hx / CVE-2026-109383 |
| [#258](https://github.com/micahjatau/shopcity_LP/security/dependabot/258) | high     | `undici`                    | development | `package-lock.json`          | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-2m5v-pch6-74hx / CVE-2026-109383 |
| [#259](https://github.com/micahjatau/shopcity_LP/security/dependabot/259) | high     | `undici`                    | development | `package-lock.json`          | `>= 8.0.0, < 8.12.2`    | `8.12.2`      | GHSA-2m5v-pch6-74hx / CVE-2026-109383 |
| [#260](https://github.com/micahjatau/shopcity_LP/security/dependabot/260) | high     | `undici`                    | development | `package-lock.json`          | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-4w7w-5xrc-9h26 / CVE-2026-109829 |
| [#261](https://github.com/micahjatau/shopcity_LP/security/dependabot/261) | high     | `undici`                    | development | `package-lock.json`          | `>= 8.0.0, < 8.12.2`    | `8.12.2`      | GHSA-4w7w-5xrc-9h26 / CVE-2026-109829 |
| [#264](https://github.com/micahjatau/shopcity_LP/security/dependabot/264) | high     | `systeminformation`         | development | `apps/web/package-lock.json` | `< 5.33.16`             | `5.33.16`     | GHSA-3f7j-7jwc-fxfj / CVE-2026-116576 |
| [#291](https://github.com/micahjatau/shopcity_LP/security/dependabot/291) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.5.22, < 8.0.0`    | `8.0.0`       | GHSA-25mm-r35j-6hgm / CVE-2026-140252 |
| [#300](https://github.com/micahjatau/shopcity_LP/security/dependabot/300) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.5.22, < 8.0.0`    | `8.0.0`       | GHSA-98v3-7xjr-fg83 / CVE-2026-140251 |
| [#301](https://github.com/micahjatau/shopcity_LP/security/dependabot/301) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.5.5, < 8.0.0`     | `8.0.0`       | GHSA-3wwj-8j6r-q339 / CVE-2026-140250 |
| [#302](https://github.com/micahjatau/shopcity_LP/security/dependabot/302) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.5.5, < 8.0.0`     | `8.0.0`       | GHSA-4pf9-5fpx-xmr6 / CVE-2026-140249 |
| [#303](https://github.com/micahjatau/shopcity_LP/security/dependabot/303) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.5.22, < 8.0.0`    | `8.0.0`       | GHSA-6wwr-g865-f46r / CVE-2026-140248 |
| [#304](https://github.com/micahjatau/shopcity_LP/security/dependabot/304) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-gvrf-jx37-rjv5 / CVE-2026-140247 |
| [#305](https://github.com/micahjatau/shopcity_LP/security/dependabot/305) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-hqgx-p3r3-2cfg / CVE-2026-140246 |
| [#306](https://github.com/micahjatau/shopcity_LP/security/dependabot/306) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.5.5, < 8.0.0`     | `8.0.0`       | GHSA-jmj2-9c5q-vw73 / CVE-2026-140245 |
| [#307](https://github.com/micahjatau/shopcity_LP/security/dependabot/307) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-mhqm-9wj8-w7r4 / CVE-2026-140244 |
| [#308](https://github.com/micahjatau/shopcity_LP/security/dependabot/308) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.0.0, < 7.5.24`    | `7.5.24`      | GHSA-ph3c-p786-j4rp / CVE-2026-140242 |
| [#310](https://github.com/micahjatau/shopcity_LP/security/dependabot/310) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.2`               | `8.0.2`       | GHSA-7c32-79xj-j3jp / CVE-2026-140240 |
| [#311](https://github.com/micahjatau/shopcity_LP/security/dependabot/311) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-ffhw-4r4q-5cwv / CVE-2026-140239 |
| [#312](https://github.com/micahjatau/shopcity_LP/security/dependabot/312) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-mpg7-vg3p-wc3m / CVE-2026-140238 |
| [#314](https://github.com/micahjatau/shopcity_LP/security/dependabot/314) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-qv2w-fc3h-pm27 / CVE-2026-140236 |
| [#315](https://github.com/micahjatau/shopcity_LP/security/dependabot/315) | high     | `tar`                       | development | `package-lock.json`          | `>= 7.5.0, < 8.0.0`     | `8.0.0`       | GHSA-rgjp-p5j7-w36x / CVE-2026-140235 |
| [#316](https://github.com/micahjatau/shopcity_LP/security/dependabot/316) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-wpwg-r92p-fjjh / CVE-2026-140234 |
| [#319](https://github.com/micahjatau/shopcity_LP/security/dependabot/319) | high     | `cross-spawn`               | development | `package-lock.json`          | `>= 7.0.4, < 7.1.0`     | `7.1.0`       | GHSA-m6qr-m48x-3xhh / CVE-2026-137198 |
| [#320](https://github.com/micahjatau/shopcity_LP/security/dependabot/320) | high     | `cross-spawn`               | development | `apps/web/package-lock.json` | `>= 7.0.4, < 7.1.0`     | `7.1.0`       | GHSA-m6qr-m48x-3xhh / CVE-2026-137198 |
| [#328](https://github.com/micahjatau/shopcity_LP/security/dependabot/328) | high     | `cross-spawn`               | development | `package-lock.json`          | `>= 7.0.0, < 7.1.1`     | `7.1.1`       | GHSA-w3gc-668g-rf8f / CVE-2026-137197 |
| [#329](https://github.com/micahjatau/shopcity_LP/security/dependabot/329) | high     | `cross-spawn`               | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.1.1`     | `7.1.1`       | GHSA-w3gc-668g-rf8f / CVE-2026-137197 |
| [#330](https://github.com/micahjatau/shopcity_LP/security/dependabot/330) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-343g-5v7x-x325 / CVE-2026-140118 |
| [#331](https://github.com/micahjatau/shopcity_LP/security/dependabot/331) | high     | `tar`                       | development | `package-lock.json`          | `< 8.0.0`               | `8.0.0`       | GHSA-5qxq-cgm8-6j7r / CVE-2026-140119 |
| [#340](https://github.com/micahjatau/shopcity_LP/security/dependabot/340) | high     | `es-toolkit`                | development | `package-lock.json`          | `>= 1.26.0, < 1.53.1`   | `1.53.1`      | GHSA-mc5p-3gj7-h877 / CVE-2026-144776 |
| [#348](https://github.com/micahjatau/shopcity_LP/security/dependabot/348) | high     | `axios`                     | runtime     | `package-lock.json`          | `>= 1.7.6, < 1.21.0`    | `1.21.0`      | GHSA-6746-99mh-37fc / CVE-2026-139876 |
| [#350](https://github.com/micahjatau/shopcity_LP/security/dependabot/350) | high     | `domutils`                  | runtime     | `apps/web/package-lock.json` | `>= 2.8.0, <= 4.0.2`    | `4.1.0`       | GHSA-67qx-9g9r-35qr / CVE-2026-145164 |
| [#356](https://github.com/micahjatau/shopcity_LP/security/dependabot/356) | high     | `domutils`                  | development | `package-lock.json`          | `>= 1.3.0, <= 4.0.2`    | `4.1.0`       | GHSA-42h4-gpjh-8xhf / CVE-2026-145165 |
| [#357](https://github.com/micahjatau/shopcity_LP/security/dependabot/357) | high     | `domutils`                  | runtime     | `apps/web/package-lock.json` | `>= 1.3.0, <= 4.0.2`    | `4.1.0`       | GHSA-42h4-gpjh-8xhf / CVE-2026-145165 |
|     [#2](https://github.com/micahjatau/shopcity_LP/security/dependabot/2) | medium   | `undici`                    | development | `package-lock.json`          | `>= 4.5.0, < 5.28.5`    | `5.28.5`      | GHSA-c76h-2ccp-4975 / CVE-2025-22150  |
|   [#12](https://github.com/micahjatau/shopcity_LP/security/dependabot/12) | medium   | `undici`                    | development | `package-lock.json`          | `< 6.24.0`              | `6.24.0`      | GHSA-2mjp-6q6p-2qxm / CVE-2026-1525   |
|   [#13](https://github.com/micahjatau/shopcity_LP/security/dependabot/13) | medium   | `undici`                    | development | `package-lock.json`          | `< 6.24.0`              | `6.24.0`      | GHSA-4992-7rv2-5pvq / CVE-2026-1527   |
|   [#20](https://github.com/micahjatau/shopcity_LP/security/dependabot/20) | medium   | `uuid`                      | development | `package-lock.json`          | `< 11.1.1`              | `11.1.1`      | GHSA-w5hq-g745-h8pq / CVE-2026-41907  |
|   [#26](https://github.com/micahjatau/shopcity_LP/security/dependabot/26) | medium   | `undici`                    | development | `package-lock.json`          | `< 6.27.0`              | `6.27.0`      | GHSA-p88m-4jfj-68fv / CVE-2026-9679   |
|   [#53](https://github.com/micahjatau/shopcity_LP/security/dependabot/53) | medium   | `undici`                    | development | `package-lock.json`          | `< 6.28.0`              | `6.28.0`      | GHSA-8xcm-r25x-g524 / CVE-2026-16728  |
|   [#56](https://github.com/micahjatau/shopcity_LP/security/dependabot/56) | medium   | `undici`                    | development | `package-lock.json`          | `< 6.28.0`              | `6.28.0`      | GHSA-v3r7-h72x-cjcm / CVE-2026-16729  |
|   [#61](https://github.com/micahjatau/shopcity_LP/security/dependabot/61) | medium   | `undici`                    | development | `package-lock.json`          | `< 6.28.0`              | `6.28.0`      | GHSA-m8rv-5g2x-5cg5 / CVE-2026-15157  |
| [#110](https://github.com/micahjatau/shopcity_LP/security/dependabot/110) | medium   | `csv-parse`                 | development | `package-lock.json`          | `< 7.0.2`               | `7.0.2`       | GHSA-8cw4-87c7-c6xx / CVE-2026-85063  |
| [#127](https://github.com/micahjatau/shopcity_LP/security/dependabot/127) | medium   | `js-yaml`                   | runtime     | `package-lock.json`          | `>= 5.0.0, <= 5.4.0`    | `5.4.1`       | GHSA-r3ph-w7gj-g6xm                   |
| [#146](https://github.com/micahjatau/shopcity_LP/security/dependabot/146) | medium   | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.11.0, < 7.29.1`   | `7.29.1`      | GHSA-pmjh-fq2x-6v4x / CVE-2026-18149  |
| [#156](https://github.com/micahjatau/shopcity_LP/security/dependabot/156) | medium   | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.29.1`    | `7.29.1`      | GHSA-2jfj-6hjv-fm6j / CVE-2026-84933  |
| [#183](https://github.com/micahjatau/shopcity_LP/security/dependabot/183) | medium   | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 15.0.0, < 15.5.27`  | `15.5.27`     | GHSA-4jqv-mc3x-m676 / CVE-2026-94543  |
| [#184](https://github.com/micahjatau/shopcity_LP/security/dependabot/184) | medium   | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 15.0.0, < 15.5.27`  | `15.5.27`     | GHSA-mcj8-r9mp-w47p / CVE-2026-94484  |
| [#188](https://github.com/micahjatau/shopcity_LP/security/dependabot/188) | medium   | `brace-expansion`           | development | `apps/web/package-lock.json` | `< 1.1.21`              | `1.1.21`      | GHSA-q2hr-2g5m-vwhr / CVE-2026-102277 |
| [#208](https://github.com/micahjatau/shopcity_LP/security/dependabot/208) | medium   | `brace-expansion`           | development | `apps/web/package-lock.json` | `>= 4.0.0, < 5.0.12`    | `5.0.12`      | GHSA-q2hr-2g5m-vwhr / CVE-2026-102277 |
| [#211](https://github.com/micahjatau/shopcity_LP/security/dependabot/211) | medium   | `hono`                      | development | `apps/web/package-lock.json` | `>= 4.12.4, < 4.13.11`  | `4.13.11`     | GHSA-5r4p-p66f-jhc7 / CVE-2026-111757 |
| [#212](https://github.com/micahjatau/shopcity_LP/security/dependabot/212) | medium   | `@modelcontextprotocol/sdk` | development | `apps/web/package-lock.json` | `< 1.32.0`              | `1.32.0`      | GHSA-6prh-2h8m-c8cw / CVE-2026-111769 |
| [#214](https://github.com/micahjatau/shopcity_LP/security/dependabot/214) | medium   | `@modelcontextprotocol/sdk` | development | `apps/web/package-lock.json` | `>= 1.6.0, < 1.32.0`    | `1.32.0`      | GHSA-rvq5-wwqv-78pq / CVE-2026-111771 |
| [#222](https://github.com/micahjatau/shopcity_LP/security/dependabot/222) | medium   | `fast-uri`                  | development | `apps/web/package-lock.json` | `>= 3.1.3, < 3.1.9`     | `3.1.9`       | GHSA-wjr9-j795-jxcr / CVE-2026-110180 |
| [#224](https://github.com/micahjatau/shopcity_LP/security/dependabot/224) | medium   | `fast-uri`                  | development | `apps/web/package-lock.json` | `>= 3.0.0, < 3.1.9`     | `3.1.9`       | GHSA-w74x-v6f9-j3xg / CVE-2026-110306 |
| [#228](https://github.com/micahjatau/shopcity_LP/security/dependabot/228) | medium   | `qs`                        | development | `apps/web/package-lock.json` | `>= 6.7.0, <= 6.16.0`   | `6.16.1`      | GHSA-6pq8-jhm2-2vcw / CVE-2026-110816 |
| [#231](https://github.com/micahjatau/shopcity_LP/security/dependabot/231) | medium   | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-9fm3-97px-rjf6 / CVE-2026-109932 |
| [#235](https://github.com/micahjatau/shopcity_LP/security/dependabot/235) | medium   | `@fastify/busboy`           | development | `package-lock.json`          | `< 3.2.2`               | `3.2.2`       | GHSA-gxm5-99cw-xjw9 / CVE-2026-74866  |
| [#236](https://github.com/micahjatau/shopcity_LP/security/dependabot/236) | medium   | `smol-toml`                 | development | `package-lock.json`          | `<= 1.8.0`              | `1.9.0`       | GHSA-r4xh-jqrq-34v2                   |
| [#248](https://github.com/micahjatau/shopcity_LP/security/dependabot/248) | medium   | `qs`                        | runtime     | `package-lock.json`          | `>= 6.7.0, <= 6.16.0`   | `6.16.1`      | GHSA-6pq8-jhm2-2vcw / CVE-2026-110816 |
| [#251](https://github.com/micahjatau/shopcity_LP/security/dependabot/251) | medium   | `undici`                    | development | `package-lock.json`          | `>= 5.15.0, < 6.29.1`   | `6.29.1`      | GHSA-9fm3-97px-rjf6 / CVE-2026-109932 |
| [#252](https://github.com/micahjatau/shopcity_LP/security/dependabot/252) | medium   | `undici`                    | development | `package-lock.json`          | `>= 7.0.0, < 7.30.1`    | `7.30.1`      | GHSA-9fm3-97px-rjf6 / CVE-2026-109932 |
| [#253](https://github.com/micahjatau/shopcity_LP/security/dependabot/253) | medium   | `undici`                    | development | `package-lock.json`          | `>= 8.0.0, < 8.12.2`    | `8.12.2`      | GHSA-9fm3-97px-rjf6 / CVE-2026-109932 |
| [#262](https://github.com/micahjatau/shopcity_LP/security/dependabot/262) | medium   | `systeminformation`         | development | `apps/web/package-lock.json` | `< 5.33.13`             | `5.33.13`     | GHSA-7648-jmwf-vw7j / CVE-2026-116674 |
| [#265](https://github.com/micahjatau/shopcity_LP/security/dependabot/265) | medium   | `@hono/node-server`         | development | `package-lock.json`          | `>= 1.19.10, < 2.1.3`   | `2.1.3`       | GHSA-rmxm-3fg6-px4f / CVE-2026-118663 |
| [#266](https://github.com/micahjatau/shopcity_LP/security/dependabot/266) | medium   | `@hono/node-server`         | development | `apps/web/package-lock.json` | `>= 1.19.10, < 2.1.3`   | `2.1.3`       | GHSA-rmxm-3fg6-px4f / CVE-2026-118663 |
| [#267](https://github.com/micahjatau/shopcity_LP/security/dependabot/267) | medium   | `@hono/node-server`         | development | `apps/web/package-lock.json` | `>= 2.0.0, < 2.1.6`     | `2.1.6`       | GHSA-jpvv-r467-5p4w / CVE-2026-126210 |
| [#269](https://github.com/micahjatau/shopcity_LP/security/dependabot/269) | medium   | `@hono/node-server`         | development | `package-lock.json`          | `< 1.19.18`             | `1.19.18`     | GHSA-jpvv-r467-5p4w / CVE-2026-126210 |
| [#270](https://github.com/micahjatau/shopcity_LP/security/dependabot/270) | medium   | `hono`                      | development | `apps/web/package-lock.json` | `>= 4.5.1, <= 4.13.15`  | `4.13.16`     | GHSA-4h7h-rv7c-7m2v / CVE-2026-126356 |
| [#272](https://github.com/micahjatau/shopcity_LP/security/dependabot/272) | medium   | `hono`                      | development | `apps/web/package-lock.json` | `>= 4.1.4, <= 4.13.15`  | `4.13.16`     | GHSA-h7mg-cq63-vhpq / CVE-2026-126358 |
| [#273](https://github.com/micahjatau/shopcity_LP/security/dependabot/273) | medium   | `hono`                      | development | `apps/web/package-lock.json` | `< 4.13.16`             | `4.13.16`     | GHSA-4m76-xfj5-7975 / CVE-2026-126357 |
| [#274](https://github.com/micahjatau/shopcity_LP/security/dependabot/274) | medium   | `hono`                      | development | `apps/web/package-lock.json` | `< 4.13.16`             | `4.13.16`     | GHSA-46wx-v44x-9hh2 / CVE-2026-126355 |
| [#275](https://github.com/micahjatau/shopcity_LP/security/dependabot/275) | medium   | `hono`                      | development | `package-lock.json`          | `>= 4.5.1, <= 4.13.15`  | `4.13.16`     | GHSA-4h7h-rv7c-7m2v / CVE-2026-126356 |
| [#276](https://github.com/micahjatau/shopcity_LP/security/dependabot/276) | medium   | `hono`                      | development | `package-lock.json`          | `>= 4.1.4, <= 4.13.15`  | `4.13.16`     | GHSA-h7mg-cq63-vhpq / CVE-2026-126358 |
| [#278](https://github.com/micahjatau/shopcity_LP/security/dependabot/278) | medium   | `hono`                      | development | `package-lock.json`          | `< 4.13.16`             | `4.13.16`     | GHSA-4m76-xfj5-7975 / CVE-2026-126357 |
| [#279](https://github.com/micahjatau/shopcity_LP/security/dependabot/279) | medium   | `hono`                      | development | `package-lock.json`          | `< 4.13.16`             | `4.13.16`     | GHSA-46wx-v44x-9hh2 / CVE-2026-126355 |
| [#281](https://github.com/micahjatau/shopcity_LP/security/dependabot/281) | medium   | `minimatch`                 | runtime     | `apps/web/package-lock.json` | `>= 7.0.0, < 11.0.1`    | `11.0.1`      | GHSA-g3hv-75wg-m249 / CVE-2026-118764 |
| [#284](https://github.com/micahjatau/shopcity_LP/security/dependabot/284) | medium   | `minimatch`                 | runtime     | `package-lock.json`          | `>= 7.0.0, < 11.0.1`    | `11.0.1`      | GHSA-g3hv-75wg-m249 / CVE-2026-118764 |
| [#286](https://github.com/micahjatau/shopcity_LP/security/dependabot/286) | medium   | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 15.0.0, <= 15.5.28` | `15.5.29`     | GHSA-f3mh-rxg3-f5g2 / CVE-2026-119346 |
| [#287](https://github.com/micahjatau/shopcity_LP/security/dependabot/287) | medium   | `next`                      | runtime     | `apps/web/package-lock.json` | `>= 15.0.0, <= 15.5.28` | `15.5.29`     | GHSA-7qx7-33qx-rqx2 / CVE-2026-119347 |
| [#288](https://github.com/micahjatau/shopcity_LP/security/dependabot/288) | medium   | `i18next`                   | development | `package-lock.json`          | `< 26.3.4`              | `26.3.4`      | GHSA-6jcc-5g8w-32mx / CVE-2026-63402  |
| [#289](https://github.com/micahjatau/shopcity_LP/security/dependabot/289) | medium   | `next`                      | runtime     | `apps/web/package-lock.json` | `<= 15.5.28`            | `15.5.29`     | GHSA-pc58-hwjq-p385 / CVE-2026-119348 |
| [#290](https://github.com/micahjatau/shopcity_LP/security/dependabot/290) | medium   | `glob`                      | runtime     | `package-lock.json`          | `>= 13.0.5, <= 14.0.5`  | `14.0.6`      | GHSA-qxr8-q827-836c / CVE-2026-137196 |
| [#293](https://github.com/micahjatau/shopcity_LP/security/dependabot/293) | medium   | `minimatch`                 | development | `apps/web/package-lock.json` | `>= 7.4.0, <= 11.0.7`   | `11.0.8`      | GHSA-c859-jr93-m5j4 / CVE-2026-140006 |
| [#295](https://github.com/micahjatau/shopcity_LP/security/dependabot/295) | medium   | `glob`                      | runtime     | `package-lock.json`          | `>= 9.0.0, < 13.0.7`    | `13.0.7`      | GHSA-3g3m-2fjr-6pw4 / CVE-2026-118773 |
| [#297](https://github.com/micahjatau/shopcity_LP/security/dependabot/297) | medium   | `minimatch`                 | runtime     | `package-lock.json`          | `>= 7.4.0, <= 11.0.7`   | `11.0.8`      | GHSA-c859-jr93-m5j4 / CVE-2026-140006 |
| [#299](https://github.com/micahjatau/shopcity_LP/security/dependabot/299) | medium   | `terser`                    | development | `package-lock.json`          | `>= 5.0.0, < 5.51.3`    | `5.51.3`      | GHSA-6jpm-p5cq-9q44 / CVE-2026-140012 |
| [#313](https://github.com/micahjatau/shopcity_LP/security/dependabot/313) | medium   | `tar`                       | development | `package-lock.json`          | `>= 7.0.0, < 8.0.0`     | `8.0.0`       | GHSA-p96f-8xj2-g85p / CVE-2026-140237 |
| [#333](https://github.com/micahjatau/shopcity_LP/security/dependabot/333) | medium   | `css-what`                  | development | `package-lock.json`          | `>= 3.0.0, < 8.1.0`     | `8.1.0`       | GHSA-4x64-245j-54h4 / CVE-2026-141401 |
| [#336](https://github.com/micahjatau/shopcity_LP/security/dependabot/336) | medium   | `semver`                    | runtime     | `package-lock.json`          | `>= 7.0.0, < 7.8.6`     | `7.8.6`       | GHSA-rfgr-cjwv-66j6 / CVE-2026-137201 |
| [#337](https://github.com/micahjatau/shopcity_LP/security/dependabot/337) | medium   | `cron-parser`               | runtime     | `package-lock.json`          | `<= 5.10.0`             | `5.10.1`      | GHSA-r9w7-75q6-r884 / CVE-2026-137058 |
| [#345](https://github.com/micahjatau/shopcity_LP/security/dependabot/345) | medium   | `postcss-selector-parser`   | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.1.8`     | `7.1.8`       | GHSA-67xj-gfww-g738 / CVE-2026-144684 |
| [#346](https://github.com/micahjatau/shopcity_LP/security/dependabot/346) | medium   | `domutils`                  | development | `package-lock.json`          | `>= 3.1.0, <= 4.0.2`    | `4.1.0`       | GHSA-qx47-vpjg-465w / CVE-2026-145168 |
| [#347](https://github.com/micahjatau/shopcity_LP/security/dependabot/347) | medium   | `domutils`                  | runtime     | `apps/web/package-lock.json` | `>= 3.1.0, <= 4.0.2`    | `4.1.0`       | GHSA-qx47-vpjg-465w / CVE-2026-145168 |
| [#351](https://github.com/micahjatau/shopcity_LP/security/dependabot/351) | medium   | `axios`                     | runtime     | `package-lock.json`          | `>= 1.0.0, < 1.22.0`    | `1.22.0`      | GHSA-26pv-57r2-4g6r / CVE-2026-144616 |
| [#353](https://github.com/micahjatau/shopcity_LP/security/dependabot/353) | medium   | `domutils`                  | development | `package-lock.json`          | `>= 1.5.0, <= 4.0.2`    | `4.1.0`       | GHSA-pvqx-4ghw-x6gp / CVE-2026-145158 |
| [#354](https://github.com/micahjatau/shopcity_LP/security/dependabot/354) | medium   | `domutils`                  | runtime     | `apps/web/package-lock.json` | `>= 1.5.0, <= 4.0.2`    | `4.1.0`       | GHSA-pvqx-4ghw-x6gp / CVE-2026-145158 |
| [#355](https://github.com/micahjatau/shopcity_LP/security/dependabot/355) | medium   | `tar`                       | development | `package-lock.json`          | `>= 7.0.0, < 8.1.4`     | `8.1.4`       | GHSA-5vw7-xqq4-x9hg / CVE-2026-162093 |
| [#359](https://github.com/micahjatau/shopcity_LP/security/dependabot/359) | medium   | `domutils`                  | runtime     | `apps/web/package-lock.json` | `>= 1.1.0, <= 4.0.2`    | `4.1.0`       | GHSA-f3vc-4w2g-4762 / CVE-2026-145167 |
| [#361](https://github.com/micahjatau/shopcity_LP/security/dependabot/361) | medium   | `domutils`                  | runtime     | `apps/web/package-lock.json` | `>= 1.0.0, <= 4.0.2`    | `4.1.0`       | GHSA-5pwf-qwq7-cwxj / CVE-2026-145166 |
|     [#3](https://github.com/micahjatau/shopcity_LP/security/dependabot/3) | low      | `undici`                    | development | `package-lock.json`          | `< 5.29.0`              | `5.29.0`      | GHSA-cxrh-j4jr-qwg3 / CVE-2025-47279  |
|   [#19](https://github.com/micahjatau/shopcity_LP/security/dependabot/19) | low      | `@tootallnate/once`         | development | `package-lock.json`          | `< 2.0.1`               | `2.0.1`       | GHSA-vpq2-c234-7xj6 / CVE-2026-3449   |
|   [#21](https://github.com/micahjatau/shopcity_LP/security/dependabot/21) | low      | `esbuild`                   | development | `package-lock.json`          | `>= 0.27.3, < 0.28.1`   | `0.28.1`      | GHSA-g7r4-m6w7-qqqr                   |
|   [#24](https://github.com/micahjatau/shopcity_LP/security/dependabot/24) | low      | `undici`                    | development | `package-lock.json`          | `< 6.27.0`              | `6.27.0`      | GHSA-35p6-xmwp-9g52 / CVE-2026-6733   |
|   [#27](https://github.com/micahjatau/shopcity_LP/security/dependabot/27) | low      | `undici`                    | development | `package-lock.json`          | `< 6.27.0`              | `6.27.0`      | GHSA-g8m3-5g58-fq7m / CVE-2026-11525  |
| [#139](https://github.com/micahjatau/shopcity_LP/security/dependabot/139) | low      | `undici`                    | development | `package-lock.json`          | `< 6.28.1`              | `6.28.1`      | GHSA-r53p-7pc4-xj5r / CVE-2026-18540  |
| [#148](https://github.com/micahjatau/shopcity_LP/security/dependabot/148) | low      | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.1.0, < 7.29.1`    | `7.29.1`      | GHSA-2gqq-gqf2-x968 / CVE-2026-84947  |
| [#152](https://github.com/micahjatau/shopcity_LP/security/dependabot/152) | low      | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.29.1`    | `7.29.1`      | GHSA-r53p-7pc4-xj5r / CVE-2026-18540  |
| [#158](https://github.com/micahjatau/shopcity_LP/security/dependabot/158) | low      | `undici`                    | development | `apps/web/package-lock.json` | `>= 7.0.0, < 7.29.1`    | `7.29.1`      | GHSA-8436-99hf-9mmv / CVE-2026-85008  |
| [#204](https://github.com/micahjatau/shopcity_LP/security/dependabot/204) | low      | `markdown-it`               | development | `package-lock.json`          | `< 14.3.3`              | `14.3.3`      | GHSA-vfgh-jcmw-g37q / CVE-2026-111766 |
| [#221](https://github.com/micahjatau/shopcity_LP/security/dependabot/221) | low      | `fast-uri`                  | development | `apps/web/package-lock.json` | `>= 3.0.0, < 3.1.9`     | `3.1.9`       | GHSA-333x-w4r6-6crp / CVE-2026-110725 |
| [#223](https://github.com/micahjatau/shopcity_LP/security/dependabot/223) | low      | `fast-uri`                  | development | `apps/web/package-lock.json` | `>= 3.0.0, < 3.1.9`     | `3.1.9`       | GHSA-xhq7-xmqj-769h / CVE-2026-110095 |
| [#263](https://github.com/micahjatau/shopcity_LP/security/dependabot/263) | low      | `systeminformation`         | development | `apps/web/package-lock.json` | `< 5.33.14`             | `5.33.14`     | GHSA-4vjg-vx72-qq4g / CVE-2026-116673 |
| [#271](https://github.com/micahjatau/shopcity_LP/security/dependabot/271) | low      | `hono`                      | development | `apps/web/package-lock.json` | `>= 3.12.0, <= 4.13.15` | `4.13.16`     | GHSA-3gg2-335m-rxc6 / CVE-2026-126359 |
| [#277](https://github.com/micahjatau/shopcity_LP/security/dependabot/277) | low      | `hono`                      | development | `package-lock.json`          | `>= 3.12.0, <= 4.13.15` | `4.13.16`     | GHSA-3gg2-335m-rxc6 / CVE-2026-126359 |
| [#322](https://github.com/micahjatau/shopcity_LP/security/dependabot/322) | low      | `protobufjs`                | development | `package-lock.json`          | `>= 8.0.0, <= 8.7.2`    | `8.8.0`       | GHSA-85hq-9rm8-3w8q / CVE-2026-137193 |
| [#327](https://github.com/micahjatau/shopcity_LP/security/dependabot/327) | low      | `protobufjs`                | development | `package-lock.json`          | `<= 7.6.5`              | `7.6.6`       | GHSA-85hq-9rm8-3w8q / CVE-2026-137193 |
| [#341](https://github.com/micahjatau/shopcity_LP/security/dependabot/341) | low      | `hono`                      | development | `apps/web/package-lock.json` | `< 4.13.26`             | `4.13.26`     | GHSA-fchq-xxfc-3c5m / CVE-2026-154431 |
| [#342](https://github.com/micahjatau/shopcity_LP/security/dependabot/342) | low      | `hono`                      | development | `package-lock.json`          | `< 4.13.26`             | `4.13.26`     | GHSA-fchq-xxfc-3c5m / CVE-2026-154431 |

## Current release-candidate runtime applicability (exact source snapshot: `6be84ded931fb253db2fd83b43297c946fa788eb`)

The repository-level alert API is not branch-specific, so each Critical/High alert was checked against the exact candidate's root and `apps/web` lockfiles and the production dependency graph. “Runtime” below means present in the candidate's production lockfile graph, not merely a Dependabot alert whose recorded scope is `runtime`. Candidate lockfile blob IDs: root `package-lock.json` `29fe7e8214f18a046624628aa5714db3d00e00b5`; web `apps/web/package-lock.json` `9b34da858d09d1a26d21b7a201b5917344f2326e`. The alert API was re-queried for this classification and returned the same 143-open-alert severity/scope totals.

### Five Critical alerts

| Alert                                                                     | Package / recorded scope    | Candidate version / path | Candidate runtime disposition                                                                                                                                     |
| ------------------------------------------------------------------------- | --------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#111](https://github.com/micahjatau/shopcity_LP/security/dependabot/111) | `next` / runtime            | `apps/web`: 15.5.31      | **Not affected at this version**; alert's fixed version is 15.5.24.                                                                                               |
| [#112](https://github.com/micahjatau/shopcity_LP/security/dependabot/112) | `next` / runtime            | `apps/web`: 15.5.31      | **Not affected at this version**; alert's fixed version is 15.5.24.                                                                                               |
| [#217](https://github.com/micahjatau/shopcity_LP/security/dependabot/217) | `next` / runtime            | `apps/web`: 15.5.31      | **Not affected at this version**; alert's fixed version is 15.5.28.                                                                                               |
| [#292](https://github.com/micahjatau/shopcity_LP/security/dependabot/292) | `cross-spawn` / development | 7.0.6 in `apps/web` lock | **Not a production runtime dependency**; candidate dev/tooling version is within the alert's vulnerable range (patched 7.1.0), so CI/build-tool exposure remains. |
| [#296](https://github.com/micahjatau/shopcity_LP/security/dependabot/296) | `cross-spawn` / development | 7.0.6 in root lock       | **Not a production runtime dependency**; candidate dev/tooling version is within the alert's vulnerable range (patched 7.1.0), so CI/build-tool exposure remains. |

**Critical runtime result: 0 of 5 Critical alerts match a currently vulnerable production dependency version in this candidate.** Two Critical alerts still match vulnerable dev-tool dependency versions and should remain high-priority security work; this is not a dismissal or remediation.

### Fifty-three High alerts

The API snapshot records six High alerts as runtime-scoped. The exact candidate comparison is:

| Alert                                                                                                             | Candidate dependency path                                                                                                                                   | Candidate version vs fixed version | Runtime disposition              |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------- |
| [#357](https://github.com/micahjatau/shopcity_LP/security/dependabot/357) — `domutils` / GHSA-42h4-gpjh-8xhf      | Web runtime: `@migov/digital-guidelines-core-react` → `@stencil/react-output-target` → `html-react-parser` → `html-dom-parser` → `htmlparser2` → `domutils` | 3.2.2; fixed 4.1.0                 | **Affected**                     |
| [#350](https://github.com/micahjatau/shopcity_LP/security/dependabot/350) — `domutils` / GHSA-67qx-9g9r-35qr      | Same web runtime path                                                                                                                                       | 3.2.2; fixed 4.1.0                 | **Affected**                     |
| [#348](https://github.com/micahjatau/shopcity_LP/security/dependabot/348) — `axios` / GHSA-6746-99mh-37fc         | Backend runtime: `twilio` → `axios`                                                                                                                         | 1.20.0; fixed 1.21.0               | **Affected**                     |
| [#216](https://github.com/micahjatau/shopcity_LP/security/dependabot/216) — `next` / GHSA-p3m5-59mp-jv5r          | Web runtime: direct `next`                                                                                                                                  | 15.5.31; fixed 15.5.28             | **Not affected at this version** |
| [#209](https://github.com/micahjatau/shopcity_LP/security/dependabot/209) — `sharp` / GHSA-wq5f-xc86-pv6w         | Web runtime: `next` → optional `sharp`                                                                                                                      | 0.35.5; fixed 0.35.5               | **Not affected at this version** |
| [#190](https://github.com/micahjatau/shopcity_LP/security/dependabot/190) — `source-map-js` / GHSA-68fv-2mgg-jv7q | Web runtime lock graph: `next` → `postcss` → `source-map-js`                                                                                                | 1.2.1; fixed 1.2.2                 | **Affected**                     |

**High runtime result: 4 High alerts match vulnerable production dependency versions** (two `domutils` advisories, one `axios`, one `source-map-js`); two other runtime-scoped alerts (`next`, `sharp`) are already at/above the listed fixed versions in the candidate lockfiles. The remaining 47 High alerts are recorded as development scope; they are not classified as production-runtime dependencies here, but may affect build/test supply-chain risk and remain in the itemized backlog.

This is a lockfile-based reachability snapshot, not exploitability analysis. It does not prove a vulnerable code path is reachable or that an issue is exploitable in ShopCity. Revalidate alert state and exact candidate lockfiles before remediation. No package or lockfile was changed for this classification.

## Guardrails

- Keep this backlog separate from WhatsApp operational approval and P8-G readiness.
- No dependency upgrade should weaken webhook signature validation, rate/concurrency gates, default-off behavior, tenant isolation, append-only evidence, or ambiguous-outcome handling.
- Re-run the API inventory before remediation to account for changed alert states; link each PR/issue to alert numbers and update only after verified closure.
- Review whether shared packages affect both root backend and `apps/web`; run the correct lockfile install/update command rather than hand-editing generated lockfile data.
