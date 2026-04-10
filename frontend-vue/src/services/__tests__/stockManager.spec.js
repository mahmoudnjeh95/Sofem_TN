/**
 * Phase 5: Stock Manager Tests
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { stockManager } from '@/services/stockManager'

describe('Stock Manager Service', () => {
  beforeEach(() => {
    // Clear state before each test
    stockManager.reservations.clear()
    stockManager.transactions = []
    vi.clearAllMocks()
  })

  describe('Stock Deductions', () => {
    it('should deduct materials for manufacturing order', async () => {
      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve({
            available: 100,
            reserved: 0,
            total: 100,
          }),
        })
      ))

      const result = await stockManager.deductMaterialsForOF('OF-001', {
        name: 'Order #2024-001',
        materials: [
          { materialId: 'MAT001', quantity: 10 },
          { materialId: 'MAT002', quantity: 5 },
        ],
      })

      expect(result.success).toBe(true)
      expect(result.deductions.length).toBeGreaterThan(0)
    })

    it('should prevent deduction when stock is insufficient', async () => {
      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve({
            available: 5,
            reserved: 0,
            total: 5,
          }),
        })
      ))

      await expect(
        stockManager.deductMaterial('MAT001', 10, 'OF_START', 'OF-001')
      ).rejects.toThrow('Insufficient stock')
    })

    it('should create transaction record for each deduction', async () => {
      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve({
            available: 100,
            reserved: 0,
            total: 100,
          }),
        })
      ))

      await stockManager.deductMaterial('MAT001', 10, 'OF_START', 'OF-001')

      expect(stockManager.transactions.length).toBeGreaterThan(0)
      const transaction = stockManager.transactions[0]
      expect(transaction.quantity).toBe(-10)
      expect(transaction.reason).toBe('OF_START')
    })
  })

  describe('Stock Reservations', () => {
    it('should reserve materials for order', async () => {
      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve({
            available: 100,
            reserved: 0,
            total: 100,
          }),
        })
      ))

      const reservation = await stockManager.reserveMaterials('OF-001', [
        { materialId: 'MAT001', quantity: 10 },
        { materialId: 'MAT002', quantity: 5 },
      ])

      expect(reservation.ofId).toBe('OF-001')
      expect(reservation.materials.length).toBe(2)
      expect(reservation.status).toBe('ACTIVE')
    })

    it('should prevent duplicate reservations', async () => {
      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve({
            available: 100,
            reserved: 0,
            total: 100,
          }),
        })
      ))

      await stockManager.reserveMaterials('OF-001', [
        { materialId: 'MAT001', quantity: 10 },
      ])

      const reservation2 = await stockManager.reserveMaterials('OF-001', [
        { materialId: 'MAT001', quantity: 10 },
      ])

      expect(reservation2.materials.length).toBe(1)
    })

    it('should cancel reservations', async () => {
      stockManager.reservations.set('OF-001', {
        ofId: 'OF-001',
        materials: [{ materialId: 'MAT001', quantity: 10 }],
        status: 'ACTIVE',
      })

      stockManager.cancelReservation('OF-001')

      expect(stockManager.reservations.has('OF-001')).toBe(false)
    })
  })

  describe('Transaction History', () => {
    beforeEach(() => {
      const now = new Date()
      stockManager.transactions = [
        {
          id: 'TXN-1',
          materialId: 'MAT001',
          quantity: -10,
          reason: 'OF_START',
          referenceId: 'OF-001',
          timestamp: new Date(now.getTime() - 3600000),
          status: 'COMPLETED',
        },
        {
          id: 'TXN-2',
          materialId: 'MAT001',
          quantity: -5,
          reason: 'OF_START',
          referenceId: 'OF-002',
          timestamp: now,
          status: 'COMPLETED',
        },
        {
          id: 'TXN-3',
          materialId: 'MAT002',
          quantity: -20,
          reason: 'OF_START',
          referenceId: 'OF-001',
          timestamp: now,
          status: 'COMPLETED',
        },
      ]
    })

    it('should retrieve transaction history', () => {
      const history = stockManager.getTransactionHistory()
      expect(history.length).toBe(3)
    })

    it('should filter transactions by material', () => {
      const history = stockManager.getTransactionHistory({
        materialId: 'MAT001',
      })
      expect(history.length).toBe(2)
      expect(history.every(t => t.materialId === 'MAT001')).toBe(true)
    })

    it('should filter transactions by reference', () => {
      const history = stockManager.getTransactionHistory({
        referenceId: 'OF-001',
      })
      expect(history.length).toBe(2)
    })

    it('should sort transactions by newest first', () => {
      const history = stockManager.getTransactionHistory()
      expect(history[0].id).toBe('TXN-3')
      expect(history[1].id).toBe('TXN-2')
    })
  })

  describe('Variance Reporting', () => {
    beforeEach(() => {
      const now = new Date()
      stockManager.transactions = [
        {
          id: 'TXN-1',
          materialId: 'MAT001',
          quantity: -10,
          reason: 'OF_START',
          referenceId: 'OF-001',
          timestamp: new Date(now.getTime() - 86400000),
          status: 'COMPLETED',
        },
        {
          id: 'TXN-2',
          materialId: 'MAT001',
          quantity: -5,
          reason: 'ADJUSTMENT',
          referenceId: 'ADJ-001',
          timestamp: now,
          status: 'COMPLETED',
        },
        {
          id: 'TXN-3',
          materialId: 'MAT002',
          quantity: -20,
          reason: 'OF_START',
          referenceId: 'OF-002',
          timestamp: now,
          status: 'COMPLETED',
        },
      ]
    })

    it('should generate variance report', () => {
      const startDate = new Date()
      startDate.setDate(startDate.getDate() - 2)
      const endDate = new Date()

      const report = stockManager.getVarianceReport(startDate, endDate)

      expect(report.length).toBeGreaterThan(0)
      expect(report[0]).toHaveProperty('materialId')
      expect(report[0]).toHaveProperty('totalDeducted')
      expect(report[0]).toHaveProperty('transactionCount')
    })

    it('should calculate total deducted per material', () => {
      const startDate = new Date(0)
      const endDate = new Date()

      const report = stockManager.getVarianceReport(startDate, endDate)
      const mat001 = report.find(r => r.materialId === 'MAT001')

      expect(mat001.totalDeducted).toBe(15) // 10 + 5
      expect(mat001.transactionCount).toBe(2)
    })
  })

  describe('Low Stock Alerts', () => {
    it('should identify low stock items', async () => {
      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve([
            {
              id: 'MAT001',
              name: 'Steel Rod',
              available: 25,
              reorderPoint: 100,
              supplierId: 'SUPPLIER001',
            },
          ]),
        })
      ))

      const alerts = await stockManager.getLowStockAlerts()
      expect(alerts.length).toBeGreaterThan(0)
    })
  })

  describe('Purchase Order Generation', () => {
    it('should generate purchase orders for low stock', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url) => {
        if (url.includes('/low-stock')) {
          return Promise.resolve({
            json: () => Promise.resolve([
              {
                id: 'MAT001',
                name: 'Steel Rod',
                available: 25,
                reorderPoint: 100,
                supplierId: 'SUPPLIER001',
                reorderQuantity: 500,
                unitPrice: 50,
              },
            ]),
          })
        }
        return Promise.resolve({
          ok: true,
        })
      }))

      const result = await stockManager.generatePurchaseOrders()
      expect(result.success).toBe(true)
    })
  })

  describe('Event Subscription', () => {
    it('should notify listeners on material deduction', async () => {
      const callback = vi.fn()
      stockManager.subscribe(callback)

      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve({
            available: 100,
            reserved: 0,
            total: 100,
          }),
        })
      ))

      await stockManager.deductMaterialsForOF('OF-001', {
        name: 'Order 1',
        materials: [{ materialId: 'MAT001', quantity: 10 }],
      })

      expect(callback).toHaveBeenCalled()
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'MATERIALS_DEDUCTED',
        })
      )
    })

    it('should notify on reservation error', async () => {
      const callback = vi.fn()
      stockManager.subscribe(callback)

      vi.stubGlobal('fetch', vi.fn(() =>
        Promise.resolve({
          json: () => Promise.resolve({
            available: 5,
            reserved: 0,
            total: 5,
          }),
        })
      ))

      try {
        await stockManager.reserveMaterials('OF-001', [
          { materialId: 'MAT001', quantity: 10 },
        ])
      } catch (err) {
        // Expected error
      }

      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'RESERVATION_ERROR',
        })
      )
    })
  })
})
