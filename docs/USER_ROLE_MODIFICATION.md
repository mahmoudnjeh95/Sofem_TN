# User Role Modification & Operation Assignment
## Feature Implementation Guide

**Commit:** `4f4387a`  
**Date:** April 11, 2026

---

## 📋 Overview

You can now **modify user roles and assign operations** in the Users administration section. When a user's role is set to **OPERATOR**, you can select which operations they are qualified to perform.

---

## 🎯 Features Implemented

### 1. **Edit User Button**
Each user row now has an **✎ Modify** button that opens an edit modal.

```
User Table:
[User Name] [First Name] [Role Badge] [Operator] [Status] [✎ Modify] [Désactiver]
```

### 2. **Edit Modal**
When you click modify, a modal opens with these fields:

- **NOM** (Last Name) - Text input
- **PRÉNOM** (First Name) - Text input
- **RÔLE** (Role) - Dropdown:
  - ADMIN - Administrateur
  - MANAGER - Responsable
  - OPERATOR - Opérateur

### 3. **Operator-Specific Fields** (Dynamic)
When role is set to **OPERATOR**, additional fields appear:

- **OPÉRATEUR ASSOCIÉ** - Dropdown to select the associated operator from your operators list
- **OPÉRATIONS ASSIGNÉES** - Scrollable list of checkboxes for operation types
  - Check the operations this operator can perform
  - Example operations: "Assembly", "Welding", "Testing", "Packaging", etc.

### 4. **Save Changes**
Click "Enregistrer" (Save) to update the user with:
- Updated name/first name
- New role
- Associated operator (if OPERATOR role)
- Selected operations (if OPERATOR role)

---

## 🗄️ Database Schema

### Users Table (Modified)
```sql
ALTER TABLE users
ADD COLUMN IF NOT EXISTS operateur_id BIGINT NULL,
ADD COLUMN IF NOT EXISTS operations_ids VARCHAR(500) NULL;

-- operations_ids stores comma-separated operation type IDs
-- Example: "1,3,5" means operations with IDs 1, 3, and 5
```

### New Migration Files
1. `sql/MIGRATE_USER_OPERATIONS.sql` - Standalone migration
2. `sql/ADD_USERS_COLUMNS.sql` - Updated with operations_ids column

---

## 🔌 Backend Changes

### Updated Model (`models.py`)
```python
class UserUpdate(BaseModel):
    nom: Optional[str] = None
    prenom: Optional[str] = None
    role: Optional[str] = None
    pin: Optional[str] = None
    actif: Optional[bool] = None
    operateur_id: Optional[int] = None
    operations_ids: Optional[List[int]] = None  # NEW
```

### Updated Endpoint (`auth_routes.py`)
```python
PUT /api/auth/users/{uid}
```

**Request Body Example:**
```json
{
  "nom": "Dupont",
  "prenom": "Jean",
  "role": "OPERATOR",
  "operateur_id": 5,
  "operations_ids": [1, 3, 7]
}
```

**Response:**
```json
{
  "message": "Utilisateur mis à jour"
}
```

---

## 🎨 Frontend Changes

### Users List Enhancement
```javascript
// Now returns: id, nom, prenom, role, operateur_id, operations_ids, actif
GET /api/auth/users
```

### New Functions (`users.js`)
- `editUserModal(userId)` - Opens edit modal for user
- `toggleOperatorFields()` - Shows/hides operator fields based on role
- `saveUserEdit(userId)` - Submits user updates
- `showFormModal(title, content)` - Modal display helper

---

## 💾 How to Deploy

### Step 1: Run Database Migration
Execute one of these SQL migrations in your PostgreSQL database:

**Option A - Using Neon Console:**
```sql
-- Copy content from: sql/MIGRATE_USER_OPERATIONS.sql
-- Run in Neon Console → SQL Editor
ALTER TABLE IF EXISTS users
ADD COLUMN IF NOT EXISTS operations_ids VARCHAR(500) NULL;
```

**Option B - Using psql:**
```bash
psql -h your-db-host -U user -d sofem_db -f sql/MIGRATE_USER_OPERATIONS.sql
```

### Step 2: Deployment
1. Pull latest code: `git pull origin main`
2. Restart FastAPI backend
3. Refresh browser (Ctrl+F5 for hard refresh)

