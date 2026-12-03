# Internationalization and display currency

## Invariants

- VND remains the only internal/base currency.
- Transaction, Wallet, Jar and Budget values remain integer VND amounts.
- No database field, migration or historical conversion is introduced.
- USD conversion happens only inside the presentation formatter. API payloads,
  persistence, balances, limits and financial calculations continue to use VND.

## Locales

The interface supports `vi`, `en` and `zh-CN`. The saved preference is sent as
`Accept-Language` so API messages use the same locale. Date, number, percentage
and currency output is centralized in `src/utils/formatters.js`.

Components get those formatters through `useLocaleFormat()`
(`src/hooks/useLocaleFormat.js`). It subscribes to the language and display
currency stores and returns `{ locale, currency, formatCurrency, formatDate,
formatNumber }` with the same signatures as `formatters.js`, already bound to the
current locale (and currency for amounts). The functions change identity only when
the language, the display currency or the USD rate in use changes, so they can go
straight into `useMemo`/`useCallback` dependency lists.

## Hard-coded string report (`?i18nReport=1`, dev only)

`src/i18n/LocalizationObserver.jsx` still translates Vietnamese literals in the DOM
at run time. To measure how many each screen still has (đợt 19 is done for an area
when every screen shows 0 in both `en` and `zh-CN`):

1. Run the Vite dev server and switch the interface to English or 中文. Nothing is
   recorded in `vi`, where the observer does not run.
2. Open any page with `?i18nReport=1`, for example
   `http://localhost:5173/spending/home?i18nReport=1`. The flag is kept in
   `sessionStorage`, so in-app navigation and reloads keep recording in that tab;
   `?i18nReport=0` turns it off.
3. Visit the screens, open the tabs and dialogs to measure, then in the console:
   - `__i18nReport.summary()`: one row per screen and locale. `strings` counts the
     distinct strings the observer had to translate (digits are folded, so
     "Còn 3 ngày" and "Còn 12 ngày" count once); `places` counts the same string in
     different elements separately; `missing` counts Vietnamese the observer left as
     is, which is mostly user data (wallet names, notes) and sometimes a catalog gap.
   - `__i18nReport.list('/spending/plan')`: every string with its translation, the
     attribute (`text`, `aria-label`, `title`…) and the nearest selector. The filter
     matches part of the screen name or a locale.
   - `__i18nReport.missing()`, `__i18nReport.reset()`, and
     `copy(JSON.stringify(__i18nReport))` to export everything.

A screen is the pathname. An open dialog is a screen of its own
(`/spending/home › #settings-center-title`), and the `/spending` shell outside
`#main-content` (sidebar, navigation, toasts) is grouped as `/spending (khung)`.
Only what is actually rendered is recorded, so open every tab and dialog of the
area being measured. All report code sits behind `import.meta.env.DEV` and is
removed from production builds.

## USD display rate

The backend owns a reference USD→VND snapshot and serves it at
`GET /api/fx/usd` as `{ success, vndPerUsd, source, sourceUrl, asOf }`.

- Provider: [ExchangeRate-API](https://www.exchangerate-api.com) open access
  endpoint `https://open.er-api.com/v6/latest/USD` (no API key, updated once a
  day). Its terms require attribution, so the Settings note links the source.
- The latest valid snapshot is stored in Mongo (`exchangerates` collection, one
  document `pair: "USD_VND"`) and in memory. It is refreshed lazily on request at
  most once per 24 hours; after a failed attempt the server waits an hour before
  asking again. A 5 second timeout applies and the startup warm-up never blocks
  the server.
- Payloads are validated (`result: success`, `base_code: USD`, numeric VND rate
  between 1,000 and 1,000,000, publish time not in the future). Anything else is
  discarded and the last known good snapshot is served. With no snapshot at all
  the endpoint answers `503 FX_UNAVAILABLE`.

Backend overrides (optional; nothing needs to be set on Render):

```env
FX_AUTO_REFRESH=false          # never call the provider; serve the stored copy or 503
FX_VND_PER_USD=<number>        # all three together: a fixed rate, no provider calls
FX_SOURCE=<provider name>
FX_AS_OF=<ISO date or timestamp>
```

The frontend asks for the snapshot when Settings → Language & region opens, or
at start-up when the saved display currency is USD. The last valid snapshot is
remembered in the browser (`caltdhy_fx_usd`) so a reload does not flash VND.
The build-time values below are only a fallback when the server has nothing:

```env
VITE_VND_PER_USD=<positive number>
VITE_FX_SOURCE=<provider or publication name>
VITE_FX_AS_OF=<ISO date or timestamp>
```

Whatever its origin, a snapshot without source and as-of metadata, or published
more than 7 days ago, is not usable: the USD option stays disabled with the
"unavailable" note and amounts display in VND. The saved USD choice is kept and
returns as soon as a fresh rate arrives. The rate is never written into
transactions, balances, budgets or any user data.

## Audit notes

- The JSX text/attribute audit found no untranslated static Vietnamese UI labels.
  Existing large views still contain Vietnamese source literals; the compatibility
  catalog translates those text nodes and accessible attributes at render time.
  Moving every legacy view to direct semantic keys remains a maintainability task,
  not a change to stored financial data.
- The remaining untranslated Vietnamese string literals in frontend source are
  classifier keywords in icon, category and brand detection, not rendered copy.
- `VND` on money-entry fields, VND CSV headers and API validation text is
  intentional: entered/exported amounts are still base-currency VND. The
  `vi-VN` locale mapping and backend VND formatter are intentional; the
  backend `en-CA` date string produces an internal calendar key, not UI copy.
- App-generated Vietnamese descriptions already persisted in transaction or jar
  history are translated only when recognized at the display boundary. User-written
  names, categories and notes are never rewritten or translated automatically.
- CSS pseudo-element labels now use attributes rather than embedded language text.
