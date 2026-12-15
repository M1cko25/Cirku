/** Everything the UI needs from the operating system goes through this interface (tauri-command skill). */
export interface Platform {
  readonly kind: 'desktop' | 'mock'
  appVersion(): Promise<string>
}
