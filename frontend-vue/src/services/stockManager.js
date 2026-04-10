/**
 * Stock Management Service - Automatic material deduction
 * SOFEM MES v7 Phase 5
 */

import { activityLogger } from './activityLogger'

class StockManager {
  constructor() {
    this.reservations = new Map() // OF ID -> reserved materials
    this.transactions = [] // Stock transaction history
    this.listeners = []
  }

  /**
   * Deduct materials when OF starts
   * Called when OF status changes to "In Progress" or "Started"
   */
  async deductMaterialsForOF(ofId, ofDetails) {
    try {
      const startTime = performance.now()

      // Get OF materials
      const materials = ofDetails.materials || []
      const deductions = []

      for (const material of materials) {
        const deduction = await this.deductMaterial(
          material.materialId,
          material.quantity,
          'OF_START',
          ofId,
          material
        )
        if (deduction) {
          deductions.push(deduction)
        }
      }

      // Log activity
      const duration = performance.now() - startTime
      activityLogger.log({
        action: 'STOCK_DEDUCTED',
        entity: 'STOCK',
        entityId: ofId,
        entityName: ofDetails.name || ofId,
        details: {
          materialsCount: materials.length,
          deductionsCount: deductions.length,
        },
        changes: {
          before: { materials },
          after: { deducted: deductions },
        },
        duration,
      })

      // Notify listeners
      this.notifyListeners({
        type: 'MATERIALS_DEDUCTED',
        ofId,
        deductions,
      })

      return {
        success: true,
        deductions,
        message: `${deductions.length} materials deducted for OF #${ofId}`,
      }
    } catch (error) {
      activityLogger.logError(
        {
          action: 'STOCK_DEDUCTION_FAILED',
          entity: 'STOCK',
          entityId: ofId,
        },
        error
      )

      this.notifyListeners({
        type: 'DEDUCTION_ERROR',
        ofId,
        error: error.message,
      })

      throw error
    }
  }

  /**
   * Deduct individual material
   */
  async deductMaterial(materialId, quantity, reason, referenceId, materialDetails = {}) {
    try {
      // Check current stock
      const currentStock = await this.getStock(materialId)

      if (currentStock.available < quantity) {
        throw new Error(
          `Insufficient stock for material ${materialId}. ` +
          `Available: ${currentStock.available}, Required: ${quantity}`
        )
      }

      // Create transaction
      const transaction = {
        id: this.generateTransactionId(),
        materialId,
        quantity: -quantity, // Negative for deduction
        reason, // OF_START, MANUAL, ADJUSTMENT, etc
        referenceId, // OF ID, user ID, etc
        timestamp: new Date(),
        userId: this.getCurrentUserId(),
        previousStock: currentStock.available,
        newStock: currentStock.available - quantity,
        status: 'COMPLETED',
      }

      // Save transaction
      this.transactions.push(transaction)
      this.persistTransaction(transaction)

      // Update stock (in production, this would be in backend)
      await this.updateStockInBackend(materialId, -quantity)

      return transaction
    } catch (error) {
      console.error('Stock deduction error:', error)
      throw error
    }
  }

  /**
   * Reserve materials (for future deduction)
   */
  async reserveMaterials(ofId, materials) {
    try {
      // Check if all materials are available
      for (const material of materials) {
        const stock = await this.getStock(material.materialId)
        if (stock.available < material.quantity) {
          throw new Error(
            `Cannot reserve ${material.quantity} units of ${material.materialId}. ` +
            `Only ${stock.available} available`
          )
        }
      }

      // Create reservation
      const reservation = {
        ofId,
        materials,
        createdAt: new Date(),
        status: 'ACTIVE',
      }

      this.reservations.set(ofId, reservation)

      activityLogger.log({
        action: 'MATERIALS_RESERVED',
        entity: 'STOCK',
        entityId: ofId,
        details: {
          materialsCount: materials.length,
        },
      })

      return reservation
    } catch (error) {
      activityLogger.logError(
        {
          action: 'RESERVATION_FAILED',
          entity: 'STOCK',
          entityId: ofId,
        },
        error
      )
      throw error
    }
  }

  /**
   * Cancel reservation (when OF is cancelled)
   */
  cancelReservation(ofId) {
    if (this.reservations.has(ofId)) {
      this.reservations.delete(ofId)

      activityLogger.log({
        action: 'RESERVATION_CANCELLED',
        entity: 'STOCK',
        entityId: ofId,
      })
    }
  }

  /**
   * Get current stock for material
   */
  async getStock(materialId) {
    try {
      const response = await fetch(`/api/materials/${materialId}/stock`)
      return await response.json()
    } catch (error) {
      console.error('Failed to get stock:', error)
      return { available: 0, reserved: 0, total: 0 }
    }
  }

  /**
   * Get low stock alerts
   */
  async getLowStockAlerts() {
    try {
      const response = await fetch('/api/materials/stock/low-stock')
      return await response.json()
    } catch (error) {
      console.error('Failed to get low stock alerts:', error)
      return []
    }
  }

