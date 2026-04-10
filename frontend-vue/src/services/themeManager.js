/**
 * Theme Manager - Application theming and customization
 * SOFEM MES v7 Phase 5
 */

import { ref, watch } from 'vue'

class ThemeManager {
  constructor() {
    this.currentTheme = ref('light')
    this.customColors = ref({})
    this.preferences = ref({
      fontSize: 'medium',
      compactMode: false,
      animations: true,
      sidebarCollapsed: false,
    })
    this.loadPreferences()
  }

  /**
   * Set theme
   */
  setTheme(theme) {
    if (['light', 'dark', 'auto'].includes(theme)) {
      this.currentTheme.value = theme
      this.applyTheme(theme)
      this.savePreferences()
    }
  }

  /**
   * Apply theme
   */
  applyTheme(theme) {
    const html = document.documentElement
    let actualTheme = theme

    if (theme === 'auto') {
      actualTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }

    html.setAttribute('data-theme', actualTheme)
    html.classList.toggle('dark-mode', actualTheme === 'dark')
    html.classList.toggle('light-mode', actualTheme === 'light')

    // Apply CSS variables
    this.applyCssVariables(actualTheme)
  }

  /**
   * Set custom colors
   */
  setCustomColors(colors) {
    this.customColors.value = {
      ...this.customColors.value,
      ...colors,
    }
    this.applyCssVariables(this.currentTheme.value)
    this.savePreferences()
  }

  /**
   * Reset to default colors
   */
  resetColors() {
    this.customColors.value = {}
    this.applyCssVariables(this.currentTheme.value)
    this.savePreferences()
  }

  /**
   * Set preference
   */
  setPreference(key, value) {
    if (key in this.preferences.value) {
      this.preferences.value[key] = value
      this.applyPreferences()
      this.savePreferences()
    }
  }

  /**
   * Apply preferences
   */
  applyPreferences() {
    const html = document.documentElement
    const root = document.querySelector(':root')

    // Font size
    const fontSizeMap = {
      small: '12px',
      medium: '14px',
      large: '16px',
      xlarge: '18px',
    }
    const fontSize = fontSizeMap[this.preferences.value.fontSize] || '14px'
    if (root) root.style.setProperty('--base-font-size', fontSize)

    // Compact mode
    html.classList.toggle('compact-mode', this.preferences.value.compactMode)

    // Animations
    html.classList.toggle('no-animations', !this.preferences.value.animations)

    // Sidebar
    html.classList.toggle('sidebar-collapsed', this.preferences.value.sidebarCollapsed)
  }

  /**
   * Apply CSS variables for theme
   */
  applyCssVariables(theme) {
    const root = document.querySelector(':root')
    if (!root) return

    const isDark = theme === 'dark'
    const colors = this.getColors(isDark)

    Object.entries(colors).forEach(([key, value]) => {
      root.style.setProperty(`--color-${key}`, value)
    })
  }

  /**
   * Get color scheme
   */
  getColors(isDark = false) {
    const baseColors = {
      light: {
        'background': '#ffffff',
        'surface': '#f5f7fa',
        'surface-alt': '#ecf0f1',
        'text': '#2c3e50',
        'text-secondary': '#7f8c8d',
        'text-tertiary': '#95a5a6',
        'border': '#ddd',
        'primary': '#3498db',
        'primary-hover': '#2980b9',
        'primary-light': '#e3f2fd',
        'success': '#27ae60',
        'success-light': '#d5f4e6',
        'error': '#e74c3c',
        'error-light': '#fadbd8',
        'warning': '#f39c12',
        'warning-light': '#fef5e7',
        'info': '#3498db',
        'info-light': '#d6eaf8',
      },
      dark: {
        'background': '#1a1a1a',
        'surface': '#2d2d2d',
        'surface-alt': '#3a3a3a',
        'text': '#ecf0f1',
        'text-secondary': '#bdc3c7',
        'text-tertiary': '#95a5a6',
        'border': '#444',
        'primary': '#3498db',
        'primary-hover': '#5dade2',
        'primary-light': '#1b4965',
        'success': '#27ae60',
        'success-light': '#1e5631',
        'error': '#e74c3c',
        'error-light': '#5a2a2a',
        'warning': '#f39c12',
        'warning-light': '#624d1a',
        'info': '#3498db',
        'info-light': '#1b3a52',
      },
    }

    const scheme = isDark ? baseColors.dark : baseColors.light
    return {
      ...scheme,
      ...this.customColors.value,
    }
  }

  /**
   * Get current preferences
   */
  getPreferences() {
    return { ...this.preferences.value }
  }

  /**
   * Save preferences to storage
   */
  savePreferences() {
    const data = {
      theme: this.currentTheme.value,
      colors: this.customColors.value,
      preferences: this.preferences.value,
    }
    localStorage.setItem('app-theme-preferences', JSON.stringify(data))
  }

  /**
   * Load preferences from storage
   */
  loadPreferences() {
    try {
      const data = JSON.parse(localStorage.getItem('app-theme-preferences'))
      if (data) {
        this.currentTheme.value = data.theme || 'light'
        this.customColors.value = data.colors || {}
        this.preferences.value = { ...this.preferences.value, ...data.preferences }
        this.applyTheme(this.currentTheme.value)
        this.applyPreferences()
      } else {
        // Apply default theme
        this.applyTheme(this.currentTheme.value)
        this.applyPreferences()
      }
    } catch (error) {
      console.error('Failed to load theme preferences:', error)
      this.applyTheme(this.currentTheme.value)
    }
  }

  /**
   * Export theme as JSON
   */
  exportTheme() {
    return {
      version: '1.0',
      theme: this.currentTheme.value,
      colors: this.customColors.value,
      preferences: this.preferences.value,
      exportedAt: new Date().toISOString(),
    }
  }

  /**
   * Import theme from JSON
   */
  importTheme(themeData) {
    try {
      if (themeData.theme) this.currentTheme.value = themeData.theme
      if (themeData.colors) this.customColors.value = themeData.colors
      if (themeData.preferences) {
        this.preferences.value = {
          ...this.preferences.value,
          ...themeData.preferences,
        }
      }
      this.applyTheme(this.currentTheme.value)
      this.applyPreferences()
      this.savePreferences()
      return { success: true, message: 'Theme imported successfully' }
    } catch (error) {
      return { success: false, error: error.message }
    }
  }
}

// Singleton instance
export const themeManager = new ThemeManager()

// Vue 3 composable
export function useTheme() {
  return {
    currentTheme: themeManager.currentTheme,
    customColors: themeManager.customColors,
    preferences: themeManager.preferences,
    setTheme: (theme) => themeManager.setTheme(theme),
    setCustomColors: (colors) => themeManager.setCustomColors(colors),
    resetColors: () => themeManager.resetColors(),
    setPreference: (key, value) => themeManager.setPreference(key, value),
    getPreferences: () => themeManager.getPreferences(),
    exportTheme: () => themeManager.exportTheme(),
    importTheme: (data) => themeManager.importTheme(data),
  }
}
