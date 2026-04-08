#!/usr/bin/env python3
"""
SOFEM PIN Hash Generator

Generates bcrypt PIN hashes for test users in the SOFEM_APP project.
Uses bcrypt with 12 rounds for security.

Usage:
    python3 generate_pins.py

Output: Prints PIN assignments and SQL commands to console.
Generated SQL can be saved to TEST_USER_PINS.sql
"""

from passlib.context import CryptContext

_bcrypt = CryptContext(schemes=["bcrypt"], deprecated="auto")

pins = {
    'admin': '1111',
    'manager': '2222',
    'supervisor': '3333',
    'operator1': '4444',
    'operator2': '5555',
    'operator3': '6666',
    'operator4': '7777',
    'quality': '8888',
    'purchase': '9999',
    'test_user': '1234'
}

print("SOFEM Test User PIN Hash Generator")
print("=" * 110)
print(f"{'Username':<15} {'PIN':<10} {'Bcrypt Hash':<85}")
print("=" * 110)

updates = []
inserts = []

for username, pin in pins.items():
    hashed = _bcrypt.hash(pin)
    print(f"{username:<15} {pin:<10} {hashed:<85}")
    updates.append((username, pin, hashed))
    inserts.append((username, pin, hashed))

print("=" * 110)

print("\n\nSQL UPDATE Commands (for existing users):")
print("=" * 110)
for username, pin, hashed in updates:
    print(f"UPDATE users SET pin_hash = '{hashed}' WHERE username = '{username}';")

print("\n\nSQL INSERT Commands (for new test users):")
print("=" * 110)
for username, pin, hashed in inserts:
    print(f"INSERT INTO users (username, pin_hash, role) VALUES ('{username}', '{hashed}', 'user');")
print("=" * 110)
