/**
 * Activity Logger Service - Track all user actions
 * SOFEM MES v7 Phase 5
 */

class ActivityLogger {
  constructor() {
    this.activities = []
    this.maxActivities = 10000
    this.listeners = []
  }

  /**
   * Log user activity
   * @param {Object} activityData - Activity details
   */
  log(activityData) {
    const activity = {
      id: this.generateId(),
      timestamp: new Date(),
      userId: this.getCurrentUserId(),
      userName: this.getCurrentUserName(),
      action: activityData.action, // CREATE, UPDATE, DELETE, APPROVE, REJECT, etc
      entity: activityData.entity, // CLIENT, PRODUCT, MATERIAL, ORDER, INVOICE, etc
      entityId: activityData.entityId,
      entityName: activityData.entityName,
      details: activityData.details || {},
      changes: activityData.changes || {}, // before/after changes
      ipAddress: this.getIpAddress(),
      userAgent: navigator.userAgent,
      status: 'SUCCESS',
      errorMessage: null,
      duration: activityData.duration || 0, // milliseconds
    }

    // Save to local state
    this.activities.unshift(activity) // Add to beginning
    if (this.activities.length > this.maxActivities) {
      this.activities.pop() // Remove oldest
    }

    // Persist to backend
    this.persistActivity(activity)

    // Notify listeners
    this.notifyListeners(activity)

    return activity
  }

  /**
   * Log an error activity
   */
  logError(activityData, error) {
    const errorActivity = {
      ...activityData,
      id: this.generateId(),
      timestamp: new Date(),
      userId: this.getCurrentUserId(),
      status: 'ERROR',
      errorMessage: error.message,
      errorStack: error.stack,
      ipAddress: this.getIpAddress(),
    }

    this.activities.unshift(errorActivity)
    this.persistActivity(errorActivity)
    this.notifyListeners(errorActivity)

    return errorActivity
  }

  /**
   * Get activities with filtering
   */
  getActivities(filters = {}) {
    let filtered = [...this.activities]

    if (filters.action) {
      filtered = filtered.filter(a => a.action === filters.action)
    }
    if (filters.entity) {
      filtered = filtered.filter(a => a.entity === filters.entity)
    }
    if (filters.userId) {
      filtered = filtered.filter(a => a.userId === filters.userId)
    }
    if (filters.startDate) {
      filtered = filtered.filter(a => a.timestamp >= filters.startDate)
    }
    if (filters.endDate) {
      filtered = filtered.filter(a => a.timestamp <= filters.endDate)
    }
    if (filters.status) {
      filtered = filtered.filter(a => a.status === filters.status)
    }

    return filtered
  }

  /**
   * Subscribe to activity updates
   */
  subscribe(callback) {
    this.listeners.push(callback)
    return () => {
      this.listeners = this.listeners.filter(l => l !== callback)
    }
  }

  /**
   * Get activity summary/statistics
   */
  getSummary(timeRange = '24h') {
    const now = new Date()
    let startDate = new Date()

    switch (timeRange) {
      case '1h': startDate.setHours(now.getHours() - 1); break
      case '24h': startDate.setDate(now.getDate() - 1); break
      case '7d': startDate.setDate(now.getDate() - 7); break
      case '30d': startDate.setDate(now.getDate() - 30); break
      default: startDate = new Date(0)
    }

    const filtered = this.activities.filter(a => a.timestamp >= startDate)

    return {
      total: filtered.length,
      success: filtered.filter(a => a.status === 'SUCCESS').length,
      errors: filtered.filter(a => a.status === 'ERROR').length,
      byAction: this.groupBy(filtered, 'action'),
      byEntity: this.groupBy(filtered, 'entity'),
      byUser: this.groupBy(filtered, 'userId'),
      topUsers: this.getTopUsers(filtered, 5),
      topActions: this.getTopActions(filtered, 5),
    }
  }

  /**
   * Export activities
   */
  export(format = 'json', filters = {}) {
    const activities = this.getActivities(filters)

    switch (format) {
      case 'json':
        return JSON.stringify(activities, null, 2)
      case 'csv':
        return this.convertToCsv(activities)
      case 'pdf':
        return this.convertToPdf(activities)
      default:
        return activities
    }
  }

  // Private methods
  persistActivity(activity) {
    // Send to backend API
    fetch('/api/activities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(activity),
    }).catch(err => console.error('Failed to persist activity:', err))
  }

  notifyListeners(activity) {
    this.listeners.forEach(callback => {
      try {
        callback(activity)
      } catch (err) {
        console.error('Activity listener error:', err)
      }
    })
  }

  generateId() {
    return `ACT-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
  }

  getCurrentUserId() {
    return localStorage.getItem('userId') || 'UNKNOWN'
  }

  getCurrentUserName() {
    return localStorage.getItem('userName') || 'Anonymous'
  }

  getIpAddress() {
    // In production, this would come from backend
    return 'LOCAL'
  }

  groupBy(arr, key) {
    return arr.reduce((acc, item) => {
      acc[item[key]] = (acc[item[key]] || 0) + 1
      return acc
    }, {})
  }

  getTopUsers(activities, limit = 5) {
    const grouped = this.groupBy(activities, 'userName')
    return Object.entries(grouped)
      .sort(([, a], [, b]) => b - a)
      .slice(0, limit)
      .map(([name, count]) => ({ name, count }))
  }

  getTopActions(activities, limit = 5) {
    const grouped = this.groupBy(activities, 'action')
    return Object.entries(grouped)
      .sort(([, a], [, b]) => b - a)
      .slice(0, limit)
      .map(([action, count]) => ({ action, count }))
  }

  convertToCsv(activities) {
    const headers = ['ID', 'Timestamp', 'User', 'Action', 'Entity', 'Status']
    const rows = activities.map(a => [
      a.id,
      a.timestamp.toISOString(),
      a.userName,
      a.action,
      a.entity,
      a.status,
    ])

    return [headers, ...rows].map(r => r.join(',')).join('\n')
  }

  convertToPdf(activities) {
    // Placeholder for PDF conversion
    console.log('PDF export would use a library like pdfkit')
    return null
  }
}

// Singleton instance
export const activityLogger = new ActivityLogger()

// Vue 3 composable
export function useActivityLogger() {
  return {
    log: (data) => activityLogger.log(data),
    logError: (data, error) => activityLogger.logError(data, error),
    getActivities: (filters) => activityLogger.getActivities(filters),
    getSummary: (timeRange) => activityLogger.getSummary(timeRange),
    subscribe: (callback) => activityLogger.subscribe(callback),
    export: (format, filters) => activityLogger.export(format, filters),
  }
}
