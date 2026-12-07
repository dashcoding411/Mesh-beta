/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MEDIA_API?: string;
  readonly VITE_STORAGE?: string;
  readonly VITE_APPCHECK_SITE_KEY?: string;
  readonly VITE_APPCHECK_PROVIDER?: string;
  readonly VITE_APPCHECK_DEBUG_TOKEN?: string;
}
