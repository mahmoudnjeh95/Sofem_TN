"""
SOFEM Activity Logger Utility
Centralized activity logging for all application functions
Simplifies logging across the entire codebase with helper methods
"""

import logging
from typing import Dict, Any, Optional
from database import log_activity as db_log_activity

logger = logging.getLogger("sofem-activity")


class ActivityLogger:
    """Centralized activity logging utility for SOFEM application"""
    
    @staticmethod
    def log_create(db, entity_type: str, entity_id: int, entity_numero: str = None,
                   user_id: int = None, user_email: str = None, user_role: str = None,
                   new_value: Dict = None, summary: str = None, module: str = None,
                   ip_address: str = None):
        """Log entity creation"""
        db_log_activity(
            db,
            action="CREATE",
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            new_value=new_value,
            changes_summary=summary or f"{entity_type} #{entity_numero} created",
            application_module=module or entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def log_update(db, entity_type: str, entity_id: int, entity_numero: str = None,
                   user_id: int = None, user_email: str = None, user_role: str = None,
                   old_value: Dict = None, new_value: Dict = None, summary: str = None,
                   module: str = None, ip_address: str = None):
        """Log entity update"""
        db_log_activity(
            db,
            action="UPDATE",
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            old_value=old_value,
            new_value=new_value,
            changes_summary=summary or f"{entity_type} #{entity_numero} updated",
            application_module=module or entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def log_delete(db, entity_type: str, entity_id: int, entity_numero: str = None,
                   user_id: int = None, user_email: str = None, user_role: str = None,
                   reason: str = None, module: str = None, ip_address: str = None):
        """Log entity deletion/deactivation"""
        db_log_activity(
            db,
            action="DELETE",
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            changes_summary=f"{entity_type} #{entity_numero} deleted",
            reason=reason,
            application_module=module or entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def log_status_change(db, entity_type: str, entity_id: int, entity_numero: str = None,
                          old_status: str = None, new_status: str = None,
                          user_id: int = None, user_email: str = None, user_role: str = None,
                          reason: str = None, module: str = None, ip_address: str = None):
        """Log status change"""
        db_log_activity(
            db,
            action="STATUS_CHANGED",
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            old_value={"statut": old_status} if old_status else None,
            new_value={"statut": new_status} if new_status else None,
            changes_summary=f"{entity_type} status: {old_status} → {new_status}",
            reason=reason,
            application_module=module or entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def log_action(db, action: str, entity_type: str, entity_id: int, entity_numero: str = None,
                   user_id: int = None, user_email: str = None, user_role: str = None,
                   old_value: Dict = None, new_value: Dict = None, summary: str = None,
                   reason: str = None, module: str = None, ip_address: str = None):
        """Log generic action (flexible for any operation)"""
        db_log_activity(
            db,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            old_value=old_value,
            new_value=new_value,
            changes_summary=summary or f"{action} on {entity_type}",
            reason=reason,
            application_module=module or entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def log_stock_movement(db, material_id: int, material_name: str, quantity: float,
                           stock_before: float, stock_after: float, unit: str,
                           of_id: int = None, user_id: int = None, user_email: str = None,
                           user_role: str = None, reason: str = None, ip_address: str = None):
        """Log stock movement (deduction, receipt, adjustment)"""
        db_log_activity(
            db,
            action="STOCK_MOVEMENT",
            entity_type="STOCK",
            entity_id=of_id,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            old_value={"stock": stock_before, "material": material_name},
            new_value={"stock": stock_after, "material": material_name},
            changes_summary=f"Stock: {material_name} {quantity:+.2f} {unit} ({stock_before} → {stock_after})",
            reason=reason or "Stock adjustment",
            application_module="stock_management",
            ip_address=ip_address
        )
    
    @staticmethod
    def log_approval(db, entity_type: str, entity_id: int, entity_numero: str = None,
                     user_id: int = None, user_email: str = None, user_role: str = None,
                     details: Dict = None, reason: str = None, ip_address: str = None):
        """Log approval/validation action"""
        db_log_activity(
            db,
            action="APPROVED",
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            new_value=details,
            changes_summary=f"{entity_type} #{entity_numero} approved",
            reason=reason,
            application_module=entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def log_rejection(db, entity_type: str, entity_id: int, entity_numero: str = None,
                      user_id: int = None, user_email: str = None, user_role: str = None,
                      reason: str = None, ip_address: str = None):
        """Log rejection action"""
        db_log_activity(
            db,
            action="REJECTED",
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            changes_summary=f"{entity_type} #{entity_numero} rejected",
            reason=reason,
            application_module=entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def log_export(db, entity_type: str, entity_id: int, entity_numero: str = None,
                   export_format: str = None, user_id: int = None, user_email: str = None,
                   user_role: str = None, ip_address: str = None):
        """Log export action"""
        db_log_activity(
            db,
            action="EXPORTED",
            entity_type=entity_type,
            entity_id=entity_id,
            entity_numero=entity_numero,
            user_id=user_id,
            user_email=user_email,
            user_role=user_role,
            changes_summary=f"{entity_type} #{entity_numero} exported as {export_format}",
            application_module=entity_type.lower(),
            ip_address=ip_address
        )
    
    @staticmethod
    def extract_user_info(user) -> tuple:
        """Extract user information from dependency object"""
        if isinstance(user, dict):
            return (
                user.get("id"),
                user.get("email"),
                user.get("role")
            )
        else:
            return (
                getattr(user, "id", None),
                getattr(user, "email", None),
                getattr(user, "role", None)
            )


# Convenience function for quick logging
def log_event(db, action: str, entity_type: str, entity_id: int = None,
              entity_numero: str = None, user: Dict = None, summary: str = None,
              old_value: Dict = None, new_value: Dict = None, reason: str = None,
              module: str = None, ip_address: str = None):
    """Quick activity logging function - minimal parameters"""
    user_id, user_email, user_role = None, None, None
    
    if user:
        if isinstance(user, dict):
            user_id = user.get("id")
            user_email = user.get("email")
            user_role = user.get("role")
        else:
            user_id = getattr(user, "id", None)
            user_email = getattr(user, "email", None)
            user_role = getattr(user, "role", None)
    
    db_log_activity(
        db,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        entity_numero=entity_numero,
        user_id=user_id,
        user_email=user_email,
        user_role=user_role,
        old_value=old_value,
        new_value=new_value,
        changes_summary=summary or f"{action} on {entity_type}",
        reason=reason,
        application_module=module or entity_type.lower(),
        ip_address=ip_address
    )
