<template>
  <div class="enterprise-dashboard">
    <!-- Top navigation bar -->
    <div class="dashboard-header">
      <div class="header-left">
        <h1>{{ currentDate | formatDate }}</h1>
        <p class="subtitle">SOFEM Manufacturing Execution System</p>
      </div>
      <div class="header-right">
        <div class="user-info">
          <img :src="userAvatar" :alt="userName" class="avatar" />
          <div>
            <div class="user-name">{{ userName }}</div>
            <div class="user-role">{{ userRole }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Quick stats -->
    <div class="quick-stats">
      <div class="stat-box primary">
        <div class="stat-icon">📊</div>
        <div class="stat-info">
          <div class="stat-value">{{ stats.ordersInProgress }}</div>
          <div class="stat-label">Orders in Progress</div>
        </div>
      </div>
      <div class="stat-box warning">
        <div class="stat-icon">⚠️</div>
        <div class="stat-info">
          <div class="stat-value">{{ stats.lowStockItems }}</div>
          <div class="stat-label">Low Stock Items</div>
        </div>
      </div>
      <div class="stat-box success">
        <div class="stat-icon">✓</div>
        <div class="stat-info">
          <div class="stat-value">{{ stats.completedToday }}</div>
          <div class="stat-label">Completed Today</div>
        </div>
      </div>
      <div class="stat-box info">
        <div class="stat-icon">👥</div>
        <div class="stat-info">
          <div class="stat-value">{{ stats.activeUsers }}</div>
          <div class="stat-label">Active Users</div>
        </div>
      </div>
    </div>

    <!-- Main grid layout -->
    <div class="dashboard-grid">
      <!-- Left column -->
      <div class="column-left">
        <!-- Recent activities -->
        <div class="panel">
          <div class="panel-header">
            <h2>Recent Activities</h2>
            <button @click="goToAuditLog" class="btn-link">View All →</button>
          </div>
          <div class="activities-mini">
            <div
              v-for="activity in recentActivities.slice(0, 5)"
              :key="activity.id"
              class="activity-mini"
              :class="activity.status.toLowerCase()"
            >
              <div class="activity-mini-icon">
                {{ getActivityIcon(activity.action) }}
              </div>
              <div class="activity-mini-content">
                <div class="activity-mini-title">{{ activity.entityName }}</div>
                <div class="activity-mini-time">{{ formatTime(activity.timestamp) }}</div>
              </div>
              <div class="activity-mini-user">{{ abbreviate(activity.userName, 8) }}</div>
            </div>
          </div>
        </div>

        <!-- Stock alerts -->
        <div class="panel">
          <div class="panel-header">
            <h2>Stock Alerts</h2>
            <button @click="goToMaterials" class="btn-link">Manage →</button>
          </div>
          <div class="stock-alerts">
            <div
              v-for="alert in stockAlerts.slice(0, 5)"
              :key="alert.materialId"
              class="alert-item"
            >
              <div class="alert-bar">
                <div
                  class="alert-progress"
                  :style="{ width: (alert.available / alert.reorderPoint) * 100 + '%' }"
                  :class="alert.available < alert.criticalPoint ? 'critical' : 'warning'"
                ></div>
              </div>
              <div class="alert-info">
                <div class="alert-name">{{ alert.materialName }}</div>
                <div class="alert-stats">
                  Available: <strong>{{ alert.available }}</strong> / Minimum:
                  <strong>{{ alert.reorderPoint }}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Right column -->
      <div class="column-right">
        <!-- Performance metrics -->
        <div class="panel">
          <div class="panel-header">
            <h2>Performance Metrics</h2>
            <select v-model="timeRange" class="time-selector">
              <option value="today">Today</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
            </select>
          </div>
          <div class="metrics-grid">
            <div class="metric">
              <div class="metric-label">Efficiency Rate</div>
              <div class="metric-value">{{ metrics.efficiencyRate }}%</div>
              <div class="metric-chart">
                <div class="progress-bar">
                  <div
                    class="progress-fill"
                    :style="{ width: metrics.efficiencyRate + '%' }"
                  ></div>
                </div>
              </div>
            </div>
            <div class="metric">
              <div class="metric-label">On-Time Delivery</div>
              <div class="metric-value">{{ metrics.onTimeDelivery }}%</div>
              <div class="metric-chart">
                <div class="progress-bar">
                  <div
                    class="progress-fill success"
                    :style="{ width: metrics.onTimeDelivery + '%' }"
                  ></div>
                </div>
              </div>
            </div>
            <div class="metric">
              <div class="metric-label">Quality Score</div>
              <div class="metric-value">{{ metrics.qualityScore }}%</div>
              <div class="metric-chart">
                <div class="progress-bar">
                  <div
                    class="progress-fill success"
                    :style="{ width: metrics.qualityScore + '%' }"
                  ></div>
                </div>
              </div>
            </div>
            <div class="metric">
              <div class="metric-label">Waste Ratio</div>
              <div class="metric-value">{{ metrics.wasteRatio }}%</div>
              <div class="metric-chart">
                <div class="progress-bar">
                  <div
                    class="progress-fill error"
                    :style="{ width: metrics.wasteRatio + '%' }"
                  ></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Workflow status -->
        <div class="panel">
          <div class="panel-header">
            <h2>Workflow Status</h2>
            <button @click="goToDashboard" class="btn-link">Details →</button>
          </div>
          <div class="workflow-status">
            <div class="status-item">
              <div class="status-label">📋 Pending Review</div>
              <div class="status-value">{{ workflowStatus.pending }}</div>
            </div>
            <div class="status-item">
              <div class="status-label">⚙️ In Progress</div>
              <div class="status-value">{{ workflowStatus.inProgress }}</div>
            </div>
            <div class="status-item">
              <div class="status-label">✓ Completed</div>
              <div class="status-value">{{ workflowStatus.completed }}</div>
            </div>
            <div class="status-item">
              <div class="status-label">✕ Failed</div>
              <div class="status-value">{{ workflowStatus.failed }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Quick actions -->
    <div class="quick-actions">
      <button @click="createNewOrder" class="action-btn primary">
        ➕ New Manufacturing Order
      </button>
      <button @click="createNewClient" class="action-btn secondary">
        ➕ New Client
      </button>
      <button @click="viewReports" class="action-btn secondary">
        📊 Reports & Analytics
      </button>
      <button @click="toggleSettings" class="action-btn secondary">
        ⚙️ Settings
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useActivityLogger } from '@/services/activityLogger'
import { useNotification } from '@/services/notificationService'

const router = useRouter()
const { getActivities, getSummary } = useActivityLogger()
const { success } = useNotification()

// State
const currentDate = ref(new Date())
const timeRange = ref('today')

// User info (would come from store)
const userName = ref('Ahmad Hassan')
const userRole = ref('Production Manager')
const userAvatar = ref('https://ui-avatars.com/api/?name=AH&background=3498db&color=fff')

// Computed
const recentActivities = computed(() => getActivities().slice(0, 20))

const stats = ref({
  ordersInProgress: 12,
  lowStockItems: 3,
  completedToday: 24,
  activeUsers: 8,
})

const stockAlerts = ref([
  {
    materialId: 'MAT001',
    materialName: 'Steel Rod 12mm',
    available: 45,
    reorderPoint: 100,
    criticalPoint: 30,
  },
  {
    materialId: 'MAT002',
    materialName: 'Aluminum Sheet',
    available: 20,
    reorderPoint: 80,
    criticalPoint: 20,
  },
  {
    materialId: 'MAT003',
    materialName: 'Brass Fitting',
    available: 150,
    reorderPoint: 200,
    criticalPoint: 100,
  },
])

const metrics = ref({
  efficiencyRate: 87,
  onTimeDelivery: 94,
  qualityScore: 96,
  wasteRatio: 3,
})

const workflowStatus = ref({
  pending: 8,
  inProgress: 12,
  completed: 156,
  failed: 2,
})

// Methods
const formatTime = (timestamp) => {
  const date = new Date(timestamp)
  const hours = date.getHours().toString().padStart(2, '0')
  const minutes = date.getMinutes().toString().padStart(2, '0')
  return `${hours}:${minutes}`
}

const abbreviate = (str, length) => {
  return str.length > length ? str.substring(0, length) + '...' : str
}

const getActivityIcon = (action) => {
  const icons = {
    CREATE: '➕',
    UPDATE: '✎',
    DELETE: '🗑️',
    APPROVE: '✓',
    REJECT: '✕',
    STOCK_DEDUCTED: '📦',
  }
  return icons[action] || '•'
}

const goToAuditLog = () => router.push('/audit-log')
const goToMaterials = () => router.push('/materials')
const goToDashboard = () => router.push('/dashboard')
const createNewOrder = () => {
  success('New order creation form opened')
  router.push('/workflows/new')
}
const createNewClient = () => {
  success('New client form opened')
  router.push('/clients/new')
}
const viewReports = () => router.push('/reports')
const toggleSettings = () => router.push('/settings')

onMounted(() => {
  // Load dashboard data
  console.log('Dashboard loaded')
})
</script>

<style scoped>
.enterprise-dashboard {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  min-height: 100vh;
  padding: 20px;
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
}

.dashboard-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: white;
  padding: 20px 30px;
  border-radius: 12px;
  margin-bottom: 25px;
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.1);
}

