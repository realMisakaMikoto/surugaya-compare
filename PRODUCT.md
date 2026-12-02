# Surugaya Price Compare

<!-- impeccable:product-schema 1 -->

## Platform
web

## Stack
User confirmed native JavaScript, HTML and CSS. Chrome Manifest V3; no production dependencies or server.

## Users
Shoppers comparing the same item on Surugaya Japan and international stores, on desktop Chrome.

## Product Purpose
Use shared product IDs to compare equivalent new and standard used JPY offers while browsing detail, search and category pages. Prepare a Chrome Web Store submission package.

## Capabilities and Constraints
Six site and interface languages. Viewport-triggered list queries. Other-shop starting prices stay separate. Browser-tab fallback is authorized; one inactive reader is reused and closed when idle, with user takeover respected. Prices cache for five minutes, capped at 500 items. No shipping, fee, tax adjustment or cart-discount calculations. No publisher telemetry. Store submission and public privacy hosting are separate future actions.

Version 0.1.1 recognizes sold-out cart controls outside the price group and preserves other-shop quotes. Existing product DOM and same-site session requests precede new reader tabs; transient failures never permanently select fallback. Header rules only match this extension's own GET requests to canonical product paths on the two authorized hosts.

## Operating Context
Augments existing shopping pages without intercepting shopping controls. Uses the current international site language or the last one used, falling back to English. Japan UI is Japanese. Toolbar UI follows the active supported page or browser language.

## Product Principles
Compare like conditions, label uncertainty, preserve the original shopping flow, and bound background work.

## Evidence on Hand
Live DOM inspection of product 185000556 on both sites and Japan search results during planning. Japan data-zaiko grade attributes and international variation data-price/data-stock attributes supply structured prices. Normal HTTP clients received 403 while Chrome navigation worked. No claim of universal site-access reliability.
