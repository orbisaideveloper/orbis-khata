# Lottery result PDF: Android verification and rollback

Android opens the selected original Lottery Sambad result or the separately
identified government gazette natively. The Web link and Sikkim form are
unchanged. The Results screen retains its selected draw when the native
Activity closes. It does not promise to restore WebView state after OS process
death. The existing publication lookup and visible-page 30-second refresh are
unchanged; Android prefers corrected publisher metadata to recovered history.
Neither a scanner nor a financial operation is triggered by opening a PDF.

## Trust and resource boundaries

- The bridge accepts only the source type, exact draw date/slot and vetted
  public URL. Native code validates HTTPS, known hosts and date/slot filenames
  independently, including every allowed GET redirect. The Sikkim form instead
  uses a fixed official POST, no redirects, and its exact attachment name.
- The private viewer process does not inherit the Capacitor WebView cookie
  handler. The PDF parser has no network role and runs in a separate
  non-exported Android isolated service. The viewer gives it a seekable,
  read-only descriptor and accepts bounded raw pixels, never executable
  content or parsed PDF objects. Both the renderer and the bridge fail closed.
- The downloader preserves exact original bytes. It has a 20 MiB file cap and
  a 60 MiB/12-object cache cap, bounded duration, request cancellation and
  public-source-specific keys. Online GET revalidation can reuse a cached
  file; a corrected or withdrawn online result is not silently replaced by
  old bytes. An explicitly labelled offline copy is eligible only for the same
  source and within 24 hours of its last successful check. The official POST
  is verified anew online. Android sharing sends the unchanged original only after the viewer
  Share action, via a narrowly scoped read-only grant. The viewer does not
  expose a Download/picker action. Browser-owned PDF controls on the existing
  Web publisher link are distinct. No storage-wide access.
- Multipage rendering, page navigation, bounded zoom and panning operate on
  visible page pixels. This is not a PDF editor or a text-extraction path.

## Test-with-Change

| Layer | Coverage |
| --- | --- |
| Vitest | Source routing, all draw slots, pending/recovery deadline and 30-second cadence, correction, stale async cancellation and Web POST regression. |
| Chromium | `central-lottery-results-01` Web result interaction; `central-lottery-results-02` real TS bridge dispatch into a synthetic Android Capacitor bridge, no popup, separate sources and retained draw. This is not an Android renderer or Keystore test. |
| Java | `LotteryPdfRequestTest`, `LotteryPdfCacheTest`, `LotteryPdfRenderSpecTest`: public-source bounds, checked cache reuse/correction, unchanged bytes, abort and resource caps. |
| Android runtime | `LotteryPdfRendererInstrumentedTest`: non-exported isolated renderer, original multipage document and pixels, corrupt document refusal, byte-for-byte share, and native toolbar without Download. Runs via the existing candidate instrumentation path. |
| Physical acceptance | API 24 and current device builds: Chrome, Browser+, Samsung Internet and no reader; all slots and real publication/refresh, cache/slow/offline/correction/cancellation, zoom/pan/page/share/back; compare extracted exported bytes to original. Measure cold/revalidated open separately and log configuration and units. |

Keep original-source checks independent from ticket verification. Keep failed
or unsupported official documents visibly distinct from Lottery Sambad. Do not
use a Web browser as a silent fallback.

Rollback code by reverting the exact corrective main commit with lint, build,
and affected tests before owner-authorized push. An installed app does not
change until a separately approved Android build and release. Never activate
Sync v2 or deploy from an acceptance run.
