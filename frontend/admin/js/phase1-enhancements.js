/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * SOFEM ERP — PHASE 1 ENHANCEMENTS: Micro-Interactions & Visual Polish
 * ═══════════════════════════════════════════════════════════════════════════════
 * 
 * This module adds professional micro-interactions and visual enhancements to:
 * - Dashboard KPI cards (value changes, updates)
 * - Order cards (smooth transitions, hover effects)
 * - Filter buttons (active state animations)
 * - Data table rows (highlight on hover)
 * - Progress bars (animated fills)
 * 
 * ═════════════════════════════════════════════════════════════════════════════ */

class SofemEnhancements {
  /**
   * Initialize all Phase 1 visual enhancements
   */
  static init() {
    this.enableKPIAnimations();
    this.enableOrderCardAnimations();
    this.enableProgressBarAnimations();
    this.enableSmootherScrolling();
    this.enableTooltips();
    this.observeDataChanges();
    console.log('✓ SOFEM Phase 1 Enhancements initialized');
  }

  /**
   * Animate KPI value updates
   */
  static enableKPIAnimations() {
    const kpiVals = document.querySelectorAll('.kpi-val');
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'childList' || mutation.type === 'characterData') {
          const el = mutation.target;
          if (el.classList && el.classList.contains('kpi-val')) {
            // Add animation class
            el.classList.add('update-anim');
            
            // Remove animation class after completion
            setTimeout(() => {
              el.classList.remove('update-anim');
            }, 500);
          }
        }
      });
    });

    kpiVals.forEach((el) => {
      observer.observe(el, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
  }

  /**
   * Enhance order card interactions
   */
  static enableOrderCardAnimations() {
    const orderCards = document.querySelectorAll('#orders-tb > div');
    
    orderCards.forEach((card) => {
      // Add hover effect
      card.addEventListener('mouseenter', () => {
        card.style.boxShadow =
          '0 20px 25px -5px rgba(31, 90, 160, 0.15), 0 8px 12px -2px rgba(31, 90, 160, 0.08)';
      });

      card.addEventListener('mouseleave', () => {
        card.style.boxShadow = '0 1px 3px 0 rgba(0, 0, 0, 0.05)';
      });

      // Add click to expand effect (optional detail view)
      card.addEventListener('click', (e) => {
        if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'INPUT') {
          this.expandOrderCard(card);
        }
      });
    });
  }

  /**
   * Expand order card to show more details
   */
  static expandOrderCard(card) {
    const isExpanded = card.getAttribute('data-expanded') === 'true';
    
    if (isExpanded) {
      card.style.maxHeight = '200px';
      card.setAttribute('data-expanded', 'false');
    } else {
      card.style.maxHeight = '600px';
      card.setAttribute('data-expanded', 'true');
    }
    
    card.style.transition = 'max-height 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
  }

  /**
   * Animate progress bars for smooth appearance
   */
  static enableProgressBarAnimations() {
    const bars = document.querySelectorAll('.bar-f');
    
    bars.forEach((bar) => {
      const width = bar.style.width;
      bar.style.width = '0';
      
      setTimeout(() => {
        bar.style.transition = 'width 1s cubic-bezier(0.4, 0, 0.2, 1)';
        bar.style.width = width;
      }, 100);
    });
  }

  /**
   * Enable smooth scrolling for better UX
   */
  static enableSmootherScrolling() {
    document.documentElement.style.scrollBehavior = 'smooth';
  }

  /**
   * Add tooltips to KPI cards and status badges
   */
  static enableTooltips() {
    const kpiLabels = document.querySelectorAll('.kpi-lbl');
    const badges = document.querySelectorAll('.badge');

    const elements = [...kpiLabels, ...badges];

    elements.forEach((el) => {
      const tooltip = el.getAttribute('data-tooltip');
      if (tooltip) {
        el.style.cursor = 'help';
        el.style.borderBottom = '1px dashed rgba(46, 124, 184, 0.3)';
        
        el.addEventListener('mouseenter', () => {
          this.showTooltip(el, tooltip);
        });

        el.addEventListener('mouseleave', () => {
          this.hideTooltip();
        });
      }
    });
  }

  /**
   * Show floating tooltip
   */
  static showTooltip(element, text) {
    const existing = document.getElementById('sofem-tooltip');
    if (existing) existing.remove();

    const tooltip = document.createElement('div');
    tooltip.id = 'sofem-tooltip';
    tooltip.textContent = text;
    tooltip.style.cssText = `
      position: fixed;
      background: linear-gradient(135deg, #1F5AA0 0%, #2E7CB8 100%);
      color: white;
      padding: 0.5rem 0.75rem;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 500;
      z-index: 10000;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
      pointer-events: none;
      animation: tooltip-pop 0.2s ease;
    `;

    document.body.appendChild(tooltip);

    const rect = element.getBoundingClientRect();
    tooltip.style.left = rect.left + 'px';
    tooltip.style.top = (rect.top - 40) + 'px';
  }

  /**
   * Hide floating tooltip
   */
  static hideTooltip() {
    const tooltip = document.getElementById('sofem-tooltip');
    if (tooltip) {
      tooltip.style.animation = 'tooltip-pop 0.2s ease reverse';
      setTimeout(() => tooltip.remove(), 200);
    }
  }

  /**
   * Observe data changes and trigger animations
   */
  static observeDataChanges() {
    const dashboardPage = document.getElementById('page-dashboard');
    
    if (!dashboardPage) return;

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        // Trigger animation when new table rows are added
        if (mutation.type === 'childList') {
          const addedNodes = Array.from(mutation.addedNodes);
          addedNodes.forEach((node) => {
            if (node.nodeType === 1 && node.tagName === 'TR') {
              node.style.opacity = '0';
              node.style.transform = 'translateY(10px)';
              
              setTimeout(() => {
                node.style.transition = 'all 0.3s ease';
                node.style.opacity = '1';
                node.style.transform = 'translateY(0)';
              }, 50);
            }
          });
        }
      });
    });

    observer.observe(dashboardPage, {
      childList: true,
      subtree: true,
      characterData: false,
    });
  }

  /**
   * Highlight filter buttons on active state with smooth transition
   */
  static enhanceFilterButtons() {
    const filterBtns = document.querySelectorAll('.fbtn');

    filterBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        // Remove active class from siblings
        const parent = btn.parentElement;
        if (parent) {
          const siblings = parent.querySelectorAll('.fbtn');
          // Only for exclusive filter buttons (same group)
          siblings.forEach((sibling) => {
            if (sibling !== btn && sibling.dataset.group === btn.dataset.group) {
              sibling.classList.remove('active');
            }
          });
        }
        
        btn.classList.add('active');
      });
    });
  }

  /**
   * Add ripple effect on button clicks (Material Design style)
   */
  static enableRippleEffect() {
    const buttons = document.querySelectorAll('.btn, .fbtn');

    buttons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const ripple = document.createElement('span');
        const rect = btn.getBoundingClientRect();
        
        ripple.style.cssText = `
          position: absolute;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.6);
          width: 20px;
          height: 20px;
          pointer-events: none;
          animation: ripple-animation 0.6s ease-out;
          left: ${e.clientX - rect.left - 10}px;
          top: ${e.clientY - rect.top - 10}px;
        `;

        btn.style.position = 'relative';
        btn.style.overflow = 'hidden';
        btn.appendChild(ripple);

        setTimeout(() => ripple.remove(), 600);
      });
    });
  }

  /**
   * Enhanced data table with row selection
   */
  static enableRowSelection() {
    const tables = document.querySelectorAll('table tbody');

    tables.forEach((tbody) => {
      tbody.addEventListener('click', (e) => {
        const row = e.target.closest('tr');
        if (!row) return;

        const checkbox = row.querySelector('input[type="checkbox"]');
        if (checkbox) {
          checkbox.checked = !checkbox.checked;
          row.classList.toggle('selected', checkbox.checked);
        }
      });
    });
  }
}

