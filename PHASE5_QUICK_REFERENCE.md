# PHASE 5: QUICK REFERENCE GUIDE

## 🎯 What Was Built?

**4 Enterprise Services + 3 UI Components + 35+ Tests**

### The Problem (Before Phase 5)
- ❌ No activity log visible to users
- ❌ Materials not deducted from stock automatically
- ❌ No theme switching or dark mode
- ❌ No real-time notifications
- ❌ No performance metrics dashboard

### The Solution (Phase 5)
- ✅ Complete audit trail with Activity Feed
- ✅ Automatic stock deduction when orders start
- ✅ Enterprise theme system (light/dark/auto)
- ✅ Beautiful toast notifications
- ✅ KPI dashboard with real-time metrics

---

## 📂 File Locations

### Services (Core Logic)
```
frontend-vue/src/services/
├── activityLogger.js          ← Log all user actions
├── stockManager.js            ← Manage inventory
├── notificationService.js     ← Show notifications
└── themeManager.js            ← Theme switching
```

### Components (UI)
```
frontend-vue/src/components/
├── ActivityFeed.vue           ← Activity log viewer
├── NotificationDisplay.vue    ← Toast notifications
└── EnterpriseDashboard.vue    ← Dashboard metrics
```

### Tests (Validation)
```
frontend-vue/src/services/__tests__/
├── activityLogger.spec.js     ← 15+ test cases
└── stockManager.spec.js       ← 20+ test cases
```

### Docs
```
Project Root/
├── PHASE5_INTEGRATION_GUIDE.md      ← How to integrate
├── PHASE5_BACKEND_API.md           ← API specs
└── PHASE5_IMPLEMENTATION_COMPLETE.md ← Full details
```

---

## 🚀 Quick Start (5 Steps)

### Step 1: Update main.js
```javascript
// Add to main.js
import { themeManager } from './services/themeManager'
// Initialize theme on app start
themeManager.loadPreferences()
```

### Step 2: Add Notification Display to App.vue
```vue
<template>
  <div id="app">
    <NotificationDisplay position="top-right" />
    <router-view />
  </div>
</template>

<script setup>
import NotificationDisplay from '@/components/NotificationDisplay.vue'
</script>
```

### Step 3: Use Activity Logger
```javascript
import { useActivityLogger } from '@/services/activityLogger'

const { log } = useActivityLogger()

// Log when user creates order
log({
  action: 'CREATE',
  entity: 'ORDER',
  entityId: orderId,
  entityName: `Order #${orderNumber}`,
})
```

### Step 4: Use Stock Manager
```javascript
import { useStockManager } from '@/services/stockManager'

const { deductMaterialsForOF } = useStockManager()

// When order starts
await deductMaterialsForOF(orderId, {
  name: orderNumber,
  materials: [...],
})
```

### Step 5: Show Notifications
```javascript
import { useNotification } from '@/services/notificationService'

const { success, error } = useNotification()

// Show success
success('Order created!')

// Show error
error('Something went wrong')
```

---

## 💡 Common Use Cases

### Activity: Log a user action
```javascript
const { log } = useActivityLogger()
log({
  action: 'UPDATE',
  entity: 'ORDER',
  entityId: 'ORD-001',
  entityName: 'Order #2024-001',
  changes: {
    status: { before: 'PENDING', after: 'APPROVED' },
  },
})
```

### Stock: Deduct materials for order
```javascript
const { deductMaterialsForOF } = useStockManager()
try {
  const result = await deductMaterialsForOF('OF-001', {
    name: 'OF #001',
    materials: [
      { materialId: 'MAT001', quantity: 10 },
    ],
  })
  success(`Deducted: ${result.deductions.length} items`)
} catch (err) {
  error(`Failed: ${err.message}`)
}
```

### Notification: Inform user
```javascript
const { success, error, warning, info, loading } = useNotification()

// Success
success('Saved!')

// Error with action
error('Failed to save', {
  action: {
    label: 'Retry',
    callback: () => save(),
  },
})

// Loading
const noti = loading('Processing...')
await process()
dismiss(noti.id)
```

### Theme: Let user customize
```javascript
const { setTheme, setPreference } = useTheme()

// Dark mode
setTheme('dark')

// Bigger text
setPreference('fontSize', 'large')

// Compact UI
setPreference('compactMode', true)
```

### Dashboard: Show metrics
```vue
<template>
  <EnterpriseDashboard />
</template>

<script setup>
import EnterpriseDashboard from '@/components/EnterpriseDashboard.vue'
</script>
```

### Activity Log: Show activity feed
```vue
<template>
  <ActivityFeed title="Activity Log" :limit="500" />
</template>

<script setup>
import ActivityFeed from '@/components/ActivityFeed.vue'
</script>
```

---

## 🔌 API Endpoints (to implement)

### Activities
```
POST   /api/activities           # Create activity log
GET    /api/activities           # List activities
GET    /api/activities/summary   # Get statistics
```

### Stock
```
GET    /api/materials/:id/stock           # Get stock
PATCH  /api/materials/:id/stock           # Update stock
POST   /api/stock/deduct-for-order        # Deduct materials
GET    /api/materials/stock/low-stock     # Low stock items
GET    /api/stock-transactions            # Transaction history
POST   /api/purchase-orders/generate      # Auto-generate PO
```

### Workflows
```
POST   /api/workflows/:id/start           # Start with auto-deduct
GET    /api/workflows/status-summary      # Statistics
```

---

## 📊 Services Overview

### Activity Logger
**Purpose**: Track what users do
```javascript
import { useActivityLogger } from '@/services/activityLogger'