  /**
   * Get stock transactions history
   */
  getTransactionHistory(filters = {}) {
    let filtered = [...this.transactions]

    if (filters.materialId) {
      filtered = filtered.filter(t => t.materialId === filters.materialId)
    }
    if (filters.reason) {
      filtered = filtered.filter(t => t.reason === filters.reason)
    }
    if (filters.referenceId) {
      filtered = filtered.filter(t => t.referenceId === filters.referenceId)
    }
    if (filters.startDate) {
      filtered = filtered.filter(t => t.timestamp >= filters.startDate)
    }
    if (filters.endDate) {
      filtered = filtered.filter(t => t.timestamp <= filters.endDate)
    }

    return filtered.sort((a, b) => b.timestamp - a.timestamp)
  }

  /**
   * Get stock variance report
   */
  getVarianceReport(startDate, endDate) {
    const transactions = this.getTransactionHistory({ startDate, endDate })

    const byMaterial = {}
    transactions.forEach(t => {
      if (!byMaterial[t.materialId]) {
        byMaterial[t.materialId] = {
          materialId: t.materialId,
          totalDeducted: 0,
          transactionCount: 0,
          lastTransaction: null,
        }
      }

      byMaterial[t.materialId].totalDeducted += Math.abs(t.quantity)
      byMaterial[t.materialId].transactionCount += 1
      byMaterial[t.materialId].lastTransaction = t.timestamp
    })

    return Object.values(byMaterial)
  }

  /**
   * Auto-generate purchase orders for low stock
   */
  async generatePurchaseOrders() {
    try {
      const lowStockItems = await this.getLowStockAlerts()

      if (lowStockItems.length === 0) {
        return { message: 'No low stock items', orders: [] }
      }

      // Group by supplier
      const bySupplier = {}
      lowStockItems.forEach(item => {
        if (!bySupplier[item.supplierId]) {
          bySupplier[item.supplierId] = []
        }
        bySupplier[item.supplierId].push({
          materialId: item.id,
          quantity: item.reorderQuantity,
          unitPrice: item.unitPrice,
        })
      })

      // Create purchase orders
      const orders = []
      for (const [supplierId, items] of Object.entries(bySupplier)) {
        const poNumber = this.generatePONumber()
        const po = {
          number: poNumber,
          supplierId,
          items,
          totalAmount: items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0),
          createdAt: new Date(),
          status: 'DRAFT',
        }

        // Save PO
        await this.savePurchaseOrder(po)
        orders.push(po)

        activityLogger.log({
          action: 'PURCHASE_ORDER_GENERATED',
          entity: 'PURCHASE_ORDER',
          entityId: poNumber,
          details: {
            supplier: supplierId,
            itemsCount: items.length,
          },
        })
      }

      return { message: `Generated ${orders.length} purchase orders`, orders }
    } catch (error) {
      console.error('Failed to generate purchase orders:', error)
      throw error
    }
  }

  /**
   * Subscribe to stock events
   */
  subscribe(callback) {
    this.listeners.push(callback)
    return () => {
      this.listeners = this.listeners.filter(l => l !== callback)
    }
  }

  // Private methods
  notifyListeners(event) {
    this.listeners.forEach(callback => {
      try {
        callback(event)
      } catch (err) {
        console.error('Stock listener error:', err)
      }
    })
  }

  persistTransaction(transaction) {
    fetch('/api/stock-transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(transaction),
    }).catch(err => console.error('Failed to persist transaction:', err))
  }

  async updateStockInBackend(materialId, quantityChange) {
    try {
      await fetch(`/api/materials/${materialId}/stock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantityChange }),
      })
    } catch (error) {
      console.error('Failed to update stock in backend:', error)
    }
  }

  async savePurchaseOrder(po) {
    try {
      await fetch('/api/purchase-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(po),
      })
    } catch (error) {
      console.error('Failed to save purchase order:', error)
    }
  }

  generateTransactionId() {
    return `TXN-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
  }

  generatePONumber() {
    return `PO-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`
  }

  getCurrentUserId() {
    return localStorage.getItem('userId') || 'SYSTEM'
  }
}

// Singleton instance
export const stockManager = new StockManager()

// Vue 3 composable
export function useStockManager() {
  return {
    deductMaterialsForOF: (ofId, details) => stockManager.deductMaterialsForOF(ofId, details),
    reserveMaterials: (ofId, materials) => stockManager.reserveMaterials(ofId, materials),
    cancelReservation: (ofId) => stockManager.cancelReservation(ofId),
    getStock: (materialId) => stockManager.getStock(materialId),
    getLowStockAlerts: () => stockManager.getLowStockAlerts(),
    getTransactionHistory: (filters) => stockManager.getTransactionHistory(filters),
    getVarianceReport: (start, end) => stockManager.getVarianceReport(start, end),
    generatePurchaseOrders: () => stockManager.generatePurchaseOrders(),
    subscribe: (callback) => stockManager.subscribe(callback),
  }
}
