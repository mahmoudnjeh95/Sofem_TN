<template>
  <div class="activity-feed">
    <!-- Header -->
    <div class="feed-header">
      <h2>{{ title }}</h2>
      <div class="controls">
        <div class="search-box">
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Search activities..."
            class="search-input"
          />
        </div>
        <div class="filters">
          <select v-model="selectedAction" class="filter-select">
            <option value="">All Actions</option>
            <option value="CREATE">Create</option>
            <option value="UPDATE">Update</option>
            <option value="DELETE">Delete</option>
            <option value="APPROVE">Approve</option>
            <option value="REJECT">Reject</option>
            <option value="STOCK_DEDUCTED">Stock Deducted</option>
          </select>
          <select v-model="selectedEntity" class="filter-select">
            <option value="">All Entities</option>
            <option value="CLIENT">Client</option>
            <option value="PRODUCT">Product</option>
            <option value="MATERIAL">Material</option>
            <option value="ORDER">Order</option>
            <option value="STOCK">Stock</option>
          </select>
        </div>
        <button @click="exportActivities" class="btn-export">
          📥 Export
        </button>
        <button @click="clearFilters" class="btn-clear">Clear</button>
      </div>
    </div>

    <!-- Stats -->
    <div class="feed-stats">
      <div class="stat-card">
        <div class="stat-value">{{ filteredActivities.length }}</div>
        <div class="stat-label">Total Activities</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{{ successCount }}</div>
        <div class="stat-label">Successful</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{{ errorCount }}</div>
        <div class="stat-label">Errors</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{{ activeUsers }}</div>
        <div class="stat-label">Active Users</div>
      </div>
    </div>

    <!-- Activity Timeline -->
    <div class="feed-container">
      <div v-if="filteredActivities.length === 0" class="no-activities">
        <p>No activities found</p>
      </div>

      <div v-else class="activities-list">
        <div
          v-for="(activity, index) in paginatedActivities"
          :key="activity.id"
          class="activity-item"
          :class="[activity.status.toLowerCase(), getActionClass(activity.action)]"
        >
          <!-- Timeline connector -->
          <div class="timeline-marker">
            <div class="marker-dot"></div>
            <div v-if="index < paginatedActivities.length - 1" class="marker-line"></div>
          </div>

          <!-- Activity content -->
          <div class="activity-content">
            <!-- Header -->
            <div class="activity-header">
              <div class="activity-title">
                <span class="action-badge" :class="activity.action.toLowerCase()">
                  {{ formatAction(activity.action) }}
                </span>
                <span class="entity-name">{{ activity.entityName }}</span>
              </div>
              <div class="activity-meta">
                <span class="user-name">{{ activity.userName }}</span>
                <span class="timestamp" :title="new Date(activity.timestamp).toLocaleString()">
                  {{ formatTime(activity.timestamp) }}
                </span>
              </div>
            </div>

            <!-- Body -->
            <div class="activity-body">
              <p class="entity-type">
                {{ activity.entity }} #{{ activity.entityId }}
              </p>

              <!-- Changes preview -->
              <div v-if="activity.changes && Object.keys(activity.changes).length > 0" class="changes">
                <details>
                  <summary>View Changes ({{ Object.keys(activity.changes).length }} fields)</summary>
                  <div class="changes-content">
                    <div v-for="(value, key) in activity.changes" :key="key" class="change-item">
                      <span class="change-key">{{ key }}:</span>
                      <span class="change-value">{{ truncate(JSON.stringify(value), 100) }}</span>
                    </div>
                  </div>
                </details>
              </div>

              <!-- Error message -->
              <div v-if="activity.status === 'ERROR'" class="error-message">
                ⚠️ {{ activity.errorMessage }}
              </div>

              <!-- Details -->
              <div v-if="activity.details && Object.keys(activity.details).length > 0" class="details">
                <span v-for="(value, key) in activity.details" :key="key" class="detail-tag">
                  {{ key }}: {{ value }}
                </span>
              </div>
            </div>

            <!-- Footer -->
            <div class="activity-footer">
              <span v-if="activity.duration" class="duration">
                ⏱️ {{ activity.duration.toFixed(2) }}ms
              </span>
              <button @click="viewDetails(activity)" class="btn-details">Details</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Pagination -->
    <div v-if="totalPages > 1" class="pagination">
      <button
        @click="previousPage"
        :disabled="currentPage === 1"
        class="btn-page"
      >
        ← Previous
      </button>
      <span class="page-info">
        Page {{ currentPage }} of {{ totalPages }}
      </span>
      <button
        @click="nextPage"
        :disabled="currentPage === totalPages"
        class="btn-page"
      >
        Next →
      </button>
    </div>

    <!-- Details modal -->
    <div v-if="selectedActivity" class="modal-overlay" @click="closeDetails">
      <div class="modal-content" @click.stop>
        <button @click="closeDetails" class="btn-close">×</button>
        <h3>Activity Details</h3>
        <pre>{{ JSON.stringify(selectedActivity, null, 2) }}</pre>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useActivityLogger } from '@/services/activityLogger'