.dashboard-header h1 {
  margin: 0;
  font-size: 28px;
  color: #2c3e50;
}

.subtitle {
  margin: 5px 0 0 0;
  color: #7f8c8d;
  font-size: 14px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 15px;
}

.user-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.avatar {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  border: 2px solid #3498db;
}

.user-name {
  font-weight: 600;
  color: #2c3e50;
  font-size: 14px;
}

.user-role {
  font-size: 12px;
  color: #95a5a6;
}

.quick-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 15px;
  margin-bottom: 30px;
}

.stat-box {
  background: white;
  padding: 20px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  gap: 15px;
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.1);
  border-left: 4px solid #3498db;
}

.stat-box.primary {
  border-left-color: #3498db;
}

.stat-box.warning {
  border-left-color: #f39c12;
}

.stat-box.success {
  border-left-color: #27ae60;
}

.stat-box.info {
  border-left-color: #9b59b6;
}

.stat-icon {
  font-size: 32px;
}

.stat-info {
  flex: 1;
}

.stat-value {
  font-size: 24px;
  font-weight: bold;
  color: #2c3e50;
}

.stat-label {
  font-size: 12px;
  color: #95a5a6;
  margin-top: 3px;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-bottom: 30px;
}

.panel {
  background: white;
  border-radius: 12px;
  padding: 20px;
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.1);
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 15px;
  padding-bottom: 15px;
  border-bottom: 2px solid #ecf0f1;
}

