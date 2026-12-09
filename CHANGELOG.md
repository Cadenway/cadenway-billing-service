# Changelog

## [0.4.0](https://github.com/Cadenway/cadenway-billing-service/compare/v0.3.0...v0.4.0) (2026-12-03)


### Features

* billing plans, seats, portal, scheduled downgrade and sales requests ([#37](https://github.com/Cadenway/cadenway-billing-service/issues/37)) ([c593cba](https://github.com/Cadenway/cadenway-billing-service/commit/c593cbabf6d6bc97152be09deb34aad237c1d540))
* **billing:** deliver guarded stripe checkout and entitlement settlement ([#30](https://github.com/Cadenway/cadenway-billing-service/issues/30)) ([6a6ce48](https://github.com/Cadenway/cadenway-billing-service/commit/6a6ce4821a04cec2d59299cc94c8dee2749ceb04))
* **deletion:** cancel the subscription and erase a deleted organization ([#41](https://github.com/Cadenway/cadenway-billing-service/issues/41)) ([9745938](https://github.com/Cadenway/cadenway-billing-service/commit/974593871b12ff67745246dd1fbcff1fdc80d770))
* **plans:** migrate Free limits and fix seat coverage queue ([#38](https://github.com/Cadenway/cadenway-billing-service/issues/38)) ([a796ffc](https://github.com/Cadenway/cadenway-billing-service/commit/a796ffc40e767a2498d491d98afe0a830ba098e7))
* **usage:** count monthly api calls and automation runs ([#39](https://github.com/Cadenway/cadenway-billing-service/issues/39)) ([a5bac57](https://github.com/Cadenway/cadenway-billing-service/commit/a5bac571970e53d2853f5e36c5839be48d77ae16))
* **usage:** rebuild billing projections and publish quota thresholds ([#28](https://github.com/Cadenway/cadenway-billing-service/issues/28)) ([368c5f8](https://github.com/Cadenway/cadenway-billing-service/commit/368c5f86c764f7a3dc524433768d3cb2c426d468))
* **usage:** serve quota status and publish threshold v2 crossings ([#40](https://github.com/Cadenway/cadenway-billing-service/issues/40)) ([14399d8](https://github.com/Cadenway/cadenway-billing-service/commit/14399d8ea1b3e0672fed34afbe998e3873b360e0))


### Bug Fixes

* **checkout:** read active seats from Organization ([#31](https://github.com/Cadenway/cadenway-billing-service/issues/31)) ([ec88eff](https://github.com/Cadenway/cadenway-billing-service/commit/ec88effe7efcfbacae2a96254e944a9b891dc026))
* **usage:** rebuild usage after any advisory recorded since certification ([#34](https://github.com/Cadenway/cadenway-billing-service/issues/34)) ([d296038](https://github.com/Cadenway/cadenway-billing-service/commit/d29603899d75a2e0df41948278f4bcceb0675b93))

## [0.3.0](https://github.com/Cadenway/cadenway-billing-service/compare/v0.2.0...v0.3.0) (2026-11-16)


### Features

* wire messaging and the outbox onto nest-common 0.3.0 ([#20](https://github.com/Cadenway/cadenway-billing-service/issues/20)) ([5bd6c75](https://github.com/Cadenway/cadenway-billing-service/commit/5bd6c75f8b74de9e6ed468032d951066ab3f6bb5))


### Bug Fixes

* **deploy:** keep the migrator url out of the running service ([#22](https://github.com/Cadenway/cadenway-billing-service/issues/22)) ([527feb9](https://github.com/Cadenway/cadenway-billing-service/commit/527feb990de67a1e23bd8751c560e13bcb3fd813))

## [0.2.0](https://github.com/Cadenway/cadenway-billing-service/compare/v0.1.0...v0.2.0) (2026-11-15)


### Miscellaneous Chores

* release 0.2.0 ([00b59cc](https://github.com/Cadenway/cadenway-billing-service/commit/00b59cc50bf79d93ffd5af9c95eede1977a8ee2e))

## 0.1.0 (2026-11-12)


### Bug Fixes

* **deploy:** sign the deploy commits with the bot's noreply address ([#3](https://github.com/Cadenway/cadenway-billing-service/issues/3)) ([760e996](https://github.com/Cadenway/cadenway-billing-service/commit/760e996afdc1beb77e8dc1611df57ca9eb983f3d))