const props = defineProps({
  title: {
    type: String,
    default: 'Activity Feed',
  },
  limit: {
    type: Number,
    default: 50,
  },
})

const { getActivities, subscribe, export: exportActivities } = useActivityLogger()

// State
const activities = ref([])
const searchQuery = ref('')
const selectedAction = ref('')
const selectedEntity = ref('')
const currentPage = ref(1)
const itemsPerPage = ref(10)
const selectedActivity = ref(null)

// Unsubscribe function
let unsubscribe = null

// Computed
const filteredActivities = computed(() => {
  return activities.value.filter(activity => {
    const matchesSearch =
      activity.userName.toLowerCase().includes(searchQuery.value.toLowerCase()) ||
      activity.entityName.toLowerCase().includes(searchQuery.value.toLowerCase()) ||
      activity.id.toLowerCase().includes(searchQuery.value.toLowerCase())

    const matchesAction =
      !selectedAction.value || activity.action === selectedAction.value

    const matchesEntity =
      !selectedEntity.value || activity.entity === selectedEntity.value

    return matchesSearch && matchesAction && matchesEntity
  })
})

const paginatedActivities = computed(() => {
  const start = (currentPage.value - 1) * itemsPerPage.value
  const end = start + itemsPerPage.value
  return filteredActivities.value.slice(start, end)
})

const totalPages = computed(() => {
  return Math.ceil(filteredActivities.value.length / itemsPerPage.value)
})

const successCount = computed(() => {
  return filteredActivities.value.filter(a => a.status === 'SUCCESS').length
})

const errorCount = computed(() => {
  return filteredActivities.value.filter(a => a.status === 'ERROR').length
})

const activeUsers = computed(() => {
  const users = new Set(filteredActivities.value.map(a => a.userId))
  return users.size
})

// Methods
const formatAction = (action) => {
  return action
    .replace(/_/g, ' ')
    .split(' ')
    .map(word => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ')
}

const formatTime = (timestamp) => {
  const date = new Date(timestamp)
  const now = new Date()
  const diff = now - date

  const minutes = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)

  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  if (hours < 24) return `${hours}h ago`
  if (days < 7) return `${days}d ago`

  return date.toLocaleDateString()
}

const getActionClass = (action) => {
  const classMap = {
    CREATE: 'action-create',
    UPDATE: 'action-update',
    DELETE: 'action-delete',
    APPROVE: 'action-approve',
    REJECT: 'action-reject',
    STOCK_DEDUCTED: 'action-stock',
  }
  return classMap[action] || 'action-default'
}

const truncate = (str, length) => {
  return str.length > length ? str.substring(0, length) + '...' : str
}

const viewDetails = (activity) => {
  selectedActivity.value = activity
}

const closeDetails = () => {
  selectedActivity.value = null
}

const clearFilters = () => {
  searchQuery.value = ''
  selectedAction.value = ''
  selectedEntity.value = ''
  currentPage.value = 1
}