/* ═══════════════════════════════════════════════════════════════════════════════
   CSS ANIMATIONS FOR ENHANCEMENTS (injected into head)
   ═════════════════════════════════════════════════════════════════════════════ */

const enhancementStyles = `
  @keyframes tooltip-pop {
    from {
      opacity: 0;
      transform: translateY(-8px) scale(0.95);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes ripple-animation {
    from {
      transform: scale(1);
      opacity: 0.6;
    }
    to {
      transform: scale(4);
      opacity: 0;
    }
  }

  @keyframes slide-in-up {
    from {
      opacity: 0;
      transform: translateY(20px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .slide-in-up {
    animation: slide-in-up 0.4s cubic-bezier(0.4, 0, 0.2, 1);
  }

  /* Smooth focus outline for accessibility */
  *:focus-visible {
    outline: 2px solid #2E7CB8;
    outline-offset: 2px;
    border-radius: 4px;
  }

  /* Optimized text selection */
  ::selection {
    background: #2E7CB8;
    color: white;
  }
`;

// Inject styles into document head
function injectEnhancementStyles() {
  const style = document.createElement('style');
  style.textContent = enhancementStyles;
  document.head.appendChild(style);
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    injectEnhancementStyles();
    SofemEnhancements.init();
  });
} else {
  injectEnhancementStyles();
  SofemEnhancements.init();
}

// Export for external use
window.SofemEnhancements = SofemEnhancements;
