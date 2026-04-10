/**
 * Notification Service - Real-time user notifications
 * SOFEM MES v7 Phase 5
 */

import { ref } from 'vue'

class NotificationService {
  constructor() {
    this.notifications = ref([])
    this.maxNotifications = 50
    this.notificationId = 0
  }

  /**
   * Show success notification
   */
  success(message, options = {}) {
    return this._notify({
      type: 'success',
      message,
      ...options,
    })
  }

  /**
   * Show error notification
   */
  error(message, options = {}) {
    return this._notify({
      type: 'error',
      message,
      ...options,
    })
  }

  /**
   * Show warning notification
   */
  warning(message, options = {}) {
    return this._notify({
      type: 'warning',
      message,
      ...options,
    })
  }

  /**
   * Show info notification
   */
  info(message, options = {}) {
    return this._notify({
      type: 'info',
      message,
      ...options,
    })
  }

  /**
   * Show loading notification
   */
  loading(message, options = {}) {
    return this._notify({
      type: 'loading',
      message,
      duration: 0, // Manual dismissal required
      ...options,
    })
  }

  /**
   * Create notification
   */
  _notify(config) {
    const notification = {
      id: ++this.notificationId,
      type: config.type || 'info',
      message: config.message,
      title: config.title,
      duration: config.duration !== undefined ? config.duration : 5000,
      action: config.action, // { label, callback }
      timestamp: new Date(),
      dismissible: config.dismissible !== false,
      sound: config.sound || false,
      icon: config.icon,
    }

    // Add to notifications
    this.notifications.value.unshift(notification)

    // Limit size
    if (this.notifications.value.length > this.maxNotifications) {
      this.notifications.value.pop()
    }

    // Auto dismiss
    if (notification.duration > 0) {
      setTimeout(() => {
        this.dismiss(notification.id)
      }, notification.duration)
    }

    // Play sound if specified
    if (notification.sound) {
      this._playSound(notification.type)
    }

    // Browser notification
    if (config.showBrowserNotification) {
      this._showBrowserNotification(notification)
    }

    return notification
  }

  /**
   * Dismiss notification
   */
  dismiss(notificationId) {
    const index = this.notifications.value.findIndex(n => n.id === notificationId)
    if (index > -1) {
      this.notifications.value.splice(index, 1)
    }
  }

  /**
   * Dismiss all notifications
   */
  dismissAll() {
    this.notifications.value = []
  }

  /**
   * Get notifications
   */
  getNotifications() {
    return this.notifications.value
  }

  // Private methods
  _playSound(type) {
    const sounds = {
      success: '/sounds/success.mp3',
      error: '/sounds/error.mp3',
      warning: '/sounds/warning.mp3',
      info: '/sounds/info.mp3',
    }

    const audioUrl = sounds[type]
    if (audioUrl) {
      try {
        const audio = new Audio(audioUrl)
        audio.volume = 0.3
        audio.play().catch(err => console.log('Could not play sound:', err))
      } catch (error) {
        console.error('Audio error:', error)
      }
    }
  }

  _showBrowserNotification(notification) {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(notification.title || 'SOFEM Notification', {
        body: notification.message,
        icon: '/logo.png',
        badge: '/logo-badge.png',
      })
    }
  }
}

export const notificationService = new NotificationService()

/**
 * Vue 3 composable
 */
export function useNotification() {
  return {
    success: (message, options) => notificationService.success(message, options),
    error: (message, options) => notificationService.error(message, options),
    warning: (message, options) => notificationService.warning(message, options),
    info: (message, options) => notificationService.info(message, options),
    loading: (message, options) => notificationService.loading(message, options),
    dismiss: (id) => notificationService.dismiss(id),
    dismissAll: () => notificationService.dismissAll(),
    notifications: notificationService.notifications,
  }
}
