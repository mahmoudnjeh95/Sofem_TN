<template>
  <transition-group
    name="notification"
    tag="div"
    class="notifications-container"
    :class="position"
  >
    <div
      v-for="notification in notifications"
      :key="notification.id"
      class="notification"
      :class="[notification.type]"
    >
      <!-- Icon -->
      <div class="notification-icon">
        <span v-if="notification.type === 'success'" class="icon">✓</span>
        <span v-else-if="notification.type === 'error'" class="icon">✕</span>
        <span v-else-if="notification.type === 'warning'" class="icon">⚠</span>
        <span v-else-if="notification.type === 'info'" class="icon">ℹ</span>
        <span v-else-if="notification.type === 'loading'" class="icon spinner">⟳</span>
        <span v-else class="icon">●</span>
      </div>

      <!-- Content -->
      <div class="notification-content">
        <div v-if="notification.title" class="notification-title">
          {{ notification.title }}
        </div>
        <div class="notification-message">
          {{ notification.message }}
        </div>
      </div>

      <!-- Action button -->
      <div v-if="notification.action" class="notification-action">
        <button
          @click="executeAction(notification)"
          class="action-button"
        >
          {{ notification.action.label }}
        </button>
      </div>

      <!-- Close button -->
      <button
        v-if="notification.dismissible"
        @click="dismiss(notification.id)"
        class="notification-close"
      >
        ×
      </button>

      <!-- Progress bar -->
      <div
        v-if="notification.duration > 0"
        class="notification-progress"
        :style="{ animation: `progress ${notification.duration}ms linear forwards` }"
      ></div>
    </div>
  </transition-group>
</template>

<script setup>
import { computed } from 'vue'
import { useNotification } from '@/services/notificationService'

const props = defineProps({
  position: {
    type: String,
    default: 'top-right',
    validator: (value) =>
      ['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(value),
  },
})

const { dismiss, notifications } = useNotification()

const executeAction = (notification) => {
  if (notification.action && notification.action.callback) {
    notification.action.callback()
    dismiss(notification.id)
  }
}
</script>

<style scoped>
.notifications-container {
  position: fixed;
  pointer-events: none;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 20px;
}

.notifications-container.top-left {
  top: 0;
  left: 0;
}

.notifications-container.top-right {
  top: 0;
  right: 0;
}

.notifications-container.bottom-left {
  bottom: 0;
  left: 0;
}

.notifications-container.bottom-right {
  bottom: 0;
  right: 0;
}

.notification {
  display: flex;
  align-items: center;
  gap: 12px;
  background: white;
  border-radius: 8px;
  padding: 14px 16px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  pointer-events: all;
  min-width: 300px;
  max-width: 450px;
  position: relative;
  border-left: 4px solid #3498db;
  animation: slideIn 0.3s ease-out;
}

.notification.success {
  border-left-color: #27ae60;
  background: linear-gradient(135deg, #f0fdf4 0%, #dbeafe 100%);
}

.notification.error {
  border-left-color: #e74c3c;
  background: linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%);
}

.notification.warning {
  border-left-color: #f39c12;
  background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%);
}

.notification.info {
  border-left-color: #3498db;
  background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%);
}

.notification.loading {
  border-left-color: #9b59b6;
  background: linear-gradient(135deg, #faf5ff 0%, #f3e8ff 100%);
}

.notification-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  font-weight: bold;
  min-width: 24px;
  flex-shrink: 0;
}

.notification.success .notification-icon {
  color: #27ae60;
}

.notification.error .notification-icon {
  color: #e74c3c;
}

.notification.warning .notification-icon {
  color: #f39c12;
}

.notification.info .notification-icon {
  color: #3498db;
}

.notification.loading .notification-icon {
  color: #9b59b6;
}

.spinner {
  animation: spin 2s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.notification-content {
  flex: 1;
  min-width: 0;
}

.notification-title {
  font-weight: 600;
  font-size: 14px;
  margin-bottom: 2px;
  color: #2c3e50;
}

.notification-message {
  font-size: 13px;
  color: #555;
  word-wrap: break-word;
}

.notification-action {
  flex-shrink: 0;
}

.action-button {
  padding: 4px 12px;
  background: #3498db;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.3s;
}

.action-button:hover {
  background: #2980b9;
}

.notification-close {
  background: none;
  border: none;
  font-size: 20px;
  color: #95a5a6;
  cursor: pointer;
  padding: 0 4px;
  flex-shrink: 0;
  transition: color 0.3s;
}

.notification-close:hover {
  color: #2c3e50;
}

.notification-progress {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 3px;
  background: currentColor;
  opacity: 0.3;
}

@keyframes progress {
  from {
    width: 100%;
  }
  to {
    width: 0%;
  }
}

@keyframes slideIn {
  from {
    opacity: 0;
    transform: translateX(400px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

.notification-enter-active,
.notification-leave-active {
  transition: all 0.3s ease;
}

.notification-enter-from {
  opacity: 0;
  transform: translateX(400px);
}

.notification-leave-to {
  opacity: 0;
  transform: translateX(400px);
}

@media (max-width: 600px) {
  .notifications-container {
    width: calc(100% - 40px);
  }

  .notification {
    min-width: unset;
    max-width: unset;
  }
}
</style>
