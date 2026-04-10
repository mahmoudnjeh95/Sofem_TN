/**
 * Phase 5: Activity Logger Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { activityLogger } from '@/services/activityLogger'

describe('Activity Logger Service', () => {
  beforeEach(() => {
    // Clear activities before each test
    activityLogger.activities = []
  })

  describe('Logging Activities', () => {
    it('should log a CREATE activity', () => {
      const activity = activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order #2024-001',
        details: { amount: 5000 },
      })

      expect(activity).toBeDefined()
      expect(activity.action).toBe('CREATE')
      expect(activity.entity).toBe('ORDER')
      expect(activity.status).toBe('SUCCESS')
      expect(activity.timestamp).toBeDefined()
    })

    it('should log an UPDATE activity with changes', () => {
      const activity = activityLogger.log({
        action: 'UPDATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order #2024-001',
        changes: {
          status: { before: 'PENDING', after: 'APPROVED' },
          amount: { before: 5000, after: 5500 },
        },
      })

      expect(activity.changes.status.after).toBe('APPROVED')
      expect(activity.changes.amount.after).toBe(5500)
    })

    it('should log an error activity', () => {
      const error = new Error('Database connection failed')
      const activity = activityLogger.logError(
        {
          action: 'UPDATE',
          entity: 'ORDER',
          entityId: 'ORD-001',
        },
        error
      )

      expect(activity.status).toBe('ERROR')
      expect(activity.errorMessage).toBe(error.message)
    })

    it('should add activities to the beginning of the list', () => {
      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order 1',
      })

      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-002',
        entityName: 'Order 2',
      })

      expect(activityLogger.activities[0].entityId).toBe('ORD-002')
      expect(activityLogger.activities[1].entityId).toBe('ORD-001')
    })

    it('should track duration of activities', () => {
      const activity = activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order 1',
        duration: 1234,
      })

      expect(activity.duration).toBe(1234)
    })
  })

  describe('Filtering Activities', () => {
    beforeEach(() => {
      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order 1',
      })

      activityLogger.log({
        action: 'UPDATE',
        entity: 'ORDER',
        entityId: 'ORD-002',
        entityName: 'Order 2',
      })

      activityLogger.log({
        action: 'CREATE',
        entity: 'MATERIAL',
        entityId: 'MAT-001',
        entityName: 'Material 1',
      })
    })

    it('should filter by action', () => {
      const filtered = activityLogger.getActivities({ action: 'CREATE' })
      expect(filtered.length).toBe(2)
      expect(filtered.every(a => a.action === 'CREATE')).toBe(true)
    })

    it('should filter by entity', () => {
      const filtered = activityLogger.getActivities({ entity: 'ORDER' })
      expect(filtered.length).toBe(2)
      expect(filtered.every(a => a.entity === 'ORDER')).toBe(true)
    })

    it('should filter by multiple criteria', () => {
      const filtered = activityLogger.getActivities({
        action: 'CREATE',
        entity: 'MATERIAL',
      })
      expect(filtered.length).toBe(1)
      expect(filtered[0].entityId).toBe('MAT-001')
    })
  })

  describe('Subscriptions', () => {
    it('should notify subscribers when activity is logged', () => {
      const callback = vi.fn()
      const unsubscribe = activityLogger.subscribe(callback)

      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order 1',
      })

      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({
        action: 'CREATE',
      }))

      unsubscribe()

      activityLogger.log({
        action: 'UPDATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order 1',
      })

      expect(callback).toHaveBeenCalledOnce() // No additional calls
    })
  })

  describe('Summary and Statistics', () => {
    beforeEach(() => {
      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order 1',
      })

      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-002',
        entityName: 'Order 2',
      })

      const errorActivity = activityLogger.logError(
        {
          action: 'UPDATE',
          entity: 'ORDER',
          entityId: 'ORD-001',
          entityName: 'Order 1',
        },
        new Error('Failed')
      )
    })

    it('should provide activity summary', () => {
      const summary = activityLogger.getSummary('24h')

      expect(summary.total).toBe(3)
      expect(summary.success).toBe(2)
      expect(summary.errors).toBe(1)
      expect(summary.byAction.CREATE).toBe(2)
      expect(summary.byEntity.ORDER).toBe(3)
    })

    it('should identify top users', () => {
      localStorage.setItem('userId', 'USER1')
      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-003',
        entityName: 'Order 3',
      })

      const summary = activityLogger.getSummary('24h')
      expect(summary.topUsers.length).toBeGreaterThan(0)
    })
  })

  describe('Export functionality', () => {
    beforeEach(() => {
      activityLogger.log({
        action: 'CREATE',
        entity: 'ORDER',
        entityId: 'ORD-001',
        entityName: 'Order 1',
      })
    })

    it('should export to JSON', () => {
      const exported = activityLogger.export('json')
      const parsed = JSON.parse(exported)

      expect(Array.isArray(parsed)).toBe(true)
      expect(parsed.length).toBeGreaterThan(0)
      expect(parsed[0].action).toBe('CREATE')
    })

    it('should export to CSV', () => {
      const exported = activityLogger.export('csv')

      expect(typeof exported).toBe('string')
      expect(exported).toContain('Timestamp')
      expect(exported).toContain('CREATE')
      expect(exported).toContain('ORDER')
    })
  })
})