### Step 3: Verify
1. Login as ADMIN
2. Go to **⚙️ Utilisateurs** section
3. Click **✎ Modify** on any user
4. Check that the edit modal appears with all fields

---

## 📖 Usage Workflow

### To Create an Operator User:
1. Click **+ Nouvel Utilisateur**
2. Fill: Prénom, Nom, PIN (4 digits)
3. Select Role: **OPERATOR**
4. Select Operator Association (from dropdown)
5. Click **Créer**

### To Promote Someone to Operator:
1. Find user in list
2. Click **✎ Modify**
3. Change Role to **OPERATOR**
4. Select Operator Association
5. Check desired operations
6. Click **Enregistrer**

### To Change Operations for an Operator:
1. Find operator user in list
2. Click **✎ Modify**
3. Scroll to "OPÉRATIONS ASSIGNÉES"
4. Check/uncheck operation types
5. Click **Enregistrer**

---

## 🔍 Data Storage Format

**operations_ids** column stores **comma-separated integer IDs**:

```
User: Jean Dupont (OPERATOR)
operations_ids = "1,3,5"

Meaning: Can perform operations with type IDs 1, 3, and 5
```

**Database Example:**
```sql
SELECT id, prenom, nom, role, operateur_id, operations_ids 
FROM users 
WHERE role = 'OPERATOR';

-- Results:
-- id=10 | prenom=Jean | nom=Dupont | role=OPERATOR | operateur_id=5 | operations_ids=1,3,5
-- id=11 | prenom=Marie | nom=Martin | role=OPERATOR | operateur_id=6 | operations_ids=2,4
```

---

## ⚙️ API Examples

### Get All Users (with operations)
```bash
curl -X GET http://localhost:8000/api/auth/users \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### Update User to Operator with Operations
```bash
curl -X PUT http://localhost:8000/api/auth/users/10 \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "role": "OPERATOR",
    "operateur_id": 5,
    "operations_ids": [1, 3, 7]
  }'
```

### Update Only User Name
```bash
curl -X PUT http://localhost:8000/api/auth/users/10 \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "nom": "NewLastName"
  }'
```

---

## 🐛 Troubleshooting

### Issue: Edit button not appearing
- **Solution:** Ensure you're logged in as ADMIN
- Check browser console for JS errors (F12)

### Issue: Operation checkboxes are empty
- **Solution:** Ensure operation types are created (⚙️ Opérations section)
- Verify `operation_types` table has data

### Issue: Changes not saving
- **Solution:** Check if `operations_ids` column exists in users table
  ```sql
  -- Run migration:
  ALTER TABLE users ADD COLUMN IF NOT EXISTS operations_ids VARCHAR(500) NULL;
  ```

### Issue: "Colonne operations_ids n'existe pas" (Column doesn't exist)
- **Solution:** Run the migration file
  ```bash
  psql -h your-db-host -U user -d sofem_db -f sql/MIGRATE_USER_OPERATIONS.sql
  ```

---

## 📊 Files Modified/Created

| File | Type | Changes |
|------|------|---------|
| `backend/models.py` | Modified | Added operateur_id, operations_ids to UserUpdate |
| `backend/routes/auth_routes.py` | Modified | Updated PUT /users/{uid} + list_users |
| `frontend/admin/js/users.js` | Modified | Added edit modal, operation assignment UI |
| `sql/MIGRATE_USER_OPERATIONS.sql` | Created | Migration to add operations_ids column |
| `sql/ADD_USERS_COLUMNS.sql` | Modified | Added operations_ids to schema documentation |

---

## 🔐 Security Notes

- Only **ADMIN** role can modify users (via `@require_admin` decorator)
- Operations are stored as string IDs (validated on fetch)
- User sessions remain valid after role change (next login applies new role)

---

## 🎉 Quick Reference

**Access User Management:**
Navigator: **Admin → ⚙️ Utilisateurs**

**Key Actions:**
- 🆕 **+ Nouvel Utilisateur** - Create new user
- ✎ **Modify** - Edit any user, assign operations
- 🚫 **Désactiver** - Deactivate user (soft delete)

**Operation Assignment** (For Operators Only):
- Click ✎ on operator user
- Scroll to "OPÉRATIONS ASSIGNÉES"
- Check operations this person can do
- Click "Enregistrer"

---

**Status:** ✅ LIVE - Ready for production  
**Commit:** 4f4387a  
**GitHub:** https://github.com/mahmoudnjeh95/Sofem_TN
