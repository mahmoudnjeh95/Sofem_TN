# SOFEM Phase 5: Enterprise Features Integration Guide

## Overview
Phase 5 introduces critical enterprise production features:
- **Activity Logging**: Real-time audit trail of all user actions
- **Stock Management**: Automatic material deduction when manufacturing orders start
- **Enterprise UX**: Theme switching, notifications, customization
- **Performance Metrics**: Dashboard analytics and workflow monitoring

## Quick Start

### 1. Update `main.js` to Initialize Services

```javascript
import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import pinia from './stores'

// Import Phase 5 services
import { themeManager } from './services/themeManager'
import { activityLogger } from './services/activityLogger'
import { stockManager } from './services/stockManager'
import { notificationService } from './services/notificationService'

const app = createApp(App)

// Initialize services
themeManager.loadPreferences()
app.use(pinia)
app.use(router)

app.mount('#app')
```

### 2. Add Components to `App.vue`

```vue
<template>
  <div id="app">
    <!-- Notification display -->
    <NotificationDisplay position="top-right" />
    
    <!-- Main router view -->
    <router-view />
  </div>
</template>

<script setup>
import NotificationDisplay from '@/components/NotificationDisplay.vue'
</script>
```

### 3. Update Views to Use New Services

#### Dashboard View
```vue
<template>
  <div class="dashboard">
    <EnterpriseDashboard />
  </div>
</template>

<script setup>
import EnterpriseDashboard from '@/components/EnterpriseDashboard.vue'
</script>
```

#### Audit Log View
```vue
<template>
  <div class="audit-log">
    <ActivityFeed title="Complete Activity Log" :limit="500" />
  </div>
</template>

<script setup>
import ActivityFeed from '@/components/ActivityFeed.vue'
</script>
```

### 4. Integrate Activity Logging in Workflows

#### When creating a manufacturing order:
```javascript
import { useActivityLogger } from '@/services/activityLogger'

const { log } = useActivityLogger()

// Log the creation
log({
  action: 'CREATE',
  entity: 'ORDER',
  entityId: orderId,
  entityName: `Order #${orderNumber}`,
  details: {
    client: clientName,
    totalAmount: amount,
    materialsCount: materials.length,
  },
  changes: {
    before: {},
    after: { status: 'CREATED', createdAt: now },
  },
})
```

#### When updating an order:
```javascript
log({
  action: 'UPDATE',
  entity: 'ORDER',
  entityId: orderId,
  entityName: `Order #${orderNumber}`,
  changes: {
    before: { status: 'PENDING', totalAmount: oldAmount },
    after: { status: 'APPROVED', totalAmount: newAmount },
  },
})
```

#### When deleting:
```javascript
log({
  action: 'DELETE',
  entity: 'ORDER',
  entityId: orderId,
  entityName: `Order #${orderNumber}`,
  details: { reason: 'Customer request' },
})
```

### 5. Integrate Stock Management

#### When manufacturing order starts (OF status → "In Progress"):
```javascript
import { useStockManager } from '@/services/stockManager'
import { useNotification } from '@/services/notificationService'

const { deductMaterialsForOF } = useStockManager()
const { success, error } = useNotification()

try {
  const result = await deductMaterialsForOF(ofId, {
    name: ofNumber,
    materials: [
      { materialId: 'MAT001', quantity: 10 },
      { materialId: 'MAT002', quantity: 5 },
    ],
  })
  
  success(`Materials deducted: ${result.deductions.length} items`)
} catch (err) {
  error(`Failed to deduct materials: ${err.message}`)
}
```

#### Monitor stock levels:
```javascript
import { useStockManager } from '@/services/stockManager'

const { getLowStockAlerts, subscribe } = useStockManager()

// Get alerts
const alerts = await getLowStockAlerts()

// Subscribe to stock events
const unsubscribe = subscribe((event) => {
  if (event.type === 'MATERIALS_DEDUCTED') {
    console.log('Materials deducted:', event.deductions)
  }
})
```

### 6. Theme Customization

#### In Settings View:
```vue
<template>
  <div class="settings">
    <!-- Theme selector -->
    <div class="setting-group">
      <label>Theme</label>
      <select v-model="currentTheme" @change="setTheme">
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="auto">Auto (System)</option>
      </select>
    </div>

    <!-- Font size -->
    <div class="setting-group">
      <label>Font Size</label>
      <select v-model="fontSize" @change="setFontSize">
        <option value="small">Small</option>
        <option value="medium">Medium</option>
        <option value="large">Large</option>
        <option value="xlarge">Extra Large</option>
      </select>
    </div>

    <!-- Compact mode -->
    <div class="setting-group">
      <label>
        <input
          type="checkbox"
          v-model="compactMode"
          @change="setCompactMode"
        />
        Compact Mode
      </label>
    </div>
  </div>
</template>

<script setup>
import { useTheme } from '@/services/themeManager'

const { setTheme, setPreference, preferences } = useTheme()

const currentTheme = computed({
  get: () => useTheme().currentTheme.value,
  set: (value) => setTheme(value),
})

const fontSize = computed({
  get: () => preferences.value.fontSize,
  set: (value) => setPreference('fontSize', value),
})

const compactMode = computed({
  get: () => preferences.value.compactMode,
  set: (value) => setPreference('compactMode', value),
})
</script>
```

### 7. Enhanced Notification Management

#### Display notifications throughout the app:
```javascript
import { useNotification } from '@/services/notificationService'