const { log, getActivities, getSummary, subscribe } = useActivityLogger()

// Log action
log({ action: 'CREATE', entity: 'ORDER', ... })

// Get activities
getActivities({ action: 'CREATE', entity: 'ORDER' })

// Get stats
getSummary('24h') // Returns: total, success, errors, byAction, etc

// Real-time updates
subscribe(activity => console.log('New activity:', activity))
```

### Stock Manager
**Purpose**: Manage inventory automatically
```javascript
import { useStockManager } from '@/services/stockManager'

const { 
  deductMaterialsForOF,
  reserveMaterials,
  getStock,
  getLowStockAlerts,
} = useStockManager()

// Deduct when order starts
await deductMaterialsForOF('OF-001', { materials: [...] })

// Reserve materials
await reserveMaterials('OF-001', [{ materialId, quantity }, ...])

// Check stock
const stock = await getStock('MAT-001')

// Get alerts
const alerts = await getLowStockAlerts()
```

### Notification Service
**Purpose**: Inform users
```javascript
import { useNotification } from '@/services/notificationService'

const { success, error, warning, info, loading, dismiss } = useNotification()

// 5 types
success('Done!')
error('Failed!')
warning('Be careful')
info('FYI...')
const noti = loading('Working...')

// With options
success('Saved!', { 
  title: 'Success',
  duration: 5000,
  action: { label: 'View', callback: () => {...} }
})

// Dismiss
dismiss(noti.id)
```

### Theme Manager
**Purpose**: Customize appearance
```javascript
import { useTheme } from '@/services/themeManager'

const { 
  setTheme,
  setPreference,
  setCustomColors,
} = useTheme()

// Themes: 'light', 'dark', 'auto'
setTheme('dark')

// Font: 'small', 'medium', 'large', 'xlarge'
setPreference('fontSize', 'large')

// Mode: true/false
setPreference('compactMode', true)
setPreference('animations', false)

// Custom colors
setCustomColors({ primary: '#ff0000' })
```

---

## 🧪 Running Tests

```bash
# Run all tests
npm run test

# Run specific test
npm run test activityLogger.spec.js

# Watch mode
npm run test:watch

# Coverage
npm run test:coverage
```

Expected: 35+ tests passing ✅

---

## 📋 Integration Checklist

Before going live:

- [ ] update main.js (initialize themeManager)
- [ ] update App.vue (add NotificationDisplay)
- [ ] update Dashboard.vue (use EnterpriseDashboard)
- [ ] update AuditLog.vue (use ActivityFeed)
- [ ] update Settings.vue (add theme options)
- [ ] add activity logging to all important actions
- [ ] add stock deduction to workflow start
- [ ] implement backend API endpoints (11)
- [ ] create database tables (2)
- [ ] run full test suite
- [ ] user acceptance testing
- [ ] deploy to production

---

## 🎓 Architecture Pattern

```
┌─ User Action ─────────────────────────────┐
│                                           │
│ Click "Start Order" ──────────┐           │
│                               ├─→ Service │
│                               │ (business │
│  Update UI ←─ Notification ──┤  logic)   │
│             shown            │           │
│                               ├─→ Logger  │
│                               │ (audit)   │
│  Data persisted ←─ API Call ──┤           │
│  in backend                   ├─→ Stock   │
│                               │ (deduct)  │
│                               │           │
│  Real-time updates ←─ Event ──┘           │
│  to all users                             │
└───────────────────────────────────────────┘
```

**Pattern**: Service → Logger → Notification → API → Backend → Event → UI

---

## 🔍 Troubleshooting

### Issue: Activities not showing
- Check browser console for errors
- Verify `activityLogger.js` is imported
- Check localStorage: `localStorage.getItem('userId')`

### Issue: Stock not deducting
- Check backend API is implemented
- Verify material IDs are correct
- Check user has MANAGER role

### Issue: Notifications not showing
- Ensure `NotificationDisplay` is in App.vue
- Check Z-index in CSS (should be 9999)
- Verify notification service is initialized

### Issue: Theme not persisting
- Check localStorage is enabled
- Verify `themeManager.loadPreferences()` called on startup
- Check browser privacy settings

---

## 📈 Performance Tips

1. **Activity Logger**: Limit to 10,000 items (oldest auto-deleted)
2. **Stock Queries**: Add 5-minute cache with Redis
3. **Dashboard**: Lazy load panels, paginate data
4. **Theme**: Use CSS variables (instant switching)
5. **Notifications**: Limit to 50 shown at once

---

## 🔐 Security Notes

1. Always validate on backend
2. Include userId in logs for audit
3. Don't expose sensitive data in notifications
4. Use role-based access (MANAGER role for deduction)
5. Encrypt stock transactions
6. Log all API access

---

## 📞 Need Help?

See the full documentation:
- Integration: `PHASE5_INTEGRATION_GUIDE.md`
- Backend: `PHASE5_BACKEND_API.md`
- Complete Details: `PHASE5_IMPLEMENTATION_COMPLETE.md`

---

**Quick Reference v1.0 - Last Updated: 2026-04-10**
