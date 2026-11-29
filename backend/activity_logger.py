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


# ═══════════════════════════════════════════════════════════════════════════════
# DECORATORS FOR AUTOMATIC ACTIVITY LOGGING
# ═══════════════════════════════════════════════════════════════════════════════

import functools
from inspect import signature


def log_function_call(action: str = "EXECUTED", entity_type: str = None, module: str = None):
    """
    Decorator that automatically logs function calls.
    
    Usage:
        @log_function_call(action="CREATE", entity_type="ORDER")
        def create_order(db, order_data, user, request):
            ...
    
    Expected function signature:
    - Must have a 'db' parameter (database connection)
    - Must have a 'user' parameter (user info dict/object)
    - Optionally has 'request' parameter (for IP address)
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            # Call the original function
            result = func(*args, **kwargs)
            
            # Extract parameters
            sig = signature(func)
            bound_args = sig.bind_partial(*args, **kwargs)
            bound_args.apply_defaults()
            
            db = bound_args.arguments.get("db")
            user = bound_args.arguments.get("user")
            request = bound_args.arguments.get("request")
            
            # Only log if db and user are available
            if db and user:
                try:
                    user_id, user_email, user_role = ActivityLogger.extract_user_info(user)
                    ip_address = request.client.host if request and getattr(request, 'client', None) else None
                    
                    log_event(
                        db,
                        action=action,
                        entity_type=entity_type or func.__name__.upper(),
                        user=user,
                        summary=f"{action}: {func.__name__}()",
                        module=module or func.__module__.split('.')[-1],
                        ip_address=ip_address
                    )
                except Exception as e:
                    logger.warning(f"Failed to log function call {func.__name__}: {e}")
            
            return result
        
        return wrapper
    return decorator


def log_database_operation(action: str, entity_type: str = None):
    """
    Decorator for database operations (CREATE, UPDATE, DELETE).
    Logs the operation with before/after values if available.
    
    Usage:
        @log_database_operation(action="CREATE", entity_type="ITEM")
        def create_item(db, item_data, user):
            item_id = exe(db, "INSERT INTO items ...")
            return item_id
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            # Get db and user from arguments
            sig = signature(func)
            bound_args = sig.bind_partial(*args, **kwargs)
            bound_args.apply_defaults()
            
            db = bound_args.arguments.get("db")
            user = bound_args.arguments.get("user")
            request = bound_args.arguments.get("request")
            
            # Execute function
            result = func(*args, **kwargs)

            # Extract identifiers from common return payload shapes
            entity_id = None
            entity_numero = None
            if isinstance(result, int):
                entity_id = result
            elif isinstance(result, dict):
                # Common API patterns: {"id": ...}, {"*_id": ...}, {"code"|"numero": ...}
                entity_id = result.get("id")
                if entity_id is None:
                    for k, v in result.items():
                        if isinstance(k, str) and k.endswith("_id") and isinstance(v, int):
                            entity_id = v
                            break
                entity_numero = result.get("numero") or result.get("code")
            
            # Log if we have db and user
            if db and user:
                try:
                    user_id, user_email, user_role = ActivityLogger.extract_user_info(user)
                    ip_address = request.client.host if request and getattr(request, 'client', None) else None
                    
                    ActivityLogger.log_action(
                        db,
                        action=action,
                        entity_type=entity_type or func.__name__.upper(),
                        entity_id=entity_id,
                        entity_numero=entity_numero,
                        user_id=user_id,
                        user_email=user_email,
                        user_role=user_role,
                        summary=f"{action} via {func.__name__}",
                        module=func.__module__.split('.')[-1],
                        ip_address=ip_address
                    )
                except Exception as e:
                    logger.warning(f"Failed to log database operation in {func.__name__}: {e}")
            
            return result
        
        return wrapper
    return decorator