const previousPage = () => {
  if (currentPage.value > 1) currentPage.value--
}

const nextPage = () => {
  if (currentPage.value < totalPages.value) currentPage.value++
}

const export_csv = () => {
  const csv = exportActivities('csv', {
    action: selectedAction.value || undefined,
    entity: selectedEntity.value || undefined,
  })
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `activities-${Date.now()}.csv`
  a.click()
}

// Lifecycle
onMounted(() => {
  // Load initial activities
  activities.value = getActivities().slice(0, props.limit)

  // Subscribe to new activities
  unsubscribe = subscribe(newActivity => {
    activities.value.unshift(newActivity)
    if (activities.value.length > props.limit) {
      activities.value.pop()
    }
  })
})

onUnmounted(() => {
  if (unsubscribe) unsubscribe()
})
</script>

<style scoped>
.activity-feed {
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  border-radius: 12px;
  padding: 20px;
  margin: 20px 0;
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
}

.feed-header {
  margin-bottom: 25px;
}

.feed-header h2 {
  margin: 0 0 15px 0;
  font-size: 24px;
  font-weight: 600;
  color: #2c3e50;
}

.controls {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
}

.search-input,
.filter-select {
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 14px;
  background: white;
}

.search-box {
  flex: 1;
  min-width: 200px;
}

.filters {
  display: flex;
  gap: 10px;
}

.btn-export,
.btn-clear {
  padding: 8px 16px;
  border: none;
  border-radius: 6px;
  background: #3498db;
  color: white;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
  transition: background 0.3s;
}

.btn-export:hover,
.btn-clear:hover {
  background: #2980b9;
}

.feed-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 15px;
  margin-bottom: 25px;
}

.stat-card {
  background: white;
  padding: 15px;
  border-radius: 8px;
  text-align: center;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.stat-value {
  font-size: 28px;
  font-weight: bold;
  color: #3498db;
}

.stat-label {
  font-size: 12px;
  color: #7f8c8d;
  margin-top: 5px;
}

.feed-container {
  background: white;
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 20px;
  position: relative;
}

.no-activities {
  text-align: center;
  padding: 40px;
  color: #95a5a6;
  font-size: 16px;
}

.activities-list {
  position: relative;
}

.activity-item {
  display: flex;
  margin-bottom: 30px;
  opacity: 1;
  transition: opacity 0.3s;
}

.activity-item.error {
  background-color: #ffebee;
}

.activity-item.success {
  background-color: #f0f7f0;
}

.timeline-marker {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-right: 20px;
  min-width: 40px;
}

.marker-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #3498db;
  border: 3px solid white;
  box-shadow: 0 0 0 2px #3498db;
}

.activity-item.action-create .marker-dot {
  background: #27ae60;
  box-shadow: 0 0 0 2px #27ae60;
}

.activity-item.action-update .marker-dot {
  background: #f39c12;
  box-shadow: 0 0 0 2px #f39c12;
}

.activity-item.action-delete .marker-dot {
  background: #e74c3c;
  box-shadow: 0 0 0 2px #e74c3c;
}

.activity-item.error .marker-dot {
  background: #c0392b;
  box-shadow: 0 0 0 2px #c0392b;
}

.marker-line {
  flex: 1;
  width: 2px;
  background: #ecf0f1;
  margin-top: 5px;
  min-height: 60px;
}

.activity-content {
  flex: 1;
  background: #f9f9f9;
  border-left: 3px solid #3498db;
  padding: 15px;
  border-radius: 4px;
}

.activity-item.action-create .activity-content {
  border-left-color: #27ae60;
}

.activity-item.action-update .activity-content {
  border-left-color: #f39c12;
}

.activity-item.action-delete .activity-content {
  border-left-color: #e74c3c;
}

.activity-item.error .activity-content {
  border-left-color: #c0392b;
}

.activity-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.activity-title {
  display: flex;
  gap: 10px;
  align-items: center;
}

.action-badge {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  background: #e8f4f8;
  color: #2c3e50;
}

