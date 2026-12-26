/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MSAL_CLIENT_ID?: string
  readonly VITE_MSAL_TENANT_ID?: string
  readonly VITE_MSAL_REDIRECT_URI?: string
  readonly VITE_GOOGLE_CLIENT_ID?: string
  readonly VITE_GOOGLE_API_KEY?: string
  readonly VITE_GOOGLE_APP_ID?: string
  readonly VITE_LIBREDWG_CACHE_MIN_PARSE_DURATION_MS?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare const __MLIGHTCAD_LIBREDWG_CONVERTER_VERSION__: string
declare const __MLIGHTCAD_LIBREDWG_WEB_VERSION__: string