def log_status_transition(action: str = "STATUS_CHANGED", entity_type: str = None):
    """
    Decorator for functions that change status.
    
    Usage:
        @log_status_transition(entity_type="ORDER")
        def approve_order(db, order_id, user):
            exe(db, "UPDATE orders SET status='APPROVED' WHERE id=%s", (order_id,))
    
    The function should return (entity_id, old_status, new_status) or similar.
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            sig = signature(func)
            bound_args = sig.bind_partial(*args, **kwargs)
            bound_args.apply_defaults()
            
            db = bound_args.arguments.get("db")
            user = bound_args.arguments.get("user")
            request = bound_args.arguments.get("request")
            
            # Execute the function
            result = func(*args, **kwargs)
            
            # Log if we have db and user
            if db and user:
                try:
                    user_id, user_email, user_role = ActivityLogger.extract_user_info(user)
                    ip_address = request.client.host if request and getattr(request, 'client', None) else None
                    
                    # Try to extract status transition info from result
                    entity_id = None
                    old_status = None
                    new_status = None
                    
                    if isinstance(result, (tuple, list)) and len(result) >= 3:
                        entity_id, old_status, new_status = result[0], result[1], result[2]
                    
                    ActivityLogger.log_status_change(
                        db,
                        entity_type=entity_type or func.__name__.upper(),
                        entity_id=entity_id,
                        old_status=old_status,
                        new_status=new_status,
                        user_id=user_id,
                        user_email=user_email,
                        user_role=user_role,
                        reason=f"Changed via {func.__name__}",
                        ip_address=ip_address
                    )
                except Exception as e:
                    logger.warning(f"Failed to log status transition in {func.__name__}: {e}")
            
            return result
        
        return wrapper
    return decorator


def log_delete(entity_type: str = None, entity_id_param: str = None):
    """
    Decorator for delete operations.
    
    Usage:
        @log_delete(entity_type="ITEM")
        def delete_item(item_id, db, user, request):
            exe(db, "DELETE FROM items WHERE id=%s", (item_id,))
            return item_id
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            sig = signature(func)
            bound_args = sig.bind_partial(*args, **kwargs)
            bound_args.apply_defaults()
            
            db = bound_args.arguments.get("db")
            user = bound_args.arguments.get("user")
            request = bound_args.arguments.get("request")
            entity_id = bound_args.arguments.get(entity_id_param) if entity_id_param else None
            if entity_id is None:
                # no explicit parameter: use the route's id argument (bc_id, cid, pid, ...)
                for _n, _v in bound_args.arguments.items():
                    if isinstance(_v, int) and not isinstance(_v, bool) and (_n == "id" or _n.endswith("id")):
                        entity_id = _v
                        break

            # Execute the function
            result = func(*args, **kwargs)
            if entity_id is None and isinstance(result, int) and not isinstance(result, bool):
                entity_id = result

            # Log if we have db and user
            if db and user:
                try:
                    user_id, user_email, user_role = ActivityLogger.extract_user_info(user)
                    ip_address = request.client.host if request and getattr(request, 'client', None) else None

                    ActivityLogger.log_delete(
                        db,
                        entity_type=entity_type or func.__name__.upper(),
                        entity_id=entity_id,
                        user_id=user_id,
                        user_email=user_email,
                        user_role=user_role,
                        module=func.__module__.split('.')[-1],
                        ip_address=ip_address
                    )
                except Exception as e:
                    logger.warning(f"Failed to log delete in {func.__name__}: {e}")
            
            return result
        
        return wrapper
    return decorator


def log_with_data(action: str, entity_type: str, entity_id_param: str = None):
    """
    Decorator that logs with detailed before/after data.
    
    Usage:
        @log_with_data(action="UPDATE", entity_type="PRODUCT", entity_id_param="product_id")
        def update_product(db, product_id, product_data, user, request):
            old_data = q(db, "SELECT * FROM products WHERE id=%s", (product_id,), fetch_one=True)
            exe(db, "UPDATE products SET (...) WHERE id=%s", ...)
            return product_id
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            sig = signature(func)
            bound_args = sig.bind_partial(*args, **kwargs)
            bound_args.apply_defaults()
            
            db = bound_args.arguments.get("db")
            user = bound_args.arguments.get("user")
            request = bound_args.arguments.get("request")
            entity_id = bound_args.arguments.get(entity_id_param) if entity_id_param else None
            
            # Execute the function
            result = func(*args, **kwargs)
            
            # Log if we have db and user
            if db and user:
                try:
                    user_id, user_email, user_role = ActivityLogger.extract_user_info(user)
                    ip_address = request.client.host if request and getattr(request, 'client', None) else None
                    
                    ActivityLogger.log_action(
                        db,
                        action=action,
                        entity_type=entity_type,
                        entity_id=entity_id or result,
                        user_id=user_id,
                        user_email=user_email,
                        user_role=user_role,
                        summary=f"{action} on {entity_type} via {func.__name__}",
                        module=func.__module__.split('.')[-1],
                        ip_address=ip_address
                    )
                except Exception as e:
                    logger.warning(f"Failed to log in {func.__name__}: {e}")
            
            return result
        
        return wrapper
    return decorator
