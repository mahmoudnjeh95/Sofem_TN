// Self-hosted fonts (same families and weights the app used from Google Fonts): nothing is loaded from another
// origin, so the Content-Security-Policy needs no font or style host, no visitor address is sent to a third party,
// and the installed (offline) app keeps its fonts because the service worker precaches every file under assets/.
// "latin" covers French; "latin-ext" is only downloaded when a name needs it (unicode-range).
import '@fontsource/instrument-sans/latin-400.css'
import '@fontsource/instrument-sans/latin-500.css'
import '@fontsource/instrument-sans/latin-600.css'
import '@fontsource/instrument-sans/latin-700.css'
import '@fontsource/instrument-sans/latin-ext-400.css'
import '@fontsource/instrument-sans/latin-ext-500.css'
import '@fontsource/instrument-sans/latin-ext-600.css'
import '@fontsource/instrument-sans/latin-ext-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import '@fontsource/jetbrains-mono/latin-600.css'
import '@fontsource/jetbrains-mono/latin-ext-400.css'
import '@fontsource/jetbrains-mono/latin-ext-500.css'
import '@fontsource/jetbrains-mono/latin-ext-600.css'