.panel-header h2 {
  margin: 0;
  font-size: 18px;
  color: #2c3e50;
}

.btn-link {
  background: none;
  border: none;
  color: #3498db;
  cursor: pointer;
  font-weight: 500;
  font-size: 12px;
  transition: color 0.3s;
}

.btn-link:hover {
  color: #2980b9;
}

.time-selector {
  padding: 6px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  background: white;
  font-size: 12px;
  cursor: pointer;
}

.activities-mini {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.activity-mini {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  background: #f9f9f9;
  border-radius: 6px;
  border-left: 3px solid #3498db;
}

.activity-mini.error {
  border-left-color: #e74c3c;
}

.activity-mini-icon {
  font-size: 18px;
  min-width: 24px;
}

.activity-mini-content {
  flex: 1;
}

.activity-mini-title {
  font-size: 13px;
  font-weight: 500;
  color: #2c3e50;
}

.activity-mini-time {
  font-size: 11px;
  color: #95a5a6;
}

.activity-mini-user {
  font-size: 11px;
  background: #e3f2fd;
  padding: 2px 6px;
  border-radius: 3px;
  color: #3498db;
  font-weight: 500;
}

.stock-alerts {
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.alert-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.alert-bar {
  height: 8px;
  background: #ecf0f1;
  border-radius: 4px;
  overflow: hidden;
}

.alert-progress {
  height: 100%;
  background: #f39c12;
  transition: width 0.3s;
}

.alert-progress.critical {
  background: #e74c3c;
}

.alert-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.alert-name {
  font-size: 13px;
  font-weight: 500;
  color: #2c3e50;
}

.alert-stats {
  font-size: 11px;
  color: #7f8c8d;
}

.metrics-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 15px;
}

.metric {
  background: #f9f9f9;
  padding: 15px;
  border-radius: 6px;
}

.metric-label {
  font-size: 11px;
  color: #95a5a6;
  margin-bottom: 8px;
}

.metric-value {
  font-size: 24px;
  font-weight: bold;
  color: #2c3e50;
  margin-bottom: 10px;
}

.progress-bar {
  height: 6px;
  background: #ecf0f1;
  border-radius: 3px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: #3498db;
  transition: width 0.3s;
}

.progress-fill.success {
  background: #27ae60;
}

.progress-fill.error {
  background: #e74c3c;
}

.workflow-status {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.status-item {
  background: #f9f9f9;
  padding: 15px;
  border-radius: 6px;
  text-align: center;
}

.status-label {
  font-size: 12px;
  color: #7f8c8d;
  margin-bottom: 8px;
}

.status-value {
  font-size: 24px;
  font-weight: bold;
  color: #2c3e50;
}

.quick-actions {
  display: flex;
  gap: 15px;
  flex-wrap: wrap;
}

.action-btn {
  padding: 12px 20px;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.3s;
}

.action-btn.primary {
  background: #27ae60;
  color: white;
}

.action-btn.primary:hover {
  background: #229954;
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(39, 174, 96, 0.3);
}

.action-btn.secondary {
  background: white;
  color: #3498db;
  border: 2px solid #3498db;
}

.action-btn.secondary:hover {
  background: #3498db;
  color: white;
  transform: translateY(-2px);
}

@media (max-width: 1200px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }

  .metrics-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 768px) {
  .dashboard-header {
    flex-direction: column;
    text-align: center;
    gap: 15px;
  }

  .quick-stats {
    grid-template-columns: 1fr;
  }

  .quick-actions {
    flex-direction: column;
  }

  .action-btn {
    width: 100%;
  }
}
</style>
