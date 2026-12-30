# didymus.ai

didymus.ai is a platform where users can find churches. didymus listens to sermons of churches that it can find online and attempts to gauge their beliefs.

## Exploring the globe

The overview shows one church popup. Select any church in the bottom row to focus it. On desktop, zooming past 1.35× can reveal a second nearby popup. Select the UAE count once to preview RAK and ECCD, then again to separate RAK from Dubai. If the markers would still overlap at maximum zoom, a list lets you choose a church directly. Phones keep one popup at a time.

Drag or use the arrow keys to rotate. Scroll, pinch or press `+` and `-` to zoom up to 7×. Use **Reset zoom** or press `0` to return to the selected church at world scale. Escape closes an open chooser.

`ChurchGlobe.jsx` projects coordinates and controls the camera. `churchLayout.js` groups projected points and places popups in screen pixels. `ChurchMarkers.jsx` renders the interactive controls, independent of the canvas projection.

## Church chat

Run `corepack pnpm dev`, select a church from **Churches on the map**, then click the chat icon in its globe popup. The map links to `/rak-evangelical/chat` and `/eccd-dubai/chat`. Direct links and a trailing slash are supported. `vercel.json` provides the SPA fallback so opening or refreshing the chat URL works on Vercel. Other static hosts must likewise serve `index.html` for application routes.

Development `/api` requests now proxy to `http://127.0.0.1:8000` for the local
Nemotron API. Start your chosen API container first and allow
`http://localhost:5173` and `http://127.0.0.1:5173` in its `ALLOWED_ORIGINS`.
The API's local GPU/cache/run instructions are in the sibling
`didymus-backend-deployment/service-api/README.md`. A stopped local API produces
a local error; development does not fall back to the public API. Use fresh
conversations locally and on the live site when comparing the same questions.

Production chat sends a streaming POST to `https://api.didymus.ai/api/churches/{churchId}/chat/stream`. Each church marked `chatEnabled` in `src/data/churches.js` needs a matching public ID in the API. The chat renders live answer deltas, current-turn sermon citations, and Markdown (including lists, emphasis, quotations and tables). HTML is disabled; model-supplied images are not fetched. There is no sample-answer fallback and no frontend API key or tuning panel.

- `src/data/chatPrompts.js`: suggested starter questions.
- `src/data/chatCopy.js`: edit only the three processing label values (`followup`, `search`, `answer`), including the initial loading message. The API lookup keys live separately in `churchChat.js`; leave those unchanged. Only a frontend rebuild/deploy is needed to change the displayed copy.
- `src/services/churchChat.js`: API URL, bounded Q&A history, SSE parsing, cancellation and public errors.
- `src/pages/ChurchChat.jsx`: conversation, composer and new chat behavior.
- `src/ui/ChatAnswer.jsx` and `sermonMarkdown.js`: Markdown rendering with citations bound to current source metadata.

Only six recent complete Q&A pairs are sent; UI IDs, old source excerpts and old assistant citation markers are excluded. Older pairs are dropped if necessary to fit the backend's request-size limit. **New chat** aborts the current request and clears history. Incomplete/failed replies are removed and the failed question is restored when the composer is empty. Conversation state stays in memory and clears on reload.

Production browsers call the API directly. The backend must allow the deployed frontend origin (`https://didymus.ai` by default). Add any separate preview or `www` origins to backend `ALLOWED_ORIGINS` explicitly if you use them. Connection failures are shown as retryable errors.

No new environment variables are required. Production API URL and client history limits live in `churchChat.js`. Model/retrieval settings remain in the service API's `app/config.py` and editable prompts.

Typography uses self-hosted Inter Variable (normal and italic) for consistent rendering across devices. In `src/pages/church-chat.css`, `--chat-heading-max-size` sets the desktop heading's upper size limit; `.chat-intro h1` scales it with the available container width to keep the RAK heading on one line. Paragraph/list font sizes and spacing are defined in `.chat-message-body p` and `.chat-answer :is(ul, ol)`; the composer uses `.chat-composer textarea`.

Processing animations are edited in `public/chat-status/search.gif` and `answer.gif`. `CHAT_PROCESSING_ANIMATIONS` in `src/data/chatCopy.js` maps each processing stage to `search` or `answer`, alongside its message text. Both image elements load when the chat mounts and stay mounted between replies, with 36px dimensions and decorative alt text. Change `--chat-status-icon-size` in `src/pages/church-chat.css` to adjust their displayed size. The processing row hides when idle or once answer text starts streaming.

For production, `vite.config.js` emits byte-for-byte copies under `/assets/chat-status/` with a SHA-256 content hash in each filename. `vercel.json` sets `Cache-Control: public, max-age=31536000, immutable` only for that generated folder. Normal browser caching can therefore reuse each GIF across replies and visits, without a fresh transfer each time. Replacing a source GIF and rebuilding changes its URL automatically; no manual version changes or service worker are needed. Development uses the original public paths with Vite's normal development caching behavior.

Chat haptics use the browser's Vibration API on devices with a coarse primary pointer. Supported touch browsers show a phone/vibration icon inside the composer, to the left of the message text box; its pressed state and green color indicate that haptics are on. The preference is saved locally when storage is available. Haptics default to on, or off when reduced motion is requested (an explicit saved preference takes priority). They begin only after sending a question: a short double pulse every 2.6 seconds while processing, then a 6ms pulse on arriving text at most every 100ms. The first text chunk cancels processing pulses. No taps are queued between chunks, so stalled streams do not keep buzzing. Completion, errors, New chat, page hiding and unmounting cancel vibration; returning to a visible page resumes processing pulses only if still waiting for text. Pattern/timing defaults live in `src/data/chatHaptics.js`.

Chat message IDs use an in-memory sequence scoped to the mounted conversation. They are display keys, so sending a sample or typed prompt also works on plain HTTP LAN/VPN development addresses where `crypto.randomUUID()` is unavailable. If the page loads but a request fails, check the visible connection error and the API hostname's DNS/HTTPS reachability on the phone's VPN route; desktop reachability alone does not verify that path.

This is best-effort feedback: API availability does not prove a vibration motor is present or enabled. Chromium-based Android browsers support the API; Safari/iOS and Firefox do not. The API controls durations, not intensity, so the exact feel needs testing on a physical phone. See the [Vibration API specification](https://www.w3.org/TR/vibration/) and [navigator.vibrate documentation](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate). No extra dependency, network request, permission prompt or backend change is needed.

Run `corepack pnpm test`, `corepack pnpm lint`, and `corepack pnpm build`. Tests use simulated streaming responses and never spend OpenAI credits.
