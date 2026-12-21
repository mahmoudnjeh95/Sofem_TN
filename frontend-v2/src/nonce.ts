// MUST be the first import of main.tsx (modules run in import order, before the UI libraries create anything).
// The server stamps a fresh random value into <meta name="csp-nonce"> and into the Content-Security-Policy of the same
// response. The dialog library (react-remove-scroll) injects ONE <style> (the scroll lock) and, when
// `__webpack_nonce__` is set, tags it with that value: it is the only inline style the policy accepts.
const meta = document.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content
// not the unreplaced placeholder (vite dev server, tests): no policy there
if (meta && meta !== '__CSP_NONCE__') (window as unknown as { __webpack_nonce__?: string }).__webpack_nonce__ = meta