const { success, error, warning, info, loading } = useNotification()

// Success notification
success('Order created successfully', {
  title: 'Success',
  duration: 5000,
})

// Error with action button
error('Stock deduction failed', {
  title: 'Error',
  action: {
    label: 'Retry',
    callback: () => retryStockDeduction(),
  },
})

// Loading notification
const loadingId = loading('Processing...').id

// Update backend
await updateOrder(data)

// Close loading notification
dismiss(loadingId)
```

## API Integration Points

### Backend APIs Required

#### 1. Activity Logging API
```
POST /api/activities
- Store activity logs
- Body: { userId, action, entity, entityId, details, changes, timestamp }

GET /api/activities
- Retrieve activities with filtering
- Query params: action, entity, userId, startDate, endDate, page, limit
```

#### 2. Stock Management API
```
GET /api/materials/:id/stock
- Get current stock for material
- Response: { available, reserved, total, reorderPoint, criticalPoint }

PATCH /api/materials/:id/stock
- Update stock quantity
- Body: { quantityChange }

POST /api/stock-transactions
- Record stock transaction
- Body: { materialId, quantity, reason, referenceId, userId, timestamp }

GET /api/materials/stock/low-stock
- Get materials with low stock
- Response: [ { id, name, available, reorderPoint, supplierId } ]

POST /api/purchase-orders
- Create purchase order
- Body: { supplierId, items, totalAmount }
```

#### 3. Workflow Events API
```
POST /api/workflows/:id/events
- Log workflow status changes
- Body: { type, oldStatus, newStatus, userId, timestamp }

GET /api/workflows/status-summary
- Get workflow statistics
- Response: { pending, inProgress, completed, failed }
```

## File Structure

```
frontend-vue/
├── src/
│   ├── services/
│   │   ├── activityLogger.js      (NEW)
│   │   ├── stockManager.js         (NEW)
│   │   ├── notificationService.js  (NEW)
│   │   ├── themeManager.js         (NEW)
│   │   └── api.js                  (existing - update)
│   │
│   ├── components/
│   │   ├── ActivityFeed.vue        (NEW)
│   │   ├── NotificationDisplay.vue (NEW)
│   │   ├── EnterpriseDashboard.vue (NEW)
│   │   └── ... existing components
│   │
│   ├── views/
│   │   ├── Dashboard.vue           (UPDATE to use EnterpriseDashboard)
│   │   ├── AuditLog.vue            (UPDATE to use ActivityFeed)
│   │   ├── Settings.vue            (UPDATE to include theme options)
│   │   └── ... existing views
│   │
│   ├── router/
│   │   └── index.js                (existing - verify routes)
│   │
│   └── main.js                     (UPDATE to initialize services)
```

## Testing Checklist

### Activity Logging
- [ ] Activities are logged when creating orders
- [ ] Activities are logged when updating orders
- [ ] Activities are logged when deleting items
- [ ] Activity feed shows all logged activities
- [ ] Export functionality works (JSON/CSV)
- [ ] Search and filtering work correctly
- [ ] Real-time updates appear in feed

### Stock Management
- [ ] Stock is deducted when OF starts
- [ ] Low stock alerts appear on dashboard
- [ ] Stock transaction history is recorded
- [ ] Cannot deduct more than available stock
- [ ] Purchase orders are generated for low stock
- [ ] Stock reservations work correctly

### Notifications
- [ ] Notifications appear in top-right corner
- [ ] Different types (success/error/warning/info) show correctly
- [ ] Auto-dismiss works with correct timing
- [ ] Action buttons in notifications work
- [ ] Notifications persist in history

### Theme System
- [ ] Theme changes apply immediately
- [ ] Dark mode renders correctly
- [ ] Font size changes apply
- [ ] Compact mode collapses UI properly
- [ ] Preferences persist on page reload
- [ ] Color customization works

### Dashboard
- [ ] Quick stats show correct values
- [ ] Recent activities display
- [ ] Stock alerts show low materials
- [ ] Performance metrics calculate correctly
- [ ] Workflow status updates in real-time

## Performance Considerations

1. **Activity Logging**: Limit stored activities to 10,000 (most recent)
2. **Stock Queries**: Cache stock levels with 5-minute refresh
3. **Notifications**: Limit to 50 shown notifications
4. **Dashboard**: Lazy load panels and paginate data
5. **Theme**: Use CSS variables for efficient switching

## Security Considerations

1. **Activity Logs**: Include userId for audit trail
2. **Stock Deductions**: Validate user has ORDER_MANAGER role
3. **Notifications**: Don't expose sensitive data in notifications
4. **Theme Storage**: Store in localStorage (no sensitive data)
5. **API Validation**: Backend must validate all activity and stock operations

## Next Steps

1. ✅ Create service files (DONE)
2. ✅ Create UI components (DONE)
3. ⏳ Update main.js to initialize services
4. ⏳ Update existing views to use new components
5. ⏳ Integrate stock deduction into workflow controllers
6. ⏳ Create backend API endpoints
7. ⏳ Run full test suite
8. ⏳ Deploy to production

## Support & Documentation

- See [Activity Logger Documentation](./ACTIVITY_LOGGER.md)
- See [Stock Manager Documentation](./STOCK_MANAGER.md)
- See [Theme Manager Documentation](./THEME_MANAGER.md)
- See [Backend API Guide](./API_GUIDE.md)