.action-badge.create {
  background: #d5f4e6;
  color: #27ae60;
}

.action-badge.update {
  background: #fef5e7;
  color: #f39c12;
}

.action-badge.delete {
  background: #fadbd8;
  color: #e74c3c;
}

.action-badge.stock_deducted {
  background: #d6eaf8;
  color: #3498db;
}

.entity-name {
  font-weight: 600;
  color: #2c3e50;
  font-size: 15px;
}

.activity-meta {
  display: flex;
  gap: 15px;
  font-size: 12px;
  color: #7f8c8d;
}

.timestamp {
  cursor: pointer;
  text-decoration: underline;
}

.activity-body {
  margin: 10px 0;
}

.entity-type {
  margin: 0;
  color: #34495e;
  font-size: 13px;
  font-weight: 500;
}

.changes {
  margin-top: 8px;
}

.changes summary {
  cursor: pointer;
  color: #3498db;
  font-size: 12px;
  font-weight: 500;
  user-select: none;
}

.changes-content {
  margin-top: 8px;
  background: white;
  padding: 10px;
  border-radius: 3px;
  font-size: 12px;
}

.change-item {
  display: flex;
  margin-bottom: 5px;
}

.change-key {
  font-weight: 600;
  color: #2c3e50;
  margin-right: 8px;
  min-width: 100px;
}

.change-value {
  color: #7f8c8d;
  word-break: break-word;
}

.error-message {
  background: #ffebee;
  border-left: 3px solid #c0392b;
  padding: 8px;
  margin: 8px 0;
  font-size: 12px;
  color: #c0392b;
  border-radius: 3px;
}

.details {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.detail-tag {
  display: inline-block;
  background: #e8f8f5;
  padding: 3px 8px;
  border-radius: 3px;
  font-size: 11px;
  color: #16a085;
}

.activity-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #ecf0f1;
}

.duration {
  font-size: 11px;
  color: #95a5a6;
}

.btn-details {
  padding: 4px 8px;
  background: #3498db;
  color: white;
  border: none;
  border-radius: 3px;
  font-size: 11px;
  cursor: pointer;
  transition: background 0.3s;
}

.btn-details:hover {
  background: #2980b9;
}

.pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 15px;
  margin-top: 20px;
  padding: 15px;
  background: white;
  border-radius: 8px;
}

.btn-page {
  padding: 6px 12px;
  border: 1px solid #ddd;
  background: white;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.3s;
}

.btn-page:hover:not(:disabled) {
  background: #3498db;
  color: white;
  border-color: #3498db;
}

.btn-page:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.page-info {
  font-size: 13px;
  color: #7f8c8d;
}

.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-content {
  background: white;
  padding: 20px;
  border-radius: 8px;
  max-width: 600px;
  width: 90%;
  max-height: 80vh;
  overflow-y: auto;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
  position: relative;
}

.btn-close {
  position: absolute;
  top: 10px;
  right: 10px;
  background: none;
  border: none;
  font-size: 28px;
  cursor: pointer;
  color: #7f8c8d;
}

.modal-content h3 {
  margin-top: 0;
  color: #2c3e50;
}

.modal-content pre {
  background: #f5f5f5;
  padding: 15px;
  border-radius: 4px;
  overflow-x: auto;
  font-size: 12px;
}

@media (max-width: 768px) {
  .activity-item {
    flex-direction: column;
  }

  .timeline-marker {
    flex-direction: row;
    margin-right: 0;
    margin-bottom: 10px;
  }

  .marker-line {
    width: 100%;
    height: 2px;
    min-height: 0;
  }

  .activity-header {
    flex-direction: column;
    align-items: flex-start;
  }

  .activity-meta {
    flex-wrap: wrap;
  }

  .feed-stats {
    grid-template-columns: repeat(2, 1fr);
  }

  .controls {
    flex-direction: column;
  }

  .search-box {
    width: 100%;
  }

  .filters {
    width: 100%;
    flex-direction: column;
  }

  .filter-select {
    width: 100%;
  }
}
</style>
